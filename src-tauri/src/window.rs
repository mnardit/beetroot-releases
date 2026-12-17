//! Window show/hide with multi-monitor positioning and no-focus mode.
//! All show paths MUST go through show_on_active_monitor() — never raw show().

use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{Emitter, Manager, PhysicalPosition, WebviewWindow};

use crate::window_size;
use crate::{
    CurrentWindowMode, CurrentWindowPosition, PreferredWindowSize, WindowMode, WindowPosition,
};

#[cfg(any(target_os = "windows", test))]
pub(crate) mod foreground;

/// One generation owns one popup target. Publish it directly to the unfocused
/// WebView so a gesture can capture it synchronously, before any IPC or delay.
pub(crate) fn advance_popup(win: &WebviewWindow) {
    crate::keyboard_hook::end_session();
    publish_generation(win);
}

fn publish_generation(win: &WebviewWindow) {
    let generation = crate::NOFOCUS_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = win.eval(format!(
        "window.__beetrootPopup = {generation}; window.dispatchEvent(new Event('beetroot-popup-changed'));"
    ));
}

/// A classic Edit can disappear on focus loss while its application survives.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct PasteTarget {
    pub window: isize,
    pub edit: isize,
}

impl PasteTarget {
    pub fn is_current(self, expected: u64, current: u64, saved: Self, visible: bool) -> bool {
        visible && expected == current && self == saved
    }

    pub fn is_alive(self, alive: impl Fn(isize) -> bool) -> bool {
        self.window != 0 && alive(self.window) && (self.edit == 0 || alive(self.edit))
    }

    pub fn matches_focus(self, focus: isize) -> bool {
        self.edit == 0 || self.edit == focus
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn focused_control(window: isize) -> isize {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO,
    };
    if window == 0 {
        return 0;
    }
    let mut info = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: read-only queries; info is a correctly sized stack buffer. Invalid
    // handles/threads return failure. No foreign memory or input is modified.
    unsafe {
        let thread = GetWindowThreadProcessId(HWND(window as *mut _), None);
        if thread != 0 && GetGUIThreadInfo(thread, &mut info).is_ok() && !info.hwndFocus.0.is_null()
        {
            return info.hwndFocus.0 as isize;
        }
        // A hosted child can own keyboard focus on another thread.
        if window == crate::commands::current_foreground_hwnd()
            && GetGUIThreadInfo(0, &mut info).is_ok()
        {
            return info.hwndFocus.0 as isize;
        }
    }
    0
}

#[cfg(target_os = "windows")]
pub(crate) fn capture_paste_target() -> PasteTarget {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow};
    // SAFETY: GetForegroundWindow is a read-only query without arguments.
    let window = unsafe { GetForegroundWindow() }.0 as isize;
    let focus = focused_control(window);
    let mut class = [0u16; 32];
    // SAFETY: class is a bounded writable buffer; stale HWNDs yield zero.
    let len = unsafe { GetClassNameW(HWND(focus as *mut _), &mut class) };
    let edit = if len > 0 && String::from_utf16_lossy(&class[..len as usize]) == "Edit" {
        focus
    } else {
        0
    };
    PasteTarget { window, edit }
}

#[cfg(test)]
mod paste_target_tests {
    use super::PasteTarget;

    #[test]
    fn paste_requires_the_same_visible_popup_and_target() {
        let target = PasteTarget { window: 1, edit: 2 };
        assert!(target.is_current(3, 3, target, true));
        assert!(!target.is_current(3, 3, target, false));
        assert!(!target.is_current(3, 5, target, true));
        assert!(!target.is_current(3, 3, PasteTarget { window: 1, edit: 4 }, true));
        assert!(!target.is_current(3, 3, PasteTarget { window: 5, edit: 2 }, true));
    }

    #[test]
    fn uncaptured_target_is_copy_only() {
        assert!(!PasteTarget::default().is_alive(|_| true));
    }

    #[test]
    fn surviving_application_does_not_make_a_destroyed_edit_safe() {
        let target = PasteTarget { window: 1, edit: 2 };
        assert!(!target.is_alive(|hwnd| hwnd == 1));
        assert!(target.is_alive(|_| true));
        assert!(!target.is_alive(|hwnd| hwnd == 2));
    }

    #[test]
    fn surviving_edit_must_still_receive_keyboard_focus() {
        let target = PasteTarget { window: 1, edit: 2 };
        assert!(target.matches_focus(2));
        assert!(!target.matches_focus(3));
        assert!(!target.matches_focus(0));
    }

    #[test]
    fn non_edit_targets_keep_existing_behavior() {
        let target = PasteTarget { window: 1, edit: 0 };
        assert!(target.is_alive(|hwnd| hwnd == 1));
        assert!(!target.is_alive(|_| false));
        assert!(target.matches_focus(3));
        assert!(!PasteTarget::default().is_alive(|_| panic!("no captured HWND")));
    }
}

pub(crate) fn close_to_tray(prevent_close: impl FnOnce(), hide_and_clear: impl FnOnce()) {
    prevent_close();
    hide_and_clear();
}

#[cfg(test)]
mod close_to_tray_tests {
    #[test]
    fn close_request_prevents_destruction_and_hides_once() {
        let events = std::cell::RefCell::new(Vec::new());
        super::close_to_tray(
            || events.borrow_mut().push("prevent"),
            || events.borrow_mut().push("hide-and-clear"),
        );
        assert_eq!(*events.borrow(), ["prevent", "hide-and-clear"]);
    }
}

// ---------------------------------------------------------------------------
// WS_EX_NOACTIVATE helpers (Windows-only)
// ---------------------------------------------------------------------------

/// Extract HWND from a WebviewWindow using raw-window-handle.
/// Returns our windows 0.58 HWND type (avoids version mismatch with Tauri's internal windows crate).
#[cfg(target_os = "windows")]
pub(crate) fn get_hwnd(win: &WebviewWindow) -> Option<windows::Win32::Foundation::HWND> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    let handle = win.window_handle().ok()?;
    if let RawWindowHandle::Win32(h) = handle.as_raw() {
        Some(windows::Win32::Foundation::HWND(h.hwnd.get() as *mut _))
    } else {
        None
    }
}

/// Apply or remove WS_EX_NOACTIVATE extended style to prevent focus theft.
#[cfg(target_os = "windows")]
fn set_no_activate_style(win: &WebviewWindow, enable: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE,
    };

    let Some(hwnd) = get_hwnd(win) else { return };

    const WS_EX_NOACTIVATE: isize = 0x08000000;
    // SAFETY: `hwnd` was obtained from Tauri's own window handle and is a live
    // window on the UI thread; GetWindowLongPtrW and SetWindowLongPtrW are safe
    // to call with a valid HWND and the GWL_EXSTYLE index.
    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let new_style = if enable {
            ex_style | WS_EX_NOACTIVATE
        } else {
            ex_style & !WS_EX_NOACTIVATE
        };
        if new_style != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_style);
        }
    }
}

