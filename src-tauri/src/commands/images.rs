//! Image file IPC: save/delete/read/thumbnail under the validated images dir; OCR entry.

use std::fs;
use std::path::{Path, PathBuf};
use tracing::warn;

use crate::error::AppError;

/// Maximum base64 payload size (~10 MB) to prevent DoS via memory exhaustion
const MAX_BASE64_SIZE: usize = 10 * 1024 * 1024;

/// Maximum image read size in bytes. Set to the maximum raw PNG size that
/// `save_image_core` can produce (= MAX_BASE64_SIZE * 3 / 4, rounded up). This
/// ensures every image the app has stored remains readable, while still
/// bounding `read_clipboard_image_file` reads from arbitrary FS paths to
/// roughly the same envelope as the frontend `MAX_IMAGE_SIZE` ingest cap.
const MAX_IMAGE_READ_SIZE: u64 = 7_864_320;

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";

/// Publish a completed file without replacing a competing writer's file.
/// The caller owns and cleans up the temporary path if it still exists.
pub(super) fn publish_new_file(from: &Path, to: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Win32::Storage::FileSystem::MoveFileW;
        // SAFETY: both paths are NUL-terminated and live through this synchronous call.
        unsafe { MoveFileW(&HSTRING::from(from), &HSTRING::from(to)) }.map_err(Into::into)
    }
    #[cfg(not(windows))]
    fs::hard_link(from, to)
}

/// Stored clips must be PNGs for preview, OCR and AI.
fn verify_png_magic(bytes: &[u8]) -> Result<(), AppError> {
    if !bytes.starts_with(PNG_MAGIC) {
        return Err(AppError::Validation("Missing PNG signature".into()));
    }
    Ok(())
}

/// Return the path and whether this attempt created it.
pub(crate) fn save_image_core(
    images_dir: &Path,
    base64_data: &str,
    hash: &str,
    existing: Option<&str>,
) -> Result<(String, bool), AppError> {
    use base64::Engine;
    use std::io::Write;

    // Validate hash: must be 16-128 hex characters only (no path traversal, no injection)
    if hash.len() < 16 || hash.len() > 128 {
        return Err(AppError::Validation("Invalid hash length".to_string()));
    }
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(AppError::Validation(
            "Invalid hash format: must be hex only".to_string(),
        ));
    }

    // Reject oversized payloads before decoding
    if base64_data.len() > MAX_BASE64_SIZE {
        return Err(AppError::Validation("Image data too large".to_string()));
    }

    let bytes = base64::engine::general_purpose::STANDARD.decode(base64_data)?;
    verify_png_magic(&bytes)?;

    // A duplicate can belong to an earlier month. Only reuse a matching file
    // inside the image store, and propagate transient I/O errors.
    let matches = |path: &Path| -> std::io::Result<bool> {
        let meta = match fs::metadata(path) {
            Ok(meta) => meta,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e),
        };
        Ok(meta.is_file()
            && meta.len() == bytes.len() as u64
            && path.canonicalize()?.starts_with(images_dir.canonicalize()?)
            && fs::read(path)? == bytes)
    };
    if let Some(path) = existing {
        if matches(Path::new(path))? {
            return Ok((path.to_owned(), false));
        }
    }

    // Organize images into year-month subdirectories (e.g. images/2026-02/)
    let month_dir = images_dir.join(chrono::Local::now().format("%Y-%m").to_string());
    fs::create_dir_all(&month_dir)?;

    let mut file_path = month_dir.join(format!("{}.png", &hash[..16]));

    if matches(&file_path)? {
        return Ok((file_path.to_string_lossy().into_owned(), false));
    }
    // The full hash can also be a pre-existing recovery image.
    if file_path.try_exists()? {
        file_path = if hash.len() > 16 {
            month_dir.join(format!("{hash}.png"))
        } else {
            // A short hash has no longer filename to fall back to.
            month_dir.join(format!("{hash}-1.png"))
        };
        if matches(&file_path)? {
            return Ok((file_path.to_string_lossy().into_owned(), false));
        }
    }

    let tmp_path = file_path.with_extension(format!("png.{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&tmp_path)?;
    let written = file.write_all(&bytes);
    drop(file);
    let result = written.and_then(|()| publish_new_file(&tmp_path, &file_path));
    if result.is_err() || !cfg!(windows) {
        if let Err(e) = fs::remove_file(&tmp_path) {
            warn!(error = %e, "failed to clean up temporary image");
        }
    }
    result?;
    Ok((file_path.to_string_lossy().into_owned(), true))
}

#[tauri::command]
pub async fn delete_image(app: tauri::AppHandle, path: String) -> Result<(), AppError> {
    let images_dir = super::get_images_dir(&app)?;
    super::with_db_async(app, move |conn| delete_image_core(conn, &images_dir, &path)).await
}

fn delete_image_core(
    conn: &rusqlite::Connection,
    images_dir: &std::path::Path,
    path: &str,
) -> Result<(), AppError> {
    let validated =
        crate::validation::validate_image_path(images_dir, path).map_err(AppError::Security)?;
    if super::db::referenced_image_paths(conn)?.contains(&validated) {
        return Err(AppError::Validation("Image is still in use".into()));
    }
    fs::remove_file(validated)?;
    Ok(())
}

const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];

