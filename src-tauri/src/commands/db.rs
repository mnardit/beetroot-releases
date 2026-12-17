//! clipboard_items SQL: IPC commands as thin wrappers over `*_core(&Connection)`
//! functions that are unit-tested against the real migrated schema. (app_icons
//! SQL lives in source_app.rs — that domain's private cache.)

use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};
use tauri::Manager;
use tracing::{info, warn};

use crate::backup;
use crate::error::AppError;

async fn with_db_mut_async<T, F>(app: tauri::AppHandle, f: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&mut rusqlite::Connection) -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || with_db_mut(&app, f))
        .await
        .map_err(|e| AppError::Other(format!("DB task failed to join: {e}")))?
}

/// Trigger a backup after a write command. Extracts the db path from app state
/// so the identical two-liner isn't repeated in every write command.
fn backup_after_write(app: &tauri::AppHandle) {
    let db_path = app.state::<crate::DataDir>().0.join("clipboard.db");
    backup::maybe_backup(app, &db_path);
}

// ---------------------------------------------------------------------------
// Items absorbed from commands/mod.rs — all have exactly one consumer (db.rs)
// ---------------------------------------------------------------------------

/// Maximum text content size (1 MB) — matches frontend MAX_TEXT_SIZE
const MAX_CONTENT_SIZE: usize = 1_048_576;

/// Maximum note size (100 KB)
const MAX_NOTE_SIZE: usize = 102_400;

/// Maximum items auto-delete can remove per run — prevents mass-deletion on clock skew
const MAX_AUTO_DELETE_BATCH: i64 = 50;

/// Maximum allowed value for `db_prune_old_items.max_items` (defensive cap to
/// prevent IPC callers from passing wildly out-of-range values).
const MAX_PRUNE_LIMIT: i64 = 1_000_000;

/// Validate `max_items` from IPC for `db_prune_old_items`. Rejects `<= 0` and
/// `> MAX_PRUNE_LIMIT`. Returns the value verbatim on success so callers
/// can use the result directly.
fn validate_prune_max_items(n: i64) -> Result<i64, String> {
    if !(1..=MAX_PRUNE_LIMIT).contains(&n) {
        return Err(format!(
            "max_items {n} out of range (1..={MAX_PRUNE_LIMIT})"
        ));
    }
    Ok(n)
}

/// Pending deletes still own their files until committed. Resolve aliases while
/// holding the DB lock, including for direct delete_image requests.
pub(super) fn referenced_image_paths(
    conn: &rusqlite::Connection,
) -> Result<std::collections::HashSet<std::path::PathBuf>, AppError> {
    let mut stmt =
        conn.prepare("SELECT image_path FROM clipboard_items WHERE image_path IS NOT NULL")?;
    let mut live_paths = std::collections::HashSet::new();
    for path in stmt.query_map([], |row| row.get::<_, String>(0))? {
        match Path::new(&path?).canonicalize() {
            Ok(p) => {
                live_paths.insert(p);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Ok(live_paths)
}

/// Remove unreferenced files before releasing the DB lock or completing deletion.
///
/// Each path is canonicalized and re-checked against `images_dir` before
/// `remove_file`. Defense in depth: if a corrupted DB row or pre-validation
/// upsert left an external path in the table, we refuse to delete from
/// outside the app data directory rather than silently honoring it.
pub(super) fn cleanup_image_files(
    conn: &rusqlite::Connection,
    images_dir: &Path,
    paths: Vec<String>,
) {
    if paths.is_empty() {
        return;
    }
    if !fs::symlink_metadata(images_dir).is_ok_and(|meta| meta.is_dir()) {
        warn!("skipping cleanup: images folder is missing, unreadable or a link");
        return;
    }
    let live_paths = match referenced_image_paths(conn) {
        Ok(paths) => paths,
        Err(e) => {
            warn!(error = %e, "skipping cleanup: cannot resolve current image references");
            return;
        }
    };
    // Hoist the loop-invariant canonicalization of images_dir out of the per-path loop.
    let canonical_root = match images_dir.canonicalize() {
        Ok(p) => p,
        Err(e) => {
            tracing::warn!(error = %e, "skipping cleanup: cannot canonicalize images_dir");
            return;
        }
    };
    for path in paths {
        // Canonicalize the candidate and confirm it lives under images_dir.
        let candidate = std::path::Path::new(&path);
        let canonical = match candidate.canonicalize() {
            Ok(p) => p,
            Err(e) => {
                tracing::warn!(error = %e, path = %path, "skipping cleanup: cannot canonicalize");
                continue;
            }
        };
        if !canonical.starts_with(&canonical_root) {
            tracing::warn!(
                path = %path,
                "skipping cleanup: image_path is outside images directory"
            );
            continue;
        }
        if live_paths.contains(&canonical) {
            continue;
        }
        if let Err(e) = std::fs::remove_file(&canonical) {
            tracing::warn!(error = %e, path = %path, "failed to remove orphaned image file");
        }
    }
}

fn with_db_mut<F, T>(app: &tauri::AppHandle, f: F) -> Result<T, AppError>
where
    F: FnOnce(&mut rusqlite::Connection) -> Result<T, AppError>,
{
    let pool = app.state::<crate::DbPool>();
    let mut conn = pool.0.lock();
    let result = f(&mut conn);
    if let Err(ref e) = result {
        super::check_corruption(app, e);
    }
    result
}

// --- Database models ---

#[derive(Debug, Clone, Serialize)]
pub struct ClipboardItem {
    pub id: i64,
    pub content: String,
    pub content_hash: String,
    pub content_type: String,
    pub image_path: Option<String>,
    pub html_content: Option<String>,
    pub note: Option<String>,
    pub starred: bool,
    pub created_at: String,
    pub last_used: String,
    pub source_app: Option<String>,
    pub source_title: Option<String>,
    /// Tag names, sorted case-insensitively. Filled by `attach_tags`, not by `row_to_item`.
    pub tags: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct DbStats {
    pub through_id: i64,
    pub protected_items: i64,
    pub total_items: i64,
    pub text_items: i64,
    pub image_items: i64,
    pub starred_items: i64,
    /// Clips with at least one tag.
    pub tagged_items: i64,
    pub db_size_bytes: u64,
    pub images_dir_size_bytes: u64,
}

#[derive(Debug, Deserialize)]
pub struct SearchRequest {
    pub query: String,
    pub search_mode: String,
    pub type_filter: String,
    pub app_filter: Option<String>,
    #[serde(default)]
    pub tag_filter: Option<String>,
    pub limit: i64,
}

// --- Clipboard item commands ---

const ITEM_COLUMNS: &str =
    "id, content, content_hash, content_type, image_path, html_content, note, pinned, created_at, last_used, source_app, source_title";

/// Map a database row (selected with ITEM_COLUMNS) to a ClipboardItem.
fn row_to_item(row: &rusqlite::Row) -> rusqlite::Result<ClipboardItem> {
    Ok(ClipboardItem {
        id: row.get(0)?,
        content: row.get(1)?,
        content_hash: row.get(2)?,
        content_type: row.get(3)?,
        image_path: row.get(4)?,
        html_content: row.get(5)?,
        note: row.get(6)?,
        starred: row.get::<_, i64>(7)? != 0,
        created_at: row.get(8)?,
        last_used: row.get(9)?,
        source_app: row.get(10)?,
        source_title: row.get(11)?,
        tags: Vec::new(),
    })
}

/// Starred, tagged and newly restored clips survive automatic cleanup and the history limit.
/// Correlated on `clipboard_items.id`, so it works inside a subquery on that table too.
const UNPROTECTED: &str = "pending_delete IS NULL AND pinned = 0 AND NOT EXISTS \
     (SELECT 1 FROM clip_tags ct WHERE ct.clip_id = clipboard_items.id) \
     AND id NOT IN (SELECT clip_id FROM temp.restored_clips)";

/// Query clipboard items: all starred and tagged clips + the rest capped by limit, ordered by
/// last_used DESC. Protected clips are always included (not pruned by limit) but sort
/// chronologically alongside everything else — the Starred tab is for viewing them separately.
fn query_items(conn: &rusqlite::Connection, limit: i64) -> Result<Vec<ClipboardItem>, AppError> {
    query_columns(conn, limit, ITEM_COLUMNS)
}

fn query_columns(
    conn: &rusqlite::Connection,
    limit: i64,
    columns: &str,
) -> Result<Vec<ClipboardItem>, AppError> {
    let use_limit = limit > 0;
    let sql = if use_limit {
        format!(
            "SELECT * FROM (\
               SELECT {c} FROM clipboard_items WHERE pending_delete IS NULL AND NOT ({u}) \
               UNION ALL \
               SELECT * FROM (\
                 SELECT {c} FROM clipboard_items WHERE {u} \
                 ORDER BY last_used DESC, id DESC LIMIT ?1\
               )\
             ) ORDER BY last_used DESC",
            c = columns,
            u = UNPROTECTED
        )
    } else {
        format!(
            "SELECT {} FROM clipboard_items WHERE pending_delete IS NULL ORDER BY last_used DESC",
            columns
        )
    };
    let mut stmt = conn.prepare(&sql)?;
    let rows = if use_limit {
        stmt.query_map([limit], row_to_item)?
    } else {
        stmt.query_map([], row_to_item)?
    };
    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    drop(stmt);
    attach_tags(conn, &mut items)?;
    Ok(items)
}

/// Fetch a single clipboard item by ID with full content (for paste/preview/transform).
#[tauri::command]
pub async fn db_get_item(app: tauri::AppHandle, id: i64) -> Result<ClipboardItem, AppError> {
    super::with_db_async(app, move |conn| get_item_core(conn, id)).await
}

fn get_item_core(conn: &rusqlite::Connection, id: i64) -> Result<ClipboardItem, AppError> {
    let sql = format!(
        "SELECT {} FROM clipboard_items WHERE pending_delete IS NULL AND id = ?1",
        ITEM_COLUMNS
    );
    let mut item = conn
        .query_row(&sql, [id], row_to_item)
        .map_err(AppError::Database)?;
    attach_tags(conn, std::slice::from_mut(&mut item))?;
    Ok(item)
}

#[tauri::command]
pub async fn db_get_all_items(
    app: tauri::AppHandle,
    limit: Option<i64>,
) -> Result<Vec<ClipboardItem>, AppError> {
    super::with_db_async(app, move |conn| query_items(conn, limit.unwrap_or(0))).await
}

// Character 501 marks a field needing a full read. Keep 301 extra characters of
// text beyond the 500-character row for credential detection, without loading HTML.
const SEARCH_COLUMNS: &str = "id, substr(content,1,801), content_hash, content_type, image_path,
    NULL, substr(note,1,501), pinned, created_at, last_used, source_app, source_title";

fn search_text(
    conn: &rusqlite::Connection,
    item: &ClipboardItem,
) -> Result<Option<ClipboardItem>, AppError> {
    // A clip can disappear between the initial projection and a later matching phase.
    let mut stmt = conn.prepare_cached(
        "SELECT id, content, content_hash, content_type, image_path, NULL, note,
                pinned, created_at, last_used, source_app, source_title
         FROM clipboard_items WHERE id = ?1 AND content_hash = ?2 AND pending_delete IS NULL",
    )?;
    Ok(stmt
        .query_row(rusqlite::params![item.id, item.content_hash], row_to_item)
        .optional()?)
}

#[tauri::command]
pub async fn search_items(
    app: tauri::AppHandle,
    request: SearchRequest,
) -> Result<crate::search::SearchResponse, AppError> {
    use crate::search;

    tauri::async_runtime::spawn_blocking(move || {
        // 1. Take a bounded snapshot using the same history limit and protection rules.
        let (all_items, known_tags) = super::with_db(&app, |conn| {
            let tags = if request.search_mode != "regex" && request.query.contains('#') {
                all_tag_names(conn)?
            } else {
                Default::default()
            };
            Ok((query_columns(conn, request.limit, SEARCH_COLUMNS)?, tags))
        })?;

        // 2. Compute filter counts from the full unfiltered set
        let total_unfiltered = all_items.len() as i64;
        let (filter_counts, _, _) = search::compute_counts(&all_items);

        // 3. Apply type filter first
        let type_filtered: Vec<ClipboardItem> = all_items
            .into_iter()
            .filter(|item| match request.type_filter.as_str() {
                "starred" => item.starred,
                "text" => item.content_type == "text",
                "image" => item.content_type == "image",
                "notes" => item.note.as_ref().is_some_and(|n| !n.trim().is_empty()),
                _ => true, // "all"
            })
            .collect();

        // 4. Compute app and tag counts AFTER type filter — dropdowns show accurate counts
        let (_, app_counts, app_last_used) = search::compute_counts(&type_filtered);
        let tag_counts = search::tag_counts(&type_filtered);

        // 5. Apply tag filter: the dropdown choice plus `#name` tokens naming existing tags
        // Regex queries keep `#` as a pattern character.
        let (query, mut tag_filters) = if request.search_mode == "regex" {
            (request.query.clone(), Vec::new())
        } else {
            search::split_tag_tokens(&request.query, &known_tags)
        };
        if let Some(tag) = request.tag_filter.as_deref() {
            tag_filters.push(crate::search::tag_key(tag));
        }

        // 6. Apply tag and app filters
        let filtered_items: Vec<ClipboardItem> = type_filtered
            .into_iter()
            .filter(|item| search::has_all_tags(item, &tag_filters))
            .filter(|item| {
                if let Some(ref app_name) = request.app_filter {
                    item.source_app.as_deref() == Some(app_name.as_str())
                        && item.content_type != "image"
                } else {
                    true
                }
            })
            .collect();

        // The DB lock covers only reads, never Unicode normalization or matching.
        let (results, regex_error) =
            search::run_search(filtered_items, &query, &request.search_mode, |item| {
                super::with_db(&app, |conn| search_text(conn, item))
            })?;

        Ok(search::SearchResponse {
            items: results,
            total_unfiltered,
            filter_counts,
            app_counts,
            app_last_used,
            tag_counts,
            regex_error,
        })
    })
    .await
    .map_err(|e| AppError::Other(format!("Search task failed to join: {e}")))?
}

/// Core upsert logic — callable from both IPC handler and background jobs.
pub(crate) fn upsert_item_core(
    conn: &rusqlite::Connection,
    content: &str,
    content_hash: &str,
    html_content: Option<&str>,
    source_app: Option<&str>,
    source_title: Option<&str>,
) -> Result<ClipboardItem, AppError> {
    upsert_clip(
        conn,
        content,
        content_hash,
        html_content,
        None,
        source_app,
        source_title,
    )
}

// Replace a pending copy atomically. DELETE unlinks its tags and INSERT gives
// the new capture its own id and timestamps. Only live duplicates keep metadata.
fn upsert_clip(
    conn: &rusqlite::Connection,
    content: &str,
    content_hash: &str,
    html_content: Option<&str>,
    image_path: Option<&str>,
    source_app: Option<&str>,
    source_title: Option<&str>,
) -> Result<ClipboardItem, AppError> {
    let tx = conn.unchecked_transaction()?;
    let kind = if image_path.is_some() {
        "image"
    } else {
        "text"
    };
    tx.execute(
        "DELETE FROM clipboard_items WHERE content_hash = ?1 AND pending_delete IS NOT NULL",
        [content_hash],
    )?;
    if image_path.is_some() {
        // 1.6.7 kept the original image hash on removed-image placeholders.
        // A literal text clip has its own hash and must remain text.
        tx.execute(
            "UPDATE clipboard_items SET content_type = 'image', content = ?1
             WHERE content_hash = ?2 AND content_type = 'text' AND content = '[Image removed]'",
            rusqlite::params![content, content_hash],
        )?;
    }
    tx.execute(
        "INSERT INTO clipboard_items (content, content_hash, content_type, html_content, image_path, source_app, source_title)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(content_hash) DO UPDATE SET
           last_used = datetime('now'),
           image_path = COALESCE(excluded.image_path, clipboard_items.image_path),
           html_content = COALESCE(excluded.html_content, clipboard_items.html_content),
           source_app = COALESCE(excluded.source_app, clipboard_items.source_app),
           source_title = COALESCE(excluded.source_title, clipboard_items.source_title)",
        rusqlite::params![content, content_hash, kind, html_content, image_path, source_app, source_title],
    )?;
    let mut row = tx.query_row(
        &format!("SELECT {ITEM_COLUMNS} FROM clipboard_items WHERE content_hash = ?1"),
        [content_hash],
        row_to_item,
    )?;
    attach_tags(&tx, std::slice::from_mut(&mut row))?;
    tx.commit()?;
    Ok(row)
}

#[tauri::command]
pub async fn db_upsert_item(
    app: tauri::AppHandle,
    content: String,
    content_hash: String,
    html_content: Option<String>,
    source_app: Option<String>,
    source_title: Option<String>,
) -> Result<ClipboardItem, AppError> {
    if content.len() > MAX_CONTENT_SIZE {
        return Err(AppError::Validation(
            "Content too large (max 1MB)".to_string(),
        ));
    }
    if let Some(ref html) = html_content {
        if html.len() > MAX_CONTENT_SIZE {
            return Err(AppError::Validation(
                "HTML content too large (max 1MB)".to_string(),
            ));
        }
    }
    let item = super::with_db_async(app.clone(), move |conn| {
        upsert_item_core(
            conn,
            &content,
            &content_hash,
            html_content.as_deref(),
            source_app.as_deref(),
            source_title.as_deref(),
        )
    })
    .await?;
    backup_after_write(&app);
    Ok(item)
}

fn image_path_by_hash(conn: &rusqlite::Connection, hash: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT image_path FROM clipboard_items WHERE content_hash = ?1 AND image_path IS NOT NULL",
        [hash],
        |r| r.get(0),
    )
    .optional()
}

pub(crate) fn upsert_image_item_core(
    conn: &rusqlite::Connection,
    images_dir: &Path,
    content_hash: &str,
    image_path: &str,
    source_app: Option<&str>,
    source_title: Option<&str>,
) -> Result<ClipboardItem, AppError> {
    let old_path = image_path_by_hash(conn, content_hash)?;
    let short_hash = &content_hash[..16.min(content_hash.len())];
    let item = upsert_clip(
        conn,
        short_hash,
        content_hash,
        None,
        Some(image_path),
        source_app,
        source_title,
    )?;
    if let Some(old_path) = old_path.filter(|p| p != image_path) {
        cleanup_if_newer_than_recovery(conn, images_dir, vec![old_path]);
    }
    Ok(item)
}

pub(crate) fn save_image_item_core(
    conn: &rusqlite::Connection,
    images_dir: &Path,
    base64_data: &str,
    content_hash: &str,
    source_app: Option<&str>,
    source_title: Option<&str>,
) -> Result<ClipboardItem, AppError> {
    // The DB lock covers lookup, file creation, upsert and cleanup.
    let existing = image_path_by_hash(conn, content_hash)?;
    let (path, created) =
        super::images::save_image_core(images_dir, base64_data, content_hash, existing.as_deref())?;
    let result = upsert_image_item_core(
        conn,
        images_dir,
        content_hash,
        &path,
        source_app,
        source_title,
    );
    if result.is_err() && created {
        cleanup_image_files(conn, images_dir, vec![path]);
    }
    result
}

#[tauri::command]
pub async fn db_save_image_item(
    app: tauri::AppHandle,
    base64_data: String,
    content_hash: String,
    source_app: Option<String>,
    source_title: Option<String>,
) -> Result<ClipboardItem, AppError> {
    let images_dir = super::get_images_dir(&app)?;
    let item = super::with_db_async(app.clone(), move |conn| {
        save_image_item_core(
            conn,
            &images_dir,
            &base64_data,
            &content_hash,
            source_app.as_deref(),
            source_title.as_deref(),
        )
    })
    .await?;
    backup_after_write(&app);
    Ok(item)
}

// History tests simulate a gesture already confirmed for all its targets.
#[cfg(test)]
fn stage_delete_core(
    conn: &mut rusqlite::Connection,
    ids: &[i64],
    token: &str,
) -> Result<(), AppError> {
    stage_delete_checked(conn, ids, token, &ids.iter().copied().collect())
}

// One token per gesture. Keep the original rows and tag links, including their sort
// keys. A fresh capture replaces only the matching pending row.
fn stage_delete_checked(
    conn: &mut rusqlite::Connection,
    ids: &[i64],
    token: &str,
    confirmed_tagged: &std::collections::HashSet<i64>,
) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    {
        // A tag edit can reach SQLite before the list refreshes. Never let
        // confirmation for one tagged row cover a different, newly tagged row.
        let mut mark = tx.prepare(
            "UPDATE clipboard_items SET pending_delete = ?1 WHERE id = ?2 AND pending_delete IS NULL
             AND (?3 OR NOT EXISTS (SELECT 1 FROM clip_tags WHERE clip_id = ?2))",
        )?;
        for id in ids {
            if mark.execute(rusqlite::params![token, id, confirmed_tagged.contains(id)])? != 1 {
                return Err(AppError::Validation(
                    "Clip no longer available or tags changed".into(),
                ));
            }
        }
    }
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub async fn db_stage_delete(
    app: tauri::AppHandle,
    ids: Vec<i64>,
    token: String,
    confirmed_tagged: Option<std::collections::HashSet<i64>>,
) -> Result<(), AppError> {
    with_db_mut_async(app.clone(), move |conn| {
        // Exit stops jobs before taking this lock. A queued IPC must not
        // stage a new delete after the final checkpoint.
        if app.state::<crate::jobs::JobManager>().is_shutdown() {
            return Err(AppError::Other("Application is shutting down".into()));
        }
        stage_delete_checked(conn, &ids, &token, &confirmed_tagged.unwrap_or_default())
    })
    .await
}

fn undo_delete_core(conn: &rusqlite::Connection, token: &str) -> Result<usize, AppError> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT OR REPLACE INTO temp.restored_clips (clip_id, token)
         SELECT id, pending_delete FROM clipboard_items WHERE pending_delete = ?1",
        [token],
    )?;
    let count = tx.execute(
        "UPDATE clipboard_items SET pending_delete = NULL WHERE pending_delete = ?1",
        [token],
    )?;
    tx.commit()?;
    Ok(count)
}

#[tauri::command]
pub async fn db_undo_delete(app: tauri::AppHandle, token: String) -> Result<usize, AppError> {
    super::with_db_async(app, move |conn| undo_delete_core(conn, &token)).await
}

/// None finalises all sessions at startup, shutdown or a data path change.
/// Commit before unlinking. A crash between the two leaves only unreferenced files.
pub(crate) fn commit_deletes_core(
    conn: &mut rusqlite::Connection,
    images_dir: &Path,
    tokens: Option<&[String]>,
) -> Result<(), AppError> {
    let paths = commit_delete_rows(conn, tokens)?;
    cleanup_image_files(conn, images_dir, paths);
    Ok(())
}

fn commit_delete_rows(
    conn: &mut rusqlite::Connection,
    tokens: Option<&[String]>,
) -> Result<Vec<String>, AppError> {
    let tx = conn.transaction()?;
    let tokens = tokens
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| AppError::Other(e.to_string()))?;
    // Undo clears pending_delete. Finalising its token only releases the temporary
    // exemption, even if another gesture has since deleted the same clip.
    tx.execute(
        "DELETE FROM temp.restored_clips WHERE ?1 IS NULL OR token IN (SELECT value FROM json_each(?1))",
        [&tokens],
    )?;
    let paths = delete_pending_rows(&tx, tokens.as_deref())?;
    tx.commit()?;
    Ok(paths)
}

