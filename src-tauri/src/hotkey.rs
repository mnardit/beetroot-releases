//! Layout-aware global hotkey manager using direct Windows `RegisterHotKey` API.
//!
//! Bypasses Tauri's global-shortcut plugin (which hardcodes QWERTY VK codes) by
//! mapping physical scan codes → layout-correct virtual keys via `MapVirtualKeyExW`.
//!
//! Runs a dedicated background thread with a Windows message loop (`GetMessageW`).

mod layout;
pub(crate) use layout::SearchKeys;

use keyboard_types::Code;
use std::collections::HashMap;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::mpsc;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Listener, Manager};
use tracing::{error, info, warn};

/// Current keyboard layout HKL as detected by the timer thread.
/// Updated every 250ms — `get_layout_key_labels()` reads this for instant
/// cache lookups instead of calling Windows APIs on every IPC request.
static CURRENT_HKL: AtomicIsize = AtomicIsize::new(0);

/// Foreground window HWND captured at the moment the clipboard changes.
/// Used by `get_clipboard_source()` as a race-free alternative to calling
/// `GetForegroundWindow()` at async IPC resolve time (50-200ms later).
static LAST_CLIPBOARD_HWND: AtomicIsize = AtomicIsize::new(0);

/// Returns the foreground HWND captured at the last clipboard change event.
pub fn last_clipboard_foreground() -> isize {
    LAST_CLIPBOARD_HWND.load(Ordering::Acquire)
}

use crate::window;

/// Fixed hotkey ID scheme.
pub const ID_MAIN_PRIMARY: i32 = 1;
pub const ID_MAIN_ALTGR: i32 = 2;
pub const ID_PLAIN_PRIMARY: i32 = 3;
pub const ID_PLAIN_ALTGR: i32 = 4;

// Microsoft IME sends a mode-dependent VK for scan 0x29, even on a US keyboard
// where MapVirtualKeyExW still reports VK_OEM_3. Keep the ordinary registration
// too: Notepad's frame and focused editor can have different layouts.
#[cfg(any(test, target_os = "windows"))]
pub(crate) const ID_IME_OFF: i32 = 5;
#[cfg(any(test, target_os = "windows"))]
pub(crate) const ID_IME_ON: i32 = 6;

#[cfg(any(test, target_os = "windows"))]
fn ime_aliases(
    id: i32,
    modifiers: u32,
    code: Code,
    primary: u32,
) -> impl Iterator<Item = (i32, u32)> {
    use crate::keyboard_hook::vk;
    let enabled = id == ID_MAIN_PRIMARY && modifiers == MOD_CONTROL && code == Code::Backquote;
    [
        (ID_IME_OFF, vk::DBE_SBCSCHAR),
        (ID_IME_ON, vk::DBE_DBCSCHAR),
    ]
    .into_iter()
    .filter(move |&(_, key)| enabled && key != primary)
}

/// Modifier flags for `RegisterHotKey` (Windows API constants).
pub const MOD_ALT: u32 = 0x0001;
pub const MOD_CONTROL: u32 = 0x0002;
pub const MOD_SHIFT: u32 = 0x0004;
pub const MOD_WIN: u32 = 0x0008;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Registration {
    Assign,
    Saved,
}

fn check_undo(
    modifiers: u32,
    vk: u32,
    registration: Registration,
    action: &str,
) -> Result<(), String> {
    if modifiers == MOD_CONTROL && vk == crate::keyboard_hook::vk::Z {
        if registration == Registration::Assign {
            return Err("Ctrl+Z is reserved for Undo".into());
        }
        warn!(
            action,
            "saved shortcut resolves to Ctrl+Z on this layout and takes priority over Undo"
        );
    }
    Ok(())
}

/// Commands sent from the main thread to the hotkey thread.
enum HotkeyCommand {
    Register {
        id: i32,
        modifiers: u32,
        code: Code,
        registration: Registration,
        result_tx: mpsc::Sender<Result<(), String>>,
    },
    Unregister {
        id: i32,
        result_tx: mpsc::Sender<()>,
    },
    Stop,
}

/// Thread-safe handle to the hotkey background thread.
/// Clone + Send — safe to store in Tauri managed state.
pub struct HotkeyManager {
    sender: mpsc::Sender<HotkeyCommand>,
    thread_id: u32,
}

/// Custom message to wake the hotkey thread's `GetMessageW` loop.
const WM_USER: u32 = 0x0400;
const WM_HOTKEY: u32 = 0x0312;
const WM_TIMER: u32 = 0x0113;
const WM_LAYOUT_CHANGED: u32 = WM_USER + 1;
/// Posted by keyboard_hook.rs when a navigation key is pressed in no-focus mode.
/// wParam = VK code (e.g. VK_DOWN=0x28, VK_SPACE=0x20, VK_RETURN=0x0D, VK_ESCAPE=0x1B)
pub(crate) const WM_NAV_KEY: u32 = WM_USER + 2;
/// Mouse hook messages carry signed screen coordinates in WPARAM and the
/// popup generation in LPARAM. Only a left click toggles the tray icon.
pub(crate) const WM_CLICK_OUTSIDE: u32 = WM_USER + 3;
pub(crate) const WM_RIGHT_CLICK_OUTSIDE: u32 = WM_USER + 4;
const WM_CLIPBOARDUPDATE: u32 = 0x031D;
const WM_INPUTLANGCHANGE: u32 = 0x0051;
const LAYOUT_SUBCLASS_ID: usize = 0xBEE7;

impl HotkeyManager {
    /// Spawn the hotkey background thread. Returns immediately.
    pub fn new(app_handle: AppHandle) -> Self {
        // Resolve user settings outside the hook, including disabled bindings.
        app_handle.listen("popup-shortcuts", |event| {
            if let Ok(keys) = serde_json::from_str::<[Option<(String, u32)>; 2]>(event.payload()) {
                for (slot, key) in crate::keyboard_hook::WINDOW_KEYS.iter().zip(keys) {
                    let binding = key.and_then(|(code, mods)| {
                        let scan = code_to_scancode(&code.parse().ok()?)?;
                        (mods < 16 && mods & (MOD_ALT | MOD_CONTROL | MOD_WIN) != 0)
                            .then_some(u32::from(scan) << 4 | mods)
                    });
                    slot.store(binding.unwrap_or(0), Ordering::Relaxed);
                }
                #[cfg(target_os = "windows")]
                check_popup_undo(current_layout());
            }
        });
        let (cmd_tx, cmd_rx) = mpsc::channel::<HotkeyCommand>();
        let (tid_tx, tid_rx) = mpsc::channel::<u32>();

        std::thread::spawn(move || {
            hotkey_thread_main(app_handle, cmd_rx, tid_tx);
        });

        let thread_id = tid_rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .expect("hotkey thread failed to send thread ID within 5s");
        info!(thread_id, "HotkeyManager started");

        HotkeyManager {
            sender: cmd_tx,
            thread_id,
        }
    }

    /// Register a hotkey. Blocks until the hotkey thread processes the request.
    pub(crate) fn register(
        &self,
        id: i32,
        modifiers: u32,
        code: Code,
        registration: Registration,
    ) -> Result<(), String> {
        if code_to_scancode(&code)
            .is_some_and(|scan| crate::keyboard_hook::reserved(modifiers, u32::from(scan)))
        {
            return Err("Shortcut reserved for the clipboard popup".into());
        }
        let (result_tx, result_rx) = mpsc::channel();
        self.sender
            .send(HotkeyCommand::Register {
                id,
                modifiers,
                code,
                registration,
                result_tx,
            })
            .map_err(|e| format!("failed to send register command: {}", e))?;
        wake_thread(self.thread_id);
        result_rx
            .recv()
            .map_err(|e| format!("failed to receive register result: {}", e))?
    }