#[derive(Debug, serde::Serialize)]
pub struct ClipboardImageFile {
    base64: String,
    mime: &'static str,
}

fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(PNG_MAGIC) {
        Some("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else if bytes.get(4..8) == Some(b"ftyp") {
        // AVIF can use a major or compatible brand in the file type box.
        let size = u32::from_be_bytes(bytes[..4].try_into().ok()?) as usize;
        let ftyp = bytes.get(..size)?;
        let is_avif = |brand: &[u8]| brand == b"avif" || brand == b"avis";
        (is_avif(ftyp.get(8..12)?) || ftyp.get(16..)?.chunks_exact(4).any(is_avif))
            .then_some("image/avif")
    } else {
        None
    }
}

/// Read an image file from an arbitrary filesystem path (e.g. copied via Explorer).
/// Only allows recognized image extensions and enforces a ~7.5 MB raw / ~10 MB base64
/// size limit (`MAX_IMAGE_READ_SIZE`).
/// Blocks UNC/network paths and system directories for defense-in-depth.
#[tauri::command]
pub async fn read_clipboard_image_file(path: String) -> Result<ClipboardImageFile, AppError> {
    use base64::Engine;

    let trimmed = path.trim();

    // Block UNC/network paths
    if trimmed.starts_with("\\\\") || trimmed.starts_with("//") {
        return Err(AppError::Validation(
            "Network paths are not supported".to_string(),
        ));
    }

    let file_path = std::path::Path::new(trimmed);

    // Canonicalize to resolve .., symlinks, junctions — prevents traversal
    let canonical = file_path
        .canonicalize()
        .map_err(|_| AppError::Validation("File not found".to_string()))?;

    // Strip \\?\ prefix added by Windows canonicalize
    let canonical_str = canonical.to_string_lossy().to_lowercase();
    let clean_str = canonical_str
        .strip_prefix("\\\\?\\")
        .unwrap_or(&canonical_str);

    // Block system directories — reuse the canonical list from validation.rs
    for blocked in crate::validation::BLOCKED_DIRS {
        if clean_str.starts_with(blocked) {
            return Err(AppError::Validation(
                "Access denied: system directory".to_string(),
            ));
        }
    }

    if !canonical.is_file() {
        return Err(AppError::Validation("Not a file".to_string()));
    }

    let ext = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if !IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(AppError::Validation(
            "Not a recognized image file type".to_string(),
        ));
    }

    let meta = fs::metadata(&canonical)?;
    if meta.len() > MAX_IMAGE_READ_SIZE {
        return Err(AppError::Validation("Image file too large".to_string()));
    }

    let bytes = fs::read(&canonical)?;
    let mime = image_mime(&bytes)
        .ok_or_else(|| AppError::Validation("Unrecognized image signature".to_string()))?;
    Ok(ClipboardImageFile {
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        mime,
    })
}

