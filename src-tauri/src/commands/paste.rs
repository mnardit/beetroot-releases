//! SendInput-based paste: clipboard write → suppress → hide → Ctrl+V. Timing-sensitive.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Serialize;
use tauri::Manager;
use tracing::info;

use crate::error::AppError;

#[cfg(target_os = "windows")]
mod clipboard_formats {
    use std::time::Duration;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{GetLastError, SetLastError, ERROR_SUCCESS, HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EnumClipboardFormats, GetClipboardData, GetClipboardFormatNameW,
        IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    // Windows takes ownership of each movable block only on a successful SetClipboardData.
    fn publish(format: u32, bytes: &[u8]) -> Result<(), String> {
        use windows::Win32::Foundation::{GlobalFree, HANDLE};
        use windows::Win32::System::DataExchange::SetClipboardData;
        use windows::Win32::System::Memory::{GlobalAlloc, GMEM_MOVEABLE, GMEM_ZEROINIT};
        // SAFETY: the locked block has exactly the requested capacity. Nothing
        // borrows it after unlock, including on the two failure paths.
        unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len())
                .map_err(|e| e.to_string())?;
            let data = GlobalLock(memory).cast::<u8>();
            if data.is_null() {
                let _ = GlobalFree(memory);
                return Err("Could not lock clipboard data".into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), data, bytes.len());
            let _ = GlobalUnlock(memory);
            if let Err(error) = SetClipboardData(format, HANDLE(memory.0)) {
                let _ = GlobalFree(memory);
                return Err(error.to_string());
            }
        }
        Ok(())
    }

    pub fn write(
        win: &tauri::WebviewWindow,
        formats: &[(u32, Vec<u8>)],
        source_sequence: Option<u32>,
    ) -> Result<u32, String> {
        use windows::Win32::System::DataExchange::{EmptyClipboard, GetClipboardOwner};
        let owner = crate::window::get_hwnd(win).ok_or("Missing clipboard owner")?;
        // SAFETY: use the live main window and close on the opening thread
        // even if the original plain-text read expired or a format failed.
        unsafe {
            open_with_retry(
                || OpenClipboard(owner).map_err(|e| e.to_string()),
                std::thread::sleep,
            )?;
            let result = (|| -> Result<(), String> {
                if let Some(sequence) = source_sequence {
                    super::verify_sequence(sequence, super::get_clipboard_sequence().ok())?;
                }
                EmptyClipboard().map_err(|e| e.to_string())?;
                for (format, bytes) in formats {
                    publish(*format, bytes)?;
                }
                Ok(())
            })();
            CloseClipboard().map_err(|e| e.to_string())?;
            result?;
            // Windows can add synthesized formats on close. Sample the final
            // sequence *before* checking ownership. Only this serialized UI
            // command publishes clipboard data with the main HWND.
            let sequence = super::get_clipboard_sequence().map_err(|e| e.to_string())?;
            if GetClipboardOwner().ok() != Some(owner) {
                return Err("Clipboard replaced during write".into());
            }
            Ok(sequence)
        }
    }

    pub fn prepare(
        text: Option<String>,
        html: Option<String>,
        image: Option<String>,
    ) -> Result<Vec<(u32, Vec<u8>)>, String> {
        use base64::Engine;
        const CF_UNICODETEXT: u32 = 13;
        const CF_DIB: u32 = 8;
        let registered = |name| {
            // SAFETY: callers supply static, nul-terminated format names.
            let format = unsafe { RegisterClipboardFormatW(name) };
            if format == 0 {
                return Err("Clipboard format unavailable".to_string());
            }
            Ok(format)
        };
        match (text, html, image) {
            (Some(text), html, None) => {
                let wide = text
                    .encode_utf16()
                    .chain([0])
                    .flat_map(u16::to_le_bytes)
                    .collect();
                let mut formats = vec![(CF_UNICODETEXT, wide)];
                if let Some(html) = html {
                    formats.push((registered(w!("HTML Format"))?, html.into_bytes()));
                }
                Ok(formats)
            }
            (None, None, Some(image)) => {
                let png = base64::engine::general_purpose::STANDARD
                    .decode(image)
                    .map_err(|e| e.to_string())?;
                // RGB produces the 40-byte BI_RGB header expected by CF_DIB readers.
                // Alpha stays intact in the separately published PNG.
                let pixels = image::load_from_memory_with_format(&png, image::ImageFormat::Png)
                    .map_err(|e| e.to_string())?
                    .into_rgb8();
                let mut bmp = std::io::Cursor::new(Vec::new());
                pixels
                    .write_to(&mut bmp, image::ImageFormat::Bmp)
                    .map_err(|e| e.to_string())?;
                // CF_DIB is the bitmap without the 14-byte BITMAPFILEHEADER.
                let mut dib = bmp.into_inner();
                dib.drain(..14);
                Ok(vec![(registered(w!("PNG"))?, png), (CF_DIB, dib)])
            }
            _ => Err("Invalid paste formats".into()),
        }
    }

    /// True when the owner set this permission format to 0. The format alone denies
    /// nothing: apps also set it to 1.
    ///
    /// # Safety
    /// The calling thread must have the clipboard open.
    unsafe fn denied(permission: PCWSTR) -> Result<bool, String> {
        let format = RegisterClipboardFormatW(permission);
        if format == 0 {
            return Err("clipboard permission format cannot be registered".into());
        }
        if IsClipboardFormatAvailable(format).is_err() {
            return Ok(false);
        }
        let handle = GetClipboardData(format)
            .map_err(|e| format!("clipboard permission is unreadable: {e}"))?;
        let memory = HGLOBAL(handle.0);
        if GlobalSize(memory) < std::mem::size_of::<u32>() {
            return Err("clipboard permission has an unexpected size".into());
        }
        let data = GlobalLock(memory) as *const u32;
        if data.is_null() {
            return Err("clipboard permission cannot be locked".into());
        }
        let allowed = data.read_unaligned();
        let _ = GlobalUnlock(memory);
        Ok(allowed == 0)
    }

    fn open_with_retry(
        mut open: impl FnMut() -> Result<(), String>,
        mut sleep: impl FnMut(Duration),
    ) -> Result<(), String> {
        for attempt in 0..3 {
            match open() {
                Ok(()) => return Ok(()),
                Err(error) if attempt == 2 => return Err(error),
                Err(_) => sleep(Duration::from_millis(25)),
            }
        }
        unreachable!()
    }

    fn read_format_names(
        mut next: impl FnMut(u32) -> Result<Option<u32>, String>,
        mut name: impl FnMut(u32) -> Result<String, String>,
    ) -> Result<Vec<String>, String> {
        let mut names = Vec::new();
        let mut previous = 0;
        while let Some(format) = next(previous)? {
            if format >= 0xc000 {
                names.push(name(format)?);
            }
            previous = format;
        }
        Ok(names)
    }

    /// A partial format list cannot establish the absence of exclusion markers.
    pub fn get_format_names() -> Result<Vec<String>, String> {
        // SAFETY: all calls use the same thread-owned open interval and no borrowed data
        // survives it. CloseClipboard is called even if enumeration or name lookup fails.
        unsafe {
            open_with_retry(
                || OpenClipboard(HWND::default()).map_err(|e| format!("OpenClipboard failed: {e}")),
                std::thread::sleep,
            )?;
            let result = read_format_names(
                |previous| {
                    SetLastError(ERROR_SUCCESS);
                    let format = EnumClipboardFormats(previous);
                    if format != 0 {
                        return Ok(Some(format));
                    }
                    let error = GetLastError();
                    if error != ERROR_SUCCESS {
                        return Err(format!("EnumClipboardFormats failed: {error:?}"));
                    }
                    Ok(None)
                },
                |format| {
                    let mut buf = [0u16; 256];
                    let len = GetClipboardFormatNameW(format, &mut buf);
                    if len == 0 {
                        return Err("GetClipboardFormatNameW failed".into());
                    }
                    Ok(String::from_utf16_lossy(&buf[..len as usize]))
                },
            )
            .and_then(|mut names| {
                // Matched in `clipboard-capture.ts`.
                if denied(w!("CanIncludeInClipboardHistory"))? {
                    names.push("CanIncludeInClipboardHistory=0".into());
                }
                // Capture ignores this one, so an unreadable value must not stop it.
                if denied(w!("CanUploadToCloudClipboard")).unwrap_or(true) {
                    names.push("CanUploadToCloudClipboard=0".into());
                }
                Ok(names)
            });
            let _ = CloseClipboard();
            result
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn png_keeps_alpha_and_dib_uses_a_24_bit_info_header() {
            use base64::Engine;
            let mut png = std::io::Cursor::new(Vec::new());
            image::RgbaImage::from_pixel(1, 1, image::Rgba([1, 2, 3, 128]))
                .write_to(&mut png, image::ImageFormat::Png)
                .unwrap();
            let encoded = base64::engine::general_purpose::STANDARD.encode(png.get_ref());
            let formats = prepare(None, None, Some(encoded)).unwrap();
            assert_eq!(formats[0].1, png.into_inner());
            let (format, dib) = &formats[1];
            assert_eq!(*format, 8);
            assert_eq!(&dib[..4], &40u32.to_le_bytes());
            assert_eq!(&dib[14..16], &24u16.to_le_bytes());
            assert_eq!(&dib[16..20], &0u32.to_le_bytes());
            assert_eq!(&dib[40..], &[3, 2, 1, 0]); // BGR and row padding
        }

        #[test]
        fn transient_clipboard_owner_lock_is_retried_before_enumeration() {
            let mut attempts = 0;
            let mut delays = Vec::new();
            open_with_retry(
                || {
                    attempts += 1;
                    if attempts < 3 {
                        Err("busy".into())
                    } else {
                        Ok(())
                    }
                },
                |duration| delays.push(duration),
            )
            .unwrap();
            assert_eq!(attempts, 3);
            assert_eq!(delays, [Duration::from_millis(25); 2]);
        }

        #[test]
        fn persistent_clipboard_lock_remains_fail_closed_and_bounded() {
            let mut attempts = 0;
            let result = open_with_retry(
                || {
                    attempts += 1;
                    Err("busy".into())
                },
                |_| {},
            );
            assert_eq!(attempts, 3);
            assert_eq!(result, Err("busy".into()));
        }

        #[test]
        fn incomplete_enumeration_cannot_authorize_capture() {
            let result = read_format_names(
                |previous| {
                    if previous == 0 {
                        Ok(Some(0xc001))
                    } else {
                        Err("enumeration failed".into())
                    }
                },
                |_| Ok("ordinary format".into()),
            );
            assert_eq!(result, Err("enumeration failed".into()));
        }

        #[test]
        fn unreadable_registered_name_cannot_be_omitted() {
            let result = read_format_names(
                |previous| {
                    if previous == 0 {
                        Ok(Some(0xc001))
                    } else {
                        Ok(None)
                    }
                },
                |_| Err("name failed".into()),
            );
            assert_eq!(result, Err("name failed".into()));
        }

        #[test]
        fn complete_formats_preserve_registered_names_only() {
            let result = read_format_names(
                |previous| {
                    Ok(match previous {
                        0 => Some(13),
                        13 => Some(0xc001),
                        _ => None,
                    })
                },
                |format| {
                    assert_eq!(format, 0xc001);
                    Ok("Clipboard Viewer Ignore".into())
                },
            );
            assert_eq!(result.unwrap(), ["Clipboard Viewer Ignore"]);
        }

        /// Retain the IPC error contract without opening the real clipboard.
        #[test]
        fn signature_returns_result() {
            let _: fn() -> Result<Vec<String>, String> = get_format_names;
        }
    }
}