// Restoring the normal rectangle can undo both our placement and a vertical snap.
// Only a minimised window needs to be restored.
#[cfg(target_os = "windows")]
fn no_activate_show_command(
    minimised: bool,
) -> windows::Win32::UI::WindowsAndMessaging::SHOW_WINDOW_CMD {
    use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWNA, SW_SHOWNOACTIVATE};
    if minimised {
        SW_SHOWNOACTIVATE
    } else {
        SW_SHOWNA
    }
}

#[cfg(all(test, target_os = "windows"))]
#[test]
fn showing_a_stretched_popup_keeps_its_current_rectangle() {
    use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWNA, SW_SHOWNOACTIVATE};
    assert_eq!(no_activate_show_command(false), SW_SHOWNA);
    assert_eq!(no_activate_show_command(true), SW_SHOWNOACTIVATE);
}

/// Show window without stealing focus from the current foreground app.
///
/// Uses LockSetForegroundWindow(LSFW_LOCK) to prevent ANY process
/// (including WebView2/Chromium child processes) from changing the
/// foreground window. The lock stays until activate_window() is called.
///
/// This is the nuclear option — works regardless of WebView2's internal
/// focus management because the OS itself rejects all SetForegroundWindow
/// calls while locked.
#[cfg(target_os = "windows")]
fn show_window_no_activate(win: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        LockSetForegroundWindow, SetWindowPos, ShowWindow, HWND_TOPMOST, LSFW_LOCK, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE,
    };
    let show_cmd = no_activate_show_command(win.is_minimized().unwrap_or(false));

    if let Some(hwnd) = get_hwnd(win) {
        // A native resize can activate the popup without going through the WebView.
        let target = win
            .app_handle()
            .state::<crate::PreviousForegroundWindow>()
            .0
            .lock()
            .window;
        crate::keyboard_hook::set_foreground_pair(hwnd.0 as isize, target, focused_control(target));
        foreground::remember(hwnd.0 as isize, target);
        // Publish the session before ShowWindow. The hook can only hand off
        // from the provisional queue once native visibility is true.
        let gen = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
        crate::keyboard_hook::begin_session(gen);
        crate::WINDOW_VISIBLE.store(true, Ordering::SeqCst);
        // SAFETY: `hwnd` is a live window handle from Tauri's own window.
        // LockSetForegroundWindow, ShowWindow, SetWindowPos all accept any valid
        // HWND and integer flag arguments; no pointer lifetimes are involved.
        // The foreground lock is released later by activate_no_focus_window /
        // hide_and_clear_state or the 30 s safety timer.
        unsafe {
            // Lock foreground — no process can steal focus
            let _ = LockSetForegroundWindow(LSFW_LOCK);
            let _ = ShowWindow(hwnd, show_cmd);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
            );
            // Lock stays until activate/hide. Safety: auto-unlock after 30s.
            // Generation counter prevents stale timeout threads from unlocking.
        }
        crate::keyboard_hook::reinstall(gen);
        std::thread::Builder::new()
            .name("nofocus-timeout".into())
            .spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(30));
                if crate::NOFOCUS_GENERATION.load(Ordering::SeqCst) == gen
                    && crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst)
                {
                    unlock_foreground();
                    tracing::debug!("foreground lock auto-released after 30s timeout");
                }
            })
            .ok();
    } else {
        crate::keyboard_hook::end_session();
        let _ = win.show();
    }
}

#[cfg(target_os = "windows")]
fn activation_z_order(mode: Option<WindowMode>) -> windows::Win32::Foundation::HWND {
    use windows::Win32::UI::WindowsAndMessaging::{HWND_NOTOPMOST, HWND_TOPMOST};
    if mode == Some(WindowMode::Pinned) {
        HWND_TOPMOST
    } else {
        HWND_NOTOPMOST
    }
}

#[cfg(all(test, target_os = "windows"))]
mod activation_z_order_tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::{HWND_NOTOPMOST, HWND_TOPMOST};

    #[test]
    fn search_activation_preserves_pinned_topmost() {
        assert_eq!(activation_z_order(Some(WindowMode::Pinned)), HWND_TOPMOST);
    }

    #[test]
    fn search_activation_removes_only_temporary_topmost() {
        for mode in [
            Some(WindowMode::Normal),
            Some(WindowMode::FollowCursor),
            None,
        ] {
            assert_eq!(activation_z_order(mode), HWND_NOTOPMOST);
        }
    }
}

#[cfg(any(test, target_os = "windows"))]
fn should_activate(visible: bool, was_no_focus: bool, already_foreground: bool) -> bool {
    visible && (was_no_focus || !already_foreground)
}

#[test]
fn hidden_startup_never_activates_but_visible_no_focus_still_does() {
    assert!(!should_activate(false, false, false));
    assert!(!should_activate(false, true, false));
    assert!(should_activate(true, true, true));
    assert!(should_activate(true, false, false));
    assert!(!should_activate(true, false, true));
}

/// Remove WS_EX_NOACTIVATE, unlock foreground, and bring window to foreground.
/// Called when user clicks on the window to interact (e.g., search).
#[cfg(target_os = "windows")]
pub fn activate_no_focus_window(win: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;

    // Must set NO_FOCUS_ACTIVE=false BEFORE unlocking, so the subclass
    // stops blocking WM_ACTIVATE/WM_SETFOCUS
    let was_no_focus = crate::NO_FOCUS_ACTIVE.swap(false, Ordering::SeqCst);
    crate::keyboard_hook::end_session();
    set_no_activate_style(win, false);
    unlock_foreground();
    // Restoring pinning at startup must not take focus or save a target.
    // Refocusing an already active window would steal focus from its WebView.
    let visible = win.is_visible().unwrap_or(false);
    let own = get_hwnd(win).map(|hwnd| hwnd.0 as isize);
    let fg = crate::commands::current_foreground_hwnd();
    if !should_activate(visible, was_no_focus, own == Some(fg)) {
        if !visible {
            let _ = win.app_handle().emit("no-focus-changed", false);
        }
        return;
    }
    if let Some(own) = own {
        // win.show() can activate the window before SetForegroundWindow does.
        foreground::remember(own, fg);
    }
    // Sync Tao's cached visibility after a raw no-focus show.
    let _ = win.show();

    if let Some(hwnd) = get_hwnd(win) {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOMOVE, SWP_NOSIZE};
        let mode = win
            .app_handle()
            .try_state::<CurrentWindowMode>()
            .map(|state| *state.0.lock());
        // SAFETY: `hwnd` is a live window handle from Tauri's own window;
        // SetForegroundWindow and SetWindowPos accept valid HWNDs and integer
        // flags; no pointer lifetimes are involved.
        unsafe {
            let _ = SetForegroundWindow(hwnd);
            // Clear temporary no-focus TOPMOST, but preserve explicit pinning.
            let _ = SetWindowPos(
                hwnd,
                activation_z_order(mode),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE,
            );
        }
    }
    let _ = win.set_focus();
    if let Some(hwnd) = get_hwnd(win) {
        use windows::Win32::UI::Input::KeyboardAndMouse::SetFocus;
        // The click already gave this window focus, but `layout_subclass_proc` dropped the
        // message. Without a new one Windows does not switch the input language (Win+Space).
        // SAFETY: `hwnd` is our live window. On another thread the call fails without effect.
        unsafe {
            let _ = SetFocus(hwnd);
        }
    }
    let _ = win.app_handle().emit("no-focus-changed", false);
}