#[tauri::command]
pub async fn read_image_base64(app: tauri::AppHandle, path: String) -> Result<String, AppError> {
    use base64::Engine;
    let validated = super::validate_image_path(&app, &path)?;
    let meta = fs::metadata(&validated)?;
    if meta.len() > MAX_IMAGE_READ_SIZE {
        return Err(AppError::Validation("Image file too large".to_string()));
    }
    let bytes = fs::read(&validated)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[derive(serde::Serialize)]
pub struct ImageThumbnail {
    src: String,
    width: u32,
    height: u32,
}

fn image_thumbnail(
    img: image::DynamicImage,
    max_width: u32,
    max_height: Option<u32>,
) -> Result<ImageThumbnail, String> {
    use base64::Engine;

    let (width, height) = (img.width(), img.height());
    let max_width = max_width.clamp(32, 512);
    let box_height = max_height.unwrap_or(max_width).clamp(32, 512);
    // Center-crop before downsampling. A portrait needs the same pixel
    // width as a panorama, even when only a narrow slice is visible.
    let resized = if max_height.is_some() {
        let crop_width = (u64::from(height) * u64::from(max_width) / u64::from(box_height))
            .clamp(1, u64::from(width)) as u32;
        let crop_height = (u64::from(width) * u64::from(box_height) / u64::from(max_width))
            .clamp(1, u64::from(height)) as u32;
        img.crop_imm(
            (width - crop_width) / 2,
            (height - crop_height) / 2,
            crop_width,
            crop_height,
        )
        .thumbnail_exact(max_width, box_height)
    } else {
        img.thumbnail(max_width, box_height)
    };
    let mut out = std::io::Cursor::new(Vec::new());
    resized
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| format!("encode: {e}"))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(out.into_inner());
    Ok(ImageThumbnail {
        src: format!("data:image/png;base64,{b64}"),
        width,
        height,
    })
}

/// Return a PNG thumbnail and the original image dimensions. Without a height,
/// preserve the square bounding box used by generic thumbnail callers.
#[tauri::command]
pub async fn read_image_thumbnail(
    app: tauri::AppHandle,
    path: String,
    max_dim: u32,
    max_height: Option<u32>,
) -> Result<ImageThumbnail, AppError> {
    let validated = super::validate_image_path(&app, &path)?;
    let meta = fs::metadata(&validated)?;
    if meta.len() > MAX_IMAGE_READ_SIZE {
        return Err(AppError::Validation("Image file too large".to_string()));
    }
    let path_str = validated.to_string_lossy().into_owned();

    tauri::async_runtime::spawn_blocking(move || {
        let img = image::open(&path_str).map_err(|e| format!("open: {e}"))?;
        image_thumbnail(img, max_dim, max_height)
    })
    .await
    .map_err(|e| AppError::Other(format!("join: {e}")))?
    .map_err(AppError::Other)
}

pub(crate) fn viewer_dir() -> PathBuf {
    // Keep development and smoke runs separate from the installed app.
    std::env::temp_dir().join(format!("{}.view", crate::build_profile::identifier()))
}

pub(crate) fn clean_viewer_copies(dir: &Path) {
    if !fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_dir()) {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if entry
            .file_name()
            .to_str()
            .and_then(|name| name.strip_suffix(".png"))
            .is_some_and(|id| id.parse::<i64>().is_ok())
        {
            if let Err(e) = fs::remove_file(entry.path()) {
                warn!(error = %e, "failed to remove temporary viewer image");
            }
        }
    }
}

fn viewer_image_path(conn: &rusqlite::Connection, id: i64) -> Result<String, AppError> {
    Ok(conn.query_row(
        "SELECT image_path FROM clipboard_items
         WHERE id = ?1 AND pending_delete IS NULL AND content_type = 'image' AND image_path IS NOT NULL",
        [id],
        |row| row.get(0),
    )?)
}

fn copy_for_viewer(images: &Path, path: &str, dir: &Path, id: i64) -> Result<PathBuf, AppError> {
    use std::io::Write;

    let source =
        crate::validation::validate_image_path(images, path).map_err(AppError::Security)?;
    if fs::metadata(&source)?.len() > MAX_IMAGE_READ_SIZE {
        return Err(AppError::Validation("Image file too large".into()));
    }
    let bytes = fs::read(&source)?;
    verify_png_magic(&bytes)?;
    fs::create_dir_all(dir)?;
    if !fs::symlink_metadata(dir)?.is_dir()
        || dir.canonicalize()?.starts_with(images.canonicalize()?)
    {
        return Err(AppError::Security("Invalid viewer directory".into()));
    }
    let copy = dir.join(format!("{id}.png"));
    // Replace the directory entry, never write through a pre-existing link.
    match fs::remove_file(&copy) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
        _ => {}
    }
    fs::File::create_new(&copy)?.write_all(&bytes)?;
    Ok(copy)
}