#[cfg(target_os = "windows")]
mod win_paste {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY, VK_CONTROL, VK_V,
    };

    fn key(vk: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: crate::keyboard_hook::PASTE_TAG,
                },
            },
        }
    }

    /// Simulates a Ctrl+V keystroke using the Windows `SendInput` API.
    ///
    /// The array is serialized, but still inherits the user's held modifiers.
    /// The caller must use the bounded physical-key/foreground decision boundary.
    pub fn simulate_ctrl_v(sequence: u32) -> Result<(), String> {
        let inputs = [
            key(VK_CONTROL, KEYBD_EVENT_FLAGS(0)),
            key(VK_V, KEYBD_EVENT_FLAGS(0)),
            key(VK_V, KEYEVENTF_KEYUP),
            key(VK_CONTROL, KEYEVENTF_KEYUP),
        ];
        super::verify_sequence(sequence, super::get_clipboard_sequence().ok())?;
        // SAFETY: `inputs` is a valid array of initialized INPUT structs; cbSize
        // matches the system layout.
        let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
        if sent != inputs.len() as u32 {
            return Err(format!(
                "SendInput delivered {sent}/{} events",
                inputs.len()
            ));
        }
        Ok(())
    }

    #[cfg(test)]
    mod simulate_ctrl_v_tests {
        use super::*;

        // Compile-time signature lock — does NOT call simulate_ctrl_v at
        // runtime, since the real function dispatches Ctrl+V via SendInput
        // and would paste the dev machine's clipboard into whichever window
        // happens to have focus during `cargo test`. Coercing the function
        // pointer to its expected type catches accidental signature changes
        // (e.g. dropping the Result, changing the error variant) at the same
        // moment as a regular cargo build, without the side effect.
        #[cfg(target_os = "windows")]
        #[test]
        fn simulate_ctrl_v_signature_is_result() {
            let _f: fn(u32) -> Result<(), String> = simulate_ctrl_v;
        }
    }
}