#[cfg(target_os = "windows")]
pub(crate) fn unlock_foreground() {
    use windows::Win32::UI::WindowsAndMessaging::{LockSetForegroundWindow, LSFW_UNLOCK};
    // SAFETY: releasing our no-focus lock takes no pointers and is idempotent.
    unsafe {
        let _ = LockSetForegroundWindow(LSFW_UNLOCK);
    }
}

/// Clear WS_EX_NOACTIVATE style (called from hotkey.rs for pinned mode).
pub fn clear_no_activate(win: &WebviewWindow) {
    crate::NO_FOCUS_ACTIVE.store(false, Ordering::SeqCst);
    crate::keyboard_hook::end_session();
    #[cfg(target_os = "windows")]
    {
        set_no_activate_style(win, false);
        unlock_foreground();
    }
    let _ = win.app_handle().emit("no-focus-changed", false);
}

/// Hide the window and reset no-focus state.
/// Uses both raw ShowWindow(SW_HIDE) and Tauri's win.hide() to keep
/// both OS state and Tauri's internal state in sync.
pub fn hide_and_clear_state(win: &WebviewWindow) {
    hide_with_target(win, None);
}

pub(crate) fn hide_with_target(win: &WebviewWindow, paste_target: Option<isize>) {
    // A resize during hide must not replace the last visible size.
    crate::WINDOW_VISIBLE.store(false, Ordering::SeqCst);
    crate::NO_FOCUS_ACTIVE.store(false, Ordering::SeqCst);
    if paste_target.is_some() {
        crate::keyboard_hook::clear_popup();
        publish_generation(win);
    } else {
        advance_popup(win);
    }
    if let Some(target) = win
        .app_handle()
        .try_state::<crate::PreviousForegroundWindow>()
    {
        target.clear();
    }
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, ShowWindow, SW_HIDE};
        let target = foreground::take(paste_target);
        unlock_foreground();
        // Raw hide ensures window is actually hidden even if Tauri state is stale
        if let Some(hwnd) = get_hwnd(win) {
            // Check foreground last in case the user switched to another app.
            if foreground::should_restore(
                hwnd.0 as isize,
                target,
                crate::commands::is_window_alive(target),
                crate::commands::current_foreground_hwnd(),
            ) {
                // SAFETY: The target is live and visible. If Windows refuses, SW_HIDE
                // still lets it choose the next window.
                unsafe {
                    let _ = SetForegroundWindow(HWND(target as *mut _));
                }
            }
            // SAFETY: `hwnd` is a live window handle from Tauri's own window;
            // ShowWindow accepts any valid HWND and SW_HIDE is a plain integer.
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
        set_no_activate_style(win, false);
    }
    // Tauri hide to sync internal state (harmless no-op if already hidden)
    let _ = win.hide();
    // A hide invalidates the timer. Don't let its temporary flag look like pinning on reopen.
    if win
        .app_handle()
        .try_state::<CurrentWindowMode>()
        .is_some_and(|s| *s.0.lock() != WindowMode::Pinned)
        && win.is_always_on_top().unwrap_or(false)
    {
        let _ = win.set_always_on_top(false);
    }
    let _ = win.app_handle().emit("no-focus-changed", false);
    // The frontend masks revealed sensitive clips again when the window hides.
    let _ = win.app_handle().emit("window-hidden", ());
}

// ---------------------------------------------------------------------------
// Show functions
// ---------------------------------------------------------------------------