#[tauri::command]
pub async fn open_image_external(app: tauri::AppHandle, id: i64) -> Result<(), AppError> {
    let handle = app.clone();
    let copy = tauri::async_runtime::spawn_blocking(move || {
        let path = super::with_db(&handle, |conn| viewer_image_path(conn, id))?;
        copy_for_viewer(&super::get_images_dir(&handle)?, &path, &viewer_dir(), id)
    })
    .await
    .map_err(|e| AppError::Other(format!("Image copy task failed: {e}")))??;
    run_shell_action(app, move || {
        tauri_plugin_opener::open_path(copy, None::<&str>)
            .map_err(|e| AppError::Other(e.to_string()))
    })
    .await
}

#[tauri::command]
pub async fn show_in_explorer(app: tauri::AppHandle, path: String) -> Result<(), AppError> {
    let validated = super::validate_image_path(&app, &path)?;
    run_shell_action(app, move || reveal_image_path(&validated)).await
}

async fn run_shell_action(
    app: tauri::AppHandle,
    action: impl FnOnce() -> Result<(), AppError> + Send + 'static,
) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        let (done, mut result) = tauri::async_runtime::channel(1);
        let app_handle = app.clone();
        // Shell actions need COM and permission to transfer foreground. Use
        // Tauri's OLE-initialized UI thread, releasing the no-focus lock first.
        app.run_on_main_thread(move || {
            let outcome = (|| {
                let win = app_handle
                    .get_webview_window("main")
                    .ok_or_else(|| AppError::Other("Main window unavailable".into()))?;
                let mode = *app_handle.state::<crate::CurrentWindowMode>().0.lock();
                reveal_with_handoff(
                    mode,
                    || crate::window::activate_no_focus_window(&win),
                    action,
                    || crate::window::hide_and_clear_state(&win),
                )
            })();
            let _ = done.try_send(outcome);
        })
        .map_err(|error| AppError::Other(error.to_string()))?;
        result
            .recv()
            .await
            .ok_or_else(|| AppError::Other("Shell handoff interrupted".into()))?
    }
    #[cfg(not(target_os = "windows"))]
    {
        action()
    }
}