    /// Unregister a hotkey by ID and wait for the native thread to finish.
    pub fn unregister(&self, id: i32) -> Result<(), String> {
        let (result_tx, result_rx) = mpsc::channel();
        self.sender
            .send(HotkeyCommand::Unregister { id, result_tx })
            .map_err(|e| format!("failed to send unregister command: {e}"))?;
        wake_thread(self.thread_id);
        result_rx
            .recv()
            .map_err(|e| format!("failed to receive unregister result: {e}"))
    }

    /// Get the background thread ID (for subclass → thread message posting).
    pub fn thread_id(&self) -> u32 {
        self.thread_id
    }
}

impl Drop for HotkeyManager {
    fn drop(&mut self) {
        let _ = self.sender.send(HotkeyCommand::Stop);
        wake_thread(self.thread_id);
    }
}

/// Post `WM_USER` to the hotkey thread to break `GetMessageW` blocking.
fn wake_thread(thread_id: u32) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
        // SAFETY: `thread_id` is the hotkey background thread's ID (valid for the
        // process lifetime); WM_USER with null wParam/lParam is a benign wake-up
        // message; PostThreadMessageW is safe to call from any thread.
        unsafe {
            let _ = PostThreadMessageW(thread_id, WM_USER, None, None);
        }
    }
}

/// A registered hotkey — stores Code + modifiers for re-registration
/// when the keyboard layout changes at runtime.
#[cfg(target_os = "windows")]
struct RegHotkey {
    id: i32,
    modifiers: u32,
    code: Code,
}

/// The hotkey thread's main loop.
fn hotkey_thread_main(
    app_handle: AppHandle,
    cmd_rx: mpsc::Receiver<HotkeyCommand>,
    tid_tx: mpsc::Sender<u32>,
) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetMessageW, KillTimer, PeekMessageW, SetTimer, MSG, PM_NOREMOVE,
        };

        // Force message queue creation with PeekMessage
        let mut msg = MSG::default();
        // SAFETY: PeekMessageW writes into `msg` (stack-allocated MSG); hwnd=None
        // means any window on this thread; PM_NOREMOVE leaves the message in the
        // queue; called here only to ensure the thread has a message queue.
        unsafe {
            let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        }

        // SAFETY: GetCurrentThreadId takes no arguments and always succeeds;
        // it returns the calling thread's OS ID, valid for the thread's lifetime.
        let tid = unsafe { windows::Win32::System::Threading::GetCurrentThreadId() };
        let _ = tid_tx.send(tid);

        // Track registered hotkeys (with Code) for layout-change re-registration
        let mut registered_hotkeys: Vec<RegHotkey> = Vec::new();
        // Prime AltGr and the labels before the first hotkey can open the
        // popup. The first timer tick should only re-register on a change.
        // SAFETY: query the current foreground thread's layout.
        let mut last_layout = unsafe { get_active_keyboard_layout() }.0 as isize;
        CURRENT_HKL.store(last_layout, Ordering::Relaxed);
        crate::keyboard_hook::update_zoom_keys(last_layout);

        // Create a message-only window for receiving WM_CLIPBOARDUPDATE.
        // Captures GetForegroundWindow() at clipboard change time (race-free).
        // SAFETY: RegisterClassW/CreateWindowExW/AddClipboardFormatListener are
        // all standard Win32 APIs called on the hotkey background thread with a
        // valid message queue (PeekMessageW above). `clipboard_wndproc` is a valid
        // `unsafe extern "system"` fn with the required WNDPROC signature.
        // `class_name` is a NUL-terminated UTF-16 literal that outlives the calls.
        // HWND_MESSAGE creates a message-only window (no screen presence, no z-order).
        unsafe {
            use windows::core::w;
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::{
                CreateWindowExW, RegisterClassW, HMENU, HWND_MESSAGE, WINDOW_EX_STYLE, WNDCLASSW,
                WS_OVERLAPPED,
            };

            unsafe extern "system" fn clipboard_wndproc(
                hwnd: HWND,
                msg: u32,
                wparam: windows::Win32::Foundation::WPARAM,
                lparam: windows::Win32::Foundation::LPARAM,
            ) -> windows::Win32::Foundation::LRESULT {
                windows::Win32::UI::WindowsAndMessaging::DefWindowProcW(hwnd, msg, wparam, lparam)
            }

            let class_name = w!("BeetrootClipboardMonitor");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(clipboard_wndproc),
                lpszClassName: class_name,
                ..Default::default()
            };
            RegisterClassW(&wc);
            if let Ok(hwnd) = CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                class_name,
                w!(""),
                WS_OVERLAPPED,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                HMENU::default(),
                None,
                None,
            ) {
                use windows::Win32::System::DataExchange::AddClipboardFormatListener;
                if AddClipboardFormatListener(hwnd).is_ok() {
                    info!("AddClipboardFormatListener installed on message-only window");
                } else {
                    warn!("AddClipboardFormatListener failed");
                }
            } else {
                warn!("Failed to create clipboard monitor window");
            }
        }

        // Poll keyboard layout every 250ms as a fallback for external-window
        // layout changes.  WM_INPUTLANGCHANGE subclass (installed on the Tauri
        // HWND) handles the focused-window case with zero latency.
        // SAFETY: SetTimer with hwnd=None creates a thread-message timer (fires
        // WM_TIMER on this thread); 250ms interval; callback=None means the
        // message is posted rather than calling a callback — fully safe.
        let timer_id = unsafe { SetTimer(None, 0, 250, None) };

        loop {
            // SAFETY: GetMessageW writes into `msg` (stack-allocated MSG);
            // hwnd=None retrieves all messages for this thread (including
            // thread messages posted with PostThreadMessageW); min=0/max=0
            // disables filtering so WM_HOTKEY and WM_TIMER are not missed.
            let ret = unsafe { GetMessageW(&mut msg, None, 0, 0) };
            if !ret.as_bool() {
                // WM_QUIT or error
                break;
            }

            if msg.message == WM_HOTKEY {
                let hotkey_id = msg.wParam.0 as i32;
                handle_hotkey_press(
                    &app_handle,
                    match hotkey_id {
                        ID_IME_OFF | ID_IME_ON => ID_MAIN_PRIMARY,
                        other => other,
                    },
                );
            } else if msg.message == WM_TIMER {
                crate::keyboard_hook::check_foreground();
                // The callback already passes keys through on a foreground change.
                // Also dismiss the unattended popup, even if no key was pressed.
                if crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst)
                    && crate::WINDOW_VISIBLE.load(Ordering::SeqCst)
                    && crate::keyboard_hook::unattended()
                {
                    dismiss_unattended_popup(&app_handle);
                }
                // SAFETY: get_active_keyboard_layout is an `unsafe fn` that only
                // calls Win32 APIs (GetForegroundWindow, GetWindowThreadProcessId,
                // EnumChildWindows, GetKeyboardLayout) with OS-provided handles.
                let current_layout = unsafe { get_active_keyboard_layout() };
                let current_hkl = current_layout.0 as isize;
                handle_layout_change(
                    current_hkl,
                    &mut last_layout,
                    &registered_hotkeys,
                    &app_handle,
                    "timer",
                );
            } else if msg.message == WM_NAV_KEY {
                // Posted by keyboard_hook.rs for popup keys
                let vk = msg.wParam.0 as u32;
                dispatch_nav_vk(&app_handle, vk, msg.lParam.0 as u64);
            } else if matches!(msg.message, WM_CLICK_OUTSIDE | WM_RIGHT_CLICK_OUTSIDE) {
                let x = msg.wParam.0 as u32 as i32;
                let y = (msg.wParam.0 as u64 >> 32) as i32;
                handle_click_outside(
                    &app_handle,
                    x,
                    y,
                    msg.lParam.0 as u64,
                    msg.message == WM_CLICK_OUTSIDE,
                );
            } else if msg.message == WM_LAYOUT_CHANGED {
                // Posted by layout_subclass_proc on WM_INPUTLANGCHANGE
                let new_hkl = msg.wParam.0 as isize;
                handle_layout_change(
                    new_hkl,
                    &mut last_layout,
                    &registered_hotkeys,
                    &app_handle,
                    "subclass",
                );
            } else if msg.message == WM_CLIPBOARDUPDATE {
                // Capture foreground window at the exact moment clipboard changes.
                // get_clipboard_source() reads this cached HWND instead of calling
                // GetForegroundWindow() at async IPC resolve time (race-free).
                // SAFETY: GetForegroundWindow takes no arguments; returns the
                // foreground HWND or null — both are valid isize values to store.
                let fg = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
                LAST_CLIPBOARD_HWND.store(fg.0 as isize, Ordering::Release);
            } else if msg.message == WM_USER {
                // Drain all pending commands
                while let Ok(cmd) = cmd_rx.try_recv() {
                    match cmd {
                        HotkeyCommand::Register {
                            id,
                            modifiers,
                            code,
                            registration,
                            result_tx,
                        } => {
                            // SAFETY: the foreground thread supplies the HKL.
                            let hkl = unsafe { get_active_keyboard_layout() }.0 as isize;
                            let result =
                                register_hotkey_win(id, modifiers, code, hkl, registration);
                            if result.is_ok() {
                                registered_hotkeys.retain(|h| h.id != id);
                                registered_hotkeys.push(RegHotkey {
                                    id,
                                    modifiers,
                                    code,
                                });
                            }
                            let _ = result_tx.send(result);
                        }
                        HotkeyCommand::Unregister { id, result_tx } => {
                            unregister_hotkey_win(id);
                            registered_hotkeys.retain(|h| h.id != id);
                            let _ = result_tx.send(());
                        }
                        HotkeyCommand::Stop => {
                            for hk in &registered_hotkeys {
                                unregister_hotkey_win(hk.id);
                            }
                            registered_hotkeys.clear();
                            // SAFETY: `timer_id` is the ID returned by SetTimer above;
                            // called on the same thread that created the timer (required
                            // by the Win32 API contract); hwnd=None matches the creation call.
                            unsafe {
                                let _ = KillTimer(None, timer_id);
                            }
                            return;
                        }
                    }
                }
            }
        }

        // Cleanup on exit
        for hk in &registered_hotkeys {
            unregister_hotkey_win(hk.id);
        }
        // SAFETY: same as the KillTimer in HotkeyCommand::Stop above.
        unsafe {
            let _ = KillTimer(None, timer_id);
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = tid_tx.send(0);
        // Non-Windows: just block on commands (no-op)
        for cmd in cmd_rx {
            if let HotkeyCommand::Stop = cmd {
                break;
            }
        }
    }
}