/// Check if a window belongs to a console/terminal app.
/// When true, no-focus mode is skipped (auto-activate) because WH_KEYBOARD_LL
/// cannot reliably suppress keys in terminals — arrows navigate history,
/// Space types, Enter executes commands.
#[cfg(target_os = "windows")]
pub(crate) fn is_console_window(window: isize) -> bool {
    use windows::Win32::Foundation::{CloseHandle, HWND};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

    const TERMINALS: &[&str] = &[
        "wt.exe",
        "windowsterminal.exe",
        "cmd.exe",
        "powershell.exe",
        "pwsh.exe",
        "conemu.exe",
        "conemu64.exe",
        "mintty.exe",
        "alacritty.exe",
        "kitty.exe",
        "hyper.exe",
        "wezterm-gui.exe",
        "tabby.exe",
    ];

    // SAFETY: GetWindowThreadProcessId accepts stale HWNDs and writes into a
    // caller-supplied u32 on the stack.
    // OpenProcess returns a kernel handle (or Err); QueryFullProcessImageNameW
    // writes at most `len` wide chars into `buf`; CloseHandle releases the
    // handle exactly once after the query.
    unsafe {
        let fg = HWND(window as *mut _);
        if fg.is_invalid() {
            return false;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == 0 {
            return false;
        }
        let Ok(proc) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut buf = [0u16; 260];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            proc,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(proc);
        if ok.is_err() || len == 0 {
            return false;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        let exe = path.rsplit('\\').next().unwrap_or("").to_ascii_lowercase();
        TERMINALS.iter().any(|t| exe == *t)
    }
}

#[derive(Clone, Copy)]
enum ShowFocus {
    Passive,
    Focused,
    #[cfg(target_os = "windows")]
    Ime(foreground::ImeMode),
}

#[cfg(target_os = "windows")]
fn foreground_focus(win: &WebviewWindow) -> ShowFocus {
    let target = crate::commands::current_foreground_hwnd();
    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    let ime = foreground::ime_at_show(generation, target);
    if !ime.composing && !is_console_window(target) {
        return ShowFocus::Passive;
    }
    // Save the return window before positioning can activate us.
    // Paste keeps its own target captured at the hotkey.
    if let Some(hwnd) = get_hwnd(win) {
        foreground::remember(hwnd.0 as isize, target);
    }
    if ime.composing {
        let _ = win.eval(format!("window.__beetrootImePopup = {generation}"));
    }
    ShowFocus::Ime(ime)
}

#[cfg(not(target_os = "windows"))]
fn foreground_focus(_win: &WebviewWindow) -> ShowFocus {
    ShowFocus::Passive
}

/// Show the window on the active monitor, respecting the configured position setting.
/// Pinned shows, terminals and open IMEs need real keyboard focus.
pub fn show_on_active_monitor(win: &WebviewWindow, is_pinned: bool) {
    let focus = prepare_show(win, is_pinned);
    position_on_active_monitor(win, matches!(focus, ShowFocus::Passive));
    set_visible_state(win, focus);
}

fn prepare_show(win: &WebviewWindow, is_pinned: bool) -> ShowFocus {
    advance_popup(win);
    let focus = if is_pinned {
        ShowFocus::Focused
    } else {
        foreground_focus(win)
    };

    // Block native activation before positioning. Dispatch waits for the page.
    if matches!(focus, ShowFocus::Passive) {
        crate::NO_FOCUS_ACTIVE.store(true, Ordering::SeqCst);
        #[cfg(target_os = "windows")]
        set_no_activate_style(win, true);
    } else {
        // Clear stale WS_EX_NOACTIVATE from a previous no-focus show
        clear_no_activate(win);
        ensure_on_top(win, is_pinned);
    }
    focus
}

fn position_on_active_monitor(win: &WebviewWindow, no_focus: bool) {
    if let Err(e) = try_position_on_cursor_monitor(win, no_focus) {
        tracing::warn!("Failed to position on cursor monitor: {e}");
        show_or_focus(win, no_focus);
    }
}

/// Show the window near the mouse cursor (like a context menu).
/// A positioning failure still belongs to the same show and startup queue.
pub fn show_near_cursor(win: &WebviewWindow, is_pinned: bool) {
    let focus = prepare_show(win, is_pinned);
    let no_focus = matches!(focus, ShowFocus::Passive);
    if let Err(e) = try_show_near_cursor(win, no_focus) {
        tracing::warn!("Failed to position near cursor: {e}");
        position_on_active_monitor(win, no_focus);
    }

    set_visible_state(win, focus);
}

/// Set WINDOW_VISIBLE and emit no-focus event.
/// NO_FOCUS_ACTIVE is set earlier (before positioning) to avoid race.
fn set_visible_state(win: &WebviewWindow, focus: ShowFocus) {
    #[cfg(target_os = "windows")]
    if let ShowFocus::Ime(ime) = focus {
        if let Some(hwnd) = get_hwnd(win) {
            foreground::set_popup_ime(hwnd, ime);
        }
    }
    crate::WINDOW_VISIBLE.store(true, Ordering::SeqCst);
    if matches!(focus, ShowFocus::Passive) {
        let _ = win.app_handle().emit("no-focus-changed", true);
    }
}

/// Show and optionally focus, depending on no_focus flag.
fn show_or_focus(win: &WebviewWindow, no_focus: bool) {
    if no_focus {
        #[cfg(target_os = "windows")]
        show_window_no_activate(win);
        #[cfg(not(target_os = "windows"))]
        {
            let _ = win.show();
            let _ = win.set_focus();
        }
    } else {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Temporarily set always-on-top so the window appears above other always-on-top windows.
/// After 200ms, removes always-on-top unless the user has pinned the window.
/// Whether the show/hide hotkey should bring a visible window back to the front
/// instead of hiding it: only a focused-mode, unpinned window that is not in front.
fn should_raise_instead_of_hide(no_focus: bool, pinned: bool, is_foreground: bool) -> bool {
    !no_focus && !pinned && !is_foreground
}

/// Bring a visible, focused-mode window that another app covered back to the front.
/// Returns false (and does nothing) when the hotkey should hide it as usual.
#[cfg(target_os = "windows")]
pub fn raise_if_covered(win: &WebviewWindow) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow};
    let Some(hwnd) = get_hwnd(win) else {
        return false;
    };
    // SAFETY: GetForegroundWindow takes no arguments and returns a handle value.
    let fg = unsafe { GetForegroundWindow() };
    let pinned = win.is_always_on_top().unwrap_or(false);
    if !should_raise_instead_of_hide(
        crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst),
        pinned,
        fg == hwnd,
    ) {
        return false;
    }
    advance_popup(win);
    foreground::remember(hwnd.0 as isize, fg.0 as isize);
    ensure_on_top(win, false);
    let _ = win.show();
    // SAFETY: `hwnd` is a live window handle from Tauri's own window. The process
    // has just received a hotkey, which allows it to take the foreground.
    unsafe {
        let _ = SetForegroundWindow(hwnd);
    }
    let _ = win.set_focus();
    true
}

#[cfg(not(target_os = "windows"))]
pub fn raise_if_covered(_win: &WebviewWindow) -> bool {
    false
}

#[cfg(test)]
mod raise_tests {
    use super::should_raise_instead_of_hide;

    #[test]
    fn covered_focused_window_is_raised() {
        assert!(should_raise_instead_of_hide(false, false, false));
    }

    #[test]
    fn other_visible_states_hide() {
        // No-focus popup: the hotkey hides it.
        assert!(!should_raise_instead_of_hide(true, false, false));
        // Focused and in front: the hotkey hides it.
        assert!(!should_raise_instead_of_hide(false, false, true));
        // Pinned: the hotkey hides it, as before.
        assert!(!should_raise_instead_of_hide(false, true, false));
    }
}

fn ensure_on_top(win: &WebviewWindow, is_pinned: bool) {
    if is_pinned {
        return; // already always-on-top
    }
    let _ = win.set_always_on_top(true);
    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    let w = win.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(200));
        let app = w.app_handle().clone();
        let _ = app.run_on_main_thread(move || {
            let pinned = w
                .app_handle()
                .try_state::<CurrentWindowMode>()
                .is_some_and(|s| *s.0.lock() == WindowMode::Pinned);
            if can_lower(
                generation,
                crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
                crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst),
                pinned,
            ) {
                let _ = w.set_always_on_top(false);
            }
        });
    });
}

fn can_lower(posted: u64, current: u64, no_focus: bool, pinned: bool) -> bool {
    posted == current && !no_focus && !pinned
}

#[test]
fn temporary_topmost_belongs_only_to_the_original_focused_popup() {
    assert!(can_lower(1, 1, false, false));
    assert!(!can_lower(1, 2, false, false));
    assert!(!can_lower(1, 1, true, false));
    assert!(!can_lower(1, 1, false, true));
}

// ---------------------------------------------------------------------------
// Window size
// ---------------------------------------------------------------------------