#[cfg(not(target_os = "windows"))]
fn reveal_image_path(validated: &Path) -> Result<(), AppError> {
    if let Some(parent) = validated.parent() {
        tauri_plugin_opener::open_path(parent, None::<&str>)
            .map_err(|e| AppError::Other(e.to_string()))?;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn reveal_with_handoff(
    mode: crate::WindowMode,
    activate: impl FnOnce(),
    reveal: impl FnOnce() -> Result<(), AppError>,
    hide: impl FnOnce(),
) -> Result<(), AppError> {
    if mode != crate::WindowMode::Pinned {
        activate();
    }
    reveal()?;
    if mode != crate::WindowMode::Pinned {
        hide();
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn reveal_image_path(validated: &std::path::Path) -> Result<(), AppError> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{ILCreateFromPathW, ILFree, SHOpenFolderAndSelectItems};

    // Strip \\?\ prefix — shell APIs (ILCreateFromPathW) don't support extended paths
    let path_str = validated.to_string_lossy();
    let clean = if let Some(stripped) = path_str.strip_prefix("\\\\?\\") {
        stripped
    } else {
        &path_str
    };
    let wide: Vec<u16> = clean.encode_utf16().chain(std::iter::once(0)).collect();

    // SAFETY: `wide` is a NUL-terminated UTF-16 path string that outlives
    // the block; ILCreateFromPathW either returns a valid PIDL or null
    // (checked immediately); ILFree takes ownership of the PIDL returned by
    // ILCreateFromPathW — no double-free because pidl is not used after ILFree.
    unsafe {
        let pidl = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
        if pidl.is_null() {
            return Err(AppError::Other("Failed to resolve path".to_string()));
        }
        let hr = SHOpenFolderAndSelectItems(pidl, None, 0);
        ILFree(Some(pidl));
        hr.map_err(|e| AppError::Other(format!("SHOpenFolderAndSelectItems: {}", e)))?;
    }
    Ok(())
}

#[tauri::command]
pub async fn ocr_image(app: tauri::AppHandle, path: String) -> Result<String, AppError> {
    let validated = super::validate_image_path(&app, &path)?;
    let abs_path = validated.to_string_lossy().to_string();
    // Strip \\?\ prefix that Windows canonicalize() adds — WinRT StorageFile rejects it
    let clean_path = abs_path
        .strip_prefix(r"\\?\")
        .unwrap_or(&abs_path)
        .to_string();
    // Run blocking WinRT OCR on a dedicated thread to avoid blocking the IPC thread
    tauri::async_runtime::spawn_blocking(move || crate::ocr::recognize_text(&clean_path))
        .await
        .map_err(|e| AppError::Other(format!("OCR task failed: {}", e)))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn viewer_resolves_only_live_image_clips_by_id() {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        conn.execute(
            "INSERT INTO clipboard_items (id, content, content_hash, content_type, image_path, pending_delete)
             VALUES (1, 'img', 'a', 'image', 'clip.png', NULL),
                    (2, 'txt', 'b', 'text', 'clip.png', NULL),
                    (3, 'img', 'c', 'image', 'clip.png', 'token'),
                    (4, 'img', 'd', 'image', NULL, NULL)",
            [],
        )
        .unwrap();
        assert_eq!(viewer_image_path(&conn, 1).unwrap(), "clip.png");
        for id in 2..=5 {
            assert!(viewer_image_path(&conn, id).is_err());
        }
    }

    #[test]
    fn viewer_replaces_only_the_copy_and_cleans_up_on_restart() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        let view = dir.path().join("view");
        let original = images.join("2026-04").join("abc.png");
        fs::create_dir_all(original.parent().unwrap()).unwrap();
        fs::write(&original, PNG_MAGIC).unwrap();
        let prepare = || copy_for_viewer(&images, original.to_str().unwrap(), &view, 42).unwrap();
        let copy = prepare();
        assert_eq!(copy, view.join("42.png"));
        assert_eq!(fs::read(&copy).unwrap(), PNG_MAGIC);
        fs::write(&copy, b"edit").unwrap();
        assert_eq!(fs::read(prepare()).unwrap(), PNG_MAGIC);
        fs::remove_file(&copy).unwrap();
        // Even an existing hard link to history must be replaced, not truncated.
        fs::hard_link(&original, &copy).unwrap();
        fs::write(prepare(), b"another edit").unwrap();
        assert_eq!(fs::read(&original).unwrap(), PNG_MAGIC);
        let unrelated = view.join("other.png");
        fs::write(&unrelated, b"unrelated").unwrap();
        clean_viewer_copies(&view);
        assert!(!copy.exists());
        assert!(unrelated.exists());
        assert!(original.exists());
    }

    #[test]
    fn viewer_rejects_missing_outside_or_invalid_images_and_history_destinations() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        let view = dir.path().join("view");
        fs::create_dir(&images).unwrap();
        fs::write(dir.path().join("outside.png"), PNG_MAGIC).unwrap();
        fs::write(images.join("bad.png"), b"not an image").unwrap();
        for name in ["missing.png", "../outside.png", "bad.png"] {
            let path = images.join(name);
            assert!(copy_for_viewer(&images, path.to_str().unwrap(), &view, 1).is_err());
        }
        assert!(!view.exists());
        let original = images.join("1.png");
        fs::write(&original, PNG_MAGIC).unwrap();
        assert!(copy_for_viewer(&images, original.to_str().unwrap(), &images, 1).is_err());
        assert_eq!(fs::read(original).unwrap(), PNG_MAGIC);
    }

    #[test]
    fn direct_delete_preserves_images_during_undo() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("0123456789abcdef.png");
        fs::write(&path, b"image").unwrap();
        let path = path.to_str().unwrap();
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(&mut conn).unwrap();
        conn.execute(
            "INSERT INTO clipboard_items (content, content_hash, image_path, pending_delete)
             VALUES ('img', 'hash', ?1, 'token')",
            [path],
        )
        .unwrap();
        assert!(delete_image_core(&conn, dir.path(), path).is_err());
        conn.execute("UPDATE clipboard_items SET pending_delete = NULL", [])
            .unwrap();
        assert!(delete_image_core(&conn, dir.path(), path).is_err());
        assert_eq!(fs::read(path).unwrap(), b"image");
        conn.execute("DELETE FROM clipboard_items", []).unwrap();
        delete_image_core(&conn, dir.path(), path).unwrap();
    }

    #[test]
    fn list_thumbnail_preserves_source_dimensions_and_bounds_png() {
        use base64::Engine;
        for (width, height) in [(256, 256), (128, 600), (640, 360), (1280, 128)] {
            let img = image::DynamicImage::new_rgba8(width, height);
            let thumb = image_thumbnail(img, 96, Some(64)).unwrap();
            assert_eq!((thumb.width, thumb.height), (width, height));
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(thumb.src.strip_prefix("data:image/png;base64,").unwrap())
                .unwrap();
            let png = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png).unwrap();
            assert_eq!((png.width(), png.height()), (96, 64));
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn unpinned_reveal_activates_before_shell_and_hides_after_success() {
        for mode in [crate::WindowMode::Normal, crate::WindowMode::FollowCursor] {
            let events = std::cell::RefCell::new(Vec::new());
            reveal_with_handoff(
                mode,
                || events.borrow_mut().push("activate"),
                || {
                    events.borrow_mut().push("reveal");
                    Ok(())
                },
                || events.borrow_mut().push("hide"),
            )
            .unwrap();
            assert_eq!(*events.borrow(), ["activate", "reveal", "hide"]);
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn pinned_reveal_preserves_the_popup() {
        reveal_with_handoff(
            crate::WindowMode::Pinned,
            || panic!("pinned focus behavior must not change"),
            || Ok(()),
            || panic!("pinned popup must stay visible"),
        )
        .unwrap();
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn failed_reveal_keeps_the_popup_visible_for_the_error() {
        let err = reveal_with_handoff(
            crate::WindowMode::Normal,
            || {},
            || Err(AppError::Other("Shell failure".into())),
            || panic!("error toast must remain visible"),
        )
        .unwrap_err();
        assert!(err.to_string().contains("Shell failure"));
    }

    /// Helper: run async fn in a blocking context (no tokio dev-dependency needed).
    fn block_on<F: std::future::Future>(f: F) -> F::Output {
        tauri::async_runtime::block_on(f)
    }

    // --- read_clipboard_image_file tests ---

    #[test]
    fn clipboard_image_rejects_unc_path() {
        let err = block_on(read_clipboard_image_file(
            "\\\\server\\share\\img.png".to_string(),
        ))
        .unwrap_err();
        assert!(err.to_string().contains("Network paths"));
    }

    #[test]
    fn clipboard_image_rejects_unc_forward_slash() {
        let err = block_on(read_clipboard_image_file(
            "//server/share/img.png".to_string(),
        ))
        .unwrap_err();
        assert!(err.to_string().contains("Network paths"));
    }

    #[test]
    fn clipboard_image_rejects_nonexistent() {
        let err = block_on(read_clipboard_image_file(
            "C:\\nonexistent_dir_12345\\photo.png".to_string(),
        ))
        .unwrap_err();
        assert!(err.to_string().contains("File not found"));
    }

    #[test]
    fn clipboard_image_rejects_system_dir() {
        // C:\Windows\Web\Wallpaper may or may not exist — either way should fail
        let err = block_on(read_clipboard_image_file(
            "C:\\Windows\\Web\\Wallpaper\\Windows\\img0.jpg".to_string(),
        ));
        assert!(err.is_err());
    }

    #[test]
    fn clipboard_image_rejects_non_image_extension() {
        let dir = tempfile::tempdir().unwrap();
        let txt = dir.path().join("image.txt");
        fs::write(&txt, PNG_MAGIC).unwrap();

        let err =
            block_on(read_clipboard_image_file(txt.to_string_lossy().to_string())).unwrap_err();
        assert!(err.to_string().contains("Not a recognized image file type"));
    }

    #[test]
    fn clipboard_image_rejects_traversal() {
        let dir = std::env::temp_dir().join("cliptest_traverse");
        std::fs::create_dir_all(&dir).ok();
        let evil_path = format!("{}\\..\\..\\Windows\\System32\\cmd.exe", dir.display());

        let err = block_on(read_clipboard_image_file(evil_path));
        assert!(err.is_err());

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn clipboard_image_returns_original_bytes_and_detected_mime() {
        use base64::Engine;

        let dir = tempfile::tempdir().unwrap();
        let cases: &[(&str, &[u8], &str)] = &[
            ("png", b"\x89PNG\r\n\x1a\n", "image/png"),
            ("JpG", b"\xff\xd8\xff\xe0", "image/jpeg"),
            ("jpeg", b"\xff\xd8\xff\xe1", "image/jpeg"),
            ("webp", b"RIFF\x04\0\0\0WEBP", "image/webp"),
            ("gif", b"GIF87a", "image/gif"),
            ("GIF", b"GIF89a", "image/gif"),
            ("bmp", b"BM\0\0", "image/bmp"),
            ("avif", b"\0\0\0\x10ftypavif\0\0\0\0", "image/avif"),
            ("AVIF", b"\0\0\0\x14ftypmif1\0\0\0\0avif", "image/avif"),
            ("png", b"GIF89a", "image/gif"),
        ];
        for (index, &(ext, bytes, mime)) in cases.iter().enumerate() {
            let path = dir.path().join(format!("image-{index}.{ext}"));
            fs::write(&path, bytes).unwrap();
            let file = block_on(read_clipboard_image_file(path.to_string_lossy().into())).unwrap();
            assert_eq!(file.mime, mime);
            assert_eq!(
                file.base64,
                base64::engine::general_purpose::STANDARD.encode(bytes)
            );
        }
    }

    #[test]
    fn clipboard_image_rejects_wrong_content() {
        let dir = tempfile::tempdir().unwrap();
        for (name, bytes) in [
            ("image.png", b"fake png content".as_slice()),
            ("image.jpg", b"\xff\xd8"),
            ("image.webp", b"RIFF\x04\0\0\0WAVE"),
            ("image.avif", b"\0\0\0\x10ftypheic\0\0\0\0avif"),
        ] {
            let path = dir.path().join(name);
            fs::write(&path, bytes).unwrap();
            let err =
                block_on(read_clipboard_image_file(path.to_string_lossy().into())).unwrap_err();
            assert!(err.to_string().contains("image signature"));
        }
    }

    #[test]
    fn clipboard_image_rejects_oversized_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("large.png");
        fs::write(&path, PNG_MAGIC).unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(MAX_IMAGE_READ_SIZE + 1)
            .unwrap();
        let err = block_on(read_clipboard_image_file(path.to_string_lossy().into())).unwrap_err();
        assert!(err.to_string().contains("too large"));
    }

    #[test]
    fn clipboard_image_rejects_empty_path() {
        let err = block_on(read_clipboard_image_file("".to_string())).unwrap_err();
        assert!(err.to_string().contains("File not found"));
    }

    // --- verify_png_magic tests ---

    #[test]
    fn verify_png_magic_accepts_valid_signature() {
        let png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0xDE, 0xAD];
        assert!(verify_png_magic(&png).is_ok());
    }

    #[test]
    fn verify_png_magic_rejects_jpeg_soi() {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46];
        let err = verify_png_magic(&jpeg).unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));
    }

    #[test]
    fn verify_png_magic_rejects_webp_riff() {
        let webp = *b"RIFF\x00\x00\x00\x00WEBPVP8 ";
        assert!(verify_png_magic(&webp).is_err());
    }

    #[test]
    fn verify_png_magic_rejects_gif() {
        let gif = *b"GIF89a\x00\x00";
        assert!(verify_png_magic(&gif).is_err());
    }

    #[test]
    fn verify_png_magic_rejects_bmp() {
        let bmp = *b"BM\x00\x00\x00\x00\x00\x00";
        assert!(verify_png_magic(&bmp).is_err());
    }

    #[test]
    fn verify_png_magic_rejects_too_short() {
        assert!(verify_png_magic(&[0x89, 0x50, 0x4E]).is_err());
    }

    #[test]
    fn verify_png_magic_rejects_empty() {
        assert!(verify_png_magic(&[]).is_err());
    }
}