/// Debounce interval for hotkey presses.  When the user holds the hotkey,
/// Windows sends repeated WM_HOTKEY messages (~30/s).  We ignore repeats
/// within this window to prevent the window from rapidly toggling.
const HOTKEY_DEBOUNCE_MS: u128 = 300;

/// Dispatch a hotkey press based on its ID.
/// Called exclusively from the hotkey background thread (single-threaded).
fn handle_hotkey_press(app_handle: &AppHandle, hotkey_id: i32) {
    thread_local! {
        static LAST_PRESS: std::cell::RefCell<HashMap<i32, Instant>> =
            std::cell::RefCell::new(HashMap::new());
    }

    // Debounce per hotkey ID so that e.g. Ctrl+` held down doesn't
    // block a quick Ctrl+1 pressed shortly after.
    let now = Instant::now();
    let should_skip = LAST_PRESS.with(|cell| {
        let mut map = cell.borrow_mut();
        if let Some(last) = map.get(&hotkey_id) {
            if now.duration_since(*last).as_millis() < HOTKEY_DEBOUNCE_MS {
                return true;
            }
        }
        map.insert(hotkey_id, now);
        false
    });

    if should_skip {
        #[cfg(target_os = "windows")]
        if matches!(hotkey_id, ID_MAIN_PRIMARY | ID_MAIN_ALTGR) {
            crate::keyboard_hook::cancel_opening();
        }
        return;
    }

    match hotkey_id {
        ID_MAIN_PRIMARY | ID_MAIN_ALTGR => {
            // Capture at the gesture, before the UI thread can be delayed or Explorer's
            // edit can close. Serialize target replacement with the paste handoff.
            #[cfg(target_os = "windows")]
            let target = window::capture_paste_target();
            #[cfg(target_os = "windows")]
            if crate::WINDOW_PINNED.load(Ordering::SeqCst)
                && !crate::WINDOW_VISIBLE.load(Ordering::SeqCst)
            {
                crate::keyboard_hook::wait_for_pinned_input();
            }
            let app = app_handle.clone();
            let _ = app_handle.run_on_main_thread(move || {
                #[cfg(target_os = "windows")]
                if let Some(state) = app.try_state::<crate::PreviousForegroundWindow>() {
                    *state.0.lock() = target;
                }
                toggle_popup(&app);
            });
        }
        ID_PLAIN_PRIMARY | ID_PLAIN_ALTGR => {
            #[cfg(target_os = "windows")]
            {
                let target = window::capture_paste_target();
                let sequence = crate::commands::get_clipboard_sequence().unwrap_or(0);
                let id = PLAIN_TARGET
                    .lock()
                    .begin(crate::NOFOCUS_GENERATION.load(Ordering::SeqCst), target);
                if sequence != 0 {
                    let payload = serde_json::json!({ "requestId": id, "sequence": sequence });
                    if let Err(e) = app_handle.emit("plain-text-paste", payload) {
                        error!(error = %e, "failed to emit plain-text-paste event");
                    }
                }
            }
        }
        _ => {
            warn!(hotkey_id, "unknown hotkey ID fired");
        }
    }
}

// Keep the last ID after consumption so a newer gesture can still cancel
// a worker waiting for focus or modifier release.
#[derive(Default)]
pub(crate) struct PlainTarget {
    pub id: u64,
    pending: Option<(u64, window::PasteTarget)>,
}

impl PlainTarget {
    fn begin(&mut self, generation: u64, target: window::PasteTarget) -> u64 {
        self.id += 1;
        self.pending = Some((generation, target));
        self.id
    }

    pub fn pending(&self, id: u64) -> bool {
        self.id == id && self.pending.is_some()
    }

    pub fn take(&mut self, id: u64) -> Option<(u64, window::PasteTarget)> {
        if self.id != id {
            return None;
        }
        self.pending.take()
    }
}

#[cfg(target_os = "windows")]
pub(crate) static PLAIN_TARGET: parking_lot::Mutex<PlainTarget> =
    parking_lot::Mutex::new(PlainTarget {
        id: 0,
        pending: None,
    });

#[test]
fn stale_plain_paste_cannot_write_or_consume_the_next_target() {
    let mut requests = PlainTarget::default();
    let first = requests.begin(
        7,
        window::PasteTarget {
            window: 11,
            edit: 0,
        },
    );
    let second = requests.begin(
        7,
        window::PasteTarget {
            window: 22,
            edit: 0,
        },
    );
    assert!(!requests.pending(first));
    assert!(requests.take(first).is_none());
    assert!(requests.pending(second));
    assert_eq!(requests.take(second).unwrap().1.window, 22);
    assert!(!requests.pending(second));
    assert!(requests.take(second).is_none());
    assert_eq!(requests.id, second);
    requests.begin(7, window::PasteTarget::default());
    assert_ne!(requests.id, second);
}

fn toggle_popup(app_handle: &AppHandle) {
    if let Some(win) = app_handle.get_webview_window("main") {
        // Use atomic state instead of win.is_visible() — more reliable
        // when WS_EX_NOACTIVATE is set (no-focus mode).
        if crate::WINDOW_VISIBLE.load(std::sync::atomic::Ordering::SeqCst) {
            // A focused window that another app covered (Settings open keeps it
            // from hiding on blur) comes back to the front instead of hiding.
            if !window::raise_if_covered(&win) {
                window::hide_and_clear_state(&win);
            }
        } else if crate::WINDOW_PINNED.load(Ordering::SeqCst) {
            window::advance_popup(&win);
            // Pinned — show in place with focus (user positioned it)
            // Clear stale WS_EX_NOACTIVATE from previous no-focus show
            crate::window::clear_no_activate(&win);
            let _ = win.show();
            let _ = win.set_focus();
            crate::WINDOW_VISIBLE.store(true, std::sync::atomic::Ordering::SeqCst);
            crate::NO_FOCUS_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
            let _ = app_handle.emit("no-focus-changed", false);
        } else {
            let mode = app_handle
                .try_state::<crate::CurrentWindowMode>()
                .map(|s| *s.0.lock());
            match mode {
                Some(crate::WindowMode::FollowCursor) => {
                    window::show_near_cursor(&win, false);
                }
                _ => {
                    window::show_on_active_monitor(&win, false);
                }
            }
        }
    }
}