fn verify_sequence(expected: u32, current: Option<u32>) -> Result<(), String> {
    if expected == 0 || current != Some(expected) {
        return Err("Clipboard changed or unavailable".into());
    }
    Ok(())
}

#[test]
fn only_the_verified_nonzero_clipboard_can_be_pasted() {
    assert!(verify_sequence(42, Some(42)).is_ok());
    for (expected, current) in [(42, Some(43)), (42, None), (0, Some(0)), (42, Some(0))] {
        assert!(verify_sequence(expected, current).is_err());
    }
}

#[test]
fn replacement_during_modifier_wait_never_injects() {
    use std::cell::Cell;
    let current = Cell::new(Some(42));
    let result = inject_when_ready(
        || current.get() == Some(42),
        || true,
        || Duration::ZERO,
        |_| current.set(Some(43)),
        || {
            verify_sequence(42, current.get())?;
            panic!("cannot paste the replacement")
        },
    );
    assert!(result.is_err());
}

// The clipboard plugin closes before returning and cannot identify its own
// write. Automatic paste needs the final sequence verified against the owner.
#[tauri::command]
pub async fn write_paste_clipboard(
    window: tauri::WebviewWindow,
    generation: Option<u64>,
    request_id: Option<u64>,
    source_sequence: Option<u32>,
    text: Option<String>,
    html: Option<String>,
    image: Option<String>,
) -> Result<u32, String> {
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(move || {
        let formats = clipboard_formats::prepare(text, html, image)?;
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        // Serialize the actual write with clipboard plugin access on the UI thread.
        window
            .app_handle()
            .clone()
            .run_on_main_thread(move || {
                let write = || clipboard_formats::write(&window, &formats, source_sequence);
                let result = match (generation, request_id, source_sequence) {
                    (Some(id), None, None)
                        if id == crate::NOFOCUS_GENERATION.load(Ordering::SeqCst) =>
                    {
                        write()
                    }
                    (None, Some(id), Some(_)) => {
                        // Prevent a newer hotkey from superseding us during the write.
                        let plain = crate::hotkey::PLAIN_TARGET.lock();
                        if plain.pending(id) {
                            write()
                        } else {
                            Err("Superseded plain-text paste".into())
                        }
                    }
                    _ => Err("Stale paste request".into()),
                };
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())?
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "windows"))]
    Err("Clipboard sequence unavailable".into())
}