/// The copied database has no connection-local Undo reservations.
pub(crate) fn delete_pending_rows(
    tx: &rusqlite::Transaction<'_>,
    tokens: Option<&str>,
) -> rusqlite::Result<Vec<String>> {
    tx.prepare(
        "DELETE FROM clipboard_items WHERE pending_delete IS NOT NULL
             AND (?1 IS NULL OR pending_delete IN (SELECT value FROM json_each(?1)))
             RETURNING image_path",
    )?
    .query_map([tokens], |r| r.get::<_, Option<String>>(0))?
    .filter_map(Result::transpose)
    .collect()
}

#[tauri::command]
pub async fn db_commit_deletes(app: tauri::AppHandle, tokens: Vec<String>) -> Result<(), AppError> {
    let images_dir = app.state::<crate::DataDir>().0.join("images");
    with_db_mut_async(app.clone(), move |conn| {
        commit_deletes_core(conn, &images_dir, Some(&tokens))
    })
    .await?;
    backup_after_write(&app);
    Ok(())
}

pub(crate) fn toggle_star_core(
    conn: &rusqlite::Connection,
    id: i64,
    starred: bool,
) -> Result<(), AppError> {
    let changed = conn.execute(
        "UPDATE clipboard_items SET pinned = ?1 WHERE id = ?2 AND pending_delete IS NULL",
        rusqlite::params![starred, id],
    )?;
    if changed != 1 {
        return Err(AppError::Validation("Clip no longer available".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn db_toggle_star(app: tauri::AppHandle, id: i64, starred: bool) -> Result<(), AppError> {
    super::with_db_async(app.clone(), move |conn| toggle_star_core(conn, id, starred)).await?;
    backup_after_write(&app);
    Ok(())
}

pub(crate) fn touch_item_core(conn: &rusqlite::Connection, id: i64) -> Result<(), AppError> {
    conn.execute(
        "UPDATE clipboard_items SET last_used = datetime('now') WHERE id = ?1 AND pending_delete IS NULL",
        rusqlite::params![id],
    )?;
    Ok(())
}

#[tauri::command]
pub async fn db_touch_item(app: tauri::AppHandle, id: i64) -> Result<(), AppError> {
    super::with_db_async(app.clone(), move |conn| touch_item_core(conn, id)).await?;
    backup_after_write(&app);
    Ok(())
}

pub(crate) fn update_note_core(
    conn: &rusqlite::Connection,
    id: i64,
    note: &str,
) -> Result<(), AppError> {
    let note_val = if note.is_empty() { None } else { Some(note) };
    let changed = conn.execute(
        "UPDATE clipboard_items SET note = ?1 WHERE id = ?2 AND pending_delete IS NULL",
        rusqlite::params![note_val, id],
    )?;
    if changed != 1 {
        return Err(AppError::Validation("Clip no longer available".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn db_update_note(app: tauri::AppHandle, id: i64, note: String) -> Result<(), AppError> {
    if note.len() > MAX_NOTE_SIZE {
        return Err(AppError::Validation(
            "Note too large (max 100KB)".to_string(),
        ));
    }
    super::with_db_async(app.clone(), move |conn| update_note_core(conn, id, &note)).await?;
    backup_after_write(&app);
    Ok(())
}

fn clear_history_core(
    conn: &mut rusqlite::Connection,
    include_protected: bool,
    through_id: i64,
) -> Result<Vec<String>, AppError> {
    // An explicit prior delete is final even for starred or tagged clips.
    let tx = conn.transaction()?;
    let paths = tx
        .prepare(
            "DELETE FROM clipboard_items WHERE id <= ?2 AND (?1 OR pending_delete IS NOT NULL OR
             (pinned = 0 AND NOT EXISTS (SELECT 1 FROM clip_tags WHERE clip_id = clipboard_items.id)))
             RETURNING image_path",
        )?
        .query_map(rusqlite::params![include_protected, through_id], |row| {
            row.get::<_, Option<String>>(0)
        })?
        .filter_map(Result::transpose)
        .collect::<Result<Vec<_>, _>>()?;
    tx.commit()?;
    Ok(paths)
}

#[tauri::command]
pub async fn db_clear_history(
    app: tauri::AppHandle,
    include_protected: bool,
    through_id: i64,
) -> Result<(), AppError> {
    let images_dir = super::get_images_dir(&app)?;
    with_db_mut_async(app, move |conn| {
        let paths = clear_history_core(conn, include_protected, through_id)?;
        cleanup_image_files(conn, &images_dir, paths);
        Ok(())
    })
    .await
}

pub(crate) fn delete_older_than_core(
    conn: &rusqlite::Connection,
    days: i64,
) -> Result<(i64, Vec<String>), AppError> {
    if days <= 0 {
        return Ok((0, Vec::new()));
    }
    let tx = conn.unchecked_transaction()?;
    // Count candidates to detect possible clock skew
    let candidate_count: i64 = tx.query_row(
        &format!("SELECT COUNT(*) FROM clipboard_items WHERE {UNPROTECTED} AND created_at < datetime('now', '-' || ?1 || ' days')"),
        [days],
        |row| row.get(0),
    )?;

    if candidate_count > MAX_AUTO_DELETE_BATCH {
        warn!(
            count = candidate_count,
            limit = MAX_AUTO_DELETE_BATCH,
            days,
            "auto-delete would remove {} items (limit {}), possible clock skew — capping",
            candidate_count,
            MAX_AUTO_DELETE_BATCH
        );
    }

    let paths = tx
        .prepare(&format!(
            "DELETE FROM clipboard_items WHERE id IN (
               SELECT id FROM clipboard_items WHERE {UNPROTECTED} AND created_at < datetime('now', '-' || ?1 || ' days')
               ORDER BY created_at ASC, id ASC LIMIT ?2
             ) RETURNING image_path"
        ))?
        .query_map(rusqlite::params![days, MAX_AUTO_DELETE_BATCH], |row| {
            row.get::<_, Option<String>>(0)
        })?
        .filter_map(Result::transpose)
        .collect::<Result<Vec<_>, _>>()?;
    let count = tx.changes() as i64;
    tx.commit()?;
    Ok((count, paths))
}

#[tauri::command]
pub async fn db_delete_older_than(app: tauri::AppHandle, days: i64) -> Result<i64, AppError> {
    let images_dir = super::get_images_dir(&app)?;
    super::with_db_async(app, move |conn| {
        let (affected, paths) = delete_older_than_core(conn, days)?;
        cleanup_image_files(conn, &images_dir, paths);
        Ok(affected)
    })
    .await
}

pub(crate) fn prune_old_items_core(
    conn: &rusqlite::Connection,
    max_items: i64,
) -> Result<Vec<String>, AppError> {
    let tx = conn.unchecked_transaction()?;
    let paths = tx
        .prepare(&format!(
            "DELETE FROM clipboard_items WHERE id IN (
               SELECT id FROM clipboard_items WHERE {UNPROTECTED}
               ORDER BY last_used DESC, id DESC LIMIT -1 OFFSET ?1
             ) RETURNING image_path"
        ))?
        .query_map([max_items], |row| row.get::<_, Option<String>>(0))?
        .filter_map(Result::transpose)
        .collect::<Result<Vec<_>, _>>()?;
    tx.commit()?;
    Ok(paths)
}

#[tauri::command]
pub async fn db_prune_old_items(app: tauri::AppHandle, max_items: i64) -> Result<(), AppError> {
    let max_items = validate_prune_max_items(max_items).map_err(AppError::Validation)?;
    let images_dir = super::get_images_dir(&app)?;
    super::with_db_async(app, move |conn| {
        let paths = prune_old_items_core(conn, max_items)?;
        cleanup_image_files(conn, &images_dir, paths);
        Ok(())
    })
    .await?;
    Ok(())
}

// --- Tags ---

/// Longest tag name, in characters.
const MAX_TAG_NAME_CHARS: usize = 32;

#[derive(Debug, Serialize)]
pub struct TagInfo {
    pub name: String,
    pub count: i64,
    /// Index into the 8 tag colours; `None` until the user picks one.
    pub color: Option<u8>,
}

/// Number of tag colours; a colour is an index below this.
const TAG_COLOR_COUNT: u8 = 8;

/// Trim a tag name and reject names that cannot be stored or typed as `#name`.
pub(crate) fn validate_tag_name(name: &str) -> Result<String, AppError> {
    let name = name.trim();
    let chars = name.chars().count();
    if chars == 0 || chars > MAX_TAG_NAME_CHARS {
        return Err(AppError::Validation(format!(
            "Tag name must be 1-{MAX_TAG_NAME_CHARS} characters"
        )));
    }
    // is_control covers C0, DEL and C1; U+2028/U+2029 are line and paragraph separators.
    if name.contains('#')
        || name
            .chars()
            .any(|c| c.is_control() || c == '\u{2028}' || c == '\u{2029}')
    {
        return Err(AppError::Validation(
            "Tag name cannot contain # or line breaks".to_string(),
        ));
    }
    Ok(name.to_string())
}

/// Keys of all tags, for `#name` parsing in search.
fn all_tag_names(
    conn: &rusqlite::Connection,
) -> Result<std::collections::HashSet<String>, AppError> {
    let mut stmt = conn.prepare("SELECT key FROM tags")?;
    let keys = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<_, _>>()?;
    Ok(keys)
}

/// Fill `tags` on each item. One item reads only its own links; more read all links once.
pub(crate) fn attach_tags(
    conn: &rusqlite::Connection,
    items: &mut [ClipboardItem],
) -> Result<(), AppError> {
    if let [item] = items {
        let mut stmt = conn.prepare_cached(
            "SELECT t.name FROM clip_tags ct JOIN tags t ON t.id = ct.tag_id
             WHERE ct.clip_id = ?1 ORDER BY t.key",
        )?;
        item.tags = stmt
            .query_map([item.id], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        return Ok(());
    }
    if items.is_empty() {
        return Ok(());
    }
    let mut stmt = conn.prepare(
        "SELECT ct.clip_id, t.name FROM clip_tags ct JOIN tags t ON t.id = ct.tag_id
         ORDER BY t.key",
    )?;
    let mut by_clip: std::collections::HashMap<i64, Vec<String>> = std::collections::HashMap::new();
    for row in stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })? {
        let (clip_id, name) = row?;
        by_clip.entry(clip_id).or_default().push(name);
    }
    for item in items {
        item.tags = by_clip.remove(&item.id).unwrap_or_default();
    }
    Ok(())
}

/// Id of the tag with this key, if any.
fn tag_id(conn: &rusqlite::Connection, name: &str) -> Result<Option<i64>, AppError> {
    Ok(conn
        .query_row(
            "SELECT id FROM tags WHERE key = ?1",
            [crate::search::tag_key(name)],
            |row| row.get(0),
        )
        .optional()?)
}

/// Find a tag by name (case-insensitive, Unicode) or create it. Returns its id.
/// An existing tag keeps its spelling.
pub(crate) fn ensure_tag(conn: &rusqlite::Connection, name: &str) -> Result<i64, AppError> {
    let name = validate_tag_name(name)?;
    conn.execute(
        "INSERT OR IGNORE INTO tags (name, key) VALUES (?1, ?2)",
        [&name, &crate::search::tag_key(&name)],
    )?;
    tag_id(conn, &name)?.ok_or_else(|| AppError::Validation("Tag not found".to_string()))
}

/// Add and remove tags on a set of clips in one transaction. New names create tags.
pub(crate) fn set_clip_tags_core(
    conn: &mut rusqlite::Connection,
    ids: &[i64],
    add: &[String],
    remove: &[String],
) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    for name in add {
        let tag_id = ensure_tag(&tx, name)?;
        for id in ids {
            // Only link clips that exist, so no link can point at a deleted clip.
            tx.execute(
                "INSERT OR IGNORE INTO clip_tags (clip_id, tag_id)
                 SELECT id, ?2 FROM clipboard_items WHERE id = ?1 AND pending_delete IS NULL",
                rusqlite::params![id, tag_id],
            )?;
        }
    }
    for name in remove {
        let Some(tag_id) = tag_id(&tx, name)? else {
            continue;
        };
        for id in ids {
            tx.execute(
                "DELETE FROM clip_tags WHERE clip_id = ?1 AND tag_id = ?2
                 AND EXISTS (SELECT 1 FROM clipboard_items WHERE id = ?1 AND pending_delete IS NULL)",
                rusqlite::params![id, tag_id],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

pub(crate) fn list_tags_core(conn: &rusqlite::Connection) -> Result<Vec<TagInfo>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT t.name, COUNT(ct.clip_id), t.color FROM tags t
         LEFT JOIN clip_tags ct ON ct.tag_id = t.id
         GROUP BY t.id ORDER BY t.key",
    )?;
    let tags = stmt
        .query_map([], |row| {
            Ok(TagInfo {
                name: row.get(0)?,
                count: row.get(1)?,
                color: row.get(2)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(tags)
}

/// Rename a tag. A change of letter case only is allowed; another tag's name is not.
pub(crate) fn rename_tag_core(
    conn: &rusqlite::Connection,
    old: &str,
    new: &str,
) -> Result<(), AppError> {
    let new = validate_tag_name(new)?;
    let old_id =
        tag_id(conn, old)?.ok_or_else(|| AppError::Validation("Tag not found".to_string()))?;
    if tag_id(conn, &new)?.is_some_and(|id| id != old_id) {
        return Err(AppError::Validation(
            "A tag with this name exists".to_string(),
        ));
    }
    conn.execute(
        "UPDATE tags SET name = ?1, key = ?2 WHERE id = ?3",
        rusqlite::params![new, crate::search::tag_key(&new), old_id],
    )?;
    Ok(())
}

/// Merge `source` into `target`: clips tagged `source` get `target`, then `source` is deleted.
/// One transaction. A clip with both tags keeps one link; `target` keeps its stored name.
pub(crate) fn merge_tags_core(
    conn: &mut rusqlite::Connection,
    source: &str,
    target: &str,
) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    let source_id =
        tag_id(&tx, source)?.ok_or_else(|| AppError::Validation("Tag not found".to_string()))?;
    let target_id =
        tag_id(&tx, target)?.ok_or_else(|| AppError::Validation("Tag not found".to_string()))?;
    if source_id == target_id {
        return Err(AppError::Validation(
            "Cannot merge a tag into itself".to_string(),
        ));
    }
    tx.execute(
        "INSERT OR IGNORE INTO clip_tags (clip_id, tag_id)
         SELECT clip_id, ?2 FROM clip_tags WHERE tag_id = ?1",
        rusqlite::params![source_id, target_id],
    )?;
    // The target keeps its colour; without one it takes the source's.
    tx.execute(
        "UPDATE tags SET color = COALESCE(color, (SELECT color FROM tags WHERE id = ?1))
         WHERE id = ?2",
        rusqlite::params![source_id, target_id],
    )?;
    tx.execute("DELETE FROM tags WHERE id = ?1", [source_id])?;
    tx.commit()?;
    Ok(())
}

/// Set or clear a tag's colour (an index below `TAG_COLOR_COUNT`).
pub(crate) fn set_tag_color_core(
    conn: &rusqlite::Connection,
    name: &str,
    color: Option<u8>,
) -> Result<(), AppError> {
    if color.is_some_and(|c| c >= TAG_COLOR_COUNT) {
        return Err(AppError::Validation("Unknown tag colour".to_string()));
    }
    let id =
        tag_id(conn, name)?.ok_or_else(|| AppError::Validation("Tag not found".to_string()))?;
    conn.execute(
        "UPDATE tags SET color = ?1 WHERE id = ?2",
        rusqlite::params![color, id],
    )?;
    Ok(())
}

/// Number of clips with at least one tag.
pub(crate) fn tagged_clip_count_core(conn: &rusqlite::Connection) -> Result<i64, AppError> {
    Ok(conn.query_row(
        "SELECT COUNT(DISTINCT ct.clip_id) FROM clip_tags ct
         JOIN clipboard_items c ON c.id = ct.clip_id WHERE c.pending_delete IS NULL",
        [],
        |r| r.get(0),
    )?)
}

/// An unconfirmed request can only remove an unused tag. Return the number of
/// links requiring confirmation, including links on clips still held for Undo.
fn delete_tag_core(
    conn: &rusqlite::Connection,
    name: &str,
    confirmed_count: i64,
) -> Result<Option<i64>, AppError> {
    let tx = conn.unchecked_transaction()?;
    let Some(id) = tag_id(&tx, name)? else {
        return Ok(None);
    };
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM clip_tags WHERE tag_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if count > 0 && count != confirmed_count {
        return Ok(Some(count));
    }
    tx.execute("DELETE FROM tags WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(None)
}

#[tauri::command]
pub async fn db_list_tags(app: tauri::AppHandle) -> Result<Vec<TagInfo>, AppError> {
    super::with_db_async(app, list_tags_core).await
}

#[tauri::command]
pub async fn db_set_clip_tags(
    app: tauri::AppHandle,
    ids: Vec<i64>,
    add: Vec<String>,
    remove: Vec<String>,
) -> Result<(), AppError> {
    with_db_mut_async(app.clone(), move |conn| {
        set_clip_tags_core(conn, &ids, &add, &remove)
    })
    .await?;
    backup_after_write(&app);
    Ok(())
}

#[tauri::command]
pub async fn db_rename_tag(
    app: tauri::AppHandle,
    old: String,
    new: String,
) -> Result<(), AppError> {
    super::with_db_async(app.clone(), move |conn| rename_tag_core(conn, &old, &new)).await?;
    backup_after_write(&app);
    Ok(())
}

#[tauri::command]
pub async fn db_merge_tags(
    app: tauri::AppHandle,
    source: String,
    target: String,
) -> Result<(), AppError> {
    with_db_mut_async(app.clone(), move |conn| {
        merge_tags_core(conn, &source, &target)
    })
    .await?;
    backup_after_write(&app);
    Ok(())
}

#[tauri::command]
pub async fn db_set_tag_color(
    app: tauri::AppHandle,
    name: String,
    color: Option<u8>,
) -> Result<(), AppError> {
    super::with_db_async(app.clone(), move |conn| {
        set_tag_color_core(conn, &name, color)
    })
    .await?;
    backup_after_write(&app);
    Ok(())
}

#[tauri::command]
pub async fn db_delete_tag(
    app: tauri::AppHandle,
    name: String,
    confirmed_count: i64,
) -> Result<Option<i64>, AppError> {
    let needed = super::with_db_async(app.clone(), move |conn| {
        delete_tag_core(conn, &name, confirmed_count)
    })
    .await?;
    if needed.is_none() {
        backup_after_write(&app);
    }
    Ok(needed)
}

// --- Orphaned image reconciliation ---

/// Scan images directory and delete files not referenced by any DB row.
/// Called once at startup after migrations, before any writers can run.
pub(crate) fn reconcile_orphaned_images(conn: &rusqlite::Connection, data_dir: &Path) {
    let images_dir = data_dir.join("images");
    if !images_dir.is_dir() {
        return;
    }

    // Don't follow symlinks — could delete files outside data dir (E14/U11)
    if fs::symlink_metadata(&images_dir)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        warn!("images directory is a symlink, skipping reconciliation");
        return;
    }

    // Pending rows still own their images until finalisation, including after a failed cleanup.
    let paths: Vec<String> = match conn
        .prepare("SELECT image_path FROM clipboard_items WHERE image_path IS NOT NULL")
        .and_then(|mut stmt| stmt.query_map([], |row| row.get(0))?.collect())
    {
        Ok(paths) => paths,
        Err(e) => {
            warn!(error = %e, "failed to query image paths for reconciliation");
            return;
        }
    };
    let Ok(root) = images_dir.canonicalize() else {
        return;
    };
    let root = image_path_key(&root);
    let mut db_paths = std::collections::HashSet::new();
    for path in paths {
        let path = Path::new(&path);
        match path.canonicalize() {
            Ok(resolved) => {
                let key = image_path_key(&resolved);
                if Path::new(&key).starts_with(&root) {
                    db_paths.insert(key);
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => {
                // An inaccessible local reference may alias a file in the scan.
                // A broken external reference must not disable the entire scan.
                let key = image_path_key(path);
                if Path::new(&key).starts_with(&root)
                    || Path::new(&key).starts_with(image_path_key(&images_dir))
                {
                    warn!(error = %e, "skipping reconciliation: cannot resolve a local image reference");
                    return;
                }
            }
        }
    }

    // Finish before startup exposes the connection to writers. A detached scan
    // would use stale references and could erase an Undo or a re-added image.
    reconcile_walk(&images_dir, &db_paths);
}

/// Point image rows at this profile's own `images/` folder.
///
/// Paths are stored absolute, so a profile copied to another folder, drive or user
/// account still references the old location. Must run before both startup cleanups:
/// they would clear those rows and delete the copied files as unreferenced.
///
/// An error means the references are not reliable and neither cleanup may run.
pub(crate) fn rebase_image_paths(
    conn: &rusqlite::Connection,
    data_dir: &Path,
) -> Result<(), AppError> {
    let rows: Vec<(i64, String)> = conn
        .prepare("SELECT id, image_path FROM clipboard_items WHERE image_path IS NOT NULL")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    if rows.is_empty() {
        return Ok(());
    }
    let images_dir = data_dir.join("images");
    if fs::symlink_metadata(&images_dir)?.file_type().is_symlink() {
        return Err(AppError::Other("images folder is a link".into()));
    }
    let root = resolved_path_key(&images_dir)
        .ok_or_else(|| AppError::Other("images folder cannot be resolved".into()))?;

    let mut unresolved = false;
    let mut rebased = 0u32;
    for (id, stored) in &rows {
        let stored = Path::new(stored);
        if resolved_path_key(stored).is_some_and(|key| Path::new(&key).starts_with(&root)) {
            continue;
        }
        // A missing file has no resolved path, so compare the stored text here.
        let stored_key = image_path_key(stored);
        let in_local_dir = Path::new(&stored_key).starts_with(&root)
            || Path::new(&stored_key).starts_with(image_path_key(&images_dir));
        let Some(name) = stored.file_name() else {
            unresolved |= !in_local_dir;
            continue;
        };
        // images/YYYY-MM/<file>, or images/<file> in the oldest profiles
        let month = stored.parent().and_then(Path::file_name);
        let local = match month {
            Some(month) if is_month_dir_name(month) => images_dir.join(month).join(name),
            _ => images_dir.join(name),
        };
        let found = match fs::metadata(&local) {
            Ok(meta) => meta.is_file(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
            Err(e) => return Err(e.into()),
        };
        if !found {
            unresolved |= !in_local_dir;
            continue;
        }
        conn.execute(
            "UPDATE clipboard_items SET image_path = ?1 WHERE id = ?2",
            rusqlite::params![local.to_string_lossy(), id],
        )?;
        rebased += 1;
    }
    if unresolved {
        // Keep successful rebases, but retry every outstanding path on next startup.
        return Err(AppError::Other(
            "some images have not reached this data folder".into(),
        ));
    }
    if rebased > 0 {
        info!(rebased, "image paths now point at the current data folder");
    }
    Ok(())
}

/// Bring image rows and files in line at startup, before any writers can run.
/// Returns whether pending deletes were finalised, even if image cleanup was skipped.
pub(crate) fn reconcile_images_at_startup(
    conn: &mut rusqlite::Connection,
    data_dir: &Path,
) -> bool {
    // Finalise crashed sessions even if only the database has been copied.
    // Keep the files until surviving references point at this profile's copies.
    let (paths, finalised) = match commit_delete_rows(conn, None) {
        Ok(paths) => (paths, true),
        Err(e) => {
            warn!(error = %e, "pending deletes will be retried at next startup");
            (Vec::new(), false)
        }
    };
    if let Err(e) = rebase_image_paths(conn, data_dir) {
        warn!(error = %e, "image references are not reliable, skipping image cleanup");
        return finalised;
    }
    cleanup_if_newer_than_recovery(conn, &data_dir.join("images"), paths);
    cleanup_broken_image_records(conn);
    reconcile_orphaned_images(conn, data_dir);
    finalised
}

/// `YYYY-MM`, the subfolder format used by `save_image`.
fn is_month_dir_name(name: &std::ffi::OsStr) -> bool {
    name.to_str().is_some_and(|n| {
        n.len() == 7
            && n.bytes().enumerate().all(|(i, b)| {
                if i == 4 {
                    b == b'-'
                } else {
                    b.is_ascii_digit()
                }
            })
    })
}

/// Only sweep the standard 16-digit names. Longer collision filenames are
/// cleaned up through their database rows, never guessed from a directory scan.
fn is_own_image_name(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()) == Some("png")
        && path
            .file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.len() == 16 && s.bytes().all(|b| b.is_ascii_hexdigit()))
}

pub(super) const KEEP_IMAGES_MARKER: &str = "KEEP_IMAGES.txt";

pub(super) fn write_keep_images_marker(data_dir: &Path) -> std::io::Result<()> {
    use std::io::Write;
    let mut marker = fs::File::create_new(data_dir.join(KEEP_IMAGES_MARKER))?;
    marker.write_all(b"The Beetroot database was replaced. The orphan scan keeps images from before this recovery.")?;
    marker.sync_all()
}

/// Opening a missing or truncated file can make it look like a healthy fresh install.
/// Request recovery even if the marker fails: recovery must quarantine the original
/// (itself a persistent cleanup guard) or abort before migrations.
pub(crate) fn keep_images_if_database_is_missing(data_dir: &Path) -> std::io::Result<bool> {
    if !data_dir.join("images").try_exists()? {
        return Ok(false);
    }
    match fs::metadata(data_dir.join("clipboard.db")) {
        Ok(meta) if meta.len() > 0 => return Ok(false),
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    if let Err(e) = write_keep_images_marker(data_dir) {
        warn!(error = %e, "could not create image marker, requiring quarantine");
    }
    Ok(true)
}

/// Only files that predate the last recovery can belong to the lost history.
/// A rename preserves the old DB's mtime, so use the quarantine timestamp too.
pub(super) fn recovery_cutoff(data_dir: &Path) -> std::io::Result<Option<SystemTime>> {
    let mut cutoff = None;
    for entry in fs::read_dir(data_dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let stamp = name.strip_prefix("clipboard.db.corrupt.");
        if stamp.is_none() && name != KEEP_IMAGES_MARKER {
            continue;
        }
        let modified = entry.metadata()?.modified()?;
        let recovered = stamp
            .and_then(|s| chrono::NaiveDateTime::parse_from_str(s, "%Y%m%d_%H%M%S_%f").ok())
            .and_then(|t| t.and_local_timezone(chrono::Local).latest())
            .map(SystemTime::from);
        cutoff = cutoff.max(Some(modified)).max(recovered);
    }
    Ok(cutoff)
}

// A restored backup can contain a delete that was later undone or a short
// filename now holding another image. Explicit deletes in the running profile
// have known ownership and go directly through cleanup_image_files.
fn cleanup_if_newer_than_recovery(
    conn: &rusqlite::Connection,
    images_dir: &Path,
    mut paths: Vec<String>,
) {
    if paths.is_empty() {
        return;
    }
    let Some(dir) = images_dir.parent() else {
        return;
    };
    let Ok(cutoff) = recovery_cutoff(dir) else {
        return;
    };
    if let Some(time) = cutoff {
        paths.retain(|path| {
            fs::metadata(path)
                .and_then(|m| m.modified())
                .is_ok_and(|t| t > time)
        });
    }
    cleanup_image_files(conn, images_dir, paths);
}

/// Clean up DB records whose image files no longer exist on disk.
/// Sets image_path=NULL, content_type='text', content='[Image removed]'.
pub(crate) fn cleanup_broken_image_records(conn: &rusqlite::Connection) {
    let rows: Vec<(i64, String)> = match conn
        .prepare("SELECT id, image_path FROM clipboard_items WHERE image_path IS NOT NULL")
    {
        Ok(mut stmt) => stmt
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .ok()
            .map(|rows| rows.filter_map(|r| r.ok()).collect())
            .unwrap_or_default(),
        Err(e) => {
            warn!(error = %e, "failed to query image paths for cleanup");
            return;
        }
    };

    let mut cleaned = 0u32;
    for (id, path) in &rows {
        // A locked disk or a denied read is not a missing file, and this change is permanent.
        let missing =
            matches!(fs::metadata(path), Err(e) if e.kind() == std::io::ErrorKind::NotFound);
        if missing {
            if let Err(e) = conn.execute(
                "UPDATE clipboard_items SET image_path = NULL, content_type = 'text',
                 content = '[Image removed]', content_hash = 'removed-image:' || id WHERE id = ?1",
                rusqlite::params![id],
            ) {
                warn!(id, error = %e, "failed to clean broken image record");
            } else {
                cleaned += 1;
            }
        }
    }
    if cleaned > 0 {
        info!(cleaned, "cleaned broken image records");
    }
}

/// Walk images/ directory (root + subdirectories), remove unreferenced .png files
/// and empty subdirs. Handles both legacy root-level images and YYYY-MM organized ones.
fn reconcile_walk(images_dir: &Path, db_paths: &std::collections::HashSet<String>) {
    let Some(data_dir) = images_dir.parent() else {
        return;
    };
    let Ok(cutoff) = recovery_cutoff(data_dir) else {
        warn!("cannot determine recovery time, skipping orphan scan");
        return;
    };
    let mut removed = 0u32;
    if let Ok(entries) = fs::read_dir(images_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                // Skip symlinked subdirectories (E14/U11)
                if fs::symlink_metadata(&path)
                    .map(|m| m.file_type().is_symlink())
                    .unwrap_or(false)
                {
                    continue;
                }
                if !is_month_dir_name(&entry.file_name()) {
                    continue;
                }
                // Walk YYYY-MM subdirectory
                if let Ok(files) = fs::read_dir(&path) {
                    for file in files.flatten() {
                        removed += remove_if_orphaned(&file.path(), db_paths, cutoff);
                    }
                }
                // Remove empty YYYY-MM subdirectory
                let _ = fs::remove_dir(&path); // no-op if non-empty
            } else {
                // Root-level images (legacy, before YYYY-MM organization)
                removed += remove_if_orphaned(&path, db_paths, cutoff);
            }
        }
    }
    if removed > 0 {
        info!(count = removed, "removed orphaned image files");
    }
}

/// Delete an image written by Beetroot if it's not referenced in the DB.
/// Returns 1 if removed, 0 otherwise. Other files in the folder are never touched.
fn remove_if_orphaned(
    file_path: &Path,
    db_paths: &std::collections::HashSet<String>,
    cutoff: Option<SystemTime>,
) -> u32 {
    if !is_own_image_name(file_path) {
        return 0;
    }
    // Skip recently-created files to avoid race with save_image (R3/R15).
    // A file written in the last 60 seconds may not be in the DB snapshot yet.
    let Ok(modified) = fs::metadata(file_path).and_then(|m| m.modified()) else {
        return 0;
    };
    if cutoff.is_some_and(|time| modified <= time)
        || modified.elapsed().unwrap_or_default() < Duration::from_secs(60)
    {
        return 0;
    }
    // Case-insensitive comparison (Windows paths are case-insensitive)
    let Ok(canonical) = file_path.canonicalize() else {
        return 0;
    };
    let path_lower = image_path_key(&canonical);
    if !db_paths.contains(&path_lower) {
        if let Err(e) = fs::remove_file(file_path) {
            warn!(error = %e, path = %path_lower, "failed to remove orphaned image");
        } else {
            return 1;
        }
    }
    0
}

/// Key of a path that exists on disk; `None` when it cannot be resolved.
fn resolved_path_key(path: &Path) -> Option<String> {
    path.canonicalize().ok().map(|p| image_path_key(&p))
}

fn image_path_key(path: &Path) -> String {
    let value = path.to_string_lossy();
    value
        .strip_prefix("\\\\?\\")
        .unwrap_or(&value)
        .to_lowercase()
}

// --- Statistics command ---

fn dir_size(path: &Path) -> u64 {
    let mut total: u64 = 0;
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total += dir_size(&p);
            } else if let Ok(meta) = p.metadata() {
                total += meta.len();
            }
        }
    }
    total
}

#[tauri::command]
pub async fn db_get_stats(app: tauri::AppHandle) -> Result<DbStats, AppError> {
    let data_dir = app.state::<crate::DataDir>();
    let db_path = data_dir.0.join("clipboard.db");
    let images_dir = data_dir.0.join("images");

    // Compute file sizes on the calling thread (fast metadata ops, no lock needed)
    let db_size_bytes = fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    let images_dir_size_bytes = if images_dir.is_dir() {
        dir_size(&images_dir)
    } else {
        0
    };

    super::with_db_async(app, move |conn| {
        get_stats_core(conn, db_size_bytes, images_dir_size_bytes)
    })
    .await
}

fn get_stats_core(
    conn: &rusqlite::Connection,
    db_size_bytes: u64,
    images_dir_size_bytes: u64,
) -> Result<DbStats, AppError> {
    let tagged_items = tagged_clip_count_core(conn)?;
    conn.query_row(
        "SELECT COUNT(*), \
         SUM(CASE WHEN content_type = 'text' THEN 1 ELSE 0 END), \
         SUM(CASE WHEN content_type = 'image' THEN 1 ELSE 0 END), \
         SUM(CASE WHEN pinned = 1 THEN 1 ELSE 0 END), \
         (SELECT COALESCE(MAX(id), 0) FROM clipboard_items), \
         COUNT(*) FILTER (WHERE pinned = 1 OR EXISTS \
             (SELECT 1 FROM clip_tags WHERE clip_id = clipboard_items.id)) \
         FROM clipboard_items WHERE pending_delete IS NULL",
        [],
        |r| {
            Ok(DbStats {
                through_id: r.get(4)?,
                protected_items: r.get(5)?,
                total_items: r.get(0)?,
                text_items: r.get::<_, Option<i64>>(1)?.unwrap_or(0),
                image_items: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                starred_items: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
                tagged_items,
                db_size_bytes,
                images_dir_size_bytes,
            })
        },
    )
    .map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- reconcile_orphaned_images tests ---

    /// Set a file's modification time to 2 minutes ago (older than the 60s skip threshold).
    fn make_old(path: &Path) {
        use std::fs::{FileTimes, OpenOptions};
        use std::time::SystemTime;
        let old_time = SystemTime::now() - Duration::from_secs(120);
        let file = OpenOptions::new().write(true).open(path).unwrap();
        file.set_times(FileTimes::new().set_modified(old_time))
            .unwrap();
    }

    fn setup_reconcile_db(dir: &Path) -> rusqlite::Connection {
        let db_path = dir.join("clipboard.db");
        let mut conn = rusqlite::Connection::open(&db_path).unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        conn
    }

    #[test]
    fn startup_finalises_crashed_deletes_and_orphan_scan_respects_pending_rows() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir_all(&images).unwrap();
        let path = images.join("0123456789abcdef.png");
        fs::write(&path, b"image").unwrap();
        make_old(&path);
        let mut conn = setup_reconcile_db(dir.path());
        let img = upsert_image_item_core(&conn, &images, "png", path.to_str().unwrap(), None, None)
            .unwrap();
        let keep = upsert_item_core(&conn, "keep", "h", None, None, None).unwrap();
        stage_delete_core(&mut conn, &[img.id], "lost").unwrap();
        drop(conn);

        let mut conn = setup_reconcile_db(dir.path());
        conn.execute_batch(
            "CREATE TEMP TRIGGER block_delete BEFORE DELETE ON clipboard_items
             BEGIN SELECT RAISE(ABORT, 'busy'); END;",
        )
        .unwrap();
        reconcile_images_at_startup(&mut conn, dir.path());
        assert!(path.exists());
        conn.execute_batch("DROP TRIGGER block_delete").unwrap();
        reconcile_images_at_startup(&mut conn, dir.path());
        assert!(!path.exists());
        assert_eq!(undo_delete_core(&conn, "lost").unwrap(), 0);
        let visible = query_items(&conn, 0).unwrap();
        assert_eq!(visible.len(), 1);
        assert_eq!(visible[0].id, keep.id);
    }

    #[test]
    fn startup_rebases_live_reference_before_unlinking_a_pending_copy() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir_all(&images).unwrap();
        let path = images.join("0123456789abcdef.png");
        fs::write(&path, b"image").unwrap();
        make_old(&path);
        let mut conn = setup_reconcile_db(dir.path());
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('live', 'a', '/old/images/0123456789abcdef.png', NULL),
                    ('pending', 'b', ?1, 'lost')",
            [path.to_str().unwrap()],
        )
        .unwrap();

        reconcile_images_at_startup(&mut conn, dir.path());

        assert_eq!(undo_delete_core(&conn, "lost").unwrap(), 0);
        let live = query_items(&conn, 0).unwrap();
        assert_eq!(live.len(), 1);
        assert_eq!(live[0].image_path.as_deref(), path.to_str());
        assert_eq!(fs::read(&path).unwrap(), b"image");
    }

    #[test]
    fn reconcile_preserves_referenced_images() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();

        let img_path = month_dir.join("0123456789abcdef.png");
        fs::write(&img_path, b"fake png").unwrap();
        make_old(&img_path);

        let conn = setup_reconcile_db(dir.path());
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, content_type, image_path) VALUES ('img', 'h', 'image', ?1)",
            [img_path.to_string_lossy().to_string()],
        )
        .unwrap();

        reconcile_walk(&dir.path().join("images"), &{
            let mut set = std::collections::HashSet::new();
            set.insert(resolved_path_key(&img_path).unwrap());
            set
        });

        assert!(img_path.exists(), "referenced image should be preserved");
    }

    #[test]
    fn missing_and_invalid_external_paths_do_not_block_orphan_cleanup() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir(&images).unwrap();
        let conn = setup_reconcile_db(dir.path());
        let orphan = images.join("0123456789abcdef.png");
        let live = images.join("fedcba9876543210.png");
        for file in [&orphan, &live] {
            fs::write(file, b"png").unwrap();
            make_old(file);
        }
        for (hash, path) in [
            ("live", live.clone()),
            ("missing", images.join("absent.png")),
            ("external", dir.path().join("invalid\0path")),
        ] {
            upsert_image_item_core(&conn, &images, hash, path.to_str().unwrap(), None, None)
                .unwrap();
        }
        reconcile_orphaned_images(&conn, dir.path());
        assert!(live.exists());
        assert!(!orphan.exists());
    }

    #[test]
    fn reconcile_deletes_unreferenced_images() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();

        let orphan = month_dir.join("0123456789abcdef.png");
        fs::write(&orphan, b"fake png").unwrap();
        make_old(&orphan);

        // Empty DB — no image references
        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&dir.path().join("images"), &db_paths);

        assert!(!orphan.exists(), "unreferenced image should be deleted");
    }

    #[test]
    fn reconcile_keeps_files_beetroot_did_not_write() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        let foreign = [
            images.join("logo.png"),
            images.join("2026-03").join("screenshot.png"),
            images.join("icons").join("0123456789abcdef.png"),
        ];
        for path in &foreign {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"user data").unwrap();
            make_old(path);
        }

        reconcile_orphaned_images(&setup_reconcile_db(dir.path()), dir.path());

        for path in &foreign {
            assert!(path.exists(), "{} must be kept", path.display());
        }
    }

    #[test]
    fn reconcile_keeps_images_of_a_recovered_profile() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();
        let newer_than_backup = month_dir.join("0123456789abcdef.png");
        fs::write(&newer_than_backup, b"png").unwrap();
        make_old(&newer_than_backup);
        // Quarantining a long-idle database preserves its original modification time.
        let quarantine = dir.path().join(format!(
            "clipboard.db.corrupt.{}",
            chrono::Local::now().format("%Y%m%d_%H%M%S_%f")
        ));
        fs::write(&quarantine, b"x").unwrap();
        fs::File::options()
            .write(true)
            .open(quarantine)
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH)
            .unwrap();

        let mut conn = setup_reconcile_db(dir.path());
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('img', 'hash', ?1, 'lost')",
            [newer_than_backup.to_str().unwrap()],
        )
        .unwrap();
        reconcile_images_at_startup(&mut conn, dir.path());

        assert_eq!(undo_delete_core(&conn, "lost").unwrap(), 0);
        assert!(newer_than_backup.exists());
    }

    #[test]
    fn recovery_protects_old_orphans_but_allows_new_orphans_and_recaptures_to_be_cleaned() {
        for guard in [KEEP_IMAGES_MARKER, "clipboard.db.corrupt.1"] {
            let dir = tempfile::tempdir().unwrap();
            let images = dir.path().join("images");
            fs::create_dir(&images).unwrap();
            let set_time = |path: &Path, time| {
                fs::File::options()
                    .write(true)
                    .open(path)
                    .unwrap()
                    .set_modified(time)
                    .unwrap();
            };
            let marker = dir.path().join(guard);
            fs::write(&marker, b"x").unwrap();
            set_time(&marker, SystemTime::now() - Duration::from_secs(3600));
            let old = images.join("0123456789abcdef.png");
            let new = images.join("fedcba9876543210.png");
            let replaced = images.join("other.png");
            let live = images.join("live.png");
            for path in [&old, &new, &replaced, &live] {
                fs::write(path, b"png").unwrap();
                make_old(path);
            }
            set_time(&old, SystemTime::UNIX_EPOCH);
            let mut conn = setup_reconcile_db(dir.path());
            for path in [&replaced, &live] {
                upsert_image_item_core(&conn, &images, "hash", path.to_str().unwrap(), None, None)
                    .unwrap();
            }
            reconcile_images_at_startup(&mut conn, dir.path());
            assert!(old.exists() && live.exists());
            assert!(!new.exists() && !replaced.exists());
        }
    }

    #[test]
    fn copied_profile_keeps_its_images_on_first_start() {
        // `old_exists`: the original folder may still be there, or be on another PC.
        for old_exists in [true, false] {
            let old = tempfile::tempdir().unwrap();
            let new = tempfile::tempdir().unwrap();
            let mut conn = setup_reconcile_db(new.path());
            let relatives = ["2026-03/0123456789abcdef.png", "fedcba9876543210.png"];
            for relative in relatives {
                let old_path = old.path().join("images").join(relative);
                let new_path = new.path().join("images").join(relative);
                for path in [&old_path, &new_path] {
                    fs::create_dir_all(path.parent().unwrap()).unwrap();
                    fs::write(path, b"png").unwrap();
                    make_old(path);
                }
                upsert_image_item_core(
                    &conn,
                    &new.path().join("images"),
                    relative,
                    old_path.to_str().unwrap(),
                    None,
                    None,
                )
                .unwrap();
            }
            if !old_exists {
                fs::remove_dir_all(old.path().join("images")).unwrap();
            }

            reconcile_images_at_startup(&mut conn, new.path());

            for relative in relatives {
                let expected = new.path().join("images").join(relative);
                assert!(expected.exists(), "{relative} deleted, old={old_exists}");
                let stored: String = conn
                    .query_row(
                        "SELECT image_path FROM clipboard_items WHERE content_hash = ?1",
                        [relative],
                        |r| r.get(0),
                    )
                    .unwrap();
                // Compared as paths: on Windows the fixture mixes separators.
                assert_eq!(Path::new(&stored), expected, "old={old_exists}");
            }
        }
    }

    #[test]
    fn partial_copy_retries_each_external_reference_before_cleanup() {
        let dir = tempfile::tempdir().unwrap();
        let old = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir(&images).unwrap();
        let first = images.join("0123456789abcdef.png");
        let second = images.join("fedcba9876543210.png");
        let orphan = images.join("1234567890abcdef.png");
        for file in [&first, &orphan] {
            fs::write(file, b"png").unwrap();
            make_old(file);
        }
        let mut conn = setup_reconcile_db(dir.path());
        let original = old.path().join("images/fedcba9876543210.png");
        let other = old.path().join("images/0123456789abcdef.png");
        for (hash, path) in [("late", &original), ("ready", &other)] {
            upsert_image_item_core(&conn, &images, hash, path.to_str().unwrap(), None, None)
                .unwrap();
        }
        for _ in 0..2 {
            reconcile_images_at_startup(&mut conn, dir.path());
            assert_eq!(
                image_path_by_hash(&conn, "ready").unwrap().as_deref(),
                first.to_str()
            );
            assert_eq!(
                image_path_by_hash(&conn, "late").unwrap().as_deref(),
                original.to_str()
            );
            assert!(orphan.exists());
        }
        fs::write(&second, b"png").unwrap();
        make_old(&second);
        reconcile_images_at_startup(&mut conn, dir.path());
        assert_eq!(
            image_path_by_hash(&conn, "late").unwrap().as_deref(),
            second.to_str()
        );
        assert!(first.exists() && second.exists());
        assert!(!orphan.exists());
    }

    #[test]
    fn unreliable_references_stop_both_cleanups() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = setup_reconcile_db(dir.path());
        upsert_image_item_core(
            &conn,
            &dir.path().join("images"),
            "h",
            "/old/images/0123456789abcdef.png",
            None,
            None,
        )
        .unwrap();

        // Only the database was copied so far. The app creates an empty folder meanwhile.
        let pending = upsert_item_core(&conn, "delete", "pending", None, None, None).unwrap();
        stage_delete_core(&mut conn, &[pending.id], "lost").unwrap();
        reconcile_images_at_startup(&mut conn, dir.path());
        assert_eq!(undo_delete_core(&conn, "lost").unwrap(), 0);
        fs::create_dir_all(dir.path().join("images")).unwrap();
        reconcile_images_at_startup(&mut conn, dir.path());

        let path: Option<String> = conn
            .query_row("SELECT image_path FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert!(path.is_some(), "the row must survive until images arrive");
    }

    #[test]
    fn images_survive_a_vanished_database() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();
        let image = month_dir.join("0123456789abcdef.png");
        fs::write(&image, b"png").unwrap();
        make_old(&image);

        assert!(keep_images_if_database_is_missing(dir.path()).unwrap());
        let mut conn = setup_reconcile_db(dir.path());
        for _start in 0..2 {
            assert!(!keep_images_if_database_is_missing(dir.path()).unwrap());
            reconcile_images_at_startup(&mut conn, dir.path());
        }
        assert!(image.exists());
    }

    #[test]
    fn broken_record_cleanup_still_clears_missing_images() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("images")).unwrap();
        let mut conn = setup_reconcile_db(dir.path());
        // A missing local file can have a canonical prefix and different casing on Windows.
        let gone = dir
            .path()
            .canonicalize()
            .unwrap()
            .join("IMAGES")
            .join("0123456789abcdef.png");
        upsert_image_item_core(
            &conn,
            &dir.path().join("images"),
            "gone",
            gone.to_str().unwrap(),
            None,
            None,
        )
        .unwrap();

        reconcile_images_at_startup(&mut conn, dir.path());

        let content: String = conn
            .query_row("SELECT content FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(content, "[Image removed]");
    }

    #[test]
    fn reconcile_skips_non_png_files() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();

        let txt_file = month_dir.join("notes.txt");
        fs::write(&txt_file, b"not an image").unwrap();

        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&dir.path().join("images"), &db_paths);

        assert!(txt_file.exists(), "non-PNG file should be preserved");
    }

    #[test]
    fn reconcile_handles_empty_images_dir() {
        let dir = tempfile::tempdir().unwrap();
        let images_dir = dir.path().join("images");
        fs::create_dir_all(&images_dir).unwrap();

        let db_paths = std::collections::HashSet::new();
        // Should not panic
        reconcile_walk(&images_dir, &db_paths);
    }

    #[test]
    fn reconcile_removes_empty_subdirs() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2025-01");
        fs::create_dir_all(&month_dir).unwrap();

        let orphan = month_dir.join("0123456789abcdef.png");
        fs::write(&orphan, b"data").unwrap();
        make_old(&orphan);

        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&dir.path().join("images"), &db_paths);

        assert!(!orphan.exists(), "orphan should be deleted");
        assert!(
            !month_dir.exists(),
            "empty subdir should be removed after cleanup"
        );
    }

    #[test]
    fn reconcile_deletes_root_level_orphans() {
        let dir = tempfile::tempdir().unwrap();
        let images_dir = dir.path().join("images");
        fs::create_dir_all(&images_dir).unwrap();

        // Legacy root-level image (before YYYY-MM organization)
        let orphan = images_dir.join("0123456789abcdef.png");
        fs::write(&orphan, b"old data").unwrap();
        make_old(&orphan);

        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&images_dir, &db_paths);

        assert!(
            !orphan.exists(),
            "root-level orphaned image should be deleted"
        );
    }

    #[test]
    fn reconcile_case_insensitive_match() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();

        let img_path = month_dir.join("0123456789ABCDEF.png");
        fs::write(&img_path, b"fake png").unwrap();
        make_old(&img_path);

        // DB stores lowercase path, file on disk has uppercase
        let mut db_paths = std::collections::HashSet::new();
        db_paths.insert(resolved_path_key(&img_path).unwrap());

        reconcile_walk(&dir.path().join("images"), &db_paths);

        assert!(
            img_path.exists(),
            "case-different but matching image should be preserved"
        );
    }

    #[test]
    fn reconcile_skips_recent_files() {
        let dir = tempfile::tempdir().unwrap();
        let month_dir = dir.path().join("images").join("2026-03");
        fs::create_dir_all(&month_dir).unwrap();

        // Create a file just now — should be skipped (< 60s old)
        let recent = month_dir.join("0123456789abcdef.png");
        fs::write(&recent, b"just saved").unwrap();

        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&dir.path().join("images"), &db_paths);

        assert!(
            recent.exists(),
            "recently-created file should be preserved (< 60s)"
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn reconcile_skips_symlinked_subdir() {
        use std::os::windows::fs as winfs;

        let dir = tempfile::tempdir().unwrap();
        let images_dir = dir.path().join("images");
        fs::create_dir_all(&images_dir).unwrap();

        // Create a real directory with a file outside images/
        let external_dir = dir.path().join("external");
        fs::create_dir_all(&external_dir).unwrap();
        let external_file = external_dir.join("0123456789abcdef.png");
        fs::write(&external_file, b"user data").unwrap();
        make_old(&external_file);

        // Create a symlink inside images/ pointing to external dir
        let link = images_dir.join("2026-01");
        if winfs::symlink_dir(&external_dir, &link).is_err() {
            // Symlink creation requires elevated privileges on some Windows configs
            return;
        }

        let db_paths = std::collections::HashSet::new();
        reconcile_walk(&images_dir, &db_paths);

        assert!(
            external_file.exists(),
            "file in symlinked directory should NOT be deleted"
        );
    }
}