/// Get the keyboard layout of the currently focused thread, correctly handling
/// WebView2's separate thread when Beetroot itself is the foreground window.
///
/// When another app is focused, returns that app's thread layout (standard).
/// When Beetroot is focused, Win+Space changes the *WebView2* thread's layout
/// (the child window that actually receives keyboard input), not the Tauri main
/// window thread.  `EnumChildWindows` recursively walks ALL descendant windows
/// at every nesting level (unlike `GetWindow(GW_CHILD)` which only iterates
/// direct children), finding the WebView2 renderer thread reliably.
#[cfg(target_os = "windows")]
unsafe fn get_active_keyboard_layout() -> windows::Win32::UI::Input::KeyboardAndMouse::HKL {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetForegroundWindow, GetWindowThreadProcessId,
    };

    struct EnumCtx {
        parent_tid: u32,
        found_tid: u32,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
        let ctx = &mut *(lparam.0 as *mut EnumCtx);
        let child_tid = GetWindowThreadProcessId(hwnd, None);
        if child_tid != 0 && child_tid != ctx.parent_tid {
            ctx.found_tid = child_tid;
            return BOOL(0); // stop enumeration
        }
        BOOL(1) // continue
    }

    let fg = GetForegroundWindow();
    let mut fg_pid = 0u32;
    let fg_tid = GetWindowThreadProcessId(fg, Some(&mut fg_pid));

    if fg_pid == std::process::id() {
        let mut ctx = EnumCtx {
            parent_tid: fg_tid,
            found_tid: 0,
        };
        let _ = EnumChildWindows(fg, Some(enum_cb), LPARAM(&mut ctx as *mut EnumCtx as isize));
        if ctx.found_tid != 0 {
            return GetKeyboardLayout(ctx.found_tid);
        }
    }

    GetKeyboardLayout(fg_tid)
}

/// Shared layout-change handler: updates CURRENT_HKL, re-registers hotkeys,
/// and emits the `keyboard-layout-changed` event.  Called from both the
/// WM_TIMER fallback and the WM_LAYOUT_CHANGED message (posted by subclass).
/// Idempotent — if `new_hkl == *last_layout`, this is a no-op.
#[cfg(target_os = "windows")]
fn handle_layout_change(
    new_hkl: isize,
    last_layout: &mut isize,
    registered_hotkeys: &[RegHotkey],
    app_handle: &AppHandle,
    source: &str,
) {
    CURRENT_HKL.store(new_hkl, Ordering::Relaxed);
    if new_hkl == *last_layout {
        return;
    }
    crate::keyboard_hook::update_zoom_keys(new_hkl);
    check_popup_undo(new_hkl);
    if !registered_hotkeys.is_empty() {
        info!(
            old = format!("0x{:X}", *last_layout),
            new = format!("0x{:X}", new_hkl),
            count = registered_hotkeys.len(),
            source,
            "keyboard layout changed, re-registering hotkeys"
        );
        for hk in registered_hotkeys {
            unregister_hotkey_win(hk.id);
        }
        for hk in registered_hotkeys {
            if let Err(e) =
                register_hotkey_win(hk.id, hk.modifiers, hk.code, new_hkl, Registration::Saved)
            {
                warn!(
                    id = hk.id,
                    error = %e,
                    "failed to re-register hotkey after layout change"
                );
            }
        }
    }
    let keys = layout::get(new_hkl);
    if let Err(e) = app_handle.emit("keyboard-layout-changed", &keys.labels) {
        warn!(error = %e, "failed to emit keyboard-layout-changed");
    }
    *last_layout = new_hkl;
}

/// Install a window subclass on the Tauri main HWND to intercept
/// `WM_INPUTLANGCHANGE` and immediately notify the hotkey background thread.
/// This provides zero-latency layout change detection when Beetroot is focused.
#[cfg(target_os = "windows")]
pub fn install_layout_subclass(hwnd: windows::Win32::Foundation::HWND, hotkey_thread_id: u32) {
    use windows::Win32::UI::Shell::SetWindowSubclass;
    // SAFETY: `hwnd` is the live Tauri main window handle (extracted via
    // raw-window-handle 0.6 in lib.rs setup). `layout_subclass_proc` is a valid
    // `unsafe extern "system"` fn with the required subclass signature.
    // `LAYOUT_SUBCLASS_ID` is a unique usize constant that won't collide with
    // other subclasses; `hotkey_thread_id` is stored as dw_ref_data.
    let ok = unsafe {
        SetWindowSubclass(
            hwnd,
            Some(layout_subclass_proc),
            LAYOUT_SUBCLASS_ID,
            hotkey_thread_id as usize,
        )
    };
    if ok.as_bool() {
        info!("installed WM_INPUTLANGCHANGE subclass on main HWND");
    } else {
        warn!("failed to install WM_INPUTLANGCHANGE subclass");
    }
}

/// Subclass window procedure that forwards `WM_INPUTLANGCHANGE` to the hotkey
/// background thread via `PostThreadMessageW`.  The hotkey thread's message loop
/// handles `WM_LAYOUT_CHANGED` to update CURRENT_HKL and re-register hotkeys.
#[cfg(target_os = "windows")]
unsafe extern "system" fn layout_subclass_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    _uid_subclass: usize,
    dw_ref_data: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::Shell::DefSubclassProc;
    use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;

    // --- No-focus mode: block activation and focus messages ---
    // Prevents WebView2/Chromium from stealing focus when the window becomes visible.
    // Without this, F2 rename in Explorer and similar focus-sensitive operations
    // are interrupted when Beetroot opens.
    const WM_ACTIVATE: u32 = 0x0006;
    const WM_SETFOCUS: u32 = 0x0007;
    const WM_MOUSEACTIVATE: u32 = 0x0021;
    const WA_INACTIVE: u32 = 0;
    const MA_NOACTIVATE: i32 = 3;

    if crate::NO_FOCUS_ACTIVE.load(std::sync::atomic::Ordering::Relaxed) {
        match msg {
            WM_ACTIVATE => {
                let activation = (wparam.0 & 0xFFFF) as u32;
                if activation != WA_INACTIVE {
                    // Block activation — WebView2 cannot steal focus
                    return windows::Win32::Foundation::LRESULT(0);
                }
            }
            WM_SETFOCUS => {
                // Block focus entirely in no-focus mode
                return windows::Win32::Foundation::LRESULT(0);
            }
            WM_MOUSEACTIVATE => {
                // Don't activate on click, but still process the click event.
                // When user clicks to search, React calls activateWindow() IPC
                // which sets NO_FOCUS_ACTIVE=false, then SetForegroundWindow works.
                return windows::Win32::Foundation::LRESULT(MA_NOACTIVATE as isize);
            }
            _ => {}
        }
    }

    // --- Layout change forwarding ---
    if msg == WM_INPUTLANGCHANGE {
        let new_hkl = lparam.0 as usize;
        let hotkey_tid = dw_ref_data as u32;
        let _ = PostThreadMessageW(
            hotkey_tid,
            WM_LAYOUT_CHANGED,
            windows::Win32::Foundation::WPARAM(new_hkl),
            windows::Win32::Foundation::LPARAM(0),
        );
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

#[cfg(target_os = "windows")]
fn layout_vk(scan: u32, hkl: isize) -> u32 {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        MapVirtualKeyExW, HKL, MAP_VIRTUAL_KEY_TYPE,
    };
    // SAFETY: Set 1 scan, MAPVK_VSC_TO_VK_EX and the layout reported by Windows.
    unsafe { MapVirtualKeyExW(scan, MAP_VIRTUAL_KEY_TYPE(3), HKL(hkl as *mut _)) }
}