/// Result of paste: "pasted" if Ctrl+V was sent, "copied" if no current
/// target can be verified or the user's held modifiers prevent safe injection.
#[derive(Serialize)]
pub struct PasteResult {
    pub status: String,
}

#[tauri::command]
pub async fn paste_selected_item(
    app: tauri::AppHandle,
    generation: Option<u64>,
    request_id: Option<u64>,
    sequence: u32,
) -> Result<PasteResult, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        paste_selected_item_inner(app, generation, request_id, sequence)
    })
    .await
    .map_err(|error| AppError::Other(error.to_string()))?
}

#[cfg(any(test, target_os = "windows"))]
fn hide_for_plain_paste(visible: bool, pinned: bool, own_target: bool) -> bool {
    visible && !pinned && !own_target
}

#[cfg(any(test, target_os = "windows"))]
fn paste_session_current(expected: u64, current: u64, hid: bool, visible: bool) -> bool {
    // Only our own hide may have advanced the session since the gesture.
    current == expected.wrapping_add(u64::from(hid)) && (!hid || !visible)
}

#[test]
fn plain_paste_preserves_hidden_pinned_and_self_targets() {
    assert!(hide_for_plain_paste(true, false, false));
    assert!(!hide_for_plain_paste(false, false, false));
    assert!(!hide_for_plain_paste(true, true, false));
    assert!(!hide_for_plain_paste(true, false, true));
    for visible in [true, false] {
        assert!(paste_session_current(7, 7, false, visible));
        assert!(!paste_session_current(7, 8, false, visible));
    }
    assert!(paste_session_current(7, 8, true, false));
    assert!(!paste_session_current(7, 8, true, true));
    assert!(!paste_session_current(7, 9, true, false));
}

