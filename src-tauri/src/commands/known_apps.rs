//! Program file names behind clip sources, for excluding apps from history.
//!
//! A clip stores `source_app`, which is the program file name for ordinary apps (`code.exe`)
//! but a display name for apps inside a runtime (a Python tool, a WebView2 app) and for
//! Beetroot itself. The program file of those sources is kept in `app_executables`.

use serde::Serialize;

use crate::error::AppError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KnownApp {
    /// The clip source key (`source_app`), also the icon cache key.
    pub source_app: String,
    /// Program file name that exclusion matches on, e.g. `python.exe`.
    pub exe_file: String,
    /// Name from the icon cache, when there is one.
    pub display_name: Option<String>,
}

fn is_exe_name(name: &str) -> bool {
    name.len() > 4
        && name.is_char_boundary(name.len() - 4)
        && name[name.len() - 4..].eq_ignore_ascii_case(".exe")
}

/// True when the foreground window's process is the clipboard owner or its parent or
/// grandparent (a runtime hosted inside an app). Only then may the foreground window name
/// and icon a runtime-hosted source; any other foreground app is unrelated.
pub fn foreground_is_owner_family(
    fg_pid: u32,
    owner_pid: u32,
    parent_pid: Option<u32>,
    grandparent_pid: Option<u32>,
) -> bool {
    fg_pid != 0
        && (fg_pid == owner_pid || parent_pid == Some(fg_pid) || grandparent_pid == Some(fg_pid))
}

/// Remember the program file of a source whose key is not its program file name.
/// Ordinary apps need no row: their key is already the program file name.
pub fn record_app_executable(
    conn: &rusqlite::Connection,
    source_app: &str,
    exe_file: &str,
) -> Result<(), AppError> {
    if source_app.is_empty() || exe_file.is_empty() || source_app.eq_ignore_ascii_case(exe_file) {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO app_executables (source_app, exe_file) VALUES (?1, ?2)
         ON CONFLICT(source_app) DO UPDATE SET exe_file = excluded.exe_file, updated_at = datetime('now')
         WHERE app_executables.exe_file <> excluded.exe_file",
        rusqlite::params![source_app, exe_file],
    )?;
    Ok(())
}

/// Every source seen in history or the icon cache whose program file is known.
/// A display-name source without a recorded program file is left out rather than guessed.
pub fn list_known_apps(conn: &rusqlite::Connection) -> Result<Vec<KnownApp>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT s.source_app, e.exe_file, i.display_name FROM (
             SELECT DISTINCT source_app FROM clipboard_items
              WHERE pending_delete IS NULL AND source_app IS NOT NULL AND source_app <> ''
             UNION
             SELECT exe_name FROM app_icons WHERE exe_name <> ''
         ) s
         LEFT JOIN app_executables e ON e.source_app = s.source_app
         LEFT JOIN app_icons i ON i.exe_name = s.source_app
         ORDER BY s.source_app COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<String>>(1)?,
            row.get::<_, Option<String>>(2)?,
        ))
    })?;
    let mut apps = Vec::new();
    for row in rows {
        let (source_app, mapped, display_name) = row?;
        let exe_file = match mapped {
            Some(exe) => exe,
            None if is_exe_name(&source_app) => source_app.clone(),
            None => continue,
        };
        apps.push(KnownApp {
            source_app,
            exe_file,
            display_name,
        });
    }
    Ok(apps)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> rusqlite::Connection {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        conn
    }

    fn add_clip(conn: &rusqlite::Connection, content: &str, source: Option<&str>) {
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, content_type, source_app) VALUES (?1, ?1, 'text', ?2)",
            rusqlite::params![content, source],
        )
        .unwrap();
    }

    #[test]
    fn pending_clip_alone_does_not_list_its_source() {
        let conn = conn();
        add_clip(&conn, "a", Some("old.exe"));
        conn.execute("UPDATE clipboard_items SET pending_delete = 'gone'", [])
            .unwrap();
        assert!(list_known_apps(&conn).unwrap().is_empty());
    }

    #[test]
    fn known_apps_include_wrappers_and_apps_without_icons() {
        let conn = conn();
        add_clip(&conn, "a", Some("Code.exe"));
        add_clip(&conn, "b", Some("Dictation Client"));
        add_clip(&conn, "c", Some("Old Wrapper Tool"));
        add_clip(&conn, "d", None);
        conn.execute(
            "INSERT INTO app_icons (exe_name, display_name, icon_base64) VALUES ('notepad.exe', 'Notepad', 'AAAA')",
            [],
        )
        .unwrap();
        record_app_executable(&conn, "Dictation Client", "python.exe").unwrap();

        let apps = list_known_apps(&conn).unwrap();
        let pairs: Vec<(&str, &str)> = apps
            .iter()
            .map(|a| (a.source_app.as_str(), a.exe_file.as_str()))
            .collect();
        assert_eq!(
            pairs,
            vec![
                ("Code.exe", "Code.exe"),
                ("Dictation Client", "python.exe"),
                ("notepad.exe", "notepad.exe"),
            ]
        );
        assert_eq!(apps[2].display_name.as_deref(), Some("Notepad"));
        assert_eq!(apps[1].display_name, None);
    }

    #[test]
    fn foreground_names_a_source_only_inside_the_owner_family() {
        assert!(foreground_is_owner_family(10, 10, Some(5), Some(1)));
        assert!(foreground_is_owner_family(5, 10, Some(5), Some(1)));
        assert!(foreground_is_owner_family(1, 10, Some(5), Some(1)));
        // An unrelated app in front, e.g. the editor a background voice tool types into.
        assert!(!foreground_is_owner_family(42, 10, Some(5), Some(1)));
        assert!(!foreground_is_owner_family(42, 10, None, None));
        assert!(!foreground_is_owner_family(0, 10, None, None));
    }

    #[test]
    fn record_skips_ordinary_apps_and_updates_changed_files() {
        let conn = conn();
        record_app_executable(&conn, "Code.exe", "code.exe").unwrap();
        record_app_executable(&conn, "Beetroot", "beetroot.exe").unwrap();
        record_app_executable(&conn, "Beetroot", "beetroot-portable.exe").unwrap();
        let rows: Vec<(String, String)> = conn
            .prepare("SELECT source_app, exe_file FROM app_executables")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(
            rows,
            vec![("Beetroot".into(), "beetroot-portable.exe".into())]
        );
    }
}