/// Resize events within this time after our own resize are ours, not the user's.
const PROGRAMMATIC_RESIZE_QUIET_MS: u64 = 500;
static LAST_PROGRAMMATIC_RESIZE_MS: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// The last size we fitted (physical, width << 32 | height). A late resize event that
/// reports this size is still ours, whatever its timing.
static LAST_FIT_SIZE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn pack_size(w: u32, h: u32) -> u64 {
    ((w as u64) << 32) | h as u64
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Mark a resize that is not the user's choice (our fit on show, a DPI change).
pub fn note_programmatic_resize() {
    LAST_PROGRAMMATIC_RESIZE_MS.store(now_ms(), Ordering::SeqCst);
}

/// Record a resize of the visible window as the user's preferred size, unless it is ours,
/// or the window is maximised or minimised (those states are not a size choice).
pub fn note_resize(win: &WebviewWindow, size: tauri::PhysicalSize<u32>) {
    if !crate::WINDOW_VISIBLE.load(Ordering::SeqCst) || size.width == 0 || size.height == 0 {
        return;
    }
    let normal = !win.is_maximized().unwrap_or(false) && !win.is_minimized().unwrap_or(false);
    if LAST_FIT_SIZE.load(Ordering::SeqCst) == pack_size(size.width, size.height) {
        return;
    }
    let last = LAST_PROGRAMMATIC_RESIZE_MS.load(Ordering::SeqCst);
    if !window_size::is_user_resize(now_ms(), last, PROGRAMMATIC_RESIZE_QUIET_MS, normal) {
        return;
    }
    let scale = win.scale_factor().unwrap_or(1.0);
    let logical = (size.width as f64 / scale, size.height as f64 / scale);
    if let Some(state) = win.try_state::<PreferredWindowSize>() {
        *state.0.lock() = Some(logical);
    }
    let _ = win.emit(
        "preferred-window-size",
        serde_json::json!({ "width": logical.0, "height": logical.1 }),
    );
}

/// Size the window for the monitor it is about to be shown on: the user's size, or the
/// default capped to a share of the work area. A maximised window keeps its state.
fn fit_to_work_area(win: &WebviewWindow, work_w: f64, work_h: f64, scale: f64) {
    if win.is_maximized().unwrap_or(false) {
        return;
    }
    let preferred = win
        .try_state::<PreferredWindowSize>()
        .and_then(|s| *s.0.lock());
    let (w, h) = window_size::show_size(preferred, (work_w, work_h), scale);
    LAST_FIT_SIZE.store(pack_size(w, h), Ordering::SeqCst);
    let current = win.outer_size().ok();
    if current.map(|c| (c.width, c.height)) == Some((w, h)) {
        return;
    }
    note_programmatic_resize();
    if let Err(e) = win.set_size(tauri::PhysicalSize::new(w, h)) {
        tracing::warn!("Failed to fit window size: {e}");
    }
}

/// Scale factor of the monitor that contains the given physical point.
fn scale_at(win: &WebviewWindow, px: f64, py: f64) -> Option<f64> {
    let monitors = win.available_monitors().ok()?;
    monitors
        .iter()
        .find(|m| {
            let pos = m.position();
            let size = m.size();
            px >= pos.x as f64
                && px < pos.x as f64 + size.width as f64
                && py >= pos.y as f64
                && py < pos.y as f64 + size.height as f64
        })
        .map(|m| m.scale_factor())
}

// ---------------------------------------------------------------------------
// Positioning helpers
// ---------------------------------------------------------------------------

const CURSOR_OFFSET_Y: f64 = 12.0;

/// Work area rectangle (physical pixels) — monitor bounds minus taskbar.
struct WorkArea {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Get the work area (excludes taskbar) for the monitor containing the given point.
#[cfg(target_os = "windows")]
fn get_work_area(px: i32, py: i32) -> Option<WorkArea> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };

    let pt = POINT { x: px, y: py };
    // SAFETY: MonitorFromPoint accepts any POINT; MONITOR_DEFAULTTONEAREST means
    // it always returns a valid handle (or null for a system with no monitors,
    // checked via is_invalid()).
    let hmon = unsafe { MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST) };
    if hmon.is_invalid() {
        return None;
    }
    let mut mi = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: `hmon` is a valid handle returned above; `mi` is properly
    // initialised with cbSize as required by GetMonitorInfoW.
    let ok = unsafe { GetMonitorInfoW(hmon, &mut mi) };
    if !ok.as_bool() {
        return None;
    }
    let rc = mi.rcWork;
    Some(WorkArea {
        x: rc.left as f64,
        y: rc.top as f64,
        w: (rc.right - rc.left) as f64,
        h: (rc.bottom - rc.top) as f64,
    })
}

#[cfg(not(target_os = "windows"))]
fn get_work_area(_px: i32, _py: i32) -> Option<WorkArea> {
    None
}

fn try_show_near_cursor(
    win: &WebviewWindow,
    no_focus: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    // A maximised window keeps its place: moving it would restore it to normal size.
    if win.is_maximized().unwrap_or(false) {
        show_or_focus(win, no_focus);
        return Ok(());
    }
    let cursor = win.cursor_position()?;

    // Use work area (excludes taskbar) for clamping
    let wa = get_work_area(cursor.x as i32, cursor.y as i32);
    let (mon_x, mon_y, mon_w, mon_h) = if let Some(ref wa) = wa {
        (wa.x, wa.y, wa.w, wa.h)
    } else {
        // Fallback: find monitor via Tauri API (full bounds)
        let monitors = win.available_monitors()?;
        let target = monitors.iter().find(|m| {
            let pos = m.position();
            let size = m.size();
            let (x, y, w, h) = (
                pos.x as f64,
                pos.y as f64,
                size.width as f64,
                size.height as f64,
            );
            cursor.x >= x && cursor.x < x + w && cursor.y >= y && cursor.y < y + h
        });
        if let Some(m) = target {
            let p = m.position();
            let s = m.size();
            (p.x as f64, p.y as f64, s.width as f64, s.height as f64)
        } else {
            return Err("cursor not on any known monitor".into());
        }
    };

    // Fit the size to this monitor first: the placement below uses it.
    let scale = scale_at(win, cursor.x, cursor.y).unwrap_or(1.0);
    prepare_on_monitor(win, mon_x, mon_y, mon_w, mon_h, scale);
    let win_size = win.outer_size()?;
    let win_w = win_size.width as f64;
    let win_h = win_size.height as f64;

    // X: align with cursor, clamp to work area
    let x = cursor.x.max(mon_x).min(mon_x + mon_w - win_w);

    // Y: prefer below cursor; if overflow, flip above
    let y_below = cursor.y + CURSOR_OFFSET_Y;
    let y = if y_below + win_h <= mon_y + mon_h {
        y_below
    } else {
        (cursor.y - win_h - CURSOR_OFFSET_Y).max(mon_y)
    };

    let (x, y) =
        window_size::clamp_to_work_area((x, y), (win_w, win_h), (mon_x, mon_y, mon_w, mon_h));
    tracing::debug!("Follow-cursor: placing window at physical ({x}, {y})");
    win.set_position(PhysicalPosition::new(x as i32, y as i32))?;

    if no_focus {
        #[cfg(target_os = "windows")]
        show_window_no_activate(win);
        #[cfg(not(target_os = "windows"))]
        {
            win.show()?;
            win.set_focus()?;
        }
    } else {
        win.show()?;
        win.set_focus()?;
    }
    Ok(())
}