#[cfg(target_os = "windows")]
fn check_popup_undo(hkl: isize) {
    for (key, action) in crate::keyboard_hook::WINDOW_KEYS
        .iter()
        .zip(["pin", "follow"])
    {
        let binding = key.load(Ordering::Relaxed);
        if binding & 0xf == MOD_CONTROL {
            let _ = check_undo(
                MOD_CONTROL,
                layout_vk(binding >> 4, hkl),
                Registration::Saved,
                action,
            );
        }
    }
}

/// Register a single hotkey against the same HKL that triggered the update.
#[cfg(target_os = "windows")]
fn register_hotkey_win(
    id: i32,
    modifiers: u32,
    code: Code,
    hkl: isize,
    registration: Registration,
) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, HOT_KEY_MODIFIERS};

    let scan =
        code_to_scancode(&code).ok_or_else(|| format!("unsupported key code: {:?}", code))?;
    let vk = layout_vk(u32::from(scan), hkl);
    let action = match id {
        ID_MAIN_PRIMARY | ID_MAIN_ALTGR => "main",
        _ => "plain-text",
    };
    check_undo(modifiers, vk, registration, action)?;
    if vk == 0 {
        return Err(format!(
            "MapVirtualKeyExW returned 0 for scan code 0x{:02X} (code={:?})",
            scan, code
        ));
    }

    info!(
        id,
        scan = format!("0x{:02X}", scan),
        vk = format!("0x{:02X}", vk),
        modifiers = format!("0x{:02X}", modifiers),
        "registering hotkey"
    );

    // SAFETY: RegisterHotKey with hwnd=None registers a thread-level hotkey;
    // `id` is a caller-chosen non-zero integer; `HOT_KEY_MODIFIERS(modifiers)`
    // wraps a u32 bitmask of valid modifier flags; `vk` is a non-zero VK
    // code from MapVirtualKeyExW above.  Must be called on the hotkey thread.
    let result = unsafe { RegisterHotKey(None, id, HOT_KEY_MODIFIERS(modifiers), vk) };

    if result.is_err() {
        let err = std::io::Error::last_os_error();
        Err(format!(
            "RegisterHotKey failed for id={}, vk=0x{:02X}: {}",
            id, vk, err
        ))
    } else {
        crate::keyboard_hook::track_popup_hotkey(id, vk, modifiers);
        for (alias, key) in ime_aliases(id, modifiers, code, vk) {
            if let Err(err) =
                // SAFETY: same thread and modifiers as above, with distinct fixed IDs.
                unsafe { RegisterHotKey(None, alias, HOT_KEY_MODIFIERS(modifiers), key) }
            {
                tracing::debug!(key, %err, "could not register Japanese IME hotkey");
            } else {
                crate::keyboard_hook::track_popup_hotkey(alias, key, modifiers);
            }
        }
        Ok(())
    }
}

/// Unregister a single hotkey by ID.
#[cfg(target_os = "windows")]
fn unregister_hotkey_win(id: i32) {
    use windows::Win32::UI::Input::KeyboardAndMouse::UnregisterHotKey;
    if id == ID_MAIN_PRIMARY {
        unregister_hotkey_win(ID_IME_OFF);
        unregister_hotkey_win(ID_IME_ON);
    }
    crate::keyboard_hook::track_popup_hotkey(id, 0, 0);
    // SAFETY: UnregisterHotKey with hwnd=None targets the thread-level hotkey
    // registered by RegisterHotKey; `id` is the same integer used at
    // registration. Failure (e.g. never registered) is silently ignored.
    unsafe {
        let _ = UnregisterHotKey(None, id);
    }
}

#[cfg(not(target_os = "windows"))]
fn unregister_hotkey_win(_id: i32) {}

/// Map `keyboard_types::Code` to IBM PC AT Set 1 scan codes.
fn code_to_scancode(code: &Code) -> Option<u16> {
    static SCAN_MAP: std::sync::LazyLock<HashMap<Code, u16>> = std::sync::LazyLock::new(|| {
        let mut m = HashMap::new();
        // Letters
        m.insert(Code::KeyA, 0x1E);
        m.insert(Code::KeyB, 0x30);
        m.insert(Code::KeyC, 0x2E);
        m.insert(Code::KeyD, 0x20);
        m.insert(Code::KeyE, 0x12);
        m.insert(Code::KeyF, 0x21);
        m.insert(Code::KeyG, 0x22);
        m.insert(Code::KeyH, 0x23);
        m.insert(Code::KeyI, 0x17);
        m.insert(Code::KeyJ, 0x24);
        m.insert(Code::KeyK, 0x25);
        m.insert(Code::KeyL, 0x26);
        m.insert(Code::KeyM, 0x32);
        m.insert(Code::KeyN, 0x31);
        m.insert(Code::KeyO, 0x18);
        m.insert(Code::KeyP, 0x19);
        m.insert(Code::KeyQ, 0x10);
        m.insert(Code::KeyR, 0x13);
        m.insert(Code::KeyS, 0x1F);
        m.insert(Code::KeyT, 0x14);
        m.insert(Code::KeyU, 0x16);
        m.insert(Code::KeyV, 0x2F);
        m.insert(Code::KeyW, 0x11);
        m.insert(Code::KeyX, 0x2D);
        m.insert(Code::KeyY, 0x15);
        m.insert(Code::KeyZ, 0x2C);
        // Digits
        m.insert(Code::Digit1, 0x02);
        m.insert(Code::Digit2, 0x03);
        m.insert(Code::Digit3, 0x04);
        m.insert(Code::Digit4, 0x05);
        m.insert(Code::Digit5, 0x06);
        m.insert(Code::Digit6, 0x07);
        m.insert(Code::Digit7, 0x08);
        m.insert(Code::Digit8, 0x09);
        m.insert(Code::Digit9, 0x0A);
        m.insert(Code::Digit0, 0x0B);
        // Punctuation / special
        m.insert(Code::Backquote, 0x29);
        m.insert(Code::Minus, 0x0C);
        m.insert(Code::Equal, 0x0D);
        m.insert(Code::BracketLeft, 0x1A);
        m.insert(Code::BracketRight, 0x1B);
        m.insert(Code::Backslash, 0x2B);
        m.insert(Code::Semicolon, 0x27);
        m.insert(Code::Quote, 0x28);
        m.insert(Code::Comma, 0x33);
        m.insert(Code::Period, 0x34);
        m.insert(Code::Slash, 0x35);
        m.insert(Code::IntlBackslash, 0x56);
        m.insert(Code::Space, 0x39);
        // Function keys
        m.insert(Code::F1, 0x3B);
        m.insert(Code::F2, 0x3C);
        m.insert(Code::F3, 0x3D);
        m.insert(Code::F4, 0x3E);
        m.insert(Code::F5, 0x3F);
        m.insert(Code::F6, 0x40);
        m.insert(Code::F7, 0x41);
        m.insert(Code::F8, 0x42);
        m.insert(Code::F9, 0x43);
        m.insert(Code::F10, 0x44);
        m.insert(Code::F11, 0x57);
        m.insert(Code::F12, 0x58);
        m
    });
    SCAN_MAP.get(code).copied()
}