#[cfg(test)]
mod prune_validation_tests {
    use super::{validate_prune_max_items, MAX_PRUNE_LIMIT};

    #[test]
    fn validate_prune_accepts_in_range_values() {
        assert!(validate_prune_max_items(1).is_ok());
        assert!(validate_prune_max_items(100).is_ok());
        assert!(validate_prune_max_items(MAX_PRUNE_LIMIT).is_ok());
    }

    #[test]
    fn validate_prune_rejects_zero_or_negative() {
        assert!(validate_prune_max_items(0).is_err());
        assert!(validate_prune_max_items(-1).is_err());
        assert!(validate_prune_max_items(i64::MIN).is_err());
    }

    #[test]
    fn validate_prune_rejects_above_max() {
        assert!(validate_prune_max_items(MAX_PRUNE_LIMIT + 1).is_err());
        assert!(validate_prune_max_items(i64::MAX).is_err());
    }
}

#[cfg(test)]
mod db_core_tests {
    use super::*;

    /// Real production schema — built by the real migration runner.
    fn test_conn() -> rusqlite::Connection {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        // These tests supply their own tags, including names used by the demos.
        conn.execute("DELETE FROM tags", []).unwrap();
        conn
    }

    fn insert(conn: &rusqlite::Connection, content: &str, hash: &str) -> i64 {
        upsert_item_core(conn, content, hash, None, None, None)
            .unwrap()
            .id
    }