fn paste_selected_item_inner(
    app: tauri::AppHandle,
    generation: Option<u64>,
    request_id: Option<u64>,
    sequence: u32,
) -> Result<PasteResult, AppError> {
    let copied = PasteResult {
        status: "copied".into(),
    };
    #[cfg(target_os = "windows")]
    let (expected, target) = if let Some(expected) = generation {
        (
            expected,
            *app.state::<crate::PreviousForegroundWindow>().0.lock(),
        )
    } else if let Some(plain) =
        request_id.and_then(|id| crate::hotkey::PLAIN_TARGET.lock().take(id))
    {
        plain
    } else {
        return Ok(copied);
    };

    let hid = if let Some(win) = app.get_webview_window("main") {
        // This function runs on a blocking worker. Complete the native handoff on
        // the window's UI thread before waiting for modifiers or sending input.
        let (done, hidden) = std::sync::mpsc::sync_channel(1);
        app.run_on_main_thread(move || {
            // Keep the popup visible for the existing copied toast. Restoring only
            // Explorer's top-level HWND cannot revive a closed F2 edit control.
            #[cfg(target_os = "windows")]
            {
                let current = *win
                    .app_handle()
                    .state::<crate::PreviousForegroundWindow>()
                    .0
                    .lock();
                let now = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
                let visible = crate::WINDOW_VISIBLE.load(Ordering::SeqCst);
                let valid = if generation.is_some() {
                    target.is_current(expected, now, current, visible)
                } else {
                    expected == now && request_id == Some(crate::hotkey::PLAIN_TARGET.lock().id)
                };
                if !valid
                    || !target.is_alive(is_window_alive)
                    || generation.is_some_and(crate::keyboard_hook::enter_expired)
                {
                    let _ = done.send(None);
                    return;
                }
                if generation.is_none() {
                    // A temporary topmost boost is not a user pin.
                    let mode = win.app_handle().state::<crate::CurrentWindowMode>();
                    let pinned = *mode.0.lock() == crate::WindowMode::Pinned;
                    let own_target = crate::window::get_hwnd(&win)
                        .is_some_and(|hwnd| hwnd.0 as isize == target.window);
                    if !hide_for_plain_paste(visible, pinned, own_target) {
                        let _ = done.send(Some(false));
                        return;
                    }
                }
                crate::window::hide_with_target(&win, Some(target.window));
            }
            #[cfg(not(target_os = "windows"))]
            crate::window::hide_and_clear_state(&win);
            let _ = done.send(Some(true));
        })
        .map_err(|error| AppError::Other(error.to_string()))?;
        let Some(hid) = hidden
            .recv()
            .map_err(|error| AppError::Other(error.to_string()))?
        else {
            info!("paste expired or target unavailable; keeping copied feedback visible");
            return Ok(copied);
        };
        hid
    } else {
        return Ok(copied);
    };

    // Wait for the target window to regain focus after our window hides
    std::thread::sleep(Duration::from_millis(50));

    #[cfg(target_os = "windows")]
    {
        let started = std::time::Instant::now();
        let paste = || {
            inject_when_ready(
                physical_modifiers_down,
                || {
                    paste_session_current(
                        expected,
                        crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
                        hid,
                        crate::WINDOW_VISIBLE.load(Ordering::SeqCst),
                    ) && target_ready(
                        target,
                        is_window_alive,
                        crate::window::focused_control,
                        current_foreground_hwnd,
                    ) && request_id.is_none_or(|id| id == crate::hotkey::PLAIN_TARGET.lock().id)
                        && generation.is_none_or(crate::keyboard_hook::claim_injection)
                },
                || started.elapsed(),
                std::thread::sleep,
                || win_paste::simulate_ctrl_v(sequence),
            )
        };
        let pasted =
            crate::keyboard_hook::paste_with_replay(generation, paste).map_err(AppError::Other)?;
        if !pasted {
            info!("paste target or held modifiers unsafe; content remains copied");
            return Ok(PasteResult {
                status: "copied".into(),
            });
        }
    }

    Ok(PasteResult {
        status: "pasted".to_string(),
    })
}