/// All physical key codes that can be displayed with layout-aware characters.
const DISPLAY_CODES: &[(&str, Code)] = &[
    ("KeyA", Code::KeyA),
    ("KeyB", Code::KeyB),
    ("KeyC", Code::KeyC),
    ("KeyD", Code::KeyD),
    ("KeyE", Code::KeyE),
    ("KeyF", Code::KeyF),
    ("KeyG", Code::KeyG),
    ("KeyH", Code::KeyH),
    ("KeyI", Code::KeyI),
    ("KeyJ", Code::KeyJ),
    ("KeyK", Code::KeyK),
    ("KeyL", Code::KeyL),
    ("KeyM", Code::KeyM),
    ("KeyN", Code::KeyN),
    ("KeyO", Code::KeyO),
    ("KeyP", Code::KeyP),
    ("KeyQ", Code::KeyQ),
    ("KeyR", Code::KeyR),
    ("KeyS", Code::KeyS),
    ("KeyT", Code::KeyT),
    ("KeyU", Code::KeyU),
    ("KeyV", Code::KeyV),
    ("KeyW", Code::KeyW),
    ("KeyX", Code::KeyX),
    ("KeyY", Code::KeyY),
    ("KeyZ", Code::KeyZ),
    ("Digit0", Code::Digit0),
    ("Digit1", Code::Digit1),
    ("Digit2", Code::Digit2),
    ("Digit3", Code::Digit3),
    ("Digit4", Code::Digit4),
    ("Digit5", Code::Digit5),
    ("Digit6", Code::Digit6),
    ("Digit7", Code::Digit7),
    ("Digit8", Code::Digit8),
    ("Digit9", Code::Digit9),
    ("Backquote", Code::Backquote),
    ("Minus", Code::Minus),
    ("Equal", Code::Equal),
    ("BracketLeft", Code::BracketLeft),
    ("BracketRight", Code::BracketRight),
    ("Backslash", Code::Backslash),
    ("Semicolon", Code::Semicolon),
    ("Quote", Code::Quote),
    ("Comma", Code::Comma),
    ("Period", Code::Period),
    ("Slash", Code::Slash),
    ("IntlBackslash", Code::IntlBackslash),
];

/// Pre-warm the label cache for ALL installed keyboard layouts at startup.
/// Called once during app init so that runtime layout switching is instant.
pub fn warm_label_cache() {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyboardLayoutList, HKL};

        // SAFETY: GetKeyboardLayoutList with buf=None returns the count of
        // installed layouts without writing anything — safe as a read-only query.
        let count = unsafe { GetKeyboardLayoutList(None) };
        if count <= 0 {
            return;
        }
        let mut layouts = vec![HKL::default(); count as usize];
        // SAFETY: `layouts` has exactly `count` elements (allocated above);
        // GetKeyboardLayoutList writes at most `count` HKL values into the slice.
        unsafe {
            GetKeyboardLayoutList(Some(&mut layouts));
        }

        for layout in layouts {
            let hkl = layout.0 as isize;
            let keys = layout::get(hkl);
            info!(
                hkl = format!("0x{:08X}", hkl),
                keys = keys.labels.len(),
                "pre-cached key labels for layout"
            );
        }
    }
}

fn current_layout() -> isize {
    let hkl = CURRENT_HKL.load(Ordering::Relaxed);
    #[cfg(target_os = "windows")]
    if hkl == 0 {
        // SAFETY: focus can arrive before the first layout timer tick.
        return unsafe { get_active_keyboard_layout() }.0 as isize;
    }
    hkl
}

pub fn get_layout_key_labels() -> HashMap<String, String> {
    layout::get(current_layout()).labels.clone()
}

pub(crate) fn get_search_keys() -> SearchKeys {
    layout::get(current_layout()).search.clone()
}

/// Parse modifier string flags into Windows API modifier bitmask.
pub fn parse_modifiers_to_win(modifiers: keyboard_types::Modifiers) -> u32 {
    let mut mods = 0u32;
    if modifiers.contains(keyboard_types::Modifiers::CONTROL) {
        mods |= MOD_CONTROL;
    }
    if modifiers.contains(keyboard_types::Modifiers::ALT) {
        mods |= MOD_ALT;
    }
    if modifiers.contains(keyboard_types::Modifiers::SHIFT) {
        mods |= MOD_SHIFT;
    }
    if modifiers.contains(keyboard_types::Modifiers::META) {
        mods |= MOD_WIN;
    }
    mods
}

// ---------------------------------------------------------------------------
// Dispatch popup keys from keyboard hook (WM_NAV_KEY)
// ---------------------------------------------------------------------------

/// Queue intercepted navigation on the main thread with its no-focus generation.
fn dispatch_nav_vk(app_handle: &AppHandle, vk: u32, generation: u64) {
    dispatch_nav_attempt(app_handle, vk, generation, NavAttempt::First);
}

enum NavAttempt {
    First,
    Retry(Option<String>),
}

pub(crate) fn retry_no_focus_navigation(
    app: AppHandle,
    vk: u32,
    generation: u64,
    text: Option<String>,
) {
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        dispatch_nav_attempt(&app, vk, generation, NavAttempt::Retry(text));
    });
}

fn cancel_action(vk: u32, generation: u64) {
    if vk == crate::keyboard_hook::vk::RETURN {
        crate::keyboard_hook::finish_enter(generation);
    } else if crate::keyboard_hook::shortcut_action(vk) == Some("delete") {
        crate::keyboard_hook::finish_delete(generation);
    }
}

fn dispatch_nav_attempt(app_handle: &AppHandle, vk: u32, generation: u64, attempt: NavAttempt) {
    let app = app_handle.clone();
    let queued = app_handle.run_on_main_thread(move || {
        let active = crate::keyboard_hook::active();
        if !active {
            cancel_action(vk, generation);
        }
        crate::keyboard_hook::dispatch_navigation_if_current(
            generation,
            crate::NOFOCUS_GENERATION.load(std::sync::atomic::Ordering::SeqCst),
            active,
            || {
                dispatch_current_nav_vk(&app, vk, generation, attempt);
            },
        );
    });
    if queued.is_err() {
        cancel_action(vk, generation);
    }
}

#[derive(Debug, PartialEq)]
enum Navigation {
    Action,
    Search(String),
    Consumed,
}

// Retries must never touch a subsequent key's pending accent, even for Space.
fn resolve_navigation(
    vk: u32,
    attempt: NavAttempt,
    first: impl FnOnce() -> Navigation,
) -> Navigation {
    use crate::keyboard_hook::{vk, SEARCH_KEY};
    match attempt {
        NavAttempt::First => first(),
        NavAttempt::Retry(Some(text)) if vk & SEARCH_KEY != 0 || vk == vk::SPACE => {
            Navigation::Search(text)
        }
        NavAttempt::Retry(_) => Navigation::Action,
    }
}

// The UI thread resolves keys. Overlay IPC can also invalidate the pending
// accent, including when the overlay closes without another keystroke.
#[derive(Default)]
struct SearchAccent {
    pending: Option<(u64, isize, String)>,
    blocked: Option<u64>,
}

static ACCENT: std::sync::LazyLock<parking_lot::Mutex<SearchAccent>> =
    std::sync::LazyLock::new(Default::default);

pub(crate) fn set_search_blocked(generation: Option<u64>, blocked: bool) {
    let mut accent = ACCENT.lock();
    let current = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    if generation.is_none_or(|id| id == current) {
        accent.block(current, blocked);
    }
}

impl SearchAccent {
    fn block(&mut self, generation: u64, blocked: bool) {
        self.blocked = blocked.then_some(generation);
        if blocked {
            self.pending = None;
        }
    }

    #[cfg(any(test, target_os = "windows"))]
    fn resolve(
        &mut self,
        generation: u64,
        hkl: isize,
        code: u32,
        translate: impl FnOnce() -> Option<(String, bool)>,
        keys: impl FnOnce() -> std::sync::Arc<layout::Layout>,
    ) -> Navigation {
        use crate::keyboard_hook::{vk, SEARCH_KEY};
        let pending = self
            .pending
            .take()
            .filter(|(id, layout, _)| (*id, *layout) == (generation, hkl))
            .map(|(_, _, accent)| accent);
        let (text, dead) = if code == vk::SPACE && pending.is_some() {
            (" ".into(), false)
        } else if code & SEARCH_KEY == 0 {
            return Navigation::Action;
        } else if self.blocked == Some(generation) {
            return Navigation::Consumed;
        } else if let Some(key) = translate() {
            key
        } else {
            return Navigation::Consumed;
        };
        if dead {
            self.pending = Some((generation, hkl, text));
            return pending.map_or(Navigation::Consumed, Navigation::Search);
        }
        let Some(accent) = pending else {
            return Navigation::Search(text);
        };
        let composed = keys()
            .search
            .pairs
            .get(&accent)
            .and_then(|pairs| pairs.get(&text))
            .cloned();
        Navigation::Search(composed.unwrap_or_else(|| {
            if text == " " {
                accent
            } else {
                format!("{accent}{text}")
            }
        }))
    }
}