/// Get the window ready on its destination monitor before placing it: move it there first
/// when that monitor has another scale, so Windows rescales it now (WM_DPICHANGED) and not
/// after our fit; then fit the size in that monitor's scale.
fn prepare_on_monitor(
    win: &WebviewWindow,
    mon_x: f64,
    mon_y: f64,
    mon_w: f64,
    mon_h: f64,
    scale: f64,
) {
    let current = win.scale_factor().unwrap_or(scale);
    if (current - scale).abs() > 0.001 {
        note_programmatic_resize();
        let _ = win.set_position(PhysicalPosition::new(mon_x as i32, mon_y as i32));
    }
    fit_to_work_area(win, mon_w, mon_h, scale);
}

/// Margin in logical pixels for corner positions (20px × scale_factor for DPI).
const CORNER_MARGIN_LP: f64 = 20.0;

fn try_position_on_cursor_monitor(
    win: &WebviewWindow,
    no_focus: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    // A maximised window keeps its place: moving it would restore it to normal size.
    if win.is_maximized().unwrap_or(false) {
        show_or_focus(win, no_focus);
        return Ok(());
    }
    let cursor = win.cursor_position()?;

    tracing::debug!("Cursor at ({}, {})", cursor.x, cursor.y);

    // Use work area (excludes taskbar) instead of full monitor bounds
    let wa = get_work_area(cursor.x as i32, cursor.y as i32);
    let (mon_x, mon_y, mon_w, mon_h, scale) = if let Some(ref wa) = wa {
        let monitors = win.available_monitors()?;
        let scale = monitors
            .iter()
            .find(|m| {
                let pos = m.position();
                let size = m.size();
                let (x, y, w, h) = (
                    pos.x as f64,
                    pos.y as f64,
                    size.width as f64,
                    size.height as f64,
                );
                cursor.x >= x && cursor.x < x + w && cursor.y >= y && cursor.y < y + h
            })
            .map(|m| m.scale_factor())
            .unwrap_or(1.0);
        tracing::debug!(
            "  Work area: pos=({},{}) size=({}x{}) scale={scale}",
            wa.x,
            wa.y,
            wa.w,
            wa.h
        );
        (wa.x, wa.y, wa.w, wa.h, scale)
    } else {
        // Fallback: full monitor bounds via Tauri API
        let monitors = win.available_monitors()?;
        let target = monitors.iter().find(|m| {
            let pos = m.position();
            let size = m.size();
            let (x, y, w, h) = (
                pos.x as f64,
                pos.y as f64,
                size.width as f64,
                size.height as f64,
            );
            cursor.x >= x && cursor.x < x + w && cursor.y >= y && cursor.y < y + h
        });
        if let Some(m) = target {
            let p = m.position();
            let s = m.size();
            (
                p.x as f64,
                p.y as f64,
                s.width as f64,
                s.height as f64,
                m.scale_factor(),
            )
        } else {
            tracing::warn!("Cursor not on any known monitor, showing on current");
            show_or_focus(win, no_focus);
            return Ok(());
        }
    };

    // Fit the size to this monitor first: the placement below uses it.
    prepare_on_monitor(win, mon_x, mon_y, mon_w, mon_h, scale);
    let win_size = win.outer_size()?;
    let win_w = win_size.width as f64;
    let win_h = win_size.height as f64;

    let margin = CORNER_MARGIN_LP * scale;

    // Read window position setting from managed state
    let position = win
        .app_handle()
        .try_state::<CurrentWindowPosition>()
        .map(|s| s.0.lock().clone())
        .unwrap_or(WindowPosition::Center);

    let (x, y) = match position {
        WindowPosition::Center => {
            let x = (mon_x + (mon_w - win_w) / 2.0)
                .max(mon_x)
                .min(mon_x + mon_w - win_w);
            let y = (mon_y + (mon_h - win_h) / 2.0)
                .max(mon_y)
                .min(mon_y + mon_h - win_h);
            (x, y)
        }
        WindowPosition::TopLeft => (mon_x + margin, mon_y + margin),
        WindowPosition::TopRight => (mon_x + mon_w - win_w - margin, mon_y + margin),
        WindowPosition::BottomLeft => (mon_x + margin, mon_y + mon_h - win_h - margin),
        WindowPosition::BottomRight => (
            mon_x + mon_w - win_w - margin,
            mon_y + mon_h - win_h - margin,
        ),
    };

    let (x, y) =
        window_size::clamp_to_work_area((x, y), (win_w, win_h), (mon_x, mon_y, mon_w, mon_h));
    tracing::debug!("Positioning window at physical ({x}, {y}), position={position:?}");
    win.set_position(PhysicalPosition::new(x as i32, y as i32))?;

    if no_focus {
        #[cfg(target_os = "windows")]
        show_window_no_activate(win);
        #[cfg(not(target_os = "windows"))]
        {
            win.show()?;
            win.set_focus()?;
        }
    } else {
        win.show()?;
        win.set_focus()?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Copy overlay — system-wide "Copied" notification pill
// ---------------------------------------------------------------------------

/// Overlay window dimensions (logical pixels).
const OVERLAY_WIDTH: f64 = 240.0;
const OVERLAY_HEIGHT: f64 = 64.0;
/// Cursor offsets for overlay positioning (physical pixels).
const OVERLAY_OFFSET_X: f64 = 16.0;
const OVERLAY_OFFSET_Y: f64 = 20.0;
/// Fade-out animation durations by show duration (ms).
fn overlay_fade_ms(show_ms: u64) -> u64 {
    if show_ms <= 350 {
        200
    } else {
        300
    }
}

fn queue_overlay_action(
    generation: u64,
    current: impl FnOnce() -> u64 + Send + 'static,
    queue: impl FnOnce(Box<dyn FnOnce() + Send>),
    action: impl FnOnce() + Send + 'static,
) {
    queue(Box::new(move || {
        if current() == generation {
            action();
        }
    }));
}

fn run_for_current_overlay(
    app: &tauri::AppHandle,
    generation: u64,
    action: impl FnOnce(&tauri::AppHandle) + Send + 'static,
) {
    let target = app.clone();
    queue_overlay_action(
        generation,
        || crate::OVERLAY_GENERATION.load(Ordering::SeqCst),
        |work| {
            let _ = app.run_on_main_thread(work);
        },
        move || action(&target),
    );
}

#[cfg(test)]
mod overlay_generation_tests {
    use super::*;
    use std::sync::{atomic::AtomicU64, Arc};

    #[test]
    fn queued_old_timer_cannot_hide_a_new_overlay() {
        let generation = Arc::new(AtomicU64::new(1));
        let visible = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let current = generation.clone();
        let target = visible.clone();
        let mut queued = None;
        queue_overlay_action(
            1,
            move || current.load(Ordering::SeqCst),
            |work| queued = Some(work),
            move || {
                target.store(false, Ordering::SeqCst);
            },
        );
        generation.store(2, Ordering::SeqCst);
        queued.take().unwrap()();
        assert!(visible.load(Ordering::SeqCst));
    }

    #[test]
    fn current_overlay_timer_hides() {
        let visible = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let target = visible.clone();
        queue_overlay_action(
            2,
            || 2,
            |work| work(),
            move || {
                target.store(false, Ordering::SeqCst);
            },
        );
        assert!(!visible.load(Ordering::SeqCst));
    }
}

/// Show a brief "Copied" pill overlay. Creates the window lazily.
/// The `label` is a pre-localized string from the frontend (e.g. "Copied", "Kopiert").
/// `tokens` forwards the main document’s lang, dir and resolved CSS variables to overlay.html.
/// `position`: "cursor" | "top-center" | "bottom-center"
/// `duration_ms`: how long the pill stays visible before fade-out
/// `animation`: exit animation name ("fade-down", "fade-up", "fade", "scale-down", "pop", "blur")
pub fn show_copy_overlay(
    app: &tauri::AppHandle,
    label: &str,
    tokens: &std::collections::HashMap<String, String>,
    pill_size: (f64, f64),
    position: &str,
    duration_ms: u64,
    animation: &str,
) {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    // Get or create overlay window
    let win = match app.get_webview_window("overlay") {
        Some(w) => {
            // Reapply extended styles — WebView2 may reset them after reloads
            apply_overlay_styles(&w);
            w
        }
        None => {
            match WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
                .title("")
                .inner_size(OVERLAY_WIDTH, OVERLAY_HEIGHT)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .resizable(false)
                .focused(false)
                .build()
            {
                Ok(w) => {
                    apply_overlay_styles(&w);
                    w
                }
                Err(e) => {
                    tracing::warn!("Failed to create overlay window: {e}");
                    return;
                }
            }
        }
    };

    // Position based on user preference
    if let Err(e) = position_overlay(&win, position, pill_size) {
        tracing::debug!("Overlay positioning failed: {e}");
        return;
    }

    let fade_ms = overlay_fade_ms(duration_ms);
    let args = serde_json::json!([label, tokens, fade_ms, animation]);
    // Guard: on first creation overlay.html may not have finished loading yet.
    // Retry via setTimeout if __overlay_show is not defined yet.
    let _ = win.eval(format!(
        "((show) => window.__overlay_show ? show() : setTimeout(show, 50))(
            () => window.__overlay_show?.(...{args})
        )"
    ));

    // Show without focus (Windows)
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            SW_SHOWNOACTIVATE,
        };
        if let Some(hwnd) = get_hwnd(&win) {
            // SAFETY: `hwnd` is a live overlay window handle created above (or
            // retrieved via get_webview_window); ShowWindow and SetWindowPos
            // accept valid HWNDs and plain integer flags; no pointer lifetimes.
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                );
            }
        } else {
            let _ = win.show();
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = win.show();
    }

    // Hide after duration_ms with generation guard for rapid copies
    let gen = crate::OVERLAY_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app_clone = app.clone();
    std::thread::Builder::new()
        .name("overlay-hide".into())
        .spawn(move || {
            std::thread::sleep(Duration::from_millis(duration_ms));
            run_for_current_overlay(&app_clone, gen, |app| {
                if let Some(w) = app.get_webview_window("overlay") {
                    let _ = w.eval("window.__overlay_hide()");
                }
            });
            std::thread::sleep(Duration::from_millis(fade_ms));
            run_for_current_overlay(&app_clone, gen, |app| {
                if let Some(w) = app.get_webview_window("overlay") {
                    force_hide_overlay(&w);
                }
            });
            std::thread::sleep(Duration::from_millis(500));
            run_for_current_overlay(&app_clone, gen, safety_verify_hidden);
        })
        .ok();
}