/// Read both sides of modifiers that would change the meaning of Ctrl+V/navigation.
#[cfg(target_os = "windows")]
pub(crate) fn physical_modifiers_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_RCONTROL, VK_RMENU,
        VK_RSHIFT, VK_RWIN,
    };
    [
        VK_LCONTROL,
        VK_RCONTROL,
        VK_LSHIFT,
        VK_RSHIFT,
        VK_LMENU,
        VK_RMENU,
        VK_LWIN,
        VK_RWIN,
    ]
    .iter()
    // SAFETY: read-only key state query; high bit means physically held.
    .any(|key| unsafe { GetAsyncKeyState(key.0 as i32) < 0 })
}

/// Check if a window handle is still valid and visible.
#[cfg(target_os = "windows")]
pub(crate) fn is_window_alive(hwnd: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IsWindow, IsWindowVisible};
    let h = HWND(hwnd as *mut _);
    // SAFETY: IsWindow and IsWindowVisible accept any HWND value (including
    // stale/invalid ones) and safely return FALSE rather than crashing;
    // no pointer dereference or ownership transfer occurs.
    unsafe { IsWindow(h).as_bool() && IsWindowVisible(h).as_bool() }
}

/// Get the current foreground window HWND as isize. Returns 0 if none.
#[cfg(target_os = "windows")]
pub(crate) fn current_foreground_hwnd() -> isize {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    // SAFETY: GetForegroundWindow takes no arguments and always returns a valid
    // HWND (or null if no foreground window); casting the opaque pointer to
    // isize for storage is safe as we never dereference it.
    unsafe { GetForegroundWindow().0 as isize }
}

/// Decide whether to proceed with SendInput based on the saved target HWND
/// and the current foreground HWND. Returns true if it's safe to paste.
///
/// Decision matrix:
/// - prev_hwnd == 0: no target for this invocation (e.g. tray show).
///   Fail closed and copy-only; never inherit an earlier popup's target.
/// - prev_hwnd != 0, current_fg == 0: foreground is in transition (lock
///   screen, alt-tab in progress, focused app dying). Cannot prove the
///   target is still in front → fail closed and copy-only.
/// - prev_hwnd != 0, current_fg != 0: equality check.
#[cfg(target_os = "windows")]
fn should_paste_into_foreground(prev_hwnd: isize, current_fg: isize) -> bool {
    prev_hwnd != 0 && prev_hwnd == current_fg
}

#[cfg(target_os = "windows")]
fn target_ready(
    target: crate::window::PasteTarget,
    alive: impl Fn(isize) -> bool,
    focus: impl FnOnce(isize) -> isize,
    foreground: impl FnOnce() -> isize,
) -> bool {
    target.is_alive(alive)
        && target.matches_focus(focus(target.window))
        && should_paste_into_foreground(target.window, foreground())
}