#[cfg(target_os = "windows")]
fn first_navigation(code: u32, generation: u64) -> Navigation {
    use crate::keyboard_hook::{vk, SEARCH_KEY};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CAPITAL};
    let hkl = if code & SEARCH_KEY != 0 || code == vk::SPACE {
        // SAFETY: query the layout of the foreground thread.
        unsafe { get_active_keyboard_layout() }.0 as isize
    } else {
        0
    };
    ACCENT.lock().resolve(
        generation,
        hkl,
        code,
        || {
            // SAFETY: GetKeyState only reads the Caps Lock toggle.
            let caps = unsafe { GetKeyState(VK_CAPITAL.0 as i32) } & 1 != 0;
            layout::translate(hkl, code, caps, false)
        },
        || layout::get(hkl),
    )
}

fn dispatch_current_nav_vk(app_handle: &AppHandle, vk: u32, generation: u64, attempt: NavAttempt) {
    use crate::keyboard_hook::vk;
    const VK_UP: u32 = 0x26;
    const VK_DOWN: u32 = 0x28;
    const VK_LEFT: u32 = 0x25;
    const VK_RIGHT: u32 = 0x27;
    const VK_HOME: u32 = 0x24;
    const VK_END: u32 = 0x23;
    const VK_PRIOR: u32 = 0x21;
    const VK_NEXT: u32 = 0x22;
    const VK_SPACE: u32 = 0x20;
    const VK_RETURN: u32 = 0x0D;
    const VK_ESCAPE: u32 = 0x1B;

    let Some(win) = app_handle.get_webview_window("main") else {
        cancel_action(vk, generation);
        return;
    };

    const VK_TAB: u32 = 0x09;
    const VK_SHIFT_TAB: u32 = VK_TAB | crate::keyboard_hook::SHIFT_FLAG;

    // eval() bypasses Tauri's event system which fails to deliver events
    // to WebView without focus. Direct JS execution via eval() is reliable
    // regardless of window focus state.
    // Held state is transient. A retry could arrive after release.
    if matches!(
        vk,
        crate::keyboard_hook::CTRL_ALONE | crate::keyboard_hook::CTRL_CANCEL
    ) {
        let held = vk == crate::keyboard_hook::CTRL_ALONE;
        if let Err(e) = win.eval(format!(
            "if (window.__beetrootPopup === {generation}) window.__beetrootCtrlHeld?.({held})"
        )) {
            warn!("eval failed: {e}");
        }
        return;
    }
    let allow_retry = matches!(attempt, NavAttempt::First);
    let navigation = resolve_navigation(vk, attempt, || {
        #[cfg(target_os = "windows")]
        return first_navigation(vk, generation);
        #[cfg(not(target_os = "windows"))]
        Navigation::Action
    });
    let search;
    let (handler, action) = match navigation {
        Navigation::Consumed => return,
        Navigation::Search(text) => {
            search = format!("search:{text}");
            ("__beetrootAction", search.as_str())
        }
        Navigation::Action => match vk {
            vk::Z if !crate::keyboard_hook::can_undo() => return,
            vk::Z => ("__beetrootAction", "undo"),
            vk::F10 | vk::APPS => ("__beetrootNav", "context-menu"),
            vk::ADD => ("__beetrootNav", "zoom-in"),
            vk::SUBTRACT => ("__beetrootNav", "zoom-out"),
            vk::NUMPAD0 => ("__beetrootNav", "zoom-fit"),
            VK_DOWN => ("__beetrootNav", "down"),
            VK_UP => ("__beetrootNav", "up"),
            VK_LEFT => ("__beetrootNav", "left"),
            VK_RIGHT => ("__beetrootNav", "right"),
            VK_HOME => ("__beetrootNav", "home"),
            VK_END => ("__beetrootNav", "end"),
            VK_PRIOR => ("__beetrootNav", "pageup"),
            VK_NEXT => ("__beetrootNav", "pagedown"),
            VK_SPACE => ("__beetrootAction", "space"),
            VK_RETURN => ("__beetrootAction", "enter"),
            // The page closes its topmost layer (menu, dialog, preview, Settings) and hides
            // the window only when nothing is open; the script falls back to hiding when the
            // page cannot take the key.
            VK_ESCAPE => ("__beetrootAction", "escape"),
            // The page takes focus into the topmost layer.
            VK_TAB => ("__beetrootAction", "tab"),
            VK_SHIFT_TAB => ("__beetrootAction", "shift-tab"),
            _ => {
                let Some(action) = crate::keyboard_hook::shortcut_action(vk) else {
                    return;
                };
                ("__beetrootAction", action)
            }
        },
    };
    let escape = if vk == VK_ESCAPE {
        crate::keyboard_hook::expect_escape(generation)
    } else {
        0
    };
    // A search character may itself be a quote or a backslash.
    let action = serde_json::to_string(action).unwrap();
    let guarded_js = format!(
        "{}\ndispatchNoFocusNavigation('{handler}', {action}, {vk}, {generation}, {allow_retry}, {escape});",
        include_str!("navigation-dispatch.js")
    );
    if let Err(e) = win.eval(&guarded_js) {
        warn!("eval failed: {e}");
        if vk == VK_ESCAPE {
            window::hide_and_clear_state(&win);
        } else {
            cancel_action(vk, generation);
        }
    }
}

#[cfg(target_os = "windows")]
fn dismiss_unattended_popup(app: &AppHandle) {
    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if generation == crate::NOFOCUS_GENERATION.load(Ordering::SeqCst)
            && crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst)
            && crate::WINDOW_VISIBLE.load(Ordering::SeqCst)
            && crate::keyboard_hook::unattended()
        {
            if let Some(win) = handle.get_webview_window("main") {
                window::hide_and_clear_state(&win);
            }
        }
    });
}

#[cfg(any(test, target_os = "windows"))]
fn current_click(posted: u64, current: u64, active: bool, visible: bool) -> bool {
    posted == current && active && visible
}

#[test]
fn outside_click_requires_the_same_visible_popup() {
    assert!(current_click(1, 1, true, true));
    assert!(!current_click(1, 2, true, true));
    assert!(!current_click(1, 1, false, true));
    assert!(!current_click(1, 1, true, false));
}