/// Safety check: verify overlay is hidden. If still visible, force-hide again.
#[cfg(target_os = "windows")]
fn safety_verify_hidden(app: &tauri::AppHandle) {
    use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
    if let Some(w) = app.get_webview_window("overlay") {
        if let Some(hwnd) = get_hwnd(&w) {
            // SAFETY: `hwnd` is a live overlay window handle; IsWindowVisible
            // accepts any HWND (returns FALSE for invalid ones) — no dereference.
            if unsafe { IsWindowVisible(hwnd) }.as_bool() {
                tracing::warn!("Overlay still visible after hide — forcing again");
                force_hide_overlay(&w);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn safety_verify_hidden(_app: &tauri::AppHandle) {}

/// Force-hide the overlay window using raw Win32 API.
/// Tauri's `w.hide()` can fail silently for WebView2 windows,
/// leaving an invisible but click-intercepting window.
/// Belt-and-suspenders: move offscreen THEN hide.
#[cfg(target_os = "windows")]
fn force_hide_overlay(win: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, ShowWindow, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE,
    };
    if let Some(hwnd) = get_hwnd(win) {
        // SAFETY: `hwnd` is a live overlay window handle; SetWindowPos and
        // ShowWindow accept valid HWNDs and plain integer flags; moving offscreen
        // to (-32000, -32000) is a well-known Windows idiom and always safe.
        unsafe {
            // Move offscreen first — instant, guarantees no click blocking
            // even if ShowWindow somehow fails
            let _ = SetWindowPos(
                hwnd,
                None,
                -32000,
                -32000,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER,
            );
            // Then hide via raw Win32 API (bypasses Tauri)
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    } else {
        // Fallback: try Tauri's hide
        let _ = win.hide();
    }
}

#[cfg(not(target_os = "windows"))]
fn force_hide_overlay(win: &WebviewWindow) {
    let _ = win.hide();
}

/// Clicks pass through to other applications only with both layered and transparent styles.
#[cfg(any(target_os = "windows", test))]
fn overlay_ex_style(current: isize) -> isize {
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_LAYERED: isize = 0x0008_0000;
    const WS_EX_TRANSPARENT: isize = 0x0000_0020;
    current | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT
}

fn apply_overlay_styles(win: &WebviewWindow) {
    let _ = win.set_ignore_cursor_events(true);
    #[cfg(target_os = "windows")]
    if let Some(hwnd) = get_hwnd(win) {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        };
        // SAFETY: `hwnd` is a live overlay handle. Flush the style change
        // without moving, resizing, activating or reordering the window.
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, overlay_ex_style(ex));
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

fn overlay_scale(scale: f64) -> f64 {
    if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    }
}

/// Work in physical pixels. The cursor gaps are physical, while the pill size
/// and the top/bottom margins are logical. Only the transparent frame grows.
fn overlay_position(
    position: &str,
    cursor: (f64, f64),
    pill_size: (f64, f64),
    work: (f64, f64, f64, f64),
    scale: f64,
) -> (f64, f64) {
    let (left, top, width, height) = work;
    let scale = overlay_scale(scale);
    let dimension = |value: f64, max: f64, fallback: f64| {
        if value.is_finite() && value > 0.0 {
            value.clamp(1.0, max) * scale
        } else {
            fallback * scale
        }
    };
    let w = dimension(pill_size.0, OVERLAY_WIDTH, 204.0);
    let h = dimension(pill_size.1, OVERLAY_HEIGHT, 28.0);
    let inset_x = (OVERLAY_WIDTH * scale - w) / 2.0;
    // The vertical inset is the shadow allowance on all four sides.
    let shadow = (OVERLAY_HEIGHT * scale - h) / 2.0;
    let center_x = left + (width - w) / 2.0;
    let origin = match position {
        "top-center" => (center_x, top + 40.0 * scale),
        "bottom-center" => (center_x, top + height - 60.0 * scale - h),
        _ => {
            // Prefer right and below. Flip each axis independently, allowing
            // the same gap to the opposite visible edge of the pill.
            let mut x = cursor.0 + OVERLAY_OFFSET_X;
            let mut y = cursor.1 + OVERLAY_OFFSET_Y;
            if x + w + shadow > left + width {
                x = cursor.0 - OVERLAY_OFFSET_X - w;
            }
            if y + h + shadow > top + height {
                y = cursor.1 - OVERLAY_OFFSET_Y - h;
            }
            (x, y)
        }
    };
    // Extra transparent space beside a short label can extend beyond the monitor.
    let (x, y) = window_size::clamp_to_work_area(
        (origin.0 - shadow, origin.1 - shadow),
        (w + 2.0 * shadow, h + 2.0 * shadow),
        work,
    );
    (x + shadow - inset_x, y)
}

fn position_overlay(
    win: &WebviewWindow,
    position: &str,
    pill_size: (f64, f64),
) -> Result<(), Box<dyn std::error::Error>> {
    let cursor = win.cursor_position()?;
    let monitor = win
        .monitor_from_point(cursor.x, cursor.y)?
        .ok_or("cursor not on any known monitor")?;
    let scale = overlay_scale(monitor.scale_factor());
    let area = monitor.work_area();
    let work = (
        area.position.x as f64,
        area.position.y as f64,
        area.size.width as f64,
        area.size.height as f64,
    );
    let (x, y) = overlay_position(position, (cursor.x, cursor.y), pill_size, work, scale);

    // Process the DPI change without flashing at the new monitor's origin.
    if (win.scale_factor()? - scale).abs() > 0.001 {
        if win.is_visible().unwrap_or(false) {
            force_hide_overlay(win);
        }
        win.set_position(area.position)?;
    }
    // The physical size can drift even when the reported scale already matches.
    let expected = tauri::PhysicalSize::new(
        (OVERLAY_WIDTH * scale).round() as u32,
        (OVERLAY_HEIGHT * scale).round() as u32,
    );
    if win.outer_size().ok() != Some(expected) {
        win.set_size(expected)?;
    }
    win.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))?;
    Ok(())
}

#[cfg(test)]
mod overlay_position_tests {
    use super::*;

    #[test]
    fn overlay_stays_click_through_and_non_activating_without_losing_existing_styles() {
        let existing = 0x0000_0008; // WS_EX_TOPMOST
        assert_eq!(overlay_ex_style(existing), existing | 0x0808_00a0);
    }

    #[test]
    fn flipped_pill_and_shadow_stay_in_work_area_at_corner_and_on_taskbar() {
        let work = (-1920.0, 40.0, 1920.0, 1040.0);
        let place = |cursor, scale| overlay_position("cursor", cursor, (204.0, 28.0), work, scale);
        // At 150% the shadow is wider than both cursor gaps.
        assert_eq!(place((0.0, 1080.0), 1.5), (-360.0, 984.0));
        assert_eq!(place((-500.0, 1090.0), 1.0), (-502.0, 1016.0));
    }

    #[test]
    fn invalid_measurements_fall_back_per_axis_and_positive_sizes_fit_the_frame() {
        let work = (-1920.0, 40.0, 1920.0, 1040.0);
        let place = |size, scale| overlay_position("cursor", (-1200.0, 400.0), size, work, scale);
        for invalid in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            assert_eq!(place((invalid, invalid), 1.0), (-1202.0, 402.0));
            assert_eq!(place((invalid, 36.0), 1.5), place((204.0, 36.0), 1.5));
            assert_eq!(place((80.0, invalid), 1.5), place((80.0, 28.0), 1.5));
            assert_eq!(place((80.0, 28.0), invalid), place((80.0, 28.0), 1.0));
        }
        assert_eq!(place((300.0, 100.0), 1.0), (-1184.0, 420.0));
        assert_eq!(place((0.5, 0.5), 1.0), place((1.0, 1.0), 1.0));
    }

    #[test]
    fn visible_edges_keep_their_offsets_at_different_scales_and_label_widths() {
        let work = (-1920.0, 40.0, 1920.0, 1040.0);
        for scale in [1.0, 1.25, 1.5, 2.0] {
            for width in [80.0, 204.0] {
                let place =
                    |mode, cursor| overlay_position(mode, cursor, (width, 28.0), work, scale);
                let dx = (240.0 - width) * scale / 2.0;
                let dy = 18.0 * scale;
                let cursor = (-1200.0, 400.0);
                let (x, y) = place("cursor", cursor);
                assert_eq!((x + dx, y + dy), (cursor.0 + 16.0, cursor.1 + 20.0));

                let (x, y) = place("cursor", (-50.0, 1040.0));
                assert_eq!(x + 240.0 * scale - dx, -50.0 - 16.0);
                assert_eq!(y + 64.0 * scale - dy, 1040.0 - 20.0);

                let (x, y) = place("cursor", (work.0, work.1));
                assert_eq!(x + dx, work.0 + dy);
                assert_eq!(y + dy, work.1 + 20.0_f64.max(dy));

                let (x, y) = place("top-center", cursor);
                assert_eq!(x + 120.0 * scale, -960.0);
                assert_eq!(y + dy, 40.0 + 40.0 * scale);
                let (x, y) = place("bottom-center", cursor);
                assert_eq!(x + 120.0 * scale, -960.0);
                assert_eq!(y + 64.0 * scale - dy, 1080.0 - 60.0 * scale);
            }
        }
    }
}