// Must stay synchronous: the clipboard plugin reads and writes text on the main thread, and
// two threads of one process that use the clipboard at the same time can corrupt the heap.
#[tauri::command]
pub fn get_clipboard_formats() -> Result<Vec<String>, AppError> {
    #[cfg(target_os = "windows")]
    {
        clipboard_formats::get_format_names().map_err(AppError::Other)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[cfg(any(test, target_os = "windows"))]
fn inject_when_ready(
    mut modifiers_down: impl FnMut() -> bool,
    mut target_ready: impl FnMut() -> bool,
    mut elapsed: impl FnMut() -> Duration,
    mut sleep: impl FnMut(Duration),
    inject: impl FnOnce() -> Result<(), String>,
) -> Result<bool, String> {
    while modifiers_down() {
        if elapsed() >= Duration::from_millis(500) {
            return Ok(false);
        }
        sleep(Duration::from_millis(10));
    }
    if !target_ready() {
        return Ok(false);
    }
    inject()?;
    Ok(true)
}

#[tauri::command]
pub fn get_clipboard_sequence() -> Result<u32, AppError> {
    #[cfg(target_os = "windows")]
    {
        // SAFETY: no arguments or borrowed buffers; zero means unavailable, not identity.
        let sequence =
            unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
        if sequence == 0 {
            return Err(AppError::Other("Clipboard sequence unavailable".into()));
        }
        Ok(sequence)
    }
    #[cfg(not(target_os = "windows"))]
    Err(AppError::Other("Clipboard sequence unavailable".into()))
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "windows")]
    #[test]
    fn dismissed_target_cannot_be_restored_or_pasted_after_tray_reopen() {
        use crate::{window::PasteTarget, PreviousForegroundWindow};
        for edit in [0, 4] {
            let saved =
                PreviousForegroundWindow(parking_lot::Mutex::new(PasteTarget { window: 2, edit }));
            // Hide and non-hotkey show both invalidate the previous invocation.
            saved.clear();
            saved.clear();
            let target = *saved.0.lock();
            assert!(!crate::window::foreground::should_restore(
                1,
                target.window,
                true,
                1
            ));
            for foreground in [1, 2, 3] {
                let pasted = super::inject_when_ready(
                    || false,
                    || super::target_ready(target, |_| true, |_| edit, || foreground),
                    || std::time::Duration::ZERO,
                    |_| panic!("no held modifiers"),
                    || panic!("must not inject after a non-hotkey reopen"),
                )
                .unwrap();
                assert!(!pasted);
            }
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn fresh_hotkey_capture_after_dismissal_uses_the_new_application() {
        use crate::{window::PasteTarget, PreviousForegroundWindow};
        let saved =
            PreviousForegroundWindow(parking_lot::Mutex::new(PasteTarget { window: 2, edit: 4 }));
        saved.clear();
        *saved.0.lock() = PasteTarget { window: 3, edit: 5 };
        let target = *saved.0.lock();
        assert!(super::target_ready(
            target,
            |hwnd| [3, 5].contains(&hwnd),
            |_| 5,
            || 3
        ));
        assert!(!super::target_ready(
            target,
            |hwnd| [3, 5].contains(&hwnd),
            |_| 5,
            || 2
        ));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn target_readiness_requires_live_handles_matching_edit_and_foreground() {
        use crate::window::PasteTarget;
        for (target, live, focus, foreground, expected) in [
            (PasteTarget { window: 2, edit: 4 }, vec![2, 4], 4, 2, true),
            (PasteTarget { window: 2, edit: 4 }, vec![2], 4, 2, false),
            (PasteTarget { window: 2, edit: 4 }, vec![4], 4, 2, false),
            (PasteTarget { window: 2, edit: 4 }, vec![2, 4], 5, 2, false),
            (PasteTarget { window: 2, edit: 4 }, vec![2, 4], 0, 2, false),
            (PasteTarget { window: 2, edit: 4 }, vec![2, 4], 4, 3, false),
            (PasteTarget { window: 2, edit: 4 }, vec![2, 4], 4, 0, false),
            (PasteTarget { window: 2, edit: 0 }, vec![2], 5, 2, true),
            (PasteTarget::default(), vec![0], 0, 0, false),
        ] {
            assert_eq!(
                super::target_ready(
                    target,
                    |hwnd| live.contains(&hwnd),
                    |_| focus,
                    || foreground
                ),
                expected,
                "window={}, edit={}, live={live:?}, focus={focus}, foreground={foreground}",
                target.window,
                target.edit,
            );
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn target_readiness_short_circuits_before_later_native_queries() {
        use crate::window::PasteTarget;
        assert!(!super::target_ready(
            PasteTarget { window: 2, edit: 4 },
            |_| false,
            |_| panic!("closed window must not query its focus"),
            || panic!("closed window must not query foreground"),
        ));
        assert!(!super::target_ready(
            PasteTarget { window: 2, edit: 4 },
            |_| true,
            |_| 5,
            || panic!("changed Edit must short-circuit"),
        ));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn uncaptured_target_cannot_inject_into_any_foreground() {
        for foreground in [0, 1, 2] {
            let pasted = super::inject_when_ready(
                || false,
                || super::should_paste_into_foreground(0, foreground),
                || std::time::Duration::ZERO,
                |_| panic!("no held modifiers"),
                || panic!("uncaptured target must stay copy-only"),
            )
            .unwrap();
            assert!(!pasted);
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn held_modifiers_timeout_without_injection() {
        use std::cell::Cell;
        use std::time::Duration;
        let elapsed = Cell::new(Duration::ZERO);
        let sent = Cell::new(false);
        let pasted = super::inject_when_ready(
            || true,
            || true,
            || elapsed.get(),
            |duration| elapsed.set(elapsed.get() + duration),
            || {
                sent.set(true);
                Ok(())
            },
        )
        .unwrap();
        assert!(!pasted);
        assert!(!sent.get());
        assert_eq!(elapsed.get(), Duration::from_millis(500));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn released_modifiers_are_waited_for_before_target_recheck_and_injection() {
        use std::cell::{Cell, RefCell};
        use std::time::Duration;
        let elapsed = Cell::new(Duration::ZERO);
        let events = RefCell::new(Vec::new());
        let pasted = super::inject_when_ready(
            || {
                events.borrow_mut().push("keys");
                elapsed.get() < Duration::from_millis(30)
            },
            || {
                events.borrow_mut().push("target");
                true
            },
            || elapsed.get(),
            |duration| elapsed.set(elapsed.get() + duration),
            || {
                events.borrow_mut().push("inject");
                Ok(())
            },
        )
        .unwrap();
        assert!(pasted);
        assert_eq!(elapsed.get(), Duration::from_millis(30));
        assert_eq!(
            &events.borrow()[events.borrow().len() - 2..],
            &["target", "inject"]
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn foreground_change_during_modifier_wait_is_copy_only() {
        use std::cell::Cell;
        use std::time::Duration;
        let elapsed = Cell::new(Duration::ZERO);
        let pasted = super::inject_when_ready(
            || elapsed.get() < Duration::from_millis(20),
            || elapsed.get() == Duration::ZERO,
            || elapsed.get(),
            |duration| elapsed.set(elapsed.get() + duration),
            || panic!("must not inject into the changed foreground"),
        )
        .unwrap();
        assert!(!pasted);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn should_paste_into_foreground_matrix() {
        // No captured target: fail closed, including tray/second-instance shows.
        assert!(!super::should_paste_into_foreground(0, 0));
        assert!(!super::should_paste_into_foreground(0, 0x1234));
        // Saved target present, current unset: foreground in transition,
        // fail closed (copy-only). Cannot prove target is still in front.
        assert!(!super::should_paste_into_foreground(0x1234, 0));
        // Match: paste.
        assert!(super::should_paste_into_foreground(0x1234, 0x1234));
        // Mismatch: do NOT paste.
        assert!(!super::should_paste_into_foreground(0x1234, 0x5678));
    }
}
