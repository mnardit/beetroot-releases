//! Move/Switch data directory with copy + rollback; drive and cloud-sync checks.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;
use tracing::{info, warn};

use crate::backup;
use crate::error::AppError;
use crate::validation;
use crate::DataDir;
use crate::DbPool;

/// Reject paths that would cause recursive self-copy: new path inside current,
/// or current inside new (the inverse — would also confuse copy semantics).
/// Both paths must be canonicalized by the caller.
pub fn check_data_path_relationship(current: &Path, new: &Path) -> Result<(), String> {
    if new.starts_with(current) || current.starts_with(new) {
        return Err(
            "New path must not be inside the current data directory or contain it".to_string(),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn pick_folder(window: tauri::Window) -> Result<Option<String>, AppError> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .pick_folder(move |path| {
            let _ = tx.send(path.map(|p| p.to_string()));
        });
    let result = rx
        .recv()
        .map_err(|e| AppError::Other(format!("dialog channel error: {e}")))?;
    Ok(result)
}

#[tauri::command]
pub async fn get_data_path(app: tauri::AppHandle) -> Result<String, AppError> {
    let data_dir = app.state::<DataDir>();
    Ok(data_dir.0.to_string_lossy().to_string())
}

fn write_data_path(default_dir: &Path, new_dir: &Path) -> std::io::Result<()> {
    use std::io::Write;

    fs::create_dir_all(default_dir)?;
    let tmp = default_dir.join(format!("data_path.{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&tmp)?;
    let result = file
        .write_all(new_dir.to_string_lossy().as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    result
        .and_then(|_| fs::rename(&tmp, default_dir.join("data_path.txt")))
        .inspect_err(|_| {
            let _ = fs::remove_file(tmp);
        })
}

fn copy_dir_contents(src: &Path, dst: &Path) -> Result<(), AppError> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            copy_dir_contents(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path)?;
        }
    }
    Ok(())
}

/// Check if a path is on a removable or network drive. Returns drive kind or null.
#[tauri::command]
pub fn check_data_path_drive(path: String) -> Result<Option<String>, AppError> {
    let dir = validation::validate_data_path(&path).map_err(AppError::Validation)?;
    Ok(backup::check_drive_type(&dir).map(|s| s.to_string()))
}

/// Check if a path is inside a cloud sync folder. Returns service name or null.
#[tauri::command]
pub fn check_cloud_sync(path: String) -> Option<String> {
    validation::detect_cloud_sync(&path).map(|s| s.to_string())
}

// Read-only before confirmation, repeated under the writer lock before copying.
fn check_move_target(current: &Path, new: &Path) -> Result<(), AppError> {
    check_data_path_relationship(&current.canonicalize()?, &new.canonicalize()?)
        .map_err(AppError::Validation)?;
    if fs::read_dir(new)?.next().transpose()?.is_some() {
        return Err(AppError::Other("move_target_not_empty".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn validate_move_target(app: tauri::AppHandle, path: String) -> Result<(), AppError> {
    let dir = validation::validate_data_path(&path).map_err(AppError::Validation)?;
    check_move_target(&app.state::<DataDir>().0, &dir)
}

#[tauri::command]
pub async fn change_data_path(app: tauri::AppHandle, new_path: String) -> Result<(), AppError> {
    info!(new_path = %new_path, "changing data path");
    let new_dir = validation::validate_data_path(&new_path).map_err(AppError::Validation)?;
    let current_dir = app.state::<DataDir>().0.clone();

    // Block network drives — SQLite requires local filesystem locking
    if let Some(drive_kind) = backup::check_drive_type(&new_dir) {
        if drive_kind == "network" {
            return Err(AppError::Validation(
                "Network drives are not supported. SQLite requires local filesystem locking."
                    .to_string(),
            ));
        }
        warn!(kind = drive_kind, path = %new_path, "target path is on a {} drive", drive_kind);
    }

    // Keep all writers blocked through the pointer change and restart.
    let pool = app.state::<DbPool>();
    let mut conn = pool.0.lock();
    move_profile(
        &mut conn,
        &current_dir,
        &new_dir,
        &crate::default_data_dir(),
    )?;

    info!("data migration complete, restarting app");
    if crate::begin_db_shutdown(&app) {
        app.restart();
    }
    Ok(())
}

/// Describe the selected folder for the Switch confirmation. The actual
/// switch still validates the destination independently after confirmation.
#[tauri::command]
pub async fn is_data_folder_empty(path: String) -> Result<bool, AppError> {
    let dir = validation::validate_data_path(&path).map_err(AppError::Validation)?;
    Ok(fs::read_dir(dir)?.next().transpose()?.is_none())
}

#[tauri::command]
pub async fn switch_data_path(app: tauri::AppHandle, new_path: String) -> Result<(), AppError> {
    info!(new_path = %new_path, "switching data path (no copy)");
    let new_dir = validation::validate_data_path(&new_path).map_err(AppError::Validation)?;
    fs::create_dir_all(&new_dir)?;

    let current_dir = app.state::<DataDir>().0.clone();
    if new_dir.canonicalize().ok() == current_dir.canonicalize().ok() {
        return Err(AppError::Validation(
            "New path is the same as current path".to_string(),
        ));
    }

    // Block network drives — SQLite requires local filesystem locking
    if let Some(drive_kind) = backup::check_drive_type(&new_dir) {
        if drive_kind == "network" {
            return Err(AppError::Validation(
                "Network drives are not supported. SQLite requires local filesystem locking."
                    .to_string(),
            ));
        }
        warn!(kind = drive_kind, path = %new_path, "target path is on a {} drive", drive_kind);
    }

    let default_dir = crate::default_data_dir();
    if new_dir.canonicalize().ok() != default_dir.canonicalize().ok() {
        ensure_switch_target(&new_dir)?;
    }

    // Keep the pool locked until the pointer is written, so nothing reopens it.
    let pool = app.state::<DbPool>();
    let mut conn = pool.0.lock();
    finish_profile(&mut conn, &current_dir)?;
    write_data_path(&default_dir, &new_dir)?;

    info!("data path switched, restarting app");
    if crate::begin_db_shutdown(&app) {
        app.restart();
    }
    Ok(())
}

/// Switch opens an existing profile or starts a new one in an empty folder.
/// Any other folder holds someone's files and must not become a data folder.
fn ensure_switch_target(dir: &Path) -> Result<(), AppError> {
    let db = dir.join("clipboard.db");
    if (db.is_file() && is_beetroot_database(&db))
        || fs::read_dir(dir)?.next().transpose()?.is_none()
    {
        return Ok(());
    }
    Err(AppError::Validation(
        "This folder has other files and no Beetroot data. Choose an empty folder or an existing Beetroot data folder."
            .to_string(),
    ))
}

/// Other apps use the name `clipboard.db` too, and migrations would change their tables.
/// Read-only: nothing is written to a file that is not ours.
fn is_beetroot_database(path: &Path) -> bool {
    rusqlite::Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .and_then(|conn| {
            conn.query_row(
                // Not `_migrations`: the oldest profiles do not have that table yet.
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('clipboard_items') WHERE name = 'content_hash')",
                [],
                |r| r.get(0),
            )
        })
        .unwrap_or(false)
}

fn finish_profile(conn: &mut rusqlite::Connection, current_dir: &Path) -> Result<(), AppError> {
    super::commit_deletes_core(conn, &current_dir.join("images"), None)?;
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")?;
    Ok(())
}

fn move_profile(
    conn: &mut rusqlite::Connection,
    current_dir: &Path,
    new_dir: &Path,
    default_dir: &Path,
) -> Result<(), AppError> {
    let published = copy_data_to_new_dir(conn, current_dir, new_dir)?;
    if let Err(e) = write_data_path(default_dir, new_dir) {
        published.rollback();
        return Err(AppError::Other(format!(
            "Failed to write data_path.txt (rolled back): {e}"
        )));
    }

    // The pointer is committed. Restart into the copy even if source cleanup fails.
    if let Err(e) = finish_profile(conn, current_dir) {
        warn!(error = %e, "move succeeded but could not finalise the old profile");
    }
    Ok(())
}

/// Copy database and images without expiring Undo in the source.
fn copy_data_to_new_dir(
    conn: &rusqlite::Connection,
    current_dir: &Path,
    new_dir: &Path,
) -> Result<PublishedCopy, AppError> {
    check_move_target(current_dir, new_dir)?;
    let stage = new_dir.join(format!(
        ".beetroot-move-{}-{}",
        std::process::id(),
        chrono::Utc::now().format("%s%f")
    ));
    fs::create_dir(&stage)?;
    let mut published = PublishedCopy::default();
    let result = (|| {
        let destination = stage.join("clipboard.db");
        let src_images = current_dir.join("images");
        let dst_images = stage.join("images");
        let keep_images = super::db::recovery_cutoff(current_dir)?.is_some();
        let mut live_sources = std::collections::HashSet::new();
        // Validate every surviving reference before expiring Undo or removing PNGs.
        let mut paths: Vec<(i64, String)> = {
            let mut stmt = conn.prepare(
                "SELECT id, image_path FROM clipboard_items WHERE image_path IS NOT NULL AND pending_delete IS NULL",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<Result<_, _>>()?
        };
        for (_, path) in &mut paths {
            let metadata = fs::metadata(path.as_str()).map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    AppError::Other("move_missing_image".into())
                } else {
                    AppError::Io(e)
                }
            })?;
            if !metadata.is_file() {
                return Err(AppError::Validation("Expected an image file".into()));
            }
            let validated =
                validation::validate_image_path(&src_images, path).map_err(AppError::Security)?;
            let root = src_images.canonicalize()?;
            let relative = validated
                .strip_prefix(&root)
                .map_err(|e| AppError::Validation(e.to_string()))?;
            *path = relative.to_string_lossy().into_owned();
            live_sources.insert(validated);
        }

        let mut copied = rusqlite::Connection::open(&destination)?;
        // SQLite backup includes committed WAL records even if checkpoint was busy.
        rusqlite::backup::Backup::new(conn, &mut copied)?.run_to_completion(
            100,
            std::time::Duration::from_millis(10),
            None,
        )?;
        fs::create_dir_all(&dst_images)?;
        if src_images.is_dir() {
            copy_dir_contents(&src_images, &dst_images)?;
        }
        // A copy can give recovered files a new mtime. Mark after copying.
        if keep_images {
            super::db::write_keep_images_marker(&stage)?;
        }
        let tx = copied.transaction()?;
        for (id, relative) in paths {
            let staged = dst_images.join(&relative);
            validation::validate_image_path(&dst_images, &staged.to_string_lossy())
                .map_err(AppError::Security)?;
            let new_path = new_dir.join("images").join(relative);
            tx.execute(
                "UPDATE clipboard_items SET image_path = ?1 WHERE id = ?2",
                rusqlite::params![new_path.to_string_lossy(), id],
            )?;
        }
        let pending = super::db::delete_pending_rows(&tx, None)?;
        tx.commit()?;
        // The live rows already point at the final destination. Protect shared
        // copies by their canonical source paths while the files are staged.
        if !pending.is_empty() && src_images.is_dir() {
            let root = src_images.canonicalize()?;
            let paths = pending
                .into_iter()
                .filter_map(|path| {
                    let source = Path::new(&path).canonicalize().ok()?;
                    if live_sources.contains(&source) {
                        return None;
                    }
                    let relative = source.strip_prefix(&root).ok()?;
                    dst_images.join(relative).to_str().map(str::to_owned)
                })
                .collect();
            super::db::cleanup_image_files(&copied, &dst_images, paths);
        }
        if !backup::full_integrity_check(&copied)? {
            return Err(AppError::Validation(
                "Copied database failed integrity check".to_string(),
            ));
        }
        // Only the main DB is published. A busy checkpoint could strand the
        // committed path updates in the staging directory's WAL.
        let busy: bool = copied.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| r.get(0))?;
        if busy {
            return Err(AppError::Other("Copied database is busy".into()));
        }
        drop(copied);
        published.publish(&stage, new_dir, keep_images)
    })();
    // Only the exclusively created staging directory belongs to us in full.
    if let Err(e) = fs::remove_dir_all(&stage) {
        warn!(error = %e, "failed to remove move staging folder");
    }
    if let Err(e) = result {
        published.rollback();
        return Err(e);
    }
    Ok(published)
}

#[derive(Debug, Default)]
struct PublishedCopy {
    files: Vec<PathBuf>,
    dirs: Vec<PathBuf>,
}

impl PublishedCopy {
    fn publish(&mut self, stage: &Path, target: &Path, keep_images: bool) -> Result<(), AppError> {
        for entry in fs::read_dir(target)? {
            if entry?.path() != stage {
                return Err(AppError::Other("move_target_not_empty".into()));
            }
        }
        self.publish_images(&stage.join("images"), &target.join("images"))?;
        if keep_images {
            let name = super::db::KEEP_IMAGES_MARKER;
            self.publish_file(&stage.join(name), target.join(name))?;
        }
        // Publish the database last, after its images and recovery guard.
        self.publish_file(&stage.join("clipboard.db"), target.join("clipboard.db"))?;
        Ok(())
    }

    fn publish_images(&mut self, src: &Path, dst: &Path) -> std::io::Result<()> {
        fs::create_dir(dst)?;
        self.dirs.push(dst.to_owned());
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            let path = dst.join(entry.file_name());
            if entry.file_type()?.is_dir() {
                self.publish_images(&entry.path(), &path)?;
            } else {
                self.publish_file(&entry.path(), path)?;
            }
        }
        Ok(())
    }

    fn publish_file(&mut self, src: &Path, dst: PathBuf) -> std::io::Result<()> {
        super::images::publish_new_file(src, &dst)?;
        self.files.push(dst);
        Ok(())
    }

    fn rollback(self) {
        for path in self.files {
            if let Err(e) = fs::remove_file(path) {
                warn!(error = %e, "rollback: failed to remove copied file");
            }
        }
        // remove_dir refuses to remove a directory a concurrent writer populated.
        for dir in self.dirs.into_iter().rev() {
            if let Err(e) = fs::remove_dir(dir) {
                warn!(error = %e, "rollback: leaving nonempty or inaccessible directory");
            }
        }
    }
}

#[cfg(test)]
mod move_tests {
    use super::*;

    fn profile(dir: &Path, text: &str) -> rusqlite::Connection {
        let mut conn = rusqlite::Connection::open(dir.join("clipboard.db")).unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        super::super::db::upsert_item_core(&conn, text, text, None, None, None).unwrap();
        conn
    }

    #[test]
    fn move_preflight_requires_a_separate_empty_folder_without_writing() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let child = source.path().join("child");
        assert!(check_move_target(source.path(), &child).is_err());
        assert!(!child.exists());
        fs::create_dir(&child).unwrap();
        assert!(check_move_target(source.path(), &child).is_err());
        assert!(check_move_target(&child, source.path()).is_err());
        assert!(check_move_target(&child, &child).is_err());
        check_move_target(source.path(), target.path()).unwrap();
        assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
        fs::write(target.path().join("existing"), b"keep").unwrap();
        assert_eq!(
            check_move_target(source.path(), target.path())
                .unwrap_err()
                .to_string(),
            "move_target_not_empty"
        );
    }

    #[test]
    fn move_rewrites_root_and_month_paths_before_reconciliation() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let conn = profile(source.path(), "source");
        let relatives = ["0123456789abcdef.png", "2026-01/fedcba9876543210.png"];
        for relative in relatives {
            let path = source.path().join("images").join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, b"synthetic image").unwrap();
            super::super::db::upsert_image_item_core(
                &conn,
                &source.path().join("images"),
                relative,
                path.to_str().unwrap(),
                None,
                None,
            )
            .unwrap();
        }
        copy_data_to_new_dir(&conn, source.path(), target.path()).unwrap();
        let conn = rusqlite::Connection::open(target.path().join("clipboard.db")).unwrap();
        let mut stmt = conn
            .prepare("SELECT image_path FROM clipboard_items WHERE image_path IS NOT NULL")
            .unwrap();
        let paths: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(paths.len(), relatives.len());
        for path in &paths {
            let validated =
                validation::validate_image_path(&target.path().join("images"), path).unwrap();
            assert_eq!(fs::read(&validated).unwrap(), b"synthetic image");
            fs::File::options()
                .write(true)
                .open(validated)
                .unwrap()
                .set_times(fs::FileTimes::new().set_modified(
                    std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000),
                ))
                .unwrap();
        }
        super::super::db::reconcile_orphaned_images(&conn, target.path());
        for path in paths {
            assert!(Path::new(&path).exists());
        }
        for relative in relatives {
            assert!(source.path().join("images").join(relative).exists());
        }
    }

    #[test]
    fn switch_accepts_only_an_empty_folder_or_an_existing_profile() {
        let empty = tempfile::tempdir().unwrap();
        assert!(ensure_switch_target(empty.path()).is_ok());

        let existing = tempfile::tempdir().unwrap();
        drop(profile(existing.path(), "existing"));
        fs::create_dir(existing.path().join("images")).unwrap();
        assert!(ensure_switch_target(existing.path()).is_ok());

        let other_app = tempfile::tempdir().unwrap();
        let path = other_app.path().join("clipboard.db");
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE snippets (text TEXT); INSERT INTO snippets VALUES ('x')")
            .unwrap();
        let before = fs::read(&path).unwrap();
        assert!(ensure_switch_target(other_app.path()).is_err());
        assert_eq!(fs::read(&path).unwrap(), before);

        let foreign = tempfile::tempdir().unwrap();
        fs::create_dir(foreign.path().join("images")).unwrap();
        assert!(matches!(
            ensure_switch_target(foreign.path()),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn data_path_replacement_preserves_old_pointer_on_write_failure() {
        let dir = tempfile::tempdir().unwrap();
        let pointer = dir.path().join("data_path.txt");
        fs::write(&pointer, "old").unwrap();
        let tmp = dir
            .path()
            .join(format!("data_path.{}.tmp", std::process::id()));
        fs::write(&tmp, "busy").unwrap();
        assert!(write_data_path(dir.path(), Path::new("new")).is_err());
        assert_eq!(fs::read_to_string(&pointer).unwrap(), "old");
        fs::remove_file(tmp).unwrap();
        write_data_path(dir.path(), Path::new("new")).unwrap();
        assert_eq!(fs::read_to_string(pointer).unwrap(), "new");
    }

    #[test]
    fn move_validation_preserves_pending_row_and_png() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let mut conn = profile(source.path(), "live");
        let images = source.path().join("images");
        fs::create_dir(&images).unwrap();
        let png = images.join("pending.png");
        fs::write(&png, b"keep").unwrap();
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('img', 'pending', ?1, 'undo')",
            [png.to_str().unwrap()],
        )
        .unwrap();
        check_move_target(source.path(), target.path()).unwrap();
        let sentinel = target.path().join("occupied");
        fs::write(&sentinel, "existing").unwrap();
        for (occupied, expected) in [
            (true, "move_target_not_empty"),
            (false, "move_missing_image"),
        ] {
            if !occupied {
                fs::remove_file(&sentinel).unwrap();
                conn.execute(
                    "UPDATE clipboard_items SET image_path = ?1 WHERE pending_delete IS NULL",
                    [images.join("missing.png").to_str().unwrap()],
                )
                .unwrap();
            }
            let error =
                move_profile(&mut conn, source.path(), target.path(), source.path()).unwrap_err();
            assert_eq!(serde_json::to_value(error).unwrap(), expected);
            assert!(!source.path().join("data_path.txt").exists());
            assert_eq!(fs::read(&png).unwrap(), b"keep");
            assert_eq!(
                conn.query_row(
                    "SELECT pending_delete FROM clipboard_items WHERE content_hash = 'pending'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
                "undo"
            );
        }
    }

    #[test]
    fn restart_repairs_missing_local_images_before_retrying_a_recovered_move() {
        for guard in ["KEEP_IMAGES.txt", "clipboard.db.corrupt.20260301"] {
            let source = tempfile::tempdir().unwrap();
            let target = tempfile::tempdir().unwrap();
            let mut conn = profile(source.path(), "live");
            fs::write(source.path().join(guard), b"guard").unwrap();
            let images = source.path().join("images");
            fs::create_dir(&images).unwrap();
            conn.execute(
                "INSERT INTO clipboard_items(content, content_hash, content_type, image_path)
                 VALUES ('img', 'gone', 'image', ?1)",
                [images.join("missing.png").to_str().unwrap()],
            )
            .unwrap();
            assert!(matches!(
                copy_data_to_new_dir(&conn, source.path(), target.path()),
                Err(AppError::Other(e)) if e == "move_missing_image"
            ));
            super::super::db::reconcile_images_at_startup(&mut conn, source.path());
            copy_data_to_new_dir(&conn, source.path(), target.path()).unwrap();
            let copied = rusqlite::Connection::open(target.path().join("clipboard.db")).unwrap();
            assert_eq!(copied.query_row(
                "SELECT content FROM clipboard_items WHERE image_path IS NULL AND content != 'live'",
                [], |r| r.get::<_, String>(0)
            ).unwrap(), "[Image removed]");
        }
    }

    #[test]
    fn move_preserves_undo_until_the_pointer_is_written() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let mut conn = profile(source.path(), "live");
        let images = source.path().join("images");
        fs::create_dir(&images).unwrap();
        let pending = images.join("0123456789abcdef.png");
        let shared = images.join("fedcba9876543210.png");
        fs::write(&pending, b"undo").unwrap();
        fs::write(&shared, b"live").unwrap();
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('img', 'pending', ?1, 'undo'), ('img', 'shared', ?2, 'undo'),
                    ('img', 'keep', ?2, NULL)",
            [pending.to_str().unwrap(), shared.to_str().unwrap()],
        )
        .unwrap();

        // A directory in place of the pointer forces rename to fail after copying.
        let pointer = source.path().join("data_path.txt");
        fs::create_dir(&pointer).unwrap();
        let err = move_profile(&mut conn, source.path(), target.path(), source.path()).unwrap_err();
        assert!(err.to_string().contains("Failed to write data_path.txt"));
        assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
        assert_eq!(fs::read(&pending).unwrap(), b"undo");
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM clipboard_items WHERE pending_delete = 'undo'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            2
        );

        fs::remove_dir(pointer).unwrap();
        move_profile(&mut conn, source.path(), target.path(), source.path()).unwrap();
        for dir in [source.path(), target.path()] {
            assert!(!dir.join("images/0123456789abcdef.png").exists());
            assert_eq!(
                fs::read(dir.join("images/fedcba9876543210.png")).unwrap(),
                b"live"
            );
        }
    }

    #[test]
    fn move_rechecks_target_and_rollback_leaves_concurrent_files() {
        let target = tempfile::tempdir().unwrap();
        let stage = target.path().join("stage");
        fs::create_dir_all(stage.join("images/month")).unwrap();
        fs::write(stage.join("clipboard.db"), b"db").unwrap();
        fs::write(stage.join("images/month/ours.png"), b"ours").unwrap();
        let images = target.path().join("images");
        fs::create_dir(&images).unwrap();
        let foreign = images.join("foreign.png");
        fs::write(&foreign, b"keep").unwrap();
        let mut published = PublishedCopy::default();
        assert!(published.publish(&stage, target.path(), false).is_err());
        published.rollback();
        assert_eq!(fs::read(&foreign).unwrap(), b"keep");
        assert!(!target.path().join("clipboard.db").exists());

        fs::rename(&images, stage.join("aside")).unwrap();
        let mut published = PublishedCopy::default();
        published.publish(&stage, target.path(), false).unwrap();
        let late = images.join("month/late.png");
        fs::write(&late, b"late").unwrap();
        let sidecar = target.path().join("clipboard.db-wal");
        fs::write(&sidecar, b"foreign").unwrap();
        published.rollback();
        assert_eq!(fs::read(&late).unwrap(), b"late");
        assert_eq!(fs::read(sidecar).unwrap(), b"foreign");
        assert!(!images.join("month/ours.png").exists());
        assert!(!target.path().join("clipboard.db").exists());
    }

    #[test]
    fn move_propagates_recovery_protection_and_rolls_back_the_marker() {
        for guard in ["KEEP_IMAGES.txt", "clipboard.db.corrupt.20260301"] {
            let source = tempfile::tempdir().unwrap();
            let target = tempfile::tempdir().unwrap();
            let mut conn = profile(source.path(), "live");
            fs::write(source.path().join(guard), b"guard").unwrap();
            fs::create_dir(source.path().join("images")).unwrap();
            let relative = "images/0123456789abcdef.png";
            fs::write(source.path().join(relative), b"recoverable").unwrap();
            let pending = "images/fedcba9876543210.png";
            fs::write(source.path().join(pending), b"pending").unwrap();
            conn.execute(
                "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
                 VALUES ('img', 'pending', ?1, 'undo')",
                [source.path().join(pending).to_str().unwrap()],
            )
            .unwrap();
            let pointer = source.path().join("data_path.txt");
            fs::create_dir(&pointer).unwrap();
            assert!(move_profile(&mut conn, source.path(), target.path(), source.path()).is_err());
            assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
            assert_eq!(fs::read(source.path().join(pending)).unwrap(), b"pending");
            fs::remove_dir(pointer).unwrap();

            move_profile(&mut conn, source.path(), target.path(), source.path()).unwrap();
            assert!(target.path().join("KEEP_IMAGES.txt").is_file());
            let png = target.path().join(relative);
            fs::File::options()
                .write(true)
                .open(&png)
                .unwrap()
                .set_modified(std::time::SystemTime::UNIX_EPOCH)
                .unwrap();
            let mut copied =
                rusqlite::Connection::open(target.path().join("clipboard.db")).unwrap();
            super::super::db::reconcile_images_at_startup(&mut copied, target.path());
            assert_eq!(fs::read(png).unwrap(), b"recoverable");
            for dir in [source.path(), target.path()] {
                assert!(!dir.join(pending).exists());
            }
        }
    }

    #[test]
    fn move_rejects_existing_destination_without_writes() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let conn = profile(source.path(), "source");
        drop(profile(target.path(), "destination-sentinel"));
        let before = fs::read(target.path().join("clipboard.db")).unwrap();
        assert!(copy_data_to_new_dir(&conn, source.path(), target.path()).is_err());
        assert_eq!(
            fs::read(target.path().join("clipboard.db")).unwrap(),
            before
        );
        assert_eq!(fs::read_dir(target.path()).unwrap().count(), 1);
    }

    #[test]
    fn move_finalises_pending_missing_images_in_both_profiles() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let mut conn = profile(source.path(), "live");
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('img', 'hash', 'missing.png', 'old')",
            [],
        )
        .unwrap();
        move_profile(&mut conn, source.path(), target.path(), source.path()).unwrap();
        for dir in [source, target] {
            let db = rusqlite::Connection::open(dir.path().join("clipboard.db")).unwrap();
            let count: i64 = db
                .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 1);
        }
    }

    #[test]
    fn move_rolls_back_copied_data_when_an_image_reference_is_missing() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let conn = profile(source.path(), "source");
        super::super::db::upsert_image_item_core(
            &conn,
            &source.path().join("images"),
            "missing-image-hash",
            source.path().join("images/missing.png").to_str().unwrap(),
            None,
            None,
        )
        .unwrap();
        let error = copy_data_to_new_dir(&conn, source.path(), target.path()).unwrap_err();
        assert_eq!(error.to_string(), "move_missing_image");
        assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
        assert!(source.path().join("clipboard.db").exists());
        let conn = rusqlite::Connection::open(source.path().join("clipboard.db")).unwrap();
        let original: String = conn
            .query_row(
                "SELECT image_path FROM clipboard_items WHERE content_hash = 'missing-image-hash'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            std::path::Path::new(&original),
            source.path().join("images/missing.png")
        );
    }

    #[test]
    fn move_rejects_destination_sidecars_and_image_data() {
        for name in ["clipboard.db-wal", "clipboard.db.backup", "images"] {
            let source = tempfile::tempdir().unwrap();
            let target = tempfile::tempdir().unwrap();
            let conn = profile(source.path(), "source");
            fs::write(target.path().join(name), b"destination-sentinel").unwrap();
            assert!(copy_data_to_new_dir(&conn, source.path(), target.path()).is_err());
            assert_eq!(
                fs::read(target.path().join(name)).unwrap(),
                b"destination-sentinel"
            );
            assert!(!target.path().join("clipboard.db").exists());
        }
    }

    #[test]
    fn move_includes_committed_wal_rows() {
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let conn = profile(source.path(), "before-wal");
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;")
            .unwrap();
        super::super::db::upsert_item_core(&conn, "wal-sentinel", "wal-sentinel", None, None, None)
            .unwrap();
        assert!(source.path().join("clipboard.db-wal").exists());
        copy_data_to_new_dir(&conn, source.path(), target.path()).unwrap();
        let copied = rusqlite::Connection::open(target.path().join("clipboard.db")).unwrap();
        assert_eq!(
            copied
                .query_row(
                    "SELECT count(*) FROM clipboard_items WHERE content='wal-sentinel'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
            1
        );
    }

    #[cfg(windows)]
    #[test]
    fn move_rolls_back_on_file_copy_failure() {
        use std::os::windows::fs::OpenOptionsExt;
        let source = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        let conn = profile(source.path(), "source");
        fs::create_dir_all(source.path().join("images")).unwrap();
        let path = source.path().join("images/locked.png");
        fs::write(&path, b"source image").unwrap();
        let locked = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(copy_data_to_new_dir(&conn, source.path(), target.path()).is_err());
        assert_eq!(fs::read_dir(target.path()).unwrap().count(), 0);
        drop(locked);
        assert_eq!(fs::read(path).unwrap(), b"source image");
    }
}
