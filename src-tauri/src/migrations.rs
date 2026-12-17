//! Append-only schema and data migrations for clipboard.db.

use crate::error::AppError;
use tracing::info;

const SEED_DEMO_TAGS: i64 = 18;

fn seed_demo_tags(tx: &rusqlite::Transaction<'_>) -> Result<(), AppError> {
    let has_tags: bool = tx.query_row("SELECT EXISTS(SELECT 1 FROM tags)", [], |r| r.get(0))?;
    if has_tags {
        // Still record the migration so deleting the last tag won't opt the profile back in.
        return Ok(());
    }

    // Sky, coral, emerald and amber in the tag picker.
    for (name, color) in [("work", 5), ("personal", 0), ("code", 3), ("ideas", 1)] {
        crate::commands::ensure_tag(tx, name)?;
        crate::commands::set_tag_color_core(tx, name, Some(color))?;
    }
    Ok(())
}

/// Run all DB migrations using a simple version table.
pub fn run_migrations(conn: &mut rusqlite::Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS _migrations (
            version INTEGER PRIMARY KEY,
            description TEXT NOT NULL,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );",
    )?;

    let applied: Vec<i64> = {
        let mut stmt = conn.prepare("SELECT version FROM _migrations ORDER BY version")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.filter_map(|r| r.ok()).collect()
    };

    let migrations: &[(i64, &str, &str)] = &[
        (
            1,
            "create_clipboard_items",
            "CREATE TABLE IF NOT EXISTS clipboard_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                pinned INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                last_used TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_content_hash
                ON clipboard_items(content_hash);
            CREATE INDEX IF NOT EXISTS idx_pinned_last_used
                ON clipboard_items(pinned DESC, last_used DESC);",
        ),
        (
            2,
            "add_image_support",
            "ALTER TABLE clipboard_items ADD COLUMN content_type TEXT NOT NULL DEFAULT 'text';
             ALTER TABLE clipboard_items ADD COLUMN image_path TEXT;",
        ),
        (
            3,
            "create_snippets",
            "CREATE TABLE IF NOT EXISTS snippets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        ),
        (
            4,
            "add_snippet_groups",
            "CREATE TABLE IF NOT EXISTS snippet_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            ALTER TABLE snippets ADD COLUMN group_id INTEGER REFERENCES snippet_groups(id) ON DELETE SET NULL;",
        ),
        (
            5,
            "add_html_content",
            "ALTER TABLE clipboard_items ADD COLUMN html_content TEXT;",
        ),
        (
            6,
            "add_note_column",
            "ALTER TABLE clipboard_items ADD COLUMN note TEXT;",
        ),
        (
            7,
            "drop_unused_snippet_tables",
            "DROP TABLE IF EXISTS snippets;
             DROP TABLE IF EXISTS snippet_groups;",
        ),
        (
            8,
            "add_source_app",
            "ALTER TABLE clipboard_items ADD COLUMN source_app TEXT;",
        ),
        (
            9,
            "add_source_title",
            "ALTER TABLE clipboard_items ADD COLUMN source_title TEXT;",
        ),
        (
            10,
            "create_app_icons_cache",
            "CREATE TABLE IF NOT EXISTS app_icons (
                exe_name TEXT PRIMARY KEY,
                display_name TEXT NOT NULL,
                icon_base64 TEXT
            );",
        ),
        (
            11,
            "clear_app_icons_for_png",
            "DELETE FROM app_icons;",
        ),
        (
            12,
            "add_exe_path_to_app_icons",
            "ALTER TABLE app_icons ADD COLUMN exe_path TEXT;",
        ),
        (
            13,
            "add_updated_at_to_app_icons",
            "ALTER TABLE app_icons ADD COLUMN updated_at TEXT;",
        ),
        (
            14,
            "create_tags",
            // Foreign keys are off in this database, so the trigger removes a clip's tag
            // links on every delete path, including ones added later.
            "CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                -- search::tag_key(name): NFC + Unicode lowercase. SQLite NOCASE folds ASCII only.
                key TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS clip_tags (
                clip_id INTEGER NOT NULL,
                tag_id INTEGER NOT NULL,
                PRIMARY KEY (clip_id, tag_id)
            );
            CREATE INDEX IF NOT EXISTS idx_clip_tags_tag ON clip_tags(tag_id);
            CREATE TRIGGER IF NOT EXISTS clip_tags_on_clip_delete
                AFTER DELETE ON clipboard_items
            BEGIN
                DELETE FROM clip_tags WHERE clip_id = OLD.id;
            END;
            CREATE TRIGGER IF NOT EXISTS clip_tags_on_tag_delete
                AFTER DELETE ON tags
            BEGIN
                DELETE FROM clip_tags WHERE tag_id = OLD.id;
            END;",
        ),
        (
            15,
            "create_app_executables",
            // Program file of sources whose clip key is a display name (see known_apps.rs).
            "CREATE TABLE IF NOT EXISTS app_executables (
                source_app TEXT PRIMARY KEY,
                exe_file TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        ),
        (
            16,
            "add_color_to_tags",
            // Index into the 8 tag colours; NULL until the user picks one.
            "ALTER TABLE tags ADD COLUMN color INTEGER CHECK (color BETWEEN 0 AND 7);",
        ),
        (
            17,
            "defer_clip_deletion",
            "ALTER TABLE clipboard_items ADD COLUMN pending_delete TEXT;",
        ),
        // Data only. Use the same Rust helpers as Settings > Tags.
        (SEED_DEMO_TAGS, "seed_demo_tags", ""),
    ];

    for (version, description, sql) in migrations {
        if applied.contains(version) {
            continue;
        }

        info!(version, description, "applying migration");
        let tx = conn.transaction()?;
        match tx.execute_batch(sql) {
            Ok(()) => {
                if *version == SEED_DEMO_TAGS {
                    seed_demo_tags(&tx)?;
                }
                tx.execute(
                    "INSERT OR IGNORE INTO _migrations (version, description) VALUES (?1, ?2)",
                    rusqlite::params![version, description],
                )?;
                tx.commit()?;
            }
            Err(e) => {
                let err_str = e.to_string();
                // Idempotency: tolerate re-running migrations on already-migrated DBs
                let is_idempotent = (sql.contains("ALTER TABLE")
                    && (err_str.contains("duplicate column")
                        || err_str.contains("already exists")))
                    || (sql.contains("DROP TABLE IF EXISTS") && err_str.contains("no such table"))
                    || (sql.contains("CREATE TABLE IF NOT EXISTS")
                        && err_str.contains("already exists"))
                    || (sql.contains("CREATE INDEX IF NOT EXISTS")
                        && err_str.contains("already exists"));
                if is_idempotent {
                    info!(version, "migration already applied, recording");
                    drop(tx); // implicit rollback — safe, schema already matches
                              // Record outside transaction: DDL was already applied, just bookkeep
                    conn.execute(
                        "INSERT OR IGNORE INTO _migrations (version, description) VALUES (?1, ?2)",
                        rusqlite::params![version, description],
                    )?;
                } else {
                    drop(tx);
                    return Err(AppError::Database(e));
                }
            }
        }
    }

    // Undo reservations last at most as long as this connection, even after a crash.
    conn.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS restored_clips (
             clip_id INTEGER PRIMARY KEY, token TEXT NOT NULL
         );",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{list_tags_core, rename_tag_core};

    fn fresh_conn() -> rusqlite::Connection {
        rusqlite::Connection::open_in_memory().expect("in-memory db")
    }

    #[test]
    fn applies_all_migrations_on_fresh_db() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        assert_demo_tags(&conn);
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM _migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 18, "all 18 migrations recorded");
    }

    fn assert_demo_tags(conn: &rusqlite::Connection) {
        let tags = list_tags_core(conn).unwrap();
        let names: Vec<_> = tags.iter().map(|tag| tag.name.as_str()).collect();
        assert_eq!(names, ["code", "ideas", "personal", "work"]);
        assert!(tags.iter().all(|tag| tag.count == 0));
        let mut colors: Vec<_> = tags.iter().map(|tag| tag.color.unwrap()).collect();
        colors.sort_unstable();
        colors.dedup();
        assert_eq!(colors.len(), 4);
    }

    #[test]
    fn renamed_and_deleted_demo_tags_stay_changed_across_launches() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clipboard.db");
        let mut conn = rusqlite::Connection::open(&path).unwrap();
        run_migrations(&mut conn).unwrap();
        rename_tag_core(&conn, "work", "office").unwrap();
        drop(conn);

        let mut conn = rusqlite::Connection::open(&path).unwrap();
        run_migrations(&mut conn).unwrap();
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 4);
        assert!(tags.iter().any(|tag| tag.name == "office"));

        conn.execute("DELETE FROM tags", []).unwrap();
        drop(conn);

        let mut conn = rusqlite::Connection::open(&path).unwrap();
        run_migrations(&mut conn).unwrap();
        assert!(list_tags_core(&conn).unwrap().is_empty());
    }

    #[test]
    fn produces_expected_clipboard_items_schema() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        let mut stmt = conn.prepare("PRAGMA table_info(clipboard_items)").unwrap();
        let cols: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(1))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        for expected in [
            "id",
            "content",
            "content_hash",
            "content_type",
            "image_path",
            "html_content",
            "note",
            "pinned",
            "created_at",
            "last_used",
            "source_app",
            "source_title",
            "pending_delete",
        ] {
            assert!(
                cols.iter().any(|c| c == expected),
                "missing column {expected}"
            );
        }
    }

    #[test]
    fn populated_v16_upgrades_with_live_clips_and_tags() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        conn.execute_batch(
            "ALTER TABLE clipboard_items DROP COLUMN pending_delete;
             DELETE FROM _migrations WHERE version > 16;
             DELETE FROM tags;
             INSERT INTO clipboard_items (content, content_hash, pinned) VALUES ('kept', 'h', 1);
             INSERT INTO tags (name, key, color) VALUES ('Travel', 'travel', 3);
             INSERT INTO clip_tags SELECT 1, id FROM tags;",
        )
        .unwrap();
        run_migrations(&mut conn).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM clipboard_items c JOIN clip_tags ct ON ct.clip_id = c.id
             JOIN tags t ON t.id = ct.tag_id WHERE c.pending_delete IS NULL
             AND c.content = 'kept' AND c.pinned = 1 AND t.color = 3",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0].name, "Travel");

        // Skipping a profile is permanent, even after the user deletes their tag.
        conn.execute("DELETE FROM tags", []).unwrap();
        run_migrations(&mut conn).unwrap();
        assert!(list_tags_core(&conn).unwrap().is_empty());
    }

    #[test]
    fn rerun_is_idempotent() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        let changes = |db: &rusqlite::Connection| {
            db.query_row("SELECT total_changes()", [], |r| r.get::<_, i64>(0))
                .unwrap()
        };
        let before = changes(&conn);
        run_migrations(&mut conn).unwrap(); // second run must be a no-op
        assert_eq!(changes(&conn), before);
        assert_demo_tags(&conn);
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM _migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 18);
    }

    #[test]
    fn tags_migration_keeps_existing_clips_and_unlinks_on_delete() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        // Beetroot 1.6.7 used schema version 13, before tags existed.
        conn.execute_batch(
            "DROP TRIGGER clip_tags_on_clip_delete; DROP TRIGGER clip_tags_on_tag_delete;
             DROP TABLE clip_tags; DROP TABLE tags; DROP TABLE app_executables;
             ALTER TABLE clipboard_items DROP COLUMN pending_delete;
             DELETE FROM _migrations WHERE version > 13;
             INSERT INTO clipboard_items (content, content_hash) VALUES ('kept', 'h1');",
        )
        .unwrap();
        run_migrations(&mut conn).unwrap();
        assert_demo_tags(&conn);

        let kept: i64 = conn
            .query_row("SELECT COUNT(*) FROM clipboard_items", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, 1);
        conn.execute(
            "INSERT INTO clip_tags (clip_id, tag_id) SELECT 1, id FROM tags WHERE key = 'work'",
            [],
        )
        .unwrap();
        assert!(conn
            .execute("INSERT INTO tags (name, key) VALUES ('WORK', 'work')", [])
            .is_err());
        conn.execute("DELETE FROM clipboard_items", []).unwrap();
        let links: i64 = conn
            .query_row("SELECT COUNT(*) FROM clip_tags", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0, "deleting a clip removes its tag links");
    }

    /// Simulates the legacy path the string-matching fallback exists for:
    /// schema already matches but _migrations is empty (pre-versioning DB).
    #[test]
    fn tolerates_already_migrated_schema_without_version_rows() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        conn.execute("DELETE FROM _migrations", []).unwrap();
        run_migrations(&mut conn).unwrap(); // must record all migrations via fallback, not error
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM _migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 18);
    }

    #[test]
    fn color_migration_on_a_v15_database_keeps_tags_without_a_color() {
        let mut conn = fresh_conn();
        run_migrations(&mut conn).unwrap();
        // Back to version 15: the tags table as migration 14 made it, with a tag in it.
        conn.execute_batch(
            "DROP TRIGGER clip_tags_on_tag_delete; DROP TABLE tags;
             CREATE TABLE tags (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 name TEXT NOT NULL,
                 key TEXT NOT NULL UNIQUE,
                 created_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             CREATE TRIGGER clip_tags_on_tag_delete AFTER DELETE ON tags
             BEGIN DELETE FROM clip_tags WHERE tag_id = OLD.id; END;
             INSERT INTO tags (name, key) VALUES ('Work', 'work');
             DELETE FROM _migrations WHERE version IN (16, 18);",
        )
        .unwrap();
        run_migrations(&mut conn).unwrap();
        let tags = list_tags_core(&conn).unwrap();
        assert_eq!(tags.len(), 1, "even an unused tag skips demos");
        assert_eq!(tags[0].name, "Work");
        assert_eq!(tags[0].color, None, "existing tags have no colour");
        conn.execute("UPDATE tags SET color = 7 WHERE key = 'work'", [])
            .unwrap();
        assert!(
            conn.execute("UPDATE tags SET color = 8 WHERE key = 'work'", [])
                .is_err(),
            "only 0..7"
        );
    }
}