#[cfg(target_os = "windows")]
fn handle_click_outside(app: &AppHandle, x: i32, y: i32, generation: u64, left_click: bool) {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if !current_click(
            generation,
            crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
            crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst),
            crate::WINDOW_VISIBLE.load(Ordering::SeqCst),
        ) {
            return;
        }
        let Some(win) = handle.get_webview_window("main") else {
            return;
        };
        let inside = crate::window::get_hwnd(&win)
            .map(|hwnd| {
                let mut rect = RECT::default();
                // SAFETY: hwnd is a live window handle obtained from Tauri; rect is a valid out-param.
                let ok = unsafe { GetWindowRect(hwnd, &mut rect).is_ok() };
                ok && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
            })
            .unwrap_or(false);
        if inside {
            return;
        }
        // The tray toggles on left-button release. Hiding on press would reopen it.
        let tray_toggle = left_click
            && handle
                .tray_by_id("tray")
                .and_then(|t| t.rect().ok().flatten())
                .is_some_and(|rect| {
                    let pos = rect.position.to_physical::<i32>(1.0);
                    let size = rect.size.to_physical::<u32>(1.0);
                    (x.wrapping_sub(pos.x) as u32) < size.width
                        && (y.wrapping_sub(pos.y) as u32) < size.height
                });
        if !tray_toggle {
            crate::window::hide_and_clear_state(&win);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_uses_only_layout_pairs_and_never_crosses_shows_or_layouts() {
        use crate::keyboard_hook::{vk, SEARCH_KEY};
        use Navigation::{Action, Consumed, Search};
        let mut accent = SearchAccent::default();
        let mut keys = layout::Layout::default();
        for (dead, letter, result) in [
            ("^", "e", "ê"),
            ("´", "e", "é"),
            ("`", "a", "à"),
            ("¨", "e", "ë"),
            ("~", "a", "ą"),
            ("~", "l", "ł"),
            ("~", "n", "ń"),
            ("'", "c", "ç"),
            ("\"", "u", "ü"),
        ] {
            keys.search
                .pairs
                .entry(dead.into())
                .or_default()
                .insert(letter.into(), result.into());
        }
        let keys = std::sync::Arc::new(keys);
        let mut type_key = |id, hkl, text: &str, dead| {
            accent.resolve(
                id,
                hkl,
                if text == " " { vk::SPACE } else { SEARCH_KEY },
                || Some((text.into(), dead)),
                || keys.clone(),
            )
        };
        for (dead, pairs) in &keys.search.pairs {
            for (letter, result) in pairs {
                assert_eq!(type_key(1, 1, dead, true), Consumed);
                assert_eq!(type_key(1, 1, letter, false), Search(result.clone()));
                assert_eq!(type_key(1, 1, letter, false), Search(letter.clone()));
                assert_eq!(type_key(1, 1, dead, true), Consumed);
                assert_eq!(type_key(1, 1, " ", false), Search(dead.clone()));
            }
        }
        assert_eq!(type_key(1, 1, "^", true), Consumed);
        assert_eq!(type_key(1, 1, "s", false), Search("^s".into()));
        assert_eq!(type_key(1, 1, "^", true), Consumed);
        assert_eq!(type_key(2, 1, "e", false), Search("e".into()));
        assert_eq!(type_key(2, 1, "^", true), Consumed);
        assert_eq!(type_key(2, 2, " ", false), Action);
    }

    #[test]
    fn non_text_keys_and_blocked_search_cancel_the_accent() {
        use crate::keyboard_hook::{vk, CLEAR_ACCENT, SEARCH_KEY};
        use Navigation::{Action, Consumed, Search};
        let mut accent = SearchAccent::default();
        let press = |state: &mut SearchAccent, code, text: &str| {
            state.resolve(7, 1, code, || Some((text.into(), text == "^")), || panic!())
        };
        for action in [
            vk::LEFT,
            vk::DOWN,
            vk::ESCAPE,
            vk::RETURN,
            vk::TAB,
            0x2e,
            CLEAR_ACCENT,
        ] {
            assert_eq!(press(&mut accent, SEARCH_KEY, "^"), Consumed);
            assert_eq!(press(&mut accent, action, ""), Action);
            assert_eq!(press(&mut accent, vk::SPACE, ""), Action);
            assert_eq!(press(&mut accent, SEARCH_KEY, "e"), Search("e".into()));
        }
        assert_eq!(press(&mut accent, SEARCH_KEY, "^"), Consumed);
        accent.block(7, true);
        assert_eq!(press(&mut accent, vk::SPACE, ""), Action);
        assert_eq!(press(&mut accent, SEARCH_KEY, "^"), Consumed);
        accent.block(7, false);
        assert_eq!(press(&mut accent, SEARCH_KEY, "e"), Search("e".into()));
    }

    #[test]
    fn retry_reuses_composed_text_without_reading_the_keyboard() {
        use crate::keyboard_hook::{vk, SEARCH_KEY};
        for (code, text) in [(SEARCH_KEY | 0x45, "ê"), (vk::SPACE, "^")] {
            let result =
                resolve_navigation(code, NavAttempt::Retry(Some(text.into())), || panic!());
            assert_eq!(result, Navigation::Search(text.into()));
        }
        assert_eq!(
            resolve_navigation(vk::SPACE, NavAttempt::Retry(None), || panic!()),
            Navigation::Action
        );
    }

    #[test]
    fn layout_switch_preserves_saved_undo_conflicts_but_rejects_new_assignments() {
        // Same physical KeyZ on German (Y), then US (Z), then German again.
        for vk in [0x59, 0x5a, 0x59] {
            assert_eq!(
                check_undo(MOD_CONTROL, vk, Registration::Assign, "main").is_ok(),
                vk != 0x5a
            );
            assert!(check_undo(MOD_CONTROL, vk, Registration::Saved, "main").is_ok());
            assert!(check_undo(MOD_CONTROL | MOD_SHIFT, vk, Registration::Assign, "main").is_ok());
        }
    }

    #[test]
    fn japanese_mode_keys_follow_only_the_default_main_chord() {
        let aliases = |primary| {
            ime_aliases(ID_MAIN_PRIMARY, MOD_CONTROL, Code::Backquote, primary).collect::<Vec<_>>()
        };
        assert_eq!(aliases(0xc0), [(ID_IME_OFF, 0xf3), (ID_IME_ON, 0xf4)]);
        assert_eq!(aliases(0xf3), [(ID_IME_ON, 0xf4)]);
        assert_eq!(aliases(0xf4), [(ID_IME_OFF, 0xf3)]);
        for (id, mods, code) in [
            (ID_MAIN_PRIMARY, MOD_ALT, Code::Backquote),
            (ID_MAIN_PRIMARY, MOD_CONTROL, Code::KeyA),
            (ID_PLAIN_PRIMARY, MOD_CONTROL, Code::Backquote),
        ] {
            assert_eq!(ime_aliases(id, mods, code, 0xc0).next(), None);
        }
    }

    #[test]
    fn scancode_letters() {
        assert_eq!(code_to_scancode(&Code::KeyA), Some(0x1E));
        assert_eq!(code_to_scancode(&Code::KeyZ), Some(0x2C));
        assert_eq!(code_to_scancode(&Code::KeyQ), Some(0x10));
    }

    #[test]
    fn scancode_digits() {
        assert_eq!(code_to_scancode(&Code::Digit0), Some(0x0B));
        assert_eq!(code_to_scancode(&Code::Digit1), Some(0x02));
        assert_eq!(code_to_scancode(&Code::Digit9), Some(0x0A));
    }

    #[test]
    fn scancode_punctuation() {
        assert_eq!(code_to_scancode(&Code::Backquote), Some(0x29));
        assert_eq!(code_to_scancode(&Code::IntlBackslash), Some(0x56));
        assert_eq!(code_to_scancode(&Code::Semicolon), Some(0x27));
        assert_eq!(code_to_scancode(&Code::Slash), Some(0x35));
    }

    #[test]
    fn scancode_function_keys() {
        assert_eq!(code_to_scancode(&Code::F1), Some(0x3B));
        assert_eq!(code_to_scancode(&Code::F12), Some(0x58));
    }

    #[test]
    fn scancode_unknown_returns_none() {
        assert_eq!(code_to_scancode(&Code::Escape), None);
    }

    #[test]
    fn modifier_parsing() {
        let ctrl = keyboard_types::Modifiers::CONTROL;
        assert_eq!(parse_modifiers_to_win(ctrl), MOD_CONTROL);

        let ctrl_alt = keyboard_types::Modifiers::CONTROL | keyboard_types::Modifiers::ALT;
        assert_eq!(parse_modifiers_to_win(ctrl_alt), MOD_CONTROL | MOD_ALT);

        let all = keyboard_types::Modifiers::CONTROL
            | keyboard_types::Modifiers::ALT
            | keyboard_types::Modifiers::SHIFT
            | keyboard_types::Modifiers::META;
        assert_eq!(
            parse_modifiers_to_win(all),
            MOD_CONTROL | MOD_ALT | MOD_SHIFT | MOD_WIN
        );
    }
}