    #[test]
    fn search_previews_are_bounded_without_affecting_full_loads() {
        let conn = test_conn();
        let content = format!("{}needle", "界".repeat(4096));
        conn.execute(
            "INSERT INTO clipboard_items(content, content_hash, html_content, note)
                      VALUES (?1, 'big', ?1, ?1)",
            [&content],
        )
        .unwrap();
        let rows = query_columns(&conn, 1, SEARCH_COLUMNS).unwrap();
        assert_eq!(rows[0].content.chars().count(), 801);
        assert!(rows[0].html_content.is_none());
        let (results, _) =
            crate::search::run_search(rows, "", "fuzzy", |_| -> Result<_, AppError> {
                panic!("empty search should never load full content")
            })
            .unwrap();
        assert_eq!(results[0].item.content, "界".repeat(500));
        assert_eq!(
            results[0].item.note.as_deref(),
            Some(results[0].item.content.as_str())
        );
        let full = query_items(&conn, 1).unwrap().remove(0);
        assert_eq!(full.content, content);
        assert_eq!(full.html_content.as_deref(), Some(content.as_str()));
    }

    #[test]
    fn search_matches_beyond_the_preview_and_clamps_only_large_fields() {
        let conn = test_conn();
        let content = format!("{}needle", "x".repeat(1024));
        let note = format!("{}needle", "y".repeat(230));
        conn.execute(
            "INSERT INTO clipboard_items(content, content_hash, html_content, note)
                      VALUES (?1, 'big', ?1, ?2)",
            [&content, &note],
        )
        .unwrap();
        for mode in ["fuzzy", "regex"] {
            let rows = query_columns(&conn, 0, SEARCH_COLUMNS).unwrap();
            let (hits, error) = crate::search::run_search(rows, "needle", mode, |item| {
                let row = search_text(&conn, item)?;
                assert!(row.as_ref().unwrap().html_content.is_none());
                Ok::<_, AppError>(row)
            })
            .unwrap();
            assert!(!error);
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].item.content.len(), 500);
            let hit = &hits[0].matches[0];
            assert_eq!(hit.indices, vec![[494, 499]]);
            assert!(hit.excerpt.as_ref().unwrap().text.ends_with("needle"));
            assert_eq!(hits[0].matches[1].indices, vec![[230, 235]]);
        }
    }

    #[test]
    fn search_does_not_reload_staged_deletions() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO clipboard_items(content, content_hash) VALUES (?1, 'big')",
            ["x".repeat(600)],
        )
        .unwrap();
        let rows = query_columns(&conn, 0, SEARCH_COLUMNS).unwrap();
        conn.execute("UPDATE clipboard_items SET pending_delete = 'token'", [])
            .unwrap();
        assert!(search_text(&conn, &rows[0]).unwrap().is_none());
        assert!(query_columns(&conn, 0, SEARCH_COLUMNS).unwrap().is_empty());
    }

    #[test]
    fn stale_tag_confirmation_cannot_stage_any_part_of_a_batch() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        tag(&mut conn, &[a, b], "work");
        assert!(stage_delete_checked(&mut conn, &[b], "single", &Default::default()).is_err());
        assert!(stage_delete_checked(&mut conn, &[a, b], "batch", &[a].into()).is_err());
        assert_eq!(query_items(&conn, 0).unwrap().len(), 2);
        stage_delete_checked(&mut conn, &[a, b], "confirmed", &[a, b].into()).unwrap();
        assert!(query_items(&conn, 0).unwrap().is_empty());
    }

    #[test]
    fn pending_batch_is_hidden_and_undo_preserves_order_and_metadata() {
        let mut conn = test_conn();
        let a = insert(&conn, "one", "a");
        let b = insert(&conn, "two", "b");
        let c = insert(&conn, "three", "c");
        toggle_star_core(&conn, a, true).unwrap();
        update_note_core(&conn, a, "note").unwrap();
        tag(&mut conn, &[a], "Work");
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2000-01-0' || id, created_at = '2000-01-01'",
            [],
        )
        .unwrap();
        let before = serde_json::to_value(query_items(&conn, 0).unwrap()).unwrap();

        assert!(stage_delete_core(&mut conn, &[a, 999], "invalid").is_err());
        assert_eq!(query_items(&conn, 0).unwrap().len(), 3);
        stage_delete_core(&mut conn, &[a, c], "batch").unwrap();
        for limit in [0, 1] {
            let visible = query_items(&conn, limit).unwrap();
            assert_eq!(ids_of(&visible), vec![b]);
            assert!(crate::search::tag_counts(&visible).is_empty());
        }
        assert_eq!(list_tags_core(&conn).unwrap()[0].count, 1);
        assert_eq!(tagged_clip_count_core(&conn).unwrap(), 0);
        prune_old_items_core(&conn, 1).unwrap();
        assert_eq!(undo_delete_core(&conn, "batch").unwrap(), 2);
        assert_eq!(
            serde_json::to_value(query_items(&conn, 0).unwrap()).unwrap(),
            before
        );
        assert_eq!(tagged_clip_count_core(&conn).unwrap(), 1);
        assert_eq!(list_tags_core(&conn).unwrap()[0].count, 1);
    }

    #[test]
    fn undo_survives_intervening_captures_and_prunes_until_session_end() {
        let mut conn = test_conn();
        let dir = tempfile::tempdir().unwrap();
        let a = insert(&conn, "oldest", "a");
        let b = insert(&conn, "newer", "b");
        conn.execute_batch("UPDATE clipboard_items SET last_used = '2000-01-0' || id")
            .unwrap();
        stage_delete_core(&mut conn, &[a], "undo").unwrap();
        let c = insert(&conn, "new", "c");
        assert_eq!(undo_delete_core(&conn, "undo").unwrap(), 1);
        let visible = |conn: &rusqlite::Connection| {
            query_items(conn, 2)
                .unwrap()
                .into_iter()
                .map(|i| i.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(visible(&conn), [c, b, a]);
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2001-01-01' WHERE id = ?1",
            [c],
        )
        .unwrap();
        let d = insert(&conn, "newest", "d");
        commit_deletes_core(&mut conn, dir.path(), Some(&["unrelated".into()])).unwrap();
        prune_old_items_core(&conn, 2).unwrap();
        assert_eq!(visible(&conn), [d, c, a]);
        commit_deletes_core(&mut conn, dir.path(), Some(&["undo".into()])).unwrap();
        assert_eq!(visible(&conn), [d, c]);
        prune_old_items_core(&conn, 2).unwrap();
        assert!(get_item_core(&conn, a).is_err());
    }

    #[test]
    fn star_requires_one_visible_row() {
        let mut conn = test_conn();
        let id = insert(&conn, "clip", "hash");
        assert!(toggle_star_core(&conn, id + 1, true).is_err());
        stage_delete_core(&mut conn, &[id], "delete").unwrap();
        assert!(toggle_star_core(&conn, id, true).is_err());
        undo_delete_core(&conn, "delete").unwrap();
        assert!(!get_item_core(&conn, id).unwrap().starred);
    }

    #[test]
    fn pending_clip_ignores_touch_and_tag_edits_and_rejects_note_updates() {
        let mut conn = test_conn();
        let pending = insert(&conn, "one", "a");
        let live = insert(&conn, "two", "b");
        tag(&mut conn, &[pending, live], "original");
        conn.execute_batch("UPDATE clipboard_items SET last_used = '2000-01-01'")
            .unwrap();
        stage_delete_core(&mut conn, &[pending], "undo").unwrap();
        for id in [pending, live + 1] {
            assert!(matches!(update_note_core(&conn, id, "edit"),
                Err(AppError::Validation(message)) if message == "Clip no longer available"));
        }
        touch_item_core(&conn, pending).unwrap();
        set_clip_tags_core(
            &mut conn,
            &[pending, live],
            &["new".into()],
            &["original".into()],
        )
        .unwrap();
        undo_delete_core(&conn, "undo").unwrap();
        let restored = get_item_core(&conn, pending).unwrap();
        assert_eq!(restored.note, None);
        assert_eq!(restored.last_used, "2000-01-01");
        assert_eq!(restored.tags, ["original"]);
        assert_eq!(get_item_core(&conn, live).unwrap().tags, ["new"]);
    }

    #[test]
    fn failed_finalisation_rolls_back_and_retry_rechecks_the_token() {
        let mut conn = test_conn();
        let dir = tempfile::tempdir().unwrap();
        let a = insert(&conn, "one", "a");
        let b = insert(&conn, "two", "b");
        stage_delete_core(&mut conn, &[a, b], "expired").unwrap();
        conn.execute_batch(
            "CREATE TRIGGER busy BEFORE DELETE ON clipboard_items
             BEGIN SELECT RAISE(ABORT, 'busy'); END;",
        )
        .unwrap();
        let tokens = ["expired".to_string()];
        assert!(commit_deletes_core(&mut conn, dir.path(), Some(&tokens)).is_err());
        assert!(query_items(&conn, 0).unwrap().is_empty());
        conn.execute_batch("DROP TRIGGER busy").unwrap();
        let new = insert(&conn, "one", "a");
        stage_delete_core(&mut conn, &[new], "later").unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&tokens)).unwrap();
        assert_eq!(undo_delete_core(&conn, "expired").unwrap(), 0);
        assert_eq!(undo_delete_core(&conn, "later").unwrap(), 1);
        assert_eq!(ids_of(&query_items(&conn, 0).unwrap()), [new]);
    }

    #[test]
    fn finalisation_only_unlinks_expired_images_and_keeps_recaptured_clips() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        let image = |name: &str| {
            let path = dir.path().join(name);
            fs::write(&path, name).unwrap();
            let item =
                upsert_image_item_core(&conn, dir.path(), name, path.to_str().unwrap(), None, None)
                    .unwrap();
            (item.id, path)
        };
        let (a, old) = image("old.png");
        let (b, recent) = image("recent.png");
        let c = insert(&conn, "copy", "c");
        tag(&mut conn, &[a], "Work");
        stage_delete_core(&mut conn, &[a, c], "first").unwrap();
        stage_delete_core(&mut conn, &[b], "second").unwrap();
        assert!(old.exists() && recent.exists());
        let fresh = insert(&conn, "copy", "c");
        assert_ne!(fresh, c);
        commit_deletes_core(&mut conn, dir.path(), Some(&["first".into()])).unwrap();
        assert!(!old.exists());
        assert_eq!(undo_delete_core(&conn, "first").unwrap(), 0);
        assert_eq!(
            conn.query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
        assert_eq!(ids_of(&query_items(&conn, 0).unwrap()), vec![fresh]);
        assert_eq!(undo_delete_core(&conn, "second").unwrap(), 1);
        assert_eq!(fs::read(recent).unwrap(), b"recent.png");
        assert_eq!(ids_of(&query_items(&conn, 0).unwrap()), vec![b, fresh]);
    }

    #[test]
    fn recapture_replaces_pending_metadata_and_rolls_back_on_failure() {
        let mut conn = test_conn();
        let old = upsert_item_core(
            &conn,
            "text",
            "hash",
            Some("<b>text</b>"),
            Some("old.exe"),
            Some("title"),
        )
        .unwrap();
        toggle_star_core(&conn, old.id, true).unwrap();
        update_note_core(&conn, old.id, "private").unwrap();
        tag(&mut conn, &[old.id], "Work");
        conn.execute_batch(
            "UPDATE clipboard_items SET created_at = '2000-01-01';
            CREATE TRIGGER fail_capture BEFORE INSERT ON clipboard_items
            BEGIN SELECT RAISE(ABORT, 'failed'); END;",
        )
        .unwrap();
        stage_delete_core(&mut conn, &[old.id], "first").unwrap();
        assert!(upsert_item_core(&conn, "text", "hash", None, None, None).is_err());
        assert_eq!(undo_delete_core(&conn, "first").unwrap(), 1);
        assert_eq!(get_item_core(&conn, old.id).unwrap().tags, ["Work"]);
        conn.execute_batch("DROP TRIGGER fail_capture").unwrap();
        stage_delete_core(&mut conn, &[old.id], "second").unwrap();
        let new = upsert_item_core(&conn, "text", "hash", None, None, None).unwrap();
        assert_ne!(new.id, old.id);
        assert!(!new.starred && new.tags.is_empty() && new.note.is_none());
        assert!(
            new.html_content.is_none() && new.source_app.is_none() && new.source_title.is_none()
        );
        assert_eq!(delete_older_than_core(&conn, 1).unwrap().0, 0);
        assert_eq!(undo_delete_core(&conn, "second").unwrap(), 0);
    }

    #[test]
    fn recaptured_image_uses_new_path_and_preserves_reused_png() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        let old = dir.path().join("old.png");
        let new = dir.path().join("new.png");
        fs::write(&old, b"png").unwrap();
        fs::write(&new, b"png").unwrap();
        let original = upsert_image_item_core(
            &conn,
            dir.path(),
            "hash",
            old.to_str().unwrap(),
            Some("old.exe"),
            None,
        )
        .unwrap();
        tag(&mut conn, &[original.id], "Work");
        toggle_star_core(&conn, original.id, true).unwrap();
        update_note_core(&conn, original.id, "private").unwrap();
        let mut id = original.id;
        for token in ["new month", "same month"] {
            stage_delete_core(&mut conn, &[id], token).unwrap();
            let item = upsert_image_item_core(
                &conn,
                dir.path(),
                "hash",
                new.to_str().unwrap(),
                None,
                None,
            )
            .unwrap();
            assert_ne!(item.id, id);
            assert!(
                item.tags.is_empty()
                    && !item.starred
                    && item.note.is_none()
                    && item.source_app.is_none()
            );
            assert_eq!(item.image_path.as_deref(), new.to_str());
            assert_eq!(undo_delete_core(&conn, token).unwrap(), 0);
            assert!(new.exists() && !old.exists());
            id = item.id;
        }
    }

    #[test]
    fn finalising_shared_png_respects_live_and_pending_references() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        let path = dir.path().join("shared.png");
        fs::write(&path, b"png").unwrap();
        let ids = ["a", "b", "c"].map(|hash| {
            upsert_image_item_core(&conn, dir.path(), hash, path.to_str().unwrap(), None, None)
                .unwrap()
                .id
        });
        stage_delete_core(&mut conn, &ids[..1], "a").unwrap();
        commit_deletes_core(&mut conn, dir.path(), None).unwrap();
        assert!(path.exists());
        stage_delete_core(&mut conn, &ids[1..2], "b").unwrap();
        stage_delete_core(&mut conn, &ids[2..], "c").unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&["b".into()])).unwrap();
        assert!(path.exists());
        commit_deletes_core(&mut conn, dir.path(), None).unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn clear_stops_at_the_confirmed_boundary_in_both_modes() {
        for include in [false, true] {
            let mut conn = test_conn();
            let old = insert(&conn, "old", "old");
            let protected = insert(&conn, "star", "star");
            tag(&mut conn, &[protected], "work");
            toggle_star_core(&conn, protected, true).unwrap();
            let pending = insert(&conn, "pending", "pending");
            stage_delete_core(&mut conn, &[pending], "token").unwrap();
            let stats = get_stats_core(&conn, 0, 0).unwrap();
            assert_eq!((stats.total_items, stats.protected_items), (2, 1));
            let new = insert(&conn, "new", "new");
            clear_history_core(&mut conn, include, stats.through_id).unwrap();
            assert_eq!(undo_delete_core(&conn, "token").unwrap(), 0);
            assert!(get_item_core(&conn, old).is_err());
            assert_eq!(get_item_core(&conn, protected).is_ok(), !include);
            assert!(get_item_core(&conn, new).is_ok());
        }
    }

    #[test]
    fn pending_is_hidden_from_item_and_stats_and_final_in_both_clear_modes() {
        for include in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let mut conn = test_conn();
            let keep = insert(&conn, "star", "star");
            toggle_star_core(&conn, keep, true).unwrap();
            let path = dir.path().join("pending.png");
            fs::write(&path, b"png").unwrap();
            let img = upsert_image_item_core(
                &conn,
                dir.path(),
                "hash",
                path.to_str().unwrap(),
                None,
                None,
            )
            .unwrap();
            tag(&mut conn, &[img.id], "Work");
            toggle_star_core(&conn, img.id, true).unwrap();
            stage_delete_core(&mut conn, &[img.id], "pending").unwrap();
            assert!(get_item_core(&conn, img.id).is_err());
            let stats = get_stats_core(&conn, 0, 0).unwrap();
            assert_eq!(
                (
                    stats.total_items,
                    stats.text_items,
                    stats.image_items,
                    stats.starred_items,
                    stats.tagged_items
                ),
                (1, 1, 0, 1, 0)
            );
            let paths = clear_history_core(&mut conn, include, i64::MAX).unwrap();
            cleanup_image_files(&conn, dir.path(), paths);
            assert!(!path.exists());
            assert_eq!(undo_delete_core(&conn, "pending").unwrap(), 0);
            assert_eq!(get_item_core(&conn, keep).is_ok(), !include);
        }
    }

    #[test]
    fn finalising_and_pruning_remove_owned_files_even_after_recovery() {
        for marker in [
            None,
            Some(KEEP_IMAGES_MARKER),
            Some("clipboard.db.corrupt.1"),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let images = dir.path().join("images");
            fs::create_dir(&images).unwrap();
            if let Some(name) = marker {
                fs::write(dir.path().join(name), b"").unwrap();
            }
            let mut conn = test_conn();
            let files = ["hide", "exit", "age", "limit"];
            for name in files {
                let path = images.join(format!("{name}.png"));
                fs::write(&path, b"png").unwrap();
                conn.execute(
                    "INSERT INTO clipboard_items (content, content_hash, image_path)
                     VALUES ('image', ?1, ?2)",
                    [name, path.to_str().unwrap()],
                )
                .unwrap();
            }
            conn.execute_batch(
                "UPDATE clipboard_items SET pending_delete = content_hash WHERE id <= 2;
                 UPDATE clipboard_items SET created_at = '2000-01-01' WHERE id = 3;
                 INSERT INTO clipboard_items (content, content_hash) VALUES ('newer', 'newer');",
            )
            .unwrap();
            commit_deletes_core(&mut conn, &images, Some(&["hide".into()])).unwrap();
            commit_deletes_core(&mut conn, &images, None).unwrap();
            let (_, paths) = delete_older_than_core(&conn, 1).unwrap();
            cleanup_image_files(&conn, &images, paths);
            let paths = prune_old_items_core(&conn, 1).unwrap();
            cleanup_image_files(&conn, &images, paths);

            let remaining: i64 = conn
                .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
                .unwrap();
            assert_eq!(remaining, 1);
            for name in files {
                assert!(
                    !images.join(format!("{name}.png")).exists(),
                    "{name} {marker:?}"
                );
            }
        }
    }

    #[test]
    fn delayed_cleanup_preserves_readded_reference() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir_all(&images).unwrap();
        let path = images.join("shared.png");
        fs::write(&path, b"synthetic png").unwrap();
        let conn = test_conn();
        let original = upsert_image_item_core(
            &conn,
            &images,
            "original-image-hash",
            path.to_str().unwrap(),
            None,
            None,
        )
        .unwrap();
        let pending_path: String = conn
            .query_row(
                "DELETE FROM clipboard_items WHERE id = ?1 RETURNING image_path",
                [original.id],
                |r| r.get(0),
            )
            .unwrap();
        let pool = std::sync::Arc::new(parking_lot::Mutex::new(conn));
        let cleanup_pool = pool.clone();
        let (resume, delayed) = std::sync::mpsc::channel();
        let cleanup = std::thread::spawn(move || {
            delayed.recv().unwrap();
            let conn = cleanup_pool.lock();
            cleanup_image_files(&conn, &images, vec![pending_path]);
        });
        upsert_image_item_core(
            &pool.lock(),
            &dir.path().join("images"),
            "original-image-hash",
            path.to_str().unwrap(),
            None,
            None,
        )
        .unwrap();
        resume.send(()).unwrap();
        cleanup.join().unwrap();
        assert!(path.exists(), "delayed cleanup erased a re-added reference");
    }

    #[test]
    fn undo_preserves_full_text_and_html_on_recopy() {
        let mut conn = test_conn();
        let content = "  full text\n".repeat(100);
        let row = upsert_item_core(
            &conn,
            &content,
            "full-hash",
            Some("<pre>full rich text</pre>"),
            Some("Editor"),
            Some("Document"),
        )
        .unwrap();
        stage_delete_core(&mut conn, &[row.id], "full").unwrap();
        assert_eq!(undo_delete_core(&conn, "full").unwrap(), 1);
        let recopied = upsert_item_core(&conn, &content, "full-hash", None, None, None).unwrap();
        assert_eq!(recopied.id, row.id);
        assert_eq!(recopied.content, content);
        assert_eq!(recopied.html_content, row.html_content);
        assert_eq!(recopied.source_app, row.source_app);
        assert_eq!(recopied.source_title, row.source_title);
    }

    const PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hVQAAAAASUVORK5CYII=";

    #[test]
    fn recapture_reuses_old_month_then_repairs_missing_and_corrupt_files() {
        let dir = tempfile::tempdir().unwrap();
        let conn = test_conn();
        let hash = "0123456789abcdef";
        let save =
            || save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        let original = save();
        let current = original.image_path.unwrap();
        let old = dir.path().join("2000-01");
        fs::create_dir(&old).unwrap();
        let previous = old.join("image.png");
        fs::rename(&current, &previous).unwrap();
        let previous = previous.to_str().unwrap();
        conn.execute(
            "UPDATE clipboard_items SET image_path = ?1, note = 'keep'",
            [previous],
        )
        .unwrap();
        assert_eq!(save().image_path.as_deref(), Some(previous));
        assert!(!Path::new(&current).exists());
        fs::remove_file(previous).unwrap();
        let repaired = save();
        assert_eq!(repaired.id, original.id);
        assert_eq!(repaired.note.as_deref(), Some("keep"));
        assert_eq!(repaired.image_path.as_ref(), Some(&current));
        let bytes = fs::read(&current).unwrap();
        fs::write(&current, b"broken").unwrap();
        // A conflicting file is never overwritten during capture, even for short hashes.
        let repaired = save();
        assert_eq!(repaired.id, original.id);
        assert_eq!(fs::read(repaired.image_path.unwrap()).unwrap(), bytes);
    }

    #[test]
    fn failed_image_recapture_keeps_the_pending_row_and_cleans_only_the_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        let hash = "0123456789abcdef0123456789abcdef";
        let original =
            save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        let path = original.image_path.unwrap();
        stage_delete_core(&mut conn, &[original.id], "pending").unwrap();
        conn.execute_batch(
            "CREATE TRIGGER busy BEFORE INSERT ON clipboard_items
             BEGIN SELECT RAISE(ABORT, 'busy'); END;",
        )
        .unwrap();
        // The first retry reuses the file. A second retry has to replace bad bytes.
        assert!(save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).is_err());
        assert!(Path::new(&path).exists());
        fs::write(&path, b"broken").unwrap();
        assert!(save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"broken");
        let month = Path::new(&path).parent().unwrap();
        assert!(!month.join(format!("{hash}.png")).exists());
        assert_eq!(undo_delete_core(&conn, "pending").unwrap(), 1);
        assert_eq!(
            get_item_core(&conn, original.id).unwrap().image_path,
            Some(path)
        );
    }

    #[test]
    fn failed_capture_never_removes_or_overwrites_recovery_images() {
        use base64::Engine;
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        write_keep_images_marker(dir.path()).unwrap();
        let conn = test_conn();
        let hash = "0123456789abcdef0123456789abcdef";
        let month = images.join(chrono::Local::now().format("%Y-%m").to_string());
        fs::create_dir_all(&month).unwrap();
        let short = month.join("0123456789abcdef.png");
        let full = month.join(format!("{hash}.png"));
        let png = base64::engine::general_purpose::STANDARD
            .decode(PNG_BASE64)
            .unwrap();
        let save = |key| save_image_item_core(&conn, &images, PNG_BASE64, key, None, None);
        conn.execute_batch(
            "CREATE TRIGGER busy BEFORE INSERT ON clipboard_items
             BEGIN SELECT RAISE(ABORT, 'busy'); END;",
        )
        .unwrap();
        fs::write(&short, &png).unwrap();
        assert!(save(hash).is_err());
        assert_eq!(fs::read(&short).unwrap(), png);
        fs::write(&short, b"other").unwrap();
        fs::File::options()
            .write(true)
            .open(&short)
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH)
            .unwrap();
        assert!(save(&hash[..16]).is_err());
        assert_eq!(fs::read(&short).unwrap(), b"other");
        fs::write(&full, &png).unwrap();
        assert!(save(hash).is_err());
        assert_eq!(fs::read(&full).unwrap(), png);
        conn.execute_batch("DROP TRIGGER busy").unwrap();
        fs::write(&full, b"unrelated").unwrap();
        assert!(save(hash).is_err());
        upsert_image_item_core(
            &conn,
            &images,
            &hash[..16],
            short.to_str().unwrap(),
            None,
            None,
        )
        .unwrap();
        let repaired = save(&hash[..16]).unwrap();
        assert_eq!(fs::read(repaired.image_path.unwrap()).unwrap(), png);
        assert_eq!(fs::read(&short).unwrap(), b"other");
        assert_eq!(fs::read(&full).unwrap(), b"unrelated");
    }

    #[test]
    fn repairing_an_image_never_overwrites_a_shared_short_filename() {
        let dir = tempfile::tempdir().unwrap();
        let conn = test_conn();
        let save =
            |hash| save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        let first = save("0123456789abcdef01").image_path.unwrap();
        fs::write(&first, b"other image").unwrap();
        let second = save("0123456789abcdef02").image_path.unwrap();
        assert_ne!(first, second);
        assert_eq!(fs::read(first).unwrap(), b"other image");
        assert!(Path::new(&second).exists());
    }

    #[test]
    fn recapture_restores_legacy_placeholder_without_changing_literal_text() {
        let conn = test_conn();
        let dir = tempfile::tempdir().unwrap();
        let hash = "0123456789abcdef0123456789abcdef";
        let placeholder = insert(&conn, "[Image removed]", hash);
        let literal = insert(&conn, "[Image removed]", "text-hash");
        toggle_star_core(&conn, placeholder, true).unwrap();
        let item = save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        assert_eq!(item.id, placeholder);
        assert!(item.starred);
        assert_eq!(item.content_type, "image");
        assert_eq!(item.content, &hash[..16]);
        assert!(Path::new(item.image_path.as_deref().unwrap()).exists());
        let text = get_item_core(&conn, literal).unwrap();
        assert_eq!(text.content_type, "text");
        assert_eq!(text.content, "[Image removed]");
        assert!(text.image_path.is_none());
    }

    #[test]
    fn startup_only_marks_confirmed_missing_files_as_removed() {
        let conn = test_conn();
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("absent.png");
        let add = |hash, path| {
            upsert_image_item_core(&conn, dir.path(), hash, path, None, None)
                .unwrap()
                .id
        };
        let absent = add("a", missing.to_str().unwrap());
        let unreadable = add("b", "invalid\0path");
        cleanup_broken_image_records(&conn);
        assert_eq!(
            get_item_core(&conn, absent).unwrap().content,
            "[Image removed]"
        );
        assert_eq!(
            get_item_core(&conn, unreadable).unwrap().content_type,
            "image"
        );
        let recaptured = add("a", missing.to_str().unwrap());
        assert_ne!(recaptured, absent);
        assert_eq!(
            get_item_core(&conn, recaptured).unwrap().content_type,
            "image"
        );
    }

    #[test]
    fn cleanup_completes_before_recapture() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        let hash = "0123456789abcdef0123456789abcdef";
        let original =
            save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        stage_delete_core(&mut conn, &[original.id], "gone").unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&["gone".into()])).unwrap();
        assert!(!Path::new(original.image_path.as_ref().unwrap()).exists());
        let new = save_image_item_core(&conn, dir.path(), PNG_BASE64, hash, None, None).unwrap();
        assert!(Path::new(new.image_path.as_ref().unwrap()).exists());
        assert_eq!(query_items(&conn, 0).unwrap().len(), 1);
    }

    #[test]
    fn reconcile_preserves_canonical_path_aliases() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir_all(&images).unwrap();
        let path = images.join("0123456789abcdef.png");
        fs::write(&path, b"synthetic png").unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(
                fs::FileTimes::new().set_modified(
                    std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000),
                ),
            )
            .unwrap();
        let conn = test_conn();
        upsert_image_item_core(
            &conn,
            &images,
            "image-hash",
            path.canonicalize().unwrap().to_str().unwrap(),
            None,
            None,
        )
        .unwrap();
        reconcile_orphaned_images(&conn, dir.path());
        assert!(
            path.exists(),
            "extended/canonical path is still a live reference"
        );
    }

    #[test]
    fn reconcile_aborts_on_reference_decode_error() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        fs::create_dir_all(&images).unwrap();
        let path = images.join("0123456789abcdef.png");
        fs::write(&path, b"synthetic png").unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(
                fs::FileTimes::new().set_modified(
                    std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000),
                ),
            )
            .unwrap();
        let conn = test_conn();
        conn.execute("INSERT INTO clipboard_items (content, content_hash, image_path) VALUES ('image', 'hash', ?1)", [path.to_string_lossy().as_bytes()]).unwrap();
        reconcile_orphaned_images(&conn, dir.path());
        assert!(
            path.exists(),
            "an incomplete reference query must not authorize deletion"
        );
    }

    #[test]
    fn undo_keeps_image_and_metadata_after_finalisation() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = test_conn();
        save_image_item_core(
            &conn,
            dir.path(),
            PNG_BASE64,
            "0123456789abcdef0123456789abcdef",
            Some("Editor"),
            Some("Image"),
        )
        .unwrap();
        conn.execute("UPDATE clipboard_items SET note='image note', pinned=1, created_at='2025-01-02', last_used='2025-02-03'", []).unwrap();
        let original = query_items(&conn, 0).unwrap().remove(0);
        stage_delete_core(&mut conn, &[original.id], "image").unwrap();
        assert_eq!(undo_delete_core(&conn, "image").unwrap(), 1);
        commit_deletes_core(&mut conn, dir.path(), Some(&["image".into()])).unwrap();
        let restored = get_item_core(&conn, original.id).unwrap();
        assert_eq!(restored.note.as_deref(), Some("image note"));
        assert_eq!(restored.created_at, "2025-01-02");
        assert_eq!(restored.last_used, "2025-02-03");
        assert!(restored.starred);
        let bytes = fs::read(restored.image_path.as_ref().unwrap()).unwrap();
        use base64::Engine;
        assert_eq!(
            base64::engine::general_purpose::STANDARD.encode(bytes),
            PNG_BASE64
        );
        // A subsequent Undo must not overwrite the current row or write any new file.
        update_note_core(&conn, restored.id, "new image note").unwrap();
        assert_eq!(undo_delete_core(&conn, "image").unwrap(), 0);
        let again = get_item_core(&conn, original.id).unwrap();
        assert_eq!(again.note.as_deref(), Some("new image note"));
    }

    #[test]
    fn upsert_same_hash_dedupes_and_bumps_last_used() {
        let conn = test_conn();
        let id1 = insert(&conn, "hello", "h1");
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2000-01-01 00:00:00'",
            [],
        )
        .unwrap();
        let id2 = insert(&conn, "hello", "h1");
        assert_eq!(id1, id2);
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        let last: String = conn
            .query_row("SELECT last_used FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_ne!(last, "2000-01-01 00:00:00", "upsert must bump last_used");
    }

    #[test]
    fn toggle_star_core_sets_pinned() {
        let conn = test_conn();
        let id = insert(&conn, "a", "h1");
        toggle_star_core(&conn, id, true).unwrap();
        let pinned: i64 = conn
            .query_row(
                "SELECT pinned FROM clipboard_items WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(pinned, 1);
        toggle_star_core(&conn, id, false).unwrap();
        let pinned: i64 = conn
            .query_row(
                "SELECT pinned FROM clipboard_items WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(pinned, 0);
    }

    #[test]
    fn touch_item_core_bumps_last_used() {
        let conn = test_conn();
        let id = insert(&conn, "a", "h1");
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2000-01-01 00:00:00'",
            [],
        )
        .unwrap();
        touch_item_core(&conn, id).unwrap();
        let last: String = conn
            .query_row(
                "SELECT last_used FROM clipboard_items WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .unwrap();
        assert_ne!(last, "2000-01-01 00:00:00", "touch must bump last_used");
    }

    #[test]
    fn update_note_core_sets_and_clears() {
        let conn = test_conn();
        let id = insert(&conn, "a", "h1");
        update_note_core(&conn, id, "note text").unwrap();
        let note: Option<String> = conn
            .query_row("SELECT note FROM clipboard_items WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(note.as_deref(), Some("note text"));
        update_note_core(&conn, id, "").unwrap();
        let note: Option<String> = conn
            .query_row("SELECT note FROM clipboard_items WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(note, None, "empty note stored as NULL");
    }

    #[test]
    fn clear_history_core_keeps_starred_returns_image_paths() {
        let mut conn = test_conn();
        let keep = insert(&conn, "starred", "h1");
        toggle_star_core(&conn, keep, true).unwrap();
        insert(&conn, "gone", "h2");
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, content_type, image_path) VALUES ('img','h3','image','C:/img/x.png')",
            [],
        ).unwrap();
        let paths = clear_history_core(&mut conn, false, i64::MAX).unwrap();
        assert_eq!(
            paths,
            vec!["C:/img/x.png".to_string()],
            "unpinned image paths returned for cleanup"
        );
        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(total, 1, "only the starred row survives");
    }

    #[test]
    fn tied_prunes_return_only_deleted_image_paths() {
        let conn = test_conn();
        for i in 0..=MAX_AUTO_DELETE_BATCH + 1 {
            conn.execute(
                "INSERT INTO clipboard_items (content, content_hash, image_path, created_at, last_used)
                 VALUES ('img', ?1, ?1, '2000-01-01', '2000-01-01')",
                [format!("{i}.png")],
            ).unwrap();
        }
        let (count, paths) = delete_older_than_core(&conn, 30).unwrap();
        assert_eq!(count, MAX_AUTO_DELETE_BATCH);
        assert_eq!(paths.len(), count as usize);
        for i in 0..count {
            assert!(paths.contains(&format!("{i}.png")));
        }
        let newest = format!("{}.png", count + 1);
        assert_eq!(query_items(&conn, 1).unwrap()[0].content_hash, newest);
        assert_eq!(
            prune_old_items_core(&conn, 1).unwrap(),
            [format!("{count}.png")]
        );
        assert_eq!(query_items(&conn, 0).unwrap()[0].content_hash, newest);
    }

    #[test]
    fn both_prunes_roll_back_on_invalid_returned_path() {
        let conn = test_conn();
        conn.execute_batch(
            "INSERT INTO clipboard_items (content, content_hash, image_path, created_at, last_used)
             VALUES ('img', 'a', 'valid.png', '2000-01-01', '2000-01-01'),
                    ('img', 'b', x'FF', '2000-01-01', '2000-01-01'),
                    ('keep', 'c', NULL, '2000-01-01', '2000-01-01');",
        )
        .unwrap();
        assert!(delete_older_than_core(&conn, 30).is_err());
        assert!(prune_old_items_core(&conn, 1).is_err());
        assert_eq!(
            conn.query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
    }

    #[test]
    fn prune_core_keeps_pinned_and_newest() {
        let conn = test_conn();
        let pinned = insert(&conn, "pinned", "hp");
        toggle_star_core(&conn, pinned, true).unwrap();
        let mut ids = Vec::new();
        for i in 0..10 {
            let id = insert(&conn, &format!("item{i}"), &format!("h{i}"));
            // Distinct last_used per row ('2001-01-01'..'2001-01-10') — avoids
            // same-second ties so "newest" is well-defined.
            conn.execute(
                "UPDATE clipboard_items SET last_used = ?1 WHERE id = ?2",
                rusqlite::params![format!("2001-01-{:02} 00:00:00", i + 1), id],
            )
            .unwrap();
            ids.push(id);
        }
        // Oldest row carries an image path (must be returned for cleanup);
        // the newest (a survivor) carries one too (must NOT be returned).
        conn.execute(
            "UPDATE clipboard_items SET content_type='image', image_path='C:/img/pruned.png' WHERE id=?1",
            [ids[0]],
        )
        .unwrap();
        conn.execute(
            "UPDATE clipboard_items SET content_type='image', image_path='C:/img/survivor.png' WHERE id=?1",
            [ids[9]],
        )
        .unwrap();
        let paths = prune_old_items_core(&conn, 3).unwrap();
        assert!(
            paths.contains(&"C:/img/pruned.png".to_string()),
            "pruned row's image path returned for cleanup"
        );
        assert!(
            !paths.contains(&"C:/img/survivor.png".to_string()),
            "surviving row's image path must not be returned"
        );
        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(total, 4, "3 newest unpinned + 1 pinned survive");
        let p: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM clipboard_items WHERE pinned=1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(p, 1);
        // Survivors are exactly the 3 unpinned rows with the newest last_used.
        let mut survivors: Vec<i64> = conn
            .prepare("SELECT id FROM clipboard_items WHERE pinned=0")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        survivors.sort_unstable();
        let mut expected = vec![ids[7], ids[8], ids[9]];
        expected.sort_unstable();
        assert_eq!(
            survivors, expected,
            "survivors are the 3 newest unpinned rows"
        );
    }

    #[test]
    fn delete_older_than_core_zero_days_is_noop_and_respects_cap() {
        let conn = test_conn();
        insert(&conn, "a", "h1");
        let (n, _) = delete_older_than_core(&conn, 0).unwrap();
        assert_eq!(n, 0);
        // One old image row, strictly oldest so it's deterministically inside the
        // capped oldest-first collection window — pins the path-return contract.
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, content_type, image_path, created_at) VALUES ('img','oimg','image','C:/img/old.png','1999-01-01 00:00:00')",
            [],
        ).unwrap();
        // cap: insert 60 old unpinned rows, expect at most MAX_AUTO_DELETE_BATCH deleted
        for i in 0..60 {
            conn.execute(
                "INSERT INTO clipboard_items (content, content_hash, created_at) VALUES (?1, ?2, '2000-01-01 00:00:00')",
                rusqlite::params![format!("old{i}"), format!("oh{i}")],
            ).unwrap();
        }
        let (n, paths) = delete_older_than_core(&conn, 30).unwrap();
        assert_eq!(n, MAX_AUTO_DELETE_BATCH, "deletion is capped");
        assert!(
            paths.contains(&"C:/img/old.png".to_string()),
            "deleted old image row's path returned for cleanup"
        );
    }

    #[test]
    fn staged_batch_over_500_clips_keeps_unrelated_rows() {
        let mut conn = test_conn();
        // Survivor whose id is NOT in the delete set — must remain untouched.
        let survivor = insert(&conn, "survivor", "sv");
        let mut ids = Vec::new();
        for i in 0..510 {
            ids.push(insert(&conn, &format!("c{i}"), &format!("bh{i}")));
        }
        let dir = tempfile::tempdir().unwrap();
        stage_delete_core(&mut conn, &ids, "batch").unwrap();
        assert_eq!(undo_delete_core(&conn, "batch").unwrap(), ids.len());
        stage_delete_core(&mut conn, &ids, "again").unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&["batch".into()])).unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&["again".into()])).unwrap();
        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(total, 1, "all 510 deleted, survivor kept");
        let remaining: i64 = conn
            .query_row("SELECT id FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, survivor, "row outside the id set must survive");
    }

    #[test]
    fn query_items_includes_all_pinned_beyond_limit() {
        let conn = test_conn();
        let p = insert(&conn, "pinned-old", "qp");
        toggle_star_core(&conn, p, true).unwrap();
        conn.execute(
            "UPDATE clipboard_items SET last_used='2000-01-01 00:00:00' WHERE id=?1",
            [p],
        )
        .unwrap();
        for i in 0..5 {
            insert(&conn, &format!("new{i}"), &format!("qh{i}"));
        }
        let items = query_items(&conn, 2).unwrap();
        assert_eq!(items.len(), 3, "2 newest unpinned + the pinned one");
        assert!(items.iter().any(|i| i.id == p));
    }

    #[test]
    fn upsert_image_same_hash_dedupes() {
        let conn = test_conn();
        let item1 = upsert_image_item_core(
            &conn,
            Path::new("C:/img"),
            "abcdef1234567890",
            "C:/img/a.png",
            None,
            None,
        )
        .unwrap();
        let item2 = upsert_image_item_core(
            &conn,
            Path::new("C:/img"),
            "abcdef1234567890",
            "C:/img/a.png",
            None,
            None,
        )
        .unwrap();
        assert_eq!(item1.id, item2.id, "same hash must return same id");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1, "duplicate hash must not insert a second row");
    }

    #[test]
    fn upsert_coalesce_preserves_source_on_none() {
        let conn = test_conn();
        // First upsert — set source_app
        upsert_item_core(&conn, "hello", "hash1", None, Some("app1"), None).unwrap();
        // Second upsert same hash — source_app=None must not overwrite existing value
        let item = upsert_item_core(&conn, "hello", "hash1", None, None, None).unwrap();
        assert_eq!(
            item.source_app.as_deref(),
            Some("app1"),
            "COALESCE must preserve existing source_app when new value is None"
        );
    }

    fn tag(conn: &mut rusqlite::Connection, ids: &[i64], name: &str) {
        set_clip_tags_core(conn, ids, &[name.to_string()], &[]).unwrap();
    }

    fn ids_of(items: &[ClipboardItem]) -> Vec<i64> {
        let mut ids: Vec<i64> = items.iter().map(|i| i.id).collect();
        ids.sort();
        ids
    }

    #[test]
    fn tags_are_case_insensitive_and_validated() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        tag(&mut conn, &[a], "Work");
        tag(&mut conn, &[a], "  work ");
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0].name, "Work");
        assert_eq!(tags[0].count, 1);
        for bad in ["", "   ", "has#hash", "line\nbreak", &"x".repeat(33)] {
            assert!(validate_tag_name(bad).is_err(), "{bad:?} must be rejected");
        }
        assert!(validate_tag_name(&"я".repeat(32)).is_ok());
    }

    #[test]
    fn batch_add_and_remove_tags() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        set_clip_tags_core(&mut conn, &[a, b, 9999], &["x".into(), "y".into()], &[]).unwrap();
        set_clip_tags_core(&mut conn, &[b], &[], &["X".into()]).unwrap();
        let mut items = query_items(&conn, 0).unwrap();
        items.sort_by_key(|i| i.id);
        assert_eq!(items[0].tags, vec!["x", "y"]);
        assert_eq!(items[1].tags, vec!["y"]);
        let links: i64 = conn
            .query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 3, "no link for a clip that does not exist");
    }

    #[test]
    fn deleting_clips_removes_their_tag_links() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        tag(&mut conn, &[a, b], "t");
        let dir = tempfile::tempdir().unwrap();
        stage_delete_core(&mut conn, &[a, b], "both").unwrap();
        commit_deletes_core(&mut conn, dir.path(), Some(&["both".into()])).unwrap();
        let links: i64 = conn
            .query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0);
        assert_eq!(list_tags_core(&conn).unwrap()[0].count, 0);
    }

    #[test]
    fn tagged_clips_survive_every_cleanup() {
        let mut conn = test_conn();
        let tagged = insert(&conn, "tagged", "h1");
        let plain = insert(&conn, "plain", "h2");
        let starred = insert(&conn, "starred", "h3");
        toggle_star_core(&conn, starred, true).unwrap();
        tag(&mut conn, &[tagged], "keep");
        conn.execute(
            "UPDATE clipboard_items SET created_at = '2000-01-01', last_used = '2000-01-01'",
            [],
        )
        .unwrap();
        let (deleted, _) = delete_older_than_core(&conn, 30).unwrap();
        assert_eq!(deleted, 1);
        assert_eq!(
            ids_of(&query_items(&conn, 0).unwrap()),
            vec![tagged, starred]
        );

        let newer = insert(&conn, "newer", "h4");
        let newest = insert(&conn, "newest", "h5");
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2030-01-01' WHERE id = ?1",
            [newest],
        )
        .unwrap();
        prune_old_items_core(&conn, 1).unwrap();
        let left = ids_of(&query_items(&conn, 0).unwrap());
        assert_eq!(left, vec![tagged, starred, newest]);
        assert!(!left.contains(&newer) && !left.contains(&plain));

        clear_history_core(&mut conn, false, i64::MAX).unwrap();
        assert_eq!(
            ids_of(&query_items(&conn, 0).unwrap()),
            vec![tagged, starred],
            "clear history keeps tagged clips"
        );
    }

    #[test]
    fn history_limit_keeps_tagged_clips() {
        let mut conn = test_conn();
        let old = insert(&conn, "old", "h1");
        tag(&mut conn, &[old], "keep");
        conn.execute(
            "UPDATE clipboard_items SET last_used = '2000-01-01' WHERE id = ?1",
            [old],
        )
        .unwrap();
        insert(&conn, "new1", "h2");
        insert(&conn, "new2", "h3");
        let items = query_items(&conn, 1).unwrap();
        assert_eq!(items.len(), 2, "newest clip + the tagged one");
        assert!(items.iter().any(|i| i.id == old && i.tags == vec!["keep"]));
    }

    #[test]
    fn deleting_a_tag_checks_pending_and_new_links_before_unlinking() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "a");
        let b = insert(&conn, "b", "b");
        tag(&mut conn, &[a], "Work");
        stage_delete_core(&mut conn, &[a], "pending").unwrap();
        assert_eq!(list_tags_core(&conn).unwrap()[0].count, 1);
        assert_eq!(delete_tag_core(&conn, "Work", 0).unwrap(), Some(1));
        tag(&mut conn, &[b], "Work");
        assert_eq!(delete_tag_core(&conn, "Work", 1).unwrap(), Some(2));
        undo_delete_core(&conn, "pending").unwrap();
        assert_eq!(get_item_core(&conn, a).unwrap().tags, ["Work"]);
        assert_eq!(delete_tag_core(&conn, "Work", 2).unwrap(), None);
        assert!(get_item_core(&conn, a).unwrap().tags.is_empty());
    }

    #[test]
    fn rename_and_delete_tags() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        tag(&mut conn, &[a], "one");
        tag(&mut conn, &[a], "two");
        assert!(rename_tag_core(&conn, "one", "TWO").is_err(), "name taken");
        rename_tag_core(&conn, "one", "One").unwrap();
        rename_tag_core(&conn, "two", "three").unwrap();
        assert_eq!(delete_tag_core(&conn, "THREE", 1).unwrap(), None);
        let items = query_items(&conn, 0).unwrap();
        assert_eq!(items.len(), 1, "deleting a tag keeps the clip");
        assert_eq!(items[0].tags, vec!["One"]);
    }

    #[test]
    fn merge_tags_moves_clips_and_deletes_the_source() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        let c = insert(&conn, "c", "hc");
        tag(&mut conn, &[a, b], "dev");
        tag(&mut conn, &[b, c], "Code");
        tag(&mut conn, &[a], "other");
        merge_tags_core(&mut conn, "DEV", "code").unwrap();
        let tags = list_tags_core(&conn).unwrap();
        let names: Vec<_> = tags.iter().map(|t| (t.name.as_str(), t.count)).collect();
        // The target keeps its stored name; b had both tags and keeps one link.
        assert_eq!(names, vec![("Code", 3), ("other", 1)]);
        let items = query_items(&conn, 0).unwrap();
        let a_tags = &items.iter().find(|i| i.id == a).unwrap().tags;
        assert_eq!(a_tags, &vec!["Code", "other"]);
        assert!(
            merge_tags_core(&mut conn, "code", "CODE").is_err(),
            "same tag"
        );
        assert!(
            merge_tags_core(&mut conn, "gone", "code").is_err(),
            "missing source"
        );
    }

    fn color_of(conn: &rusqlite::Connection, name: &str) -> Option<u8> {
        list_tags_core(conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == name)
            .unwrap()
            .color
    }

    #[test]
    fn tag_colors_are_validated_and_survive_rename() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        tag(&mut conn, &[a], "work");
        assert_eq!(
            color_of(&conn, "work"),
            None,
            "no colour until one is picked"
        );
        set_tag_color_core(&conn, "WORK", Some(7)).unwrap();
        assert!(set_tag_color_core(&conn, "work", Some(8)).is_err());
        assert!(set_tag_color_core(&conn, "gone", Some(1)).is_err());
        rename_tag_core(&conn, "work", "office").unwrap();
        assert_eq!(color_of(&conn, "office"), Some(7));
        set_tag_color_core(&conn, "office", None).unwrap();
        assert_eq!(color_of(&conn, "office"), None);
    }

    #[test]
    fn merge_keeps_the_target_colour_or_takes_the_source_colour() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        for name in ["red", "blue", "plain", "green"] {
            tag(&mut conn, &[a], name);
        }
        set_tag_color_core(&conn, "red", Some(0)).unwrap();
        set_tag_color_core(&conn, "blue", Some(5)).unwrap();
        set_tag_color_core(&conn, "green", Some(3)).unwrap();
        merge_tags_core(&mut conn, "red", "blue").unwrap();
        assert_eq!(
            color_of(&conn, "blue"),
            Some(5),
            "the target keeps its colour"
        );
        merge_tags_core(&mut conn, "green", "plain").unwrap();
        assert_eq!(
            color_of(&conn, "plain"),
            Some(3),
            "a target without one takes it"
        );
    }

    #[test]
    fn create_tag_without_clips_and_count_tagged_clips() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        insert(&conn, "c", "hc");
        // A tag created from Settings has no clips yet and is still listed.
        set_clip_tags_core(&mut conn, &[], &["new".to_string()], &[]).unwrap();
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!((tags[0].name.as_str(), tags[0].count), ("new", 0));
        assert_eq!(tagged_clip_count_core(&conn).unwrap(), 0);
        tag(&mut conn, &[a, b], "one");
        tag(&mut conn, &[a], "two");
        assert_eq!(
            tagged_clip_count_core(&conn).unwrap(),
            2,
            "a clip counts once"
        );
    }

    #[test]
    fn unicode_case_pairs_are_one_tag() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        let b = insert(&conn, "b", "hb");
        tag(&mut conn, &[a], "Код");
        tag(&mut conn, &[b], "код");
        // "été" with precomposed é, then with e + combining acute, upper case.
        tag(&mut conn, &[a], "\u{e9}t\u{e9}");
        tag(&mut conn, &[b], "E\u{301}TE\u{301}");
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 2, "{tags:?}");
        assert!(tags.iter().all(|t| t.count == 2));
        assert_eq!(tags[0].name, "\u{e9}t\u{e9}", "first spelling is kept");
        assert_eq!(tags[1].name, "Код");

        let items = query_items(&conn, 0).unwrap();
        let wanted = vec![crate::search::tag_key("КОД")];
        assert!(items
            .iter()
            .all(|i| crate::search::has_all_tags(i, &wanted)));

        set_clip_tags_core(&mut conn, &[b], &[], &["КОД".into()]).unwrap();
        assert_eq!(
            list_tags_core(&conn).unwrap()[1].count,
            1,
            "removed by another case"
        );
        let c = insert(&conn, "c", "hc");
        tag(&mut conn, &[c], "другой");
        assert!(
            rename_tag_core(&conn, "другой", "КОД").is_err(),
            "name taken"
        );
        rename_tag_core(&conn, "код", "КОД").unwrap();
        assert!(list_tags_core(&conn)
            .unwrap()
            .iter()
            .any(|t| t.name == "КОД"));
        assert_eq!(delete_tag_core(&conn, "ÉTÉ", 2).unwrap(), None);
        assert_eq!(list_tags_core(&conn).unwrap().len(), 2);
    }

    #[test]
    fn tag_names_reject_all_control_characters_and_line_separators() {
        for bad in [
            "a\u{7f}",
            "a\u{85}b",
            "a\u{9f}",
            "a\u{2028}b",
            "a\u{2029}b",
            "x\ty",
        ] {
            assert!(validate_tag_name(bad).is_err(), "{bad:?} must be rejected");
        }
        assert!(
            validate_tag_name("a\u{a0}b").is_ok(),
            "no-break space is a normal character"
        );
    }

    #[test]
    fn deleting_the_last_tag_unprotects_the_clip() {
        let mut conn = test_conn();
        let a = insert(&conn, "a", "ha");
        tag(&mut conn, &[a], "only");
        assert_eq!(delete_tag_core(&conn, "only", 1).unwrap(), None);
        let links: i64 = conn
            .query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0, "the tag-delete trigger removes the link");
        clear_history_core(&mut conn, false, i64::MAX).unwrap();
        assert!(query_items(&conn, 0).unwrap().is_empty());
    }

    #[test]
    fn recopy_keeps_id_and_tags() {
        let mut conn = test_conn();
        let text = upsert_item_core(&conn, "hello", "ht", None, None, None).unwrap();
        let image = upsert_image_item_core(
            &conn,
            Path::new("C:/img"),
            "himage",
            "C:/img/x.png",
            None,
            None,
        )
        .unwrap();
        tag(&mut conn, &[text.id, image.id], "keep");
        let text2 = upsert_item_core(&conn, "hello", "ht", None, Some("app.exe"), None).unwrap();
        let image2 = upsert_image_item_core(
            &conn,
            Path::new("C:/img"),
            "himage",
            "C:/img/x.png",
            None,
            None,
        )
        .unwrap();
        assert_eq!((text2.id, image2.id), (text.id, image.id));
        assert_eq!(text2.tags, vec!["keep"]);
        assert_eq!(image2.tags, vec!["keep"]);
        let links: i64 = conn
            .query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 2);
    }
}
