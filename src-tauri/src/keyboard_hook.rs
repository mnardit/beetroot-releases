//! Low-level keyboard + mouse hooks for no-focus mode.
//!
//! - WH_KEYBOARD_LL: intercepts navigation keys (arrows, Space,
//!   Enter, Escape). Posts WM_NAV_KEY to the hotkey thread (which has a proven
//!   message loop for reliable app.emit()). Returns LRESULT(1) to suppress keys.
//!
//! - WH_MOUSE_LL: hides Beetroot on click outside (like Win+V).
//!
//! On each no-focus show, recover hooks silently removed by Windows
//! (LowLevelHooksTimeout). If it saw the gesture, refresh it when idle.
//!
//! Popup chords use the same conditional interception as navigation. They must
//! never remain registered with Windows when the popup loses its foreground.

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::time::{Duration, Instant};
#[cfg(target_os = "windows")]
use tracing::{debug, info, warn};

// Outside the VK range, including Shift+Tab. Only state changes leave the hook.
pub(crate) const CTRL_ALONE: u32 = 0x200;
pub(crate) const CTRL_CANCEL: u32 = 0x201;
pub(crate) const CLEAR_ACCENT: u32 = 0x202;

// Keys such as Delete can pass through without posting a popup action.
// Still cancel a pending dead key in order with intercepted text.
#[cfg(any(test, target_os = "windows"))]
fn cancels_accent(event: KeyEvent) -> bool {
    event.down && !matches!(event.vk, 0x10..=0x12 | 0x5b | 0x5c | 0xa0..=0xa5)
}

#[cfg(any(test, target_os = "windows"))]
mod positions {
    pub const LCONTROL: u32 = 0xA2;
    pub const RCONTROL: u32 = 0xA3;

    #[derive(Default)]
    pub struct Keys {
        generation: u64,
        down: [u64; 4],
        alone: bool,
    }

    impl Keys {
        // Track repeats without rearming a chord after its second key is released.
        pub fn event(
            &mut self,
            generation: u64,
            key: u32,
            down: bool,
            modified: bool,
        ) -> Option<u32> {
            if self.generation != generation {
                *self = Self {
                    generation,
                    ..Self::default()
                };
            }
            let word = self.down.get_mut((key / 64) as usize)?;
            let bit = 1 << (key % 64);
            if down && *word & bit != 0 {
                return None;
            }
            if down {
                *word |= bit;
            } else {
                *word &= !bit;
            }
            if down
                && matches!(key, LCONTROL | RCONTROL)
                && !modified
                && self.down.iter().map(|w| w.count_ones()).sum::<u32>() == 1
            {
                self.alone = true;
                Some(super::CTRL_ALONE)
            } else {
                self.cancel()
            }
        }

        pub fn cancel(&mut self) -> Option<u32> {
            std::mem::take(&mut self.alone).then_some(super::CTRL_CANCEL)
        }
    }

    #[test]
    fn ctrl_is_alone_until_release_another_key_or_click() {
        use super::{CTRL_ALONE, CTRL_CANCEL};
        for ctrl in [LCONTROL, RCONTROL] {
            let mut keys = Keys::default();
            assert_eq!(keys.event(1, ctrl, true, false), Some(CTRL_ALONE));
            assert_eq!(keys.event(1, ctrl, true, true), None);
            assert_eq!(keys.event(1, ctrl, false, false), Some(CTRL_CANCEL));
            assert_eq!(keys.event(1, ctrl, true, false), Some(CTRL_ALONE));
            assert_eq!(keys.event(1, 65, true, false), Some(CTRL_CANCEL));
            assert_eq!(keys.event(1, 65, false, false), None);
            assert_eq!(keys.event(1, ctrl, true, false), None);
            assert_eq!(keys.event(2, ctrl, true, false), Some(CTRL_ALONE));
            assert_eq!(keys.cancel(), Some(CTRL_CANCEL));
            assert_eq!(keys.event(2, ctrl, true, false), None);
            assert_eq!(keys.event(3, ctrl, true, true), None);
            assert_eq!(keys.event(4, 65, true, false), None);
            assert_eq!(keys.event(4, ctrl, true, false), None);
        }
    }
}

// Physical scan codes match KeyboardEvent.code. Keep the low-level callback
// allocation-free. Only the two configurable bindings change at runtime.
const ALT: u32 = 1;
const CTRL: u32 = 2;
const SHIFT: u32 = 4;
const WIN: u32 = 8;
const SHORTCUT: u32 = 0x300;
const BINDINGS: &[(u32, u32, &str)] = &[
    (ALT, 0x53, "delete"),
    (ALT, 0x1f, "star"),
    (ALT, 0x14, "transform"),
    (ALT, 0x22, "tags"),
    (CTRL, 0x2e, "copy"),
    (CTRL, 0x22, "tag-filter"),
    (CTRL, 0x39, "multi-select"),
    (CTRL, 0x02, "quick-select-0"),
    (CTRL, 0x03, "quick-select-1"),
    (CTRL, 0x04, "quick-select-2"),
    (CTRL, 0x05, "quick-select-3"),
    (CTRL, 0x06, "quick-select-4"),
    (CTRL, 0x07, "quick-select-5"),
    (CTRL, 0x08, "quick-select-6"),
    (CTRL, 0x09, "quick-select-7"),
    (CTRL, 0x0a, "quick-select-8"),
];
const PIN: u32 = 0x400;
const FOLLOW: u32 = 0x401;
pub(crate) const HELP: u32 = 0x402;
#[cfg(any(test, target_os = "windows"))]
const SUPPRESS_ONLY: u32 = 0x403;
const OPEN_VIEWER: u32 = 0x404;
pub(crate) static WINDOW_KEYS: [AtomicU32; 2] = [AtomicU32::new(0), AtomicU32::new(0)];
#[cfg(any(test, target_os = "windows"))]
static HELP_KEY: AtomicU32 = AtomicU32::new(u32::MAX);

pub(crate) fn shortcut_action(code: u32) -> Option<&'static str> {
    match code {
        PIN => Some("pin"),
        FOLLOW => Some("follow"),
        HELP => Some("help"),
        OPEN_VIEWER => Some("open-viewer"),
        _ => BINDINGS
            .get(code.checked_sub(SHORTCUT)? as usize)
            .map(|b| b.2),
    }
}

pub(crate) fn reserved(mods: u32, scan: u32) -> bool {
    // register_hotkey_win checks Undo by virtual key. Scan 0x2c can be W or Y.
    BINDINGS.iter().any(|&(m, s, _)| (mods, scan) == (m, s))
}

#[cfg(any(test, target_os = "windows"))]
fn needs_menu_mask(mods: u32, dispatch: bool) -> bool {
    dispatch && mods & (ALT | WIN) != 0
}

#[cfg(any(test, target_os = "windows"))]
fn shortcut_code(mods: u32, scan: u32, vk: u32, extended: bool) -> Option<u32> {
    // Only Alt+Delete uses an extended scan. Keypad decimal shares 0x53,
    // and extended media keys share scans with main-block letters.
    if scan == 0x53 {
        if !extended || vk != 0x2e || mods != ALT {
            return None;
        }
    } else if extended {
        return None;
    }
    if let Some(index) = WINDOW_KEYS
        .iter()
        .position(|key| key.load(Ordering::Relaxed) == (scan << 4 | mods))
    {
        return Some(PIN + index as u32);
    }
    if mods == CTRL && vk == vk::Z {
        return (GLOBAL_UNDO.load(Ordering::Relaxed) == 0 && can_undo()).then_some(vk::Z);
    }
    BINDINGS
        .iter()
        .position(|&(m, s, _)| (mods, scan) == (m, s))
        .map(|i| SHORTCUT + i as u32)
}

#[cfg(any(test, target_os = "windows"))]
static POPUP: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
#[cfg(any(test, target_os = "windows"))]
static TARGET: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

#[cfg(any(test, target_os = "windows"))]
static TARGET_FOCUS: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

#[cfg(any(test, target_os = "windows"))]
pub(crate) fn set_foreground_pair(popup: isize, target: isize, focus: isize) {
    TARGET_FOCUS.store(focus, Ordering::SeqCst);
    POPUP.store(popup, Ordering::SeqCst);
    TARGET.store(target, Ordering::SeqCst);
}

#[cfg(any(test, target_os = "windows"))]
fn belongs_to_popup(popup: isize, target: isize, foreground: isize) -> bool {
    foreground != 0 && (foreground == popup || foreground == target)
}

// The page confirms every 200 ms, including in views with no extra bindings.
// Queue popup keys during startup, dispatch only after confirmation.
const CONFIRM_TIMEOUT: Duration = Duration::from_millis(750);
#[cfg(any(test, target_os = "windows"))]
const OPENING_TIMEOUT: Duration = Duration::from_millis(200);
const DISMISS_TIMEOUT: Duration = Duration::from_secs(3);

// Publish under SESSION so a preempted IPC handler never makes the hook
// wait or forward Enter. A zero generation invalidates the entire snapshot.
// Generations round-trip through a JS Number (53 bits). Keep the pending
// Delete count with its owner so even immediate Ctrl+Z requires no lock.
const GENERATION_MASK: u64 = (1 << 53) - 1;
const CONFIRMED: u64 = 1 << 53;
const ONE_DELETE: u64 = 1 << 54;
static HOOK_STATE: AtomicU64 = AtomicU64::new(0);
static INTERCEPT_UNTIL: AtomicU64 = AtomicU64::new(0);

fn tick(now: Instant) -> u64 {
    static EPOCH: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    now.duration_since(*EPOCH.get_or_init(|| now)).as_nanos() as u64
}

struct Popup {
    generation: u64,
    last_seen: Instant,
    pending_escape: Option<u64>,
}

impl Popup {
    fn new(generation: u64, now: Instant) -> Self {
        Self {
            generation,
            last_seen: now,
            pending_escape: None,
        }
    }

    fn attended(&self, generation: u64, now: Instant) -> bool {
        let timeout = if self.pending_escape.is_some() {
            CONFIRM_TIMEOUT
        } else {
            DISMISS_TIMEOUT
        };
        self.generation == generation && now.duration_since(self.last_seen) < timeout
    }

    fn confirm(&mut self, generation: u64, escape: Option<u64>, now: Instant) -> bool {
        // A periodic heartbeat cannot acknowledge an eval that never ran.
        if self.pending_escape != escape || !self.attended(generation, now) {
            return false;
        }
        self.last_seen = now;
        self.pending_escape = None;
        true
    }

    fn publish(&self, confirmed: bool) {
        INTERCEPT_UNTIL.store(
            tick(self.last_seen) + CONFIRM_TIMEOUT.as_nanos() as u64,
            Ordering::SeqCst,
        );
        if confirmed {
            let previous = HOOK_STATE.fetch_or(CONFIRMED, Ordering::SeqCst);
            if previous & CONFIRMED == 0 {
                #[cfg(target_os = "windows")]
                post_hook_message(WM_CHECK_KEYS, self.generation);
            }
        } else {
            HOOK_STATE.store(self.generation, Ordering::SeqCst);
        }
    }
}

static AUTO_PASTE: AtomicBool = AtomicBool::new(false);
static SESSION: std::sync::Mutex<Option<Popup>> = std::sync::Mutex::new(None);
// The hook thread owns the event array. Other threads can cancel by generation,
// but only the hook thread can release input to the target.
static PENDING_ENTER: AtomicU64 = AtomicU64::new(0);
// The watchdog and SendInput compete for the same pending generation.
// Once claimed, only a successful injection can release the full buffer.
const EXPIRED: u64 = 1 << 63;
const INJECTING: u64 = 1 << 62;
const SENT: u64 = EXPIRED | INJECTING;

fn pending_generation(state: u64) -> u64 {
    state & GENERATION_MASK
}

#[cfg(any(test, target_os = "windows"))]
pub(crate) fn enter_expired(generation: u64) -> bool {
    PENDING_ENTER.load(Ordering::SeqCst) == (generation | EXPIRED)
}

#[cfg(any(test, target_os = "windows"))]
fn expire_enter(generation: u64) -> bool {
    PENDING_ENTER
        .compare_exchange(
            generation,
            generation | EXPIRED,
            Ordering::SeqCst,
            Ordering::SeqCst,
        )
        .is_ok()
}

#[cfg(any(test, target_os = "windows"))]
pub(crate) fn claim_injection(generation: u64) -> bool {
    match PENDING_ENTER.compare_exchange(
        generation,
        generation | INJECTING,
        Ordering::SeqCst,
        Ordering::SeqCst,
    ) {
        // Clicks and focused pastes have no Enter buffer.
        Ok(_) | Err(0) => true,
        Err(_) => false,
    }
}

pub(crate) fn finish_enter(generation: u64) {
    let _ = PENDING_ENTER.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |state| {
        (pending_generation(state) == generation).then_some(0)
    });
}

pub(crate) fn begin_session(generation: u64) {
    let mut session = SESSION.lock().unwrap();
    HOOK_STATE.store(0, Ordering::SeqCst);
    let popup = session.insert(Popup::new(generation, Instant::now()));
    popup.publish(false);
}

pub(crate) fn end_session() {
    PENDING_ENTER.store(0, Ordering::Relaxed);
    clear_popup();
}

// The native paste hide ends navigation but still owes the target Ctrl+V.
pub(crate) fn clear_popup() {
    let mut session = SESSION.lock().unwrap();
    HOOK_STATE.store(0, Ordering::SeqCst);
    *session = None;
    VIEW.store(0, Ordering::Relaxed);
    #[cfg(any(test, target_os = "windows"))]
    set_foreground_pair(0, 0, 0);
    #[cfg(target_os = "windows")]
    // advance_popup also ends the *previous* session before every show.
    // A key for the next generation may already be in the startup queue.
    post_hook_message(
        WM_CLEAR_KEYS,
        crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
    );
}

#[cfg(target_os = "windows")]
pub(crate) fn cancel_opening() {
    // A debounced press won't advance the generation or start a session.
    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst) + 1;
    crate::window::foreground::cancel_ime(generation);
    post_hook_message(WM_CLEAR_KEYS, generation);
}

pub(crate) fn confirm(
    generation: u64,
    escape: Option<u64>,
    enter_done: bool,
    auto_paste: Option<bool>,
) {
    let mut session = SESSION.lock().unwrap();
    let Some(session) = session.as_mut() else {
        // After a paste hide only the native worker can settle Enter.
        return;
    };
    if enter_done {
        finish_enter(generation);
        // Even a missing or failed handler settles Enter. That is not a heartbeat.
        if escape.is_none() {
            return;
        }
    }
    // Publish the mode before this heartbeat can enable interception. Escape
    // and Enter acknowledgements don't carry the mode.
    if session.generation == generation && escape.is_none() {
        AUTO_PASTE.store(auto_paste == Some(true), Ordering::Relaxed);
    }
    if session.confirm(generation, escape, Instant::now()) {
        session.publish(true);
    }
}

pub(crate) fn expect_escape(generation: u64) -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let ticket = NEXT.fetch_add(1, Ordering::Relaxed);
    if let Some(session) = SESSION.lock().unwrap().as_mut() {
        if session.generation == generation {
            session.pending_escape = Some(ticket);
        }
    }
    ticket
}

#[cfg(target_os = "windows")]
fn popup_foreground() -> Option<isize> {
    use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::IsIconic};
    let popup = POPUP.load(Ordering::SeqCst);
    if !crate::commands::is_window_alive(popup)
        // SAFETY: IsIconic only queries the supplied window handle.
        || unsafe { IsIconic(HWND(popup as *mut _)).as_bool() }
    {
        return None;
    }
    let foreground = crate::commands::current_foreground_hwnd();
    belongs_to_popup(popup, TARGET.load(Ordering::SeqCst), foreground).then_some(foreground)
}

#[cfg(target_os = "windows")]
pub(crate) fn unattended() -> bool {
    popup_foreground().is_none()
        || !SESSION.lock().unwrap().as_ref().is_some_and(|session| {
            session.attended(
                crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
                Instant::now(),
            )
        })
}

#[cfg(target_os = "windows")]
fn active_popup() -> Option<(u64, isize, bool)> {
    hook_popup(
        crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst),
        crate::WINDOW_VISIBLE.load(Ordering::SeqCst),
        crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
        popup_foreground,
        Instant::now(),
    )
}

// A single SendInput batch can reach the hook before WM_HOTKEY even runs.
// Mirror only successful main hotkey registrations, including layout changes.
#[cfg(any(test, target_os = "windows"))]
static MAIN_KEYS: [AtomicU32; 4] = [const { AtomicU32::new(0) }; 4];

#[cfg(target_os = "windows")]
static PINNED_KEY_DOWN: AtomicBool = AtomicBool::new(false);

// A pinned show can move focus halfway through the hotkey's input batch,
// before WebView2 can accept the remaining characters. Let the foreground
// app finish the burst. Only the hotkey thread waits, never the hook or UI.
#[cfg(target_os = "windows")]
pub(crate) fn wait_for_pinned_input() {
    // WM_HOTKEY can arrive before the next key reaches the hook. Ignore
    // releases of the chord itself. Even after the hook has drained, the
    // foreground editor may need another frame or two to consume its queue.
    std::thread::sleep(Duration::from_millis(4));
    if PINNED_KEY_DOWN.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(32));
    }
}

// A saved main or plain-text shortcut can become Ctrl+Z on a layout switch.
// Let Windows deliver WM_HOTKEY even if the popup has a pending deletion.
#[cfg(any(test, target_os = "windows"))]
static GLOBAL_UNDO: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);

#[cfg(any(test, target_os = "windows"))]
pub(crate) fn track_popup_hotkey(id: i32, vk: u32, mods: u32) {
    if mods == CTRL && vk == vk::Z {
        GLOBAL_UNDO.store(id, Ordering::Relaxed);
    } else {
        let _ = GLOBAL_UNDO.compare_exchange(id, 0, Ordering::Relaxed, Ordering::Relaxed);
    }
    let index = match id {
        crate::hotkey::ID_MAIN_PRIMARY => 0,
        crate::hotkey::ID_MAIN_ALTGR => 1,
        crate::hotkey::ID_IME_OFF => 2,
        crate::hotkey::ID_IME_ON => 3,
        _ => return,
    };
    MAIN_KEYS[index].store(vk | (mods << 8), Ordering::Relaxed);
}

// The Japanese mode keys can stay set in GetAsyncKeyState. Track their
// edges across popup sessions, including releases after Ctrl was lifted.
#[cfg(any(test, target_os = "windows"))]
fn ime_key_was_down(key: u32, down: bool) -> Option<bool> {
    thread_local! {
        static SBCS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
        static DBCS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }
    match key {
        vk::DBE_SBCSCHAR => Some(SBCS.replace(down)),
        vk::DBE_DBCSCHAR => Some(DBCS.replace(down)),
        // Microsoft IME can omit the mode-key release. A new Ctrl chord
        // must still arm provisional capture for immediate Latin typing.
        positions::LCONTROL | positions::RCONTROL if !down => {
            SBCS.set(false);
            DBCS.set(false);
            None
        }
        _ => None,
    }
}

#[cfg(any(test, target_os = "windows"))]
#[derive(Clone, Copy)]
struct Opening {
    generation: u64,
    target: isize,
    until: Instant,
}

#[cfg(any(test, target_os = "windows"))]
impl Opening {
    fn new(
        generation: u64,
        target: isize,
        cached_target: isize,
        pinned: bool,
        now: Instant,
    ) -> Option<Self> {
        // A foreground change can beat its WinEvent. Only intercept for a
        // window we have positively identified as a no-focus target.
        (!pinned && target != 0 && target == cached_target).then_some(Self {
            generation,
            target,
            until: now + OPENING_TIMEOUT,
        })
    }
}

#[cfg(any(test, target_os = "windows"))]
thread_local! {
    #[cfg(target_os = "windows")]
    static FOREGROUND: std::cell::Cell<(isize, bool)> = const { std::cell::Cell::new((0, false)) };
    static OPENING: std::cell::Cell<Option<Opening>> = const { std::cell::Cell::new(None) };
    static HOTKEY_GENERATION: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

#[cfg(any(test, target_os = "windows"))]
fn arm_opening(opening: Option<Opening>) {
    HOTKEY_GENERATION.set(opening.map_or(0, |o| o.generation));
    OPENING.set(opening);
}

// Only a matching show may use the gesture as proof the hook is alive.
// A delayed clear for an older popup must leave a newer press alone.
#[cfg(any(test, target_os = "windows"))]
fn finish_opening(through: u64) -> bool {
    let generation = HOTKEY_GENERATION.get();
    if generation == 0 || generation > through {
        return false;
    }
    HOTKEY_GENERATION.set(0);
    // With no input there was no watchdog tick to expire a missed show.
    let opening = OPENING.take();
    generation == through && opening.is_none_or(|o| Instant::now() < o.until)
}

// Keep process queries out of WH_KEYBOARD_LL, including on the first hotkey.
#[cfg(target_os = "windows")]
fn cache_foreground(hwnd: isize) {
    FOREGROUND.set((hwnd, !crate::window::is_console_window(hwnd)));
}

#[cfg(target_os = "windows")]
fn input_popup() -> Option<(u64, isize, bool)> {
    let active = active_popup();
    if OPENING.get().is_none() {
        return active;
    }
    resolve_input(
        active,
        crate::NOFOCUS_GENERATION.load(Ordering::SeqCst),
        crate::commands::current_foreground_hwnd,
        Instant::now(),
    )
}

// The provisional session may queue input, never dispatch it.
#[cfg(any(test, target_os = "windows"))]
fn resolve_input(
    active: Option<(u64, isize, bool)>,
    current: u64,
    foreground: impl FnOnce() -> isize,
    now: Instant,
) -> Option<(u64, isize, bool)> {
    let Some(opening) = OPENING.get() else {
        return active;
    };
    if now >= opening.until
        || current > opening.generation
        || (active.is_none() && foreground() != opening.target)
    {
        arm_opening(None);
        return active;
    }
    if active.is_some() {
        // A callback can beat WM_REINSTALL_HOOKS. Stop provisional capture
        // now, keeping the proof of liveness until that message consumes it.
        OPENING.set(None);
        return active;
    }
    Some((opening.generation, opening.target, false))
}

#[cfg(any(test, target_os = "windows"))]
fn hook_popup(
    no_focus: bool,
    visible: bool,
    generation: u64,
    foreground: impl FnOnce() -> Option<isize>,
    now: Instant,
) -> Option<(u64, isize, bool)> {
    if !no_focus
        || !visible
        || generation == 0
        || HOOK_STATE.load(Ordering::SeqCst) & GENERATION_MASK != generation
    {
        return None;
    }
    let foreground = foreground()?;
    if tick(now) >= INTERCEPT_UNTIL.load(Ordering::SeqCst) {
        return None;
    }
    // A hide or new show may have raced the foreground queries.
    let state = HOOK_STATE.load(Ordering::SeqCst);
    (state & GENERATION_MASK == generation).then_some((
        generation,
        foreground,
        state & CONFIRMED != 0,
    ))
}

pub(crate) fn active() -> bool {
    #[cfg(target_os = "windows")]
    return matches!(active_popup(), Some((_, _, true)));
    #[cfg(not(target_os = "windows"))]
    false
}

// Only the foreground view in the current popup can borrow these keys.
pub(crate) const LIST: u8 = 1;
pub(crate) const IMAGE: u8 = 2;
pub(crate) const VIEWER: u8 = 8;
// Undo also works on an empty list after deleting its last row.
pub(crate) const UNDO: u8 = 4;
pub(crate) fn can_undo() -> bool {
    HOOK_STATE.load(Ordering::SeqCst) >= ONE_DELETE || VIEW.load(Ordering::Relaxed) & UNDO != 0
}
pub(crate) static VIEW: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

// Keep Ctrl+Z on the same WM_NAV_KEY queue as Alt+Delete until React
// advertises undo. useDeleteHistory serializes the writes in that order.
#[cfg(any(test, target_os = "windows"))]
fn post_delete(generation: u64, post: impl FnOnce() -> bool) -> bool {
    // Reserve before posting so an immediate acknowledgement can settle it.
    let reserved = HOOK_STATE.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |state| {
        if state & GENERATION_MASK != generation {
            return None;
        }
        state.checked_add(ONE_DELETE)
    });
    if reserved.is_err() {
        return false;
    }
    if !post() {
        finish_delete(generation);
        return false;
    }
    true
}

pub(crate) fn finish_delete(generation: u64) {
    let _ = HOOK_STATE.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |state| {
        if state & GENERATION_MASK != generation {
            return None;
        }
        state.checked_sub(ONE_DELETE)
    });
}

// VkKeyScanExW encodes Shift in bit 8. Resolve the main-row characters
// on layout changes, never in the hook. The numpad VKs are layout independent.
#[cfg(any(test, target_os = "windows"))]
static ZOOM_KEYS: [AtomicU32; 4] = [
    AtomicU32::new(0xBB | SHIFT_FLAG),
    AtomicU32::new(0xBB),
    AtomicU32::new(0xBD),
    AtomicU32::new(0x30),
];

// Two bits per key: text or a dead key with AltGr, or with Shift+AltGr. Resolve
// outside the hook so ordinary Ctrl+Alt shortcuts still reach the target.
#[cfg(target_os = "windows")]
static ALTGR_KEYS: [AtomicU32; 256] = [const { AtomicU32::new(0) }; 256];

#[cfg(target_os = "windows")]
pub(crate) fn update_zoom_keys(layout: isize) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        ToUnicodeEx, VkKeyScanExW, HKL, VK_CONTROL, VK_MENU, VK_SHIFT,
    };
    let layout = HKL(layout as *mut _);
    let mut state = [0u8; 256];
    state[VK_CONTROL.0 as usize] = 0x80;
    state[VK_MENU.0 as usize] = 0x80;
    for vk in (0x30..=0x39)
        .chain(0x41..=0x5a)
        .chain(0xba..=0xc2)
        .chain(0xdb..=0xdf)
        .chain([0xe2])
    {
        let mut bits = 0;
        for shift in 0..=1 {
            state[VK_SHIFT.0 as usize] = shift << 7;
            let mut text = [0u16; 8];
            // SAFETY: valid buffers and layout. Flag 4 preserves dead-key state.
            let len = unsafe { ToUnicodeEx(vk, 0, &state, &mut text, 4, layout) };
            if len != 0 && text[0] >= 0x20 {
                bits |= 1 << shift;
            }
        }
        ALTGR_KEYS[vk as usize].store(bits, Ordering::Relaxed);
    }
    for (key, ch) in ZOOM_KEYS
        .iter()
        .chain([&HELP_KEY])
        .zip([b'+', b'=', b'-', b'0', b'?'])
    {
        // SAFETY: layout is the HKL reported by GetKeyboardLayout.
        let chord = unsafe { VkKeyScanExW(ch as u16, layout) };
        key.store(chord as u32, Ordering::Relaxed);
    }
}

#[cfg(any(test, target_os = "windows"))]
fn navigation_code(key: u32, shift: bool, view: u8) -> Option<u32> {
    match key {
        vk::APPS => (view & LIST != 0 && !shift).then_some(key),
        vk::F10 => (view & LIST != 0 && shift).then_some(key),
        vk::ADD | vk::SUBTRACT | vk::NUMPAD0 => (view & IMAGE != 0 && !shift).then_some(key),
        vk::TAB if shift => Some(key | SHIFT_FLAG),
        _ if NavigationKeys::is_navigation(key) => (!shift).then_some(key),
        _ if view & IMAGE != 0 => {
            let chord = if shift { key | SHIFT_FLAG } else { key };
            ZOOM_KEYS
                .iter()
                .position(|k| k.load(Ordering::Relaxed) == chord)
                .map(|i| [vk::ADD, vk::ADD, vk::SUBTRACT, vk::NUMPAD0][i])
        }
        _ => None,
    }
}

// Carry the physical key and Shift through WM_NAV_KEY. The main thread
// translates it using the current layout, outside the low-level hook.
pub(crate) const SEARCH_KEY: u32 = 1 << 24;
pub(crate) const ALTGR_FLAG: u32 = 1 << 17;

#[cfg(any(test, target_os = "windows"))]
fn altgr_search(mods: u32, scan: u32, key: u32, printable: u32, right_alt: bool) -> Option<u32> {
    let shift = u32::from(mods & SHIFT != 0);
    (right_alt && mods & !SHIFT == CTRL | ALT && printable & (1 << shift) != 0)
        .then_some(SEARCH_KEY | ALTGR_FLAG | ((scan & 0xff) << 9) | (shift << 8) | key)
}

#[cfg(any(test, target_os = "windows"))]
fn popup_code(mods: u32, scan: u32, key: u32, extended: bool, view: u8) -> Option<u32> {
    // Unicode packets carry character data in scanCode, which can also
    // resemble a physical shortcut. Leave IME keys alone (0x1B is Escape).
    if matches!(key, 0x15..=0x1A | 0x1C..=0x1F | 0x92..=0x96 | 0xE5 | vk::PACKET | 0xF0..=0xF5) {
        return None;
    }
    // With NumLock off the keypad reports non-extended navigation VKs.
    if view & IMAGE == 0
        && (matches!(key, 0x60..=0x6F) || (!extended && matches!(scan, 0x47..=0x53)))
    {
        return (mods & (CTRL | ALT | WIN) == 0).then_some(SUPPRESS_ONLY);
    }
    if mods & (CTRL | ALT | WIN) != 0 {
        // Alt+O belongs only to the image preview. Saved popup bindings win.
        return shortcut_code(mods, scan, key, extended).or_else(|| {
            (view & VIEWER != 0 && mods == ALT && scan == 0x18 && !extended).then_some(OPEN_VIEWER)
        });
    }
    let shift = mods == SHIFT;
    if shift && key == vk::SPACE {
        return None;
    }
    if view & LIST != 0
        && HELP_KEY.load(Ordering::Relaxed) == key | (if shift { SHIFT_FLAG } else { 0 })
    {
        return Some(HELP);
    }
    // The list may not have registered its view yet, or be waiting on a
    // search. The page checks overlays before inserting the character.
    navigation_code(key, shift, view).or_else(|| {
        matches!(
            key,
            0x30..=0x39 | 0x41..=0x5A // digits and letters
                | 0xBA..=0xC2 | 0xDB..=0xDF | 0xE2 // OEM punctuation and ABNT
        )
        .then_some(if view & IMAGE != 0 {
            SUPPRESS_ONLY
        } else {
            SEARCH_KEY | ((scan & 0xff) << 9) | (u32::from(shift) << 8) | key
        })
    })
}

#[cfg(any(test, target_os = "windows"))]
const BUFFER_SIZE: usize = 128;
// Allow for more input while the flush message is waiting in the hook thread's queue.
#[cfg(any(test, target_os = "windows"))]
const FLUSH_AT: usize = BUFFER_SIZE - 16;
#[cfg(any(test, target_os = "windows"))]
const ENTER_HARD_LIMIT: Duration = Duration::from_secs(5);
#[cfg(any(test, target_os = "windows"))]
const TYPING_TIMEOUT: Duration = Duration::from_secs(1);

#[cfg(any(test, target_os = "windows"))]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct KeyEvent {
    vk: u32,
    scan: u16,
    extended: bool,
    down: bool,
    // Startup passes modifier presses through. Keep the chord for fallback
    // if the user releases the modifier before the timeout.
    mods: u32,
}

#[cfg(any(test, target_os = "windows"))]
// Extended keys can share a VK with a different physical key (e.g. keypad Enter).
fn key_slot(vk: u32, extended: bool) -> u32 {
    vk | (u32::from(extended) << 8)
}

#[cfg(any(test, target_os = "windows"))]
struct KeyBuffer {
    generation: u64,
    popup: isize,
    target: isize,
    focus: isize,
    deadline: Instant,
    events: [KeyEvent; BUFFER_SIZE],
    len: usize,
}

#[cfg(any(test, target_os = "windows"))]
impl KeyBuffer {
    fn new(generation: u64) -> Self {
        Self {
            generation,
            // The native hide clears both handles before restoring the target.
            popup: POPUP.load(Ordering::SeqCst),
            target: TARGET.load(Ordering::SeqCst),
            focus: TARGET_FOCUS.load(Ordering::SeqCst),
            // Search can defer Enter for a second before image preparation starts.
            deadline: Instant::now() + ENTER_HARD_LIMIT,
            events: [KeyEvent::default(); BUFFER_SIZE],
            len: 0,
        }
    }

    fn matches_target(&self, foreground: isize, focus: isize) -> bool {
        // If neither query could resolve a control, rely on the foreground HWND.
        foreground != 0 && foreground == self.target && focus == self.focus
    }

    fn replay_events(&self, held: u32) -> std::borrow::Cow<'_, [KeyEvent]> {
        let events = &self.events[..self.len];
        if events.iter().all(|event| event.mods & !held == 0) {
            return events.into();
        }
        // Run only on the message loop. Never release a still-held modifier.
        let mut replay = Vec::with_capacity(self.len);
        for &event in events {
            let start = replay.len();
            for (flag, vk) in [
                (CTRL, positions::LCONTROL),
                (SHIFT, 0xA0),
                (ALT, 0xA4),
                (WIN, 0x5B),
            ] {
                if event.mods & !held & flag != 0 {
                    replay.push(KeyEvent {
                        vk,
                        down: true,
                        extended: flag == WIN,
                        ..Default::default()
                    });
                }
            }
            let end = replay.len();
            replay.push(event);
            for i in (start..end).rev() {
                replay.push(KeyEvent {
                    down: false,
                    ..replay[i]
                });
            }
        }
        replay.into()
    }

    // A stalled paste may release ordinary typing, never a retry, navigation
    // or a shortcut. Keep suppressed downs paired even across the timeout.
    fn retain_typing(&mut self, swallowed: &mut [bool; 512]) {
        let mut kept = 0;
        let mut replayed_down = [false; 512];
        let mut modifiers = 0u32;
        for i in 0..self.len {
            let event = self.events[i];
            let slot = key_slot(event.vk, event.extended) as usize;
            if matches!(event.vk, 0x11 | 0x12 | 0x5B | 0x5C | 0xA2..=0xA5) {
                let bit = 1 << (event.vk % 32);
                if event.down {
                    modifiers |= bit;
                } else {
                    modifiers &= !bit;
                }
            }
            let typing = matches!(event.vk,
                vk::SPACE | 0x10 | 0xA0 | 0xA1 | 0x30..=0x39 | 0x41..=0x5A
                | 0x60..=0x6F | 0xBA..=0xC2 | 0xDB..=0xDF | 0xE2);
            if event.vk == vk::PACKET {
                if modifiers != 0 || event.scan < 0x20 {
                    continue;
                }
            } else {
                // A repeat after a modifier change must not orphan the up
                // of a letter already released to the target.
                if swallowed[slot]
                    || (event.down && !replayed_down[slot] && (!typing || modifiers != 0))
                {
                    swallowed[slot] = event.down;
                    continue;
                }
                replayed_down[slot] = event.down;
            }
            self.events[kept] = event;
            kept += 1;
        }
        self.len = kept;
    }

    fn expired(&self, now: Instant) -> bool {
        now >= self.deadline || self.len >= FLUSH_AT
    }
}

// Keep the original events for a failed show and the actions resolved at
// keydown for a successful one. Modifiers may be up by the first heartbeat.
#[cfg(any(test, target_os = "windows"))]
struct StartupKeys {
    buffer: KeyBuffer,
    actions: [Option<u32>; BUFFER_SIZE],
    clear_after: [bool; BUFFER_SIZE],
    held: [bool; 512],
    after_enter: bool,
    replay_only: bool,
}

#[cfg(any(test, target_os = "windows"))]
struct NavigationKeys {
    popup: Option<(u64, isize)>,
    positions: positions::Keys,
    // None = up, Some(None) = down and forwarded.
    down: [Option<Option<u32>>; 512],
    // Release ownership outlives a popup, including activation and foreground changes.
    swallowed_down: [bool; 512],
    startup: Option<StartupKeys>,
    enter: Option<KeyBuffer>,
}

#[cfg(any(test, target_os = "windows"))]
impl Default for NavigationKeys {
    fn default() -> Self {
        Self {
            popup: None,
            positions: Default::default(),
            down: [None; 512],
            swallowed_down: [false; 512],
            startup: None,
            enter: None,
        }
    }
}

#[cfg(any(test, target_os = "windows"))]
impl NavigationKeys {
    fn buffering(&self) -> bool {
        self.enter.is_some() || self.startup.is_some()
    }

    fn idle(&self, visible: bool) -> bool {
        !visible && OPENING.get().is_none() && !self.buffering()
    }

    fn is_navigation(key: u32) -> bool {
        matches!(
            key,
            vk::UP
                | vk::DOWN
                | vk::LEFT
                | vk::RIGHT
                | vk::HOME
                | vk::END
                | vk::PRIOR
                | vk::NEXT
                | vk::SPACE
                | vk::RETURN
                | vk::ESCAPE
                | vk::TAB
                | vk::APPS
                | vk::F10
                | vk::ADD
                | vk::SUBTRACT
                | vk::NUMPAD0
        )
    }

    // Recheck on every event, even if a reset message is still queued.
    fn sync(&mut self, popup: Option<(u64, isize)>) {
        if self.popup != popup {
            if let (Some(queue), Some((id, _))) = (&self.startup, popup) {
                if queue.buffer.generation != id {
                    self.discard_startup();
                }
            }
            self.popup = popup;
            self.positions = positions::Keys::default();
            self.down.fill(None);
        }
    }

    fn discard_startup(&mut self) {
        if let Some(queue) = self.startup.take() {
            self.discard_events(&queue.buffer.events[..queue.buffer.len]);
        }
    }

    // A callback can beat the posted confirmation. Keep appending until the
    // hook thread drains the queue, including everything after an early Enter.
    fn queue_startup(
        &mut self,
        mut event: KeyEvent,
        mut action: Option<u32>,
        confirmed: bool,
    ) -> bool {
        let slot = key_slot(event.vk, event.extended) as usize;
        if slot >= self.down.len() || self.swallowed_down[slot] {
            return false;
        }
        if self.startup.is_none() {
            if confirmed || action.is_none() || self.down[slot] == Some(None) {
                return false;
            }
            let Some((generation, foreground)) = self.popup else {
                return false;
            };
            let mut buffer = KeyBuffer::new(generation);
            // The target pair is published just before ShowWindow.
            if buffer.target == 0 {
                buffer.target = foreground;
                #[cfg(target_os = "windows")]
                {
                    buffer.focus = crate::window::focused_control(foreground);
                }
            }
            self.startup = Some(StartupKeys {
                buffer,
                actions: [None; BUFFER_SIZE],
                clear_after: [false; BUFFER_SIZE],
                held: [false; 512],
                after_enter: false,
                replay_only: false,
            });
        }
        let queue = self.startup.as_mut().unwrap();
        if queue.after_enter || queue.replay_only {
            // The entire tail, including modifier events, is already captured.
            event.mods = 0;
        } else {
            // post_delete hasn't reserved undo yet for a queued Alt+Delete.
            if event.down
                && event.vk == vk::Z
                && !event.extended
                && event.mods == CTRL
                && action.is_none()
                && GLOBAL_UNDO.load(Ordering::Relaxed) == 0
                && queue.actions[..queue.buffer.len]
                    .iter()
                    .flatten()
                    .any(|&code| shortcut_action(code) == Some("delete"))
            {
                action = Some(vk::Z);
            }
            // Hotkey releases, modifiers and unrelated shortcuts pass through.
            if !queue.held[slot] && (action.is_none() || self.down[slot] == Some(None)) {
                // The key belongs to the target. Queue only the cancellation,
                // so it can neither overtake earlier text nor be replayed.
                if cancels_accent(event) && queue.buffer.len != 0 {
                    queue.clear_after[queue.buffer.len - 1] = true;
                }
                return false;
            }
        }
        let i = queue.buffer.len;
        if i == BUFFER_SIZE {
            // A flood outpaced the posted flush. Never let a later Enter
            // dispatch without the search or navigation that preceded it.
            queue.replay_only = true;
            return false;
        }
        queue.buffer.events[i] = event;
        queue.actions[i] = action;
        queue.held[slot] = event.down;
        queue.after_enter |= action == Some(vk::RETURN);
        queue.buffer.len += 1;
        true
    }

    // The timeout can beat its timer message. Keep later target input
    // behind the replay, even if a late heartbeat revives the same popup.
    fn queue_after_timeout(&mut self, event: KeyEvent) -> bool {
        let Some(queue) = self.startup.as_mut() else {
            return false;
        };
        queue.replay_only = true;
        self.queue_startup(event, None, false)
    }

    // Only the hook thread drains. Feed the original sequence through press
    // so repeats, releases and the Enter barrier match the live path exactly.
    fn drain_startup(
        &mut self,
        popup: Option<(u64, isize, bool)>,
        foreground: isize,
        focus: isize,
        mut post: impl FnMut(u32, u64) -> bool,
    ) -> Option<KeyBuffer> {
        let queue = self.startup.as_ref()?;
        let generation = queue.buffer.generation;
        if let Some((id, _, confirmed)) = popup {
            if id != generation {
                self.discard_startup();
                return None;
            }
            if !confirmed && !queue.replay_only && queue.buffer.len < FLUSH_AT {
                return None;
            }
        }
        let StartupKeys {
            mut buffer,
            actions,
            clear_after,
            replay_only,
            ..
        } = self.startup.take()?;
        if let Some((_, fg, true)) = popup.filter(|_| !replay_only) {
            self.sync(Some((generation, fg)));
            let mut pass = 0;
            for (i, &action) in actions[..buffer.len].iter().enumerate() {
                let event = buffer.events[i];
                if self.buffer_key(event) {
                    continue;
                }
                let slot = key_slot(event.vk, event.extended);
                let (suppress, dispatch) = self.press(slot, event.down, action);
                if let Some(code) = action.filter(|_| dispatch) {
                    if !post(code, generation) {
                        // A failed navigation must never be followed by an
                        // Enter on the wrong row.
                        self.discard_events(&buffer.events[i..buffer.len]);
                        break;
                    }
                } else if !suppress {
                    // Copy-only Enter passes subsequent typing to the target.
                    buffer.events[pass] = event;
                    pass += 1;
                }
                if clear_after[i] || (event.down && action == Some(SUPPRESS_ONLY)) {
                    post(CLEAR_ACCENT, generation);
                }
            }
            buffer.len = pass;
        }
        if !buffer.matches_target(foreground, focus) {
            self.discard_events(&buffer.events[..buffer.len]);
            return None;
        }
        (buffer.len != 0).then_some(buffer)
    }

    // No target received discarded downs. Keep their releases out of it too.
    fn discard(&mut self) {
        if let Some(buffer) = self.enter.take() {
            self.discard_events(&buffer.events[..buffer.len]);
        }
    }

    fn discard_events(&mut self, events: &[KeyEvent]) {
        for event in events {
            if event.vk != vk::PACKET {
                self.swallowed_down[key_slot(event.vk, event.extended) as usize] = event.down;
            }
        }
    }

    // A foreground switch can precede its WinEvent. Do not capture input from
    // another app or let a switch back deliver keys from the abandoned paste.
    fn check_foreground(&mut self, foreground: isize) {
        if self.startup.as_ref().is_some_and(|queue| {
            !belongs_to_popup(queue.buffer.popup, queue.buffer.target, foreground)
        }) {
            self.discard_startup();
        }
        let Some(buffer) = &self.enter else { return };
        // Zero is possible during the handoff. Replay still requires a match.
        if foreground != 0 && !belongs_to_popup(buffer.popup, buffer.target, foreground) {
            expire_enter(buffer.generation);
            self.discard();
        }
    }

    fn buffer_key(&mut self, event: KeyEvent) -> bool {
        self.buffer_key_at(event, Instant::now())
    }

    fn buffer_key_at(&mut self, event: KeyEvent, now: Instant) -> bool {
        let Some(buffer) = self.enter.as_mut() else {
            return false;
        };
        if pending_generation(PENDING_ENTER.load(Ordering::SeqCst)) != buffer.generation {
            self.discard();
            return false;
        }
        let slot = key_slot(event.vk, event.extended) as usize;
        let Some(swallowed) = self.swallowed_down.get_mut(slot) else {
            return false;
        };
        // The initiating Enter (including auto-repeat) belongs to the popup.
        // A second press after its release belongs to the replay.
        if *swallowed {
            if !event.down {
                *swallowed = false;
                self.down[slot] = None;
            }
            return true;
        }
        // An immediate Escape dismisses the popup. Replaying it after Ctrl+V
        // would cancel Explorer's rename. Keep its release with the popup too.
        if buffer.len == 0 && event.down && event.vk == vk::ESCAPE {
            *swallowed = true;
            return true;
        }
        let Some(slot) = buffer.events.get_mut(buffer.len) else {
            // A flood can fill even the reserve before the posted flush runs.
            expire_enter(buffer.generation);
            if event.vk == vk::RETURN {
                *swallowed = event.down;
                return true;
            }
            return false;
        };
        *slot = event;
        if buffer.len == 0 {
            buffer.deadline = buffer.deadline.min(now + TYPING_TIMEOUT);
        }
        buffer.len += 1;
        true
    }

    // Called from the message loop, never from the low-level callback. A watchdog
    // tick can only release keys at the time/size limit. Only a successful Ctrl+V
    // can release them earlier, and only to the original foreground window.
    fn take_replay(
        &mut self,
        pasted: Option<u64>,
        foreground: isize,
        focus: isize,
        now: Instant,
    ) -> Option<KeyBuffer> {
        let state = PENDING_ENTER.load(Ordering::SeqCst);
        let pending = pending_generation(state);
        // The timer can also settle a successful paste if PostThreadMessage fails.
        let pasted = pasted.or_else(|| (state == (pending | SENT)).then_some(pending));
        if let Some(sent) = pasted {
            if sent != pending {
                return None;
            }
            finish_enter(sent);
        }
        let buffer = self.enter.as_ref()?;
        if pending != buffer.generation {
            self.discard();
            return None;
        }
        if pasted.is_none() {
            if !buffer.expired(now) {
                return None;
            }
            if !expire_enter(pending) && !enter_expired(pending) {
                return None; // SendInput owns the buffer, or the session ended.
            }
        }
        if !buffer.matches_target(foreground, focus) {
            self.discard();
            return None;
        }
        let mut buffer = self.enter.take()?;
        if pasted.is_none() {
            buffer.retain_typing(&mut self.swallowed_down);
        }
        Some(buffer)
    }

    // End provisional capture on the hook thread even if no further key
    // arrives. Return whether the live hook saw this session's hotkey.
    fn session_started(&mut self, generation: u64) -> bool {
        let saw_hotkey = finish_opening(generation);
        // A hook callback can beat the posted reinstall message on show.
        // Keep presses already owned by the new popup through their releases.
        if self.popup.is_some_and(|(id, _)| id == generation)
            || self
                .startup
                .as_ref()
                .is_some_and(|q| q.buffer.generation == generation)
        {
            return saw_hotkey;
        }
        if let Some(buffer) = &self.enter {
            finish_enter(buffer.generation);
        }
        *self = Self::default();
        saw_hotkey
    }

    // Within one session a held key keeps its owner through keyup. Changing
    // modifiers must never turn a repeat into another action (Space → Ctrl+Space).
    fn press(&mut self, key: u32, down: bool, action: Option<u32>) -> (bool, bool) {
        let Some(swallowed) = self.swallowed_down.get_mut(key as usize) else {
            return (false, false);
        };
        let state = &mut self.down[key as usize];
        if !down {
            *state = None;
            return (std::mem::take(swallowed), false);
        }
        // sync() forgets popup actions, but a repeat still belongs to the
        // suppressed press until its physical release, even after replay.
        if *swallowed && state.is_none() {
            return (true, false);
        }
        let Some((generation, _)) = self.popup else {
            return (false, false);
        };
        // Pass through while copying or after the paste buffer has been flushed.
        let pending = pending_generation(PENDING_ENTER.load(Ordering::SeqCst)) == generation;
        let action = if pending && action == Some(vk::RETURN) {
            // Another retry while the original handler is still loading.
            Some(SUPPRESS_ONLY)
        } else {
            action.filter(|_| !pending)
        };
        if let Some(first) = *state {
            let repeat = first.is_some_and(|code| {
                code & SEARCH_KEY != 0
                    || (code < SHORTCUT && !matches!(code, vk::Z | vk::ESCAPE | vk::RETURN))
            });
            *swallowed = first.is_some();
            return (*swallowed, repeat && first == action);
        }
        if action == Some(vk::RETURN) {
            // Copy-only never sends WM_PASTE_SENT. Keep the pass-through guard
            // until hide/Enter completion, but never capture keys for replay.
            if AUTO_PASTE.load(Ordering::Relaxed) {
                self.enter = Some(KeyBuffer::new(generation));
            }
            PENDING_ENTER.store(generation, Ordering::Relaxed);
        }
        *swallowed = action.is_some();
        *state = Some(action);
        (
            action.is_some(),
            action.is_some_and(|code| code != SUPPRESS_ONLY),
        )
    }
}

#[cfg(target_os = "windows")]
thread_local! {
    static NAVIGATION_KEYS: std::cell::RefCell<NavigationKeys> = Default::default();
}

#[cfg(target_os = "windows")]
fn clear_keys() {
    NAVIGATION_KEYS.with(|keys| keys.borrow_mut().sync(None));
}

// Out-of-context WinEvents run on the installing thread. This also catches a
// switch away and back between keystrokes (for example, a missed keyup).
#[cfg(target_os = "windows")]
unsafe extern "system" fn foreground_changed(
    _: windows::Win32::UI::Accessibility::HWINEVENTHOOK,
    _: u32,
    hwnd: windows::Win32::Foundation::HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    cache_foreground(hwnd.0 as isize);
    NAVIGATION_KEYS.with(|keys| {
        let mut keys = keys.borrow_mut();
        keys.sync(None);
        keys.check_foreground(hwnd.0 as isize);
    });
}

pub(crate) fn dispatch_navigation_if_current(
    posted: u64,
    current: u64,
    active: bool,
    dispatch: impl FnOnce(),
) {
    if active && posted == current {
        dispatch();
    }
}

#[cfg(test)]
mod navigation_tests {
    use super::*;

    #[test]
    fn ime_aliases_repeat_independently_until_release() {
        assert_eq!(ime_key_was_down(0xc0, true), None);
        assert_eq!(ime_key_was_down(0xf3, true), Some(false));
        assert_eq!(ime_key_was_down(0xf4, true), Some(false));
        for key in [0xf3, 0xf4] {
            assert_eq!(ime_key_was_down(key, true), Some(true));
            assert_eq!(ime_key_was_down(key, false), Some(true));
            assert_eq!(ime_key_was_down(key, true), Some(false));
            assert_eq!(ime_key_was_down(key, false), Some(true));
        }
        // Japanese IME can deliver just a mode-key down for each Ctrl+` chord.
        assert_eq!(ime_key_was_down(0xf4, true), Some(false));
        assert_eq!(ime_key_was_down(positions::LCONTROL, false), None);
        assert_eq!(ime_key_was_down(0xf4, true), Some(false));
        ime_key_was_down(0xf4, false);
    }

    fn active_keys() -> NavigationKeys {
        let mut keys = NavigationKeys::default();
        keys.sync(Some((1, 22)));
        keys
    }

    // Serialize tests that change process-wide hook state.
    static VIEW_TEST: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn confirmed_popup(generation: u64) -> Option<(u64, isize)> {
        hook_popup(true, true, generation, || Some(22), Instant::now())
            .and_then(|(id, fg, confirmed)| confirmed.then_some((id, fg)))
    }

    fn startup_keys() -> NavigationKeys {
        set_foreground_pair(11, 22, 44);
        begin_session(7);
        let mut keys = NavigationKeys::default();
        keys.sync(Some((7, 22)));
        keys
    }

    fn popup() -> Option<(u64, isize, bool)> {
        hook_popup(true, true, 7, || Some(22), Instant::now())
    }

    fn before_show(now: Instant) -> NavigationKeys {
        end_session();
        arm_opening(Opening::new(7, 22, 22, false, now));
        let (id, target, confirmed) = resolve_input(None, 6, || 22, now).unwrap();
        assert!(!confirmed);
        let mut keys = NavigationKeys::default();
        keys.sync(Some((id, target)));
        keys
    }

    fn show_with_queued_input(keys: &mut NavigationKeys, now: Instant) -> isize {
        let focus = keys.startup.as_ref().unwrap().buffer.focus;
        // advance_popup ends generation 6 before showing generation 7.
        assert!(!finish_opening(6));
        assert_eq!(resolve_input(None, 7, || 22, now), Some((7, 22, false)));
        set_foreground_pair(11, 22, focus);
        begin_session(7);
        assert!(keys.session_started(7));
        assert!(keys
            .drain_startup(popup(), 22, focus, |_, _| panic!())
            .is_none());
        focus
    }

    #[test]
    fn focused_shows_and_uncached_foregrounds_leave_typing_alone() {
        let now = Instant::now();
        assert!(Opening::new(7, 22, 22, true, now).is_none()); // pinned
        assert!(Opening::new(7, 22, 0, false, now).is_none()); // terminal
        assert!(Opening::new(7, 33, 22, false, now).is_none()); // stale WinEvent
        assert!(Opening::new(7, 0, 0, false, now).is_none());
        assert!(Opening::new(7, 22, 22, false, now).is_some());
    }

    #[test]
    fn opening_expires_before_page_confirmation_and_cannot_follow_another_target() {
        let now = Instant::now();
        let opening = Opening::new(7, 22, 22, false, now);
        assert!(opening.unwrap().until < now + CONFIRM_TIMEOUT);
        for (generation, target, time) in
            [(6, 22, now + OPENING_TIMEOUT), (8, 22, now), (6, 33, now)]
        {
            arm_opening(opening);
            assert_eq!(resolve_input(None, generation, || target, time), None);
            assert!(!finish_opening(7));
        }
        // No key or timer ran before an unrelated show took generation 7.
        arm_opening(Opening::new(7, 22, 22, false, now - OPENING_TIMEOUT));
        assert!(!finish_opening(7));
        assert_eq!(HOTKEY_GENERATION.get(), 0);
    }

    #[test]
    fn session_begin_consumes_the_gesture_even_without_another_key_before_hide() {
        let _guard = VIEW_TEST.lock().unwrap();
        let now = Instant::now();
        arm_opening(Opening::new(7, 22, 22, false, now));
        begin_session(7);
        let mut keys = NavigationKeys::default();
        assert!(keys.session_started(7));
        end_session();
        assert_eq!(resolve_input(None, 7, || 22, now), None);
        assert!(!keys.session_started(7));
    }

    #[test]
    fn live_callback_before_session_message_keeps_only_the_hook_marker() {
        let now = Instant::now();
        arm_opening(Opening::new(7, 22, 22, false, now));
        let live = Some((7, 22, true));
        assert_eq!(resolve_input(live, 7, || panic!(), now), live);
        assert_eq!(resolve_input(None, 7, || 22, now), None);
        assert!(finish_opening(7));
        assert!(!finish_opening(7));
    }

    #[test]
    fn keyboard_rearm_waits_for_hide_and_for_both_buffers_to_drain() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = NavigationKeys::default();
        assert!(!keys.idle(true));
        arm_opening(Opening::new(7, 22, 22, false, Instant::now()));
        assert!(!keys.idle(false));
        keys.sync(Some((7, 22)));
        assert!(keys.queue_startup(event(vk::RETURN, true), Some(vk::RETURN), false));
        assert!(keys.session_started(7));
        assert!(!keys.idle(false));
        keys.discard_startup();
        keys.enter = Some(KeyBuffer::new(7));
        assert!(!keys.idle(false));
        keys.discard();
        assert!(keys.idle(false));
    }

    #[test]
    fn keys_before_show_wait_for_the_same_popup_and_keep_the_replay_target() {
        let _guard = VIEW_TEST.lock().unwrap();
        for cancelled in [false, true] {
            let now = Instant::now();
            let mut keys = before_show(now);
            let letter = popup_code(0, 0x1e, 0x41, false, 0);
            assert!(keys.queue_startup(event(0x41, true), letter, false));
            assert!(keys.queue_startup(event(0x41, false), None, false));
            if cancelled {
                let focus = keys.startup.as_ref().unwrap().buffer.focus;
                // A debounced press cancels before generation 7 is published.
                finish_opening(7);
                let popup = resolve_input(None, 6, || 22, now);
                assert_eq!(popup, None);
                assert!(!finish_opening(7));
                let replay = keys
                    .drain_startup(popup, 22, focus, |_, _| panic!())
                    .unwrap();
                assert_eq!(replay.len, 2);
                continue;
            }
            let focus = show_with_queued_input(&mut keys, now);
            confirm(7, None, false, Some(true));
            let mut posted = Vec::new();
            keys.drain_startup(popup(), 22, focus, |code, id| {
                posted.push((code, id));
                true
            });
            assert_eq!(posted, [(letter.unwrap(), 7)]);
        }
    }

    #[test]
    fn startup_down_then_confirmed_enter_cannot_overtake_the_queue() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = startup_keys();
        assert_eq!(popup(), Some((7, 22, false)));
        assert!(!keys.queue_startup(event(positions::LCONTROL, false), None, false));
        assert!(keys.queue_startup(event(vk::DOWN, true), Some(vk::DOWN), false));
        assert!(!keys.session_started(7));
        assert!(keys.queue_startup(event(vk::DOWN, false), None, false));
        assert!(keys
            .drain_startup(popup(), 22, 44, |_, _| panic!())
            .is_none());
        confirm(7, None, false, Some(true));
        assert!(keys.queue_startup(event(vk::RETURN, true), Some(vk::RETURN), true));
        assert!(keys.enter.is_none());
        let mut posted = Vec::new();
        assert!(keys
            .drain_startup(popup(), 22, 44, |code, id| {
                posted.push((code, id));
                true
            })
            .is_none());
        assert_eq!(posted, [(vk::DOWN, 7), (vk::RETURN, 7)]);
        assert!(keys.enter.is_some());
        assert!(keys
            .drain_startup(popup(), 22, 44, |_, _| panic!())
            .is_none());
        assert!(keys.buffer_key(event(0x41, true)));
        end_session();
    }

    #[test]
    fn startup_preserves_search_keys_shortcuts_and_held_releases() {
        let _guard = VIEW_TEST.lock().unwrap();
        let now = Instant::now();
        let mut keys = before_show(now);
        let letter = popup_code(SHIFT, 0x1e, 0x41, false, 0).unwrap();
        let digit = popup_code(0, 0x03, 0x32, false, 0).unwrap();
        let quick = popup_code(CTRL, 0x03, 0x32, false, 0).unwrap();
        assert_eq!(shortcut_action(quick), Some("quick-select-1"));
        assert_eq!(letter, SEARCH_KEY | (0x1e << 9) | SHIFT_FLAG | 0x41);
        assert_eq!(digit, SEARCH_KEY | (0x03 << 9) | 0x32);
        for (key, action) in [(0x41, letter), (0x32, digit), (0x32, quick)] {
            assert!(keys.queue_startup(event(key, true), Some(action), false));
            assert!(keys.queue_startup(event(key, false), None, false));
        }
        assert!(keys.queue_startup(event(vk::ESCAPE, true), Some(vk::ESCAPE), false));
        let focus = show_with_queued_input(&mut keys, now);
        confirm(7, None, false, Some(true));
        let mut posted = Vec::new();
        assert!(keys
            .drain_startup(popup(), 22, focus, |code, _| {
                posted.push(code);
                true
            })
            .is_none());
        assert_eq!(posted, [letter, digit, quick, vk::ESCAPE]);
        assert_eq!(
            keys.press(vk::ESCAPE, true, Some(vk::ESCAPE)),
            (true, false)
        );
        assert_eq!(keys.press(vk::ESCAPE, false, None), (true, false));
        end_session();
    }

    #[test]
    fn forwarded_delete_cancels_queued_text_in_order_but_modifiers_do_not() {
        let _guard = VIEW_TEST.lock().unwrap();
        for key in [0x2e, 0x08, 0x70, 0x10, 0xa2, 0xa5, 0x5b] {
            let mut keys = startup_keys();
            let dead = SEARCH_KEY | 0xDC;
            assert!(keys.queue_startup(event(0xDC, true), Some(dead), false));
            assert!(!keys.queue_startup(event(key, true), None, false));
            assert!(!keys.queue_startup(event(key, false), None, false));
            assert!(keys.queue_startup(event(vk::SPACE, true), Some(vk::SPACE), false));
            confirm(7, None, false, Some(true));
            let mut posted = Vec::new();
            assert!(keys
                .drain_startup(popup(), 22, 44, |code, _| {
                    posted.push(code);
                    true
                })
                .is_none());
            if matches!(key, 0x2e | 0x08 | 0x70) {
                assert_eq!(posted, [dead, CLEAR_ACCENT, vk::SPACE]);
            } else {
                assert_eq!(posted, [dead, vk::SPACE]);
            }
            end_session();
        }
    }

    #[test]
    fn startup_keeps_undo_behind_a_queued_delete() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = startup_keys();
        let undo = KeyEvent {
            mods: CTRL,
            ..event(vk::Z, true)
        };
        assert!(!keys.queue_startup(undo, None, false));
        let delete = popup_code(ALT, 0x53, 0x2e, true, LIST).unwrap();
        assert!(keys.queue_startup(event(0x2e, true), Some(delete), false));
        assert!(keys.queue_startup(undo, None, false));
        confirm(7, None, false, Some(true));
        let mut posted = Vec::new();
        assert!(keys
            .drain_startup(popup(), 22, 44, |code, _| {
                posted.push(code);
                true
            })
            .is_none());
        assert_eq!(posted, [delete, vk::Z]);
        end_session();
    }

    #[test]
    fn startup_enter_then_immediate_typing_uses_the_confirmed_paste_mode() {
        let _guard = VIEW_TEST.lock().unwrap();
        for auto in [true, false] {
            let now = Instant::now();
            let mut keys = before_show(now);
            let enter = event(vk::RETURN, true);
            assert!(keys.queue_startup(enter, Some(vk::RETURN), false));
            assert!(keys.queue_startup(enter, Some(vk::RETURN), false)); // held
            assert!(keys.queue_startup(event(vk::RETURN, false), None, false));
            let typing = [event(0x41, true), event(0x41, false), event(0x42, true)];
            for key in typing {
                assert!(keys.queue_startup(key, key.down.then_some(SEARCH_KEY | key.vk), false));
            }
            let focus = show_with_queued_input(&mut keys, now);
            confirm(7, None, false, Some(auto));
            let mut posted = Vec::new();
            let replay = keys.drain_startup(popup(), 22, focus, |code, _| {
                posted.push(code);
                true
            });
            assert_eq!(posted, [vk::RETURN]);
            let replay = if auto {
                assert!(replay.is_none());
                assert!(keys.take_replay(None, 22, focus, Instant::now()).is_none());
                assert!(claim_injection(7));
                paste_then_notify(Some(7), || Ok(true), |_| {}).unwrap();
                keys.take_replay(None, 22, focus, Instant::now()).unwrap()
            } else {
                assert!(keys.enter.is_none());
                replay.unwrap()
            };
            assert_eq!(&replay.events[..replay.len], &typing);
            end_session();
        }
    }

    #[test]
    fn unconfirmed_keys_replay_once_on_timeout_or_hide_only_to_the_original_control() {
        let _guard = VIEW_TEST.lock().unwrap();
        for hide in [false, true] {
            for (fg, focus) in [(22, 44), (33, 44), (22, 55)] {
                let mut keys = startup_keys();
                let events = [
                    event(0x41, true),
                    event(0x41, false),
                    event(vk::RETURN, true),
                ];
                for key in events {
                    let action = popup_code(0, 0, key.vk, false, LIST).filter(|_| key.down);
                    assert!(keys.queue_startup(key, action, false));
                }
                let deadline =
                    SESSION.lock().unwrap().as_ref().unwrap().last_seen + CONFIRM_TIMEOUT;
                if hide {
                    end_session();
                }
                let inactive = hook_popup(
                    true,
                    true,
                    7,
                    || Some(22),
                    if hide { Instant::now() } else { deadline },
                );
                assert_eq!(inactive, None);
                let replay = keys.drain_startup(inactive, fg, focus, |_, _| panic!());
                let matched = fg == 22 && focus == 44;
                if matched {
                    let replay = replay.unwrap();
                    assert_eq!(&replay.events[..replay.len], &events);
                } else {
                    assert!(replay.is_none());
                }
                assert_eq!(keys.press(vk::RETURN, false, None).0, !matched);
                confirm(7, None, false, Some(true));
                assert!(keys
                    .drain_startup(popup(), fg, focus, |_, _| panic!())
                    .is_none());
                end_session();
            }
        }
    }

    #[test]
    fn startup_replay_restores_released_modifiers_and_keeps_later_input_in_order() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = startup_keys();
        let digit = KeyEvent {
            mods: CTRL,
            ..event(0x32, true)
        };
        let action = popup_code(CTRL, 0x03, digit.vk, false, 0);
        assert!(keys.queue_startup(digit, action, false));
        assert!(!keys.queue_startup(event(positions::LCONTROL, false), None, false));
        // Timeout observed in the callback, then a heartbeat beats the timer.
        let release = event(0x32, false);
        let later = event(0x41, true);
        assert!(keys.queue_after_timeout(release));
        assert!(keys.queue_after_timeout(later));
        confirm(7, None, false, Some(true));
        let replay = keys
            .drain_startup(popup(), 22, 44, |_, _| panic!())
            .unwrap();
        assert_eq!(&*replay.replay_events(CTRL), &[digit, release, later]);
        assert_eq!(
            &*replay.replay_events(0),
            &[
                event(positions::LCONTROL, true),
                digit,
                event(positions::LCONTROL, false),
                release,
                later,
            ]
        );
        end_session();
    }

    #[test]
    fn startup_capacity_replays_in_order_and_failed_navigation_never_submits() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = startup_keys();
        for _ in 0..FLUSH_AT / 2 {
            assert!(keys.queue_startup(event(vk::DOWN, true), Some(vk::DOWN), false));
            assert!(keys.queue_startup(event(vk::DOWN, false), None, false));
        }
        let replay = keys
            .drain_startup(popup(), 22, 44, |_, _| panic!())
            .unwrap();
        assert_eq!(replay.len, FLUSH_AT);
        for (i, key) in replay.events[..replay.len].iter().enumerate() {
            assert_eq!(*key, event(vk::DOWN, i % 2 == 0));
        }
        assert!(keys.queue_startup(event(vk::DOWN, true), Some(vk::DOWN), false));
        assert!(keys.queue_startup(event(vk::RETURN, true), Some(vk::RETURN), false));
        confirm(7, None, false, Some(true));
        let mut posted = Vec::new();
        assert!(keys
            .drain_startup(popup(), 22, 44, |code, _| {
                posted.push(code);
                false
            })
            .is_none());
        assert_eq!(posted, [vk::DOWN]);
        assert!(keys.enter.is_none());
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        end_session();
    }

    #[test]
    fn startup_does_not_follow_a_foreground_or_generation_change() {
        let _guard = VIEW_TEST.lock().unwrap();
        for switch in [true, false] {
            let mut keys = startup_keys();
            assert!(keys.queue_startup(event(vk::RETURN, true), Some(vk::RETURN), false));
            if switch {
                keys.check_foreground(33);
            }
            let id = if switch { 7 } else { 8 };
            assert!(keys
                .drain_startup(Some((id, 22, true)), 22, 44, |_, _| panic!())
                .is_none());
            assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
            assert!(keys.enter.is_none());
            end_session();
        }
    }

    #[test]
    fn visible_popup_keeps_its_readiness_during_contention_and_stops_on_reload() {
        let _guard = VIEW_TEST.lock().unwrap();
        #[cfg(not(target_os = "windows"))]
        assert!(!active());
        begin_session(7);
        let now = Instant::now();
        let current = || hook_popup(true, true, 7, || Some(22), now);
        {
            let _busy = SESSION.lock().unwrap();
            assert_eq!(current(), Some((7, 22, false)));
        }
        confirm(7, None, false, Some(true));
        assert_eq!(current(), Some((7, 22, true)));
        assert_eq!(hook_popup(false, true, 7, || Some(22), now), None);
        assert_eq!(hook_popup(true, false, 7, || Some(22), now), None);
        assert_eq!(hook_popup(true, true, 7, || None, now), None);
        {
            let _busy = SESSION.lock().unwrap();
            assert_eq!(current(), Some((7, 22, true)));
        }
        let ticket = expect_escape(7);
        end_session();
        confirm(7, Some(ticket), false, None);
        assert_eq!(current(), None);
        begin_session(8);
        confirm(7, None, false, Some(true));
        assert_eq!(current(), None);
        assert_eq!(confirmed_popup(8), None);
        end_session();
    }

    #[test]
    fn same_popup_recovers_from_a_late_first_or_periodic_heartbeat_before_dismissal() {
        let _guard = VIEW_TEST.lock().unwrap();
        for confirmed in [false, true] {
            let now = Instant::now();
            let mut popup = Popup::new(7, now);
            popup.publish(false);
            if confirmed {
                assert!(popup.confirm(7, None, now));
                popup.publish(true);
            }
            let late = now + CONFIRM_TIMEOUT;
            assert_eq!(hook_popup(true, true, 7, || Some(22), late), None);
            assert!(popup.attended(7, late));
            assert!(!popup.confirm(8, None, late));
            assert!(popup.confirm(7, None, late));
            popup.publish(true);
            assert_eq!(
                hook_popup(true, true, 7, || Some(22), late),
                Some((7, 22, true))
            );
            assert!(!popup.attended(7, late + DISMISS_TIMEOUT));
            assert!(!popup.confirm(7, None, late + DISMISS_TIMEOUT));
            end_session();
        }
    }

    #[test]
    fn dropped_escape_expires_even_if_the_page_keeps_sending_heartbeats() {
        let now = Instant::now();
        let mut popup = Popup::new(7, now);
        assert!(popup.confirm(7, None, now));
        popup.pending_escape = Some(2);
        let tick = now + Duration::from_millis(200);
        assert!(!popup.confirm(7, None, tick));
        assert!(!popup.confirm(7, Some(1), tick));
        assert!(!popup.attended(7, now + CONFIRM_TIMEOUT));
        assert!(!popup.confirm(7, None, now + CONFIRM_TIMEOUT));
        assert!(popup.confirm(7, Some(2), tick));
        assert!(popup.attended(7, now + CONFIRM_TIMEOUT));
    }

    #[test]
    fn only_the_original_application_or_popup_can_receive_navigation() {
        assert!(belongs_to_popup(11, 22, 11));
        assert!(belongs_to_popup(11, 22, 22));
        assert!(!belongs_to_popup(11, 22, 33));
        assert!(!belongs_to_popup(11, 0, 0));
    }

    #[test]
    fn alt_o_only_opens_the_image_preview_in_the_viewer() {
        let action =
            |mods, view| popup_code(mods, 0x18, 0x4f, false, view).and_then(shortcut_action);
        assert_eq!(action(ALT, IMAGE | VIEWER), Some("open-viewer"));
        assert_eq!(action(ALT, IMAGE), None);
        assert_eq!(action(ALT, LIST), None);
        assert_eq!(action(ALT, 0), None);
        assert_eq!(action(ALT | CTRL, IMAGE | VIEWER), None);
        assert_eq!(action(ALT | SHIFT, IMAGE | VIEWER), None);
    }

    #[test]
    fn popup_chords_are_reserved_and_require_exact_modifiers() {
        let _guard = VIEW_TEST.lock().unwrap();
        for &(mods, scan, action) in BINDINGS {
            assert!(reserved(mods, scan));
            assert_eq!(
                shortcut_code(mods, scan, 0x2e, scan == 0x53).and_then(shortcut_action),
                Some(action)
            );
            assert_eq!(shortcut_code(mods | SHIFT, scan, 0x2e, scan == 0x53), None);
        }
        assert!(!reserved(CTRL, 0x2c));
        assert_eq!(shortcut_code(ALT | CTRL, 0x53, 0x2e, true), None);
        assert_eq!(shortcut_code(ALT | WIN, 0x53, 0x2e, true), None);
        assert_eq!(shortcut_code(ALT, 0x53, 0x6e, true), None);
        assert_eq!(shortcut_code(ALT, 0x19, 0x50, true), None);
        WINDOW_KEYS[0].store(0x25 << 4 | CTRL, Ordering::Relaxed);
        assert_eq!(shortcut_code(CTRL, 0x25, 0x4b, false), Some(PIN));
        assert_eq!(shortcut_code(CTRL, 0x25, 0x4b, true), None);
        assert_eq!(shortcut_code(CTRL, 0x2e, 0xae, true), None);
        assert_eq!(shortcut_code(ALT, 0x22, 0xb3, true), None);
        assert_eq!(shortcut_code(CTRL, 0x22, 0xb3, true), None);
        WINDOW_KEYS[0].store(0, Ordering::Relaxed);
    }

    #[test]
    fn saved_shortcuts_take_priority_when_the_layout_moves_z() {
        let _guard = VIEW_TEST.lock().unwrap();
        VIEW.store(UNDO, Ordering::Relaxed);
        for (index, action) in [(0, PIN), (1, FOLLOW)] {
            WINDOW_KEYS[index].store(0x2c << 4 | CTRL, Ordering::Relaxed);
            assert_eq!(shortcut_code(CTRL, 0x2c, 0x59, false), Some(action));
            assert_eq!(shortcut_code(CTRL, 0x2c, vk::Z, false), Some(action));
            assert_eq!(shortcut_code(CTRL, 0x15, vk::Z, false), Some(vk::Z));
            WINDOW_KEYS[index].store(0, Ordering::Relaxed);
        }
        for id in [
            crate::hotkey::ID_MAIN_PRIMARY,
            crate::hotkey::ID_PLAIN_PRIMARY,
        ] {
            track_popup_hotkey(id, vk::Z, CTRL);
            track_popup_hotkey(id + 1, 0, 0);
            assert_eq!(shortcut_code(CTRL, 0x2c, vk::Z, false), None);
            track_popup_hotkey(id, 0, 0);
            assert_eq!(shortcut_code(CTRL, 0x2c, vk::Z, false), Some(vk::Z));
        }
        VIEW.store(0, Ordering::Relaxed);
    }

    #[test]
    fn only_dispatched_alt_and_win_chords_mask_the_menu() {
        for (mods, key, action, mask) in [
            (ALT, 0x53, shortcut_code(ALT, 0x1f, 0x53, false), true),
            (WIN | SHIFT, 0x50, Some(PIN), true),
            (CTRL, 0x43, shortcut_code(CTRL, 0x2e, 0x43, false), false),
            (ALT, vk::TAB, None, false),
            (WIN, 0x45, None, false),
        ] {
            let mut keys = active_keys();
            let mut press = |down| needs_menu_mask(mods, keys.press(key, down, action).1);
            assert_eq!(press(true), mask);
            assert!(!press(true));
            assert!(!press(false));
        }
    }

    #[test]
    fn delete_dispatches_only_once_per_press() {
        let mut keys = active_keys();
        let delete = shortcut_code(ALT, 0x53, 0x2e, true);
        assert_eq!(keys.press(0x2e, true, delete), (true, true));
        assert_eq!(keys.press(0x2e, true, delete), (true, false));
        assert_eq!(keys.press(0x2e, false, None), (true, false));
        assert_eq!(keys.press(0x2e, true, delete), (true, true));
    }

    #[test]
    fn home_and_end_reach_the_list_without_modifiers() {
        for key in [0x24, 0x23] {
            assert!(NavigationKeys::is_navigation(key));
            assert_eq!(navigation_code(key, false, LIST), Some(key));
            assert_eq!(navigation_code(key, true, LIST), None);
        }
    }

    #[test]
    fn menu_and_zoom_require_their_view_and_keep_the_matching_release() {
        for (key, shift, view) in [
            (vk::APPS, false, LIST),
            (vk::F10, true, LIST),
            (0xBB, false, IMAGE),
            (0xBB, true, IMAGE),
            (0xBD, false, IMAGE),
            (0x30, false, IMAGE),
            (vk::ADD, false, IMAGE),
            (vk::SUBTRACT, false, IMAGE),
            (vk::NUMPAD0, false, IMAGE),
        ] {
            assert!(navigation_code(key, shift, view).is_some());
            assert_eq!(navigation_code(key, shift, 0), None);
            let other = if view == LIST { IMAGE } else { LIST };
            assert_eq!(navigation_code(key, shift, other), None);
            let mut keys = active_keys();
            let action = navigation_code(key, shift, view);
            assert_eq!(keys.press(key, true, None), (false, false));
            assert_eq!(keys.press(key, false, action), (false, false));
            assert_eq!(keys.press(key, true, action), (true, true));
            assert_eq!(keys.press(key, false, None), (true, false));
        }
        assert_eq!(navigation_code(vk::F10, false, LIST), None);
        assert_eq!(popup_code(0, 0x0D, 0xBB, false, IMAGE), Some(vk::ADD));
        assert_eq!(navigation_code(0xBB, true, IMAGE), Some(vk::ADD));
        assert_eq!(navigation_code(0xBD, false, IMAGE), Some(vk::SUBTRACT));
        assert!(NavigationKeys::is_navigation(0x60));
        for key in [0x30, 0x60] {
            assert_eq!(navigation_code(key, false, IMAGE), Some(vk::NUMPAD0));
            assert_eq!(navigation_code(key, true, IMAGE), None);
        }
    }

    #[test]
    fn altgr_search_requires_a_printable_mapping_and_right_alt() {
        let chord = CTRL | ALT;
        let code = SEARCH_KEY | ALTGR_FLAG | (0x12 << 9) | 0x45;
        assert_eq!(altgr_search(chord, 0x12, 0x45, 3, true), Some(code));
        assert_eq!(
            altgr_search(chord | SHIFT, 0x12, 0x45, 2, true),
            Some(code | SHIFT_FLAG)
        );
        assert_eq!(altgr_search(chord, 0x12, 0x45, 2, true), None);
        assert_eq!(altgr_search(chord, 0x12, 0x45, 3, false), None);
        assert_eq!(altgr_search(ALT, 0x12, 0x45, 3, true), None);
    }

    #[test]
    fn printable_keys_search_except_in_image_views_and_keep_their_releases() {
        let mut keys = active_keys();
        for view in [LIST, IMAGE, 0] {
            for key in [0x41, 0x5A, 0x35, 0xBA, 0xC0, 0xDB, 0xDE, 0xE2] {
                for mods in [0, SHIFT] {
                    let action = popup_code(mods, 0, key, false, view);
                    let search = view != IMAGE;
                    assert_eq!(action.unwrap() & SEARCH_KEY != 0, search);
                    assert_eq!(keys.press(key, true, action), (true, search));
                    assert_eq!(keys.press(key, true, action), (true, search));
                    assert_eq!(keys.press(key, false, None), (true, false));
                }
            }
        }
        assert_eq!(popup_code(0, 0, 0xBB, false, LIST), Some(SEARCH_KEY | 0xBB));
        assert_eq!(popup_code(SHIFT, 0, vk::SPACE, false, LIST), None);
        assert_eq!(popup_code(0, 0, vk::SPACE, false, LIST), Some(vk::SPACE));
    }

    #[test]
    fn keypad_enter_dispatches_and_other_keypad_keys_are_suppressed_outside_images() {
        for view in [0, LIST, LIST | UNDO] {
            for key in 0x60..=0x6F {
                assert_eq!(popup_code(0, 0, key, false, view), Some(SUPPRESS_ONLY));
            }
            for key in vk::PRIOR..=vk::DOWN {
                assert_eq!(popup_code(0, 0x48, key, false, view), Some(SUPPRESS_ONLY));
                assert_eq!(popup_code(0, 0x48, key, true, view), Some(key));
            }
            assert_eq!(
                popup_code(0, 0x1C, vk::RETURN, true, view),
                Some(vk::RETURN)
            );
            assert_eq!(popup_code(CTRL, 0x1C, vk::RETURN, true, view), None);
        }
        assert_eq!(popup_code(0, 0x4E, vk::ADD, false, IMAGE), Some(vk::ADD));
        for view in [LIST, IMAGE] {
            assert_eq!(popup_code(ALT, 0x53, 0x2E, false, view), None);
            assert_eq!(
                popup_code(ALT, 0x53, 0x2E, true, view).and_then(shortcut_action),
                Some("delete")
            );
        }
    }

    #[test]
    fn dead_keys_belong_to_search_even_before_the_list_registers() {
        let key = 0xDD;
        let code = SEARCH_KEY | (0x1B << 9) | key;
        assert_eq!(popup_code(0, 0x1B, key, false, 0), Some(code));
        assert_eq!(
            popup_code(SHIFT, 0x1B, key, false, LIST),
            Some(code | SHIFT_FLAG)
        );
        assert_eq!(
            popup_code(SHIFT, 0x1B, key, false, IMAGE),
            Some(SUPPRESS_ONLY)
        );
    }

    #[test]
    fn typing_guard_leaves_other_chords_and_nonprinting_keys_alone() {
        for mods in [CTRL, ALT, WIN, CTRL | ALT, CTRL | SHIFT] {
            assert_eq!(popup_code(mods, 0x1E, 0x41, false, LIST), None);
            assert_eq!(popup_code(mods, 0x0D, 0xBB, false, IMAGE), None);
        }
        for key in [0x70, 0xA0, 0x5B, 0xAF] {
            // F1, Shift, Win, volume up
            assert_eq!(popup_code(0, 0, key, false, LIST), None);
        }
        assert_eq!(
            popup_code(CTRL, 0x2E, 0x43, false, LIST).and_then(shortcut_action),
            Some("copy")
        );
    }

    #[test]
    fn modified_navigation_and_space_pass_both_halves() {
        for key in [
            vk::UP,
            vk::DOWN,
            vk::LEFT,
            vk::RIGHT,
            vk::HOME,
            vk::END,
            vk::PRIOR,
            vk::NEXT,
            vk::SPACE,
            vk::RETURN,
            vk::ESCAPE,
            vk::TAB,
        ] {
            let mut keys = active_keys();
            assert_eq!(keys.press(key, true, None), (false, false));
            assert_eq!(keys.press(key, false, Some(key)), (false, false));
        }
    }

    #[test]
    fn suppression_survives_hide_foreground_and_generation_changes_until_release() {
        for next in [None, Some((1, 11)), Some((2, 22))] {
            let mut keys = active_keys();
            keys.positions.event(1, positions::LCONTROL, true, false);
            assert_eq!(keys.press(0x41, true, Some(SUPPRESS_ONLY)), (true, false));
            assert_eq!(keys.press(vk::DOWN, true, Some(vk::DOWN)), (true, true));
            keys.sync(next);
            assert_eq!(keys.positions.cancel(), None);
            assert_eq!(keys.press(0x41, true, None), (true, false));
            assert_eq!(keys.press(0x41, false, None), (true, false));
            assert_eq!(keys.press(0x41, true, None), (false, false));
            assert_eq!(keys.press(0x41, false, None), (false, false));
            assert_eq!(keys.press(vk::DOWN, false, None), (true, false));
            assert_eq!(keys.press(vk::DOWN, false, None), (false, false));
        }
    }

    fn event(vk: u32, down: bool) -> KeyEvent {
        KeyEvent {
            vk,
            down,
            ..KeyEvent::default()
        }
    }

    #[test]
    fn copy_enter_passes_typing_and_held_modifiers_without_replay() {
        let _guard = VIEW_TEST.lock().unwrap();
        begin_session(7);
        confirm(7, None, false, Some(false));
        confirm(6, None, false, Some(true)); // stale heartbeat
        let mut keys = NavigationKeys::default();
        keys.sync(confirmed_popup(7));
        assert_eq!(keys.press(vk::RETURN, true, Some(vk::RETURN)), (true, true));
        assert!(keys.enter.is_none());
        assert_eq!(
            keys.press(vk::RETURN, true, Some(vk::RETURN)),
            (true, false)
        );
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        // A new press, not just auto-repeat, must stay out of the target.
        assert_eq!(
            keys.press(vk::RETURN, true, Some(vk::RETURN)),
            (true, false)
        );
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        assert_eq!(keys.press(0x41, true, Some(SUPPRESS_ONLY)), (false, false));
        assert_eq!(keys.press(0x41, false, None), (false, false));
        assert_eq!(keys.press(positions::LCONTROL, true, None), (false, false));
        // Even a popup shortcut must reach the target while the copy is pending.
        let copy = popup_code(CTRL, 0x2e, 0x43, false, LIST);
        assert_eq!(keys.press(0x43, true, copy), (false, false));
        assert_eq!(keys.press(0x43, false, None), (false, false));
        end_session();
        keys.sync(None);
        assert_eq!(keys.press(0x56, true, None), (false, false));
        assert_eq!(keys.press(0x56, false, None), (false, false));
        assert_eq!(keys.press(positions::LCONTROL, false, None), (false, false));
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());

        begin_session(8);
        confirm(8, None, false, Some(true));
        keys.sync(confirmed_popup(8));
        assert_eq!(keys.press(vk::RETURN, true, Some(vk::RETURN)), (true, true));
        assert!(keys.buffer_key(event(0x41, true)));
        end_session();
    }

    fn start_enter(generation: u64) -> NavigationKeys {
        AUTO_PASTE.store(true, Ordering::Relaxed);
        set_foreground_pair(11, 22, 44);
        let mut keys = NavigationKeys::default();
        keys.sync(Some((generation, 22)));
        assert_eq!(keys.press(vk::RETURN, true, Some(vk::RETURN)), (true, true));
        keys
    }

    #[test]
    fn paste_precedes_typing_across_hide_including_a_second_enter_and_escape() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        assert!(keys.buffer_key(event(vk::RETURN, true))); // held, not a second tap
        assert!(keys.buffer_key(event(vk::RETURN, false)));
        let mut expected = Vec::new();
        for vk in [0x41, 0x42, vk::RETURN, vk::ESCAPE] {
            if vk == 0x42 {
                clear_popup(); // the native hide before Ctrl+V
                keys.sync(None);
                confirm(7, None, true, None); // late page acknowledgement
            }
            for down in [true, false] {
                let key = event(vk, down);
                assert!(keys.buffer_key(key));
                expected.push(key);
            }
            assert!(keys.take_replay(None, 22, 44, Instant::now()).is_none());
        }
        let target = std::cell::RefCell::new(String::new());
        let paste = || {
            assert!(claim_injection(7));
            target.borrow_mut().push_str("pasted text");
            Ok(true)
        };
        paste_then_notify(Some(7), paste, |id| {
            let replay = keys.take_replay(Some(id), 22, 44, Instant::now()).unwrap();
            assert_eq!(&replay.events[..replay.len], expected);
            for key in &replay.events[..replay.len] {
                if key.down && key.vk >= 0x41 {
                    target.borrow_mut().push(key.vk as u8 as char);
                }
            }
        })
        .unwrap();
        assert_eq!(target.into_inner(), "pasted textAB");
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());
        assert!(!keys.buffer_key(event(0x43, true)));
    }

    #[test]
    fn held_enter_cannot_submit_after_paste_or_be_released_by_keypad_enter() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        clear_popup();
        keys.sync(None);
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_some());
        assert_eq!(
            keys.press(key_slot(vk::RETURN, true), false, None),
            (false, false)
        );
        for _ in 0..3 {
            assert_eq!(keys.press(vk::RETURN, true, None), (true, false));
        }
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        assert_eq!(keys.press(vk::RETURN, true, None), (false, false));
        assert_eq!(keys.press(vk::RETURN, false, None), (false, false));
    }

    #[test]
    fn escape_immediately_after_enter_does_not_cancel_the_target_edit() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        assert!(keys.buffer_key(event(vk::RETURN, false)));
        keys.sync(None);
        assert!(keys.buffer_key(event(vk::ESCAPE, true)));
        let letter = event(0x41, true);
        assert!(keys.buffer_key(letter));
        let replay = keys.take_replay(Some(7), 22, 44, Instant::now()).unwrap();
        assert_eq!(&replay.events[..replay.len], &[letter]);
        assert_eq!(keys.press(vk::ESCAPE, false, None), (true, false));
        assert_eq!(keys.press(vk::ESCAPE, true, None), (false, false));
    }

    #[test]
    fn late_releases_belong_to_the_popup_or_the_replayed_down() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        let arrow = KeyEvent {
            vk: vk::LEFT,
            scan: 0x4B,
            extended: true,
            down: true,
            mods: 0,
        };
        assert!(keys.buffer_key(arrow));
        keys.sync(None);
        let replay = keys.take_replay(Some(7), 22, 44, Instant::now()).unwrap();
        assert_eq!(&replay.events[..replay.len], &[arrow]);
        assert_eq!(
            keys.press(key_slot(vk::LEFT, true), false, None),
            (false, false)
        );
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        for key in [vk::ESCAPE, vk::TAB, HELP] {
            let mut keys = active_keys();
            let vk = if key == HELP { 0xBF } else { key };
            assert_eq!(keys.press(vk, true, Some(key)), (true, true));
            keys.sync(None);
            assert_eq!(keys.press(vk, false, None), (true, false));
            assert_eq!(keys.press(vk, false, None), (false, false));
        }
    }

    #[test]
    fn copy_only_and_failed_send_input_never_request_replay() {
        let _guard = VIEW_TEST.lock().unwrap();
        for result in [Ok(false), Err("SendInput failed".to_string())] {
            let mut keys = start_enter(7);
            assert!(keys.buffer_key(event(vk::ESCAPE, true)));
            let actual =
                paste_then_notify(Some(7), || result.clone(), |_| panic!("unexpected replay"));
            assert_eq!(actual, result);
            assert_eq!(PENDING_ENTER.load(Ordering::Relaxed), 0);
            assert!(keys.take_replay(None, 22, 44, Instant::now()).is_none());
            assert_eq!(keys.press(vk::ESCAPE, false, None), (true, false));
        }
    }

    #[test]
    fn cancelled_enter_discards_typing_without_rearming_the_page() {
        let _guard = VIEW_TEST.lock().unwrap();
        begin_session(7);
        let mut keys = start_enter(7);
        assert!(keys.buffer_key(event(0x41, true)));
        confirm(7, None, true, None);
        assert_eq!(confirmed_popup(7), None);
        assert!(!keys.buffer_key(event(0x41, false)));
        assert_eq!(keys.press(0x41, false, None), (true, false));
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());
        assert_eq!(keys.press(vk::DOWN, true, Some(vk::DOWN)), (true, true));
        end_session();
    }

    #[test]
    fn ordinary_hide_cancels_enter_and_old_completions_cannot_release_new_keys() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        assert!(keys.buffer_key(event(0x41, true)));
        end_session();
        assert_eq!(PENDING_ENTER.load(Ordering::Relaxed), 0);
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());
        keys.sync(None);
        assert!(!keys.buffer_key(event(vk::RETURN, false)));
        assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
        let mut keys = start_enter(9);
        finish_enter(7);
        assert!(!claim_injection(7));
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());
        assert_eq!(PENDING_ENTER.load(Ordering::Relaxed), 9);
        assert!(keys.buffer_key(event(0x42, true)));
        assert!(keys.take_replay(Some(9), 33, 44, Instant::now()).is_none());
        assert_eq!(keys.press(0x42, false, None), (true, false));
        end_session();
    }

    #[test]
    fn slow_enter_gets_a_typing_budget_from_the_first_buffered_key() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        let limit = keys.enter.as_ref().unwrap().deadline;
        let start = limit - ENTER_HARD_LIMIT;
        assert!(keys.buffer_key_at(event(vk::RETURN, false), start));
        let first = start + Duration::from_millis(1500);
        assert!(keys.take_replay(None, 22, 44, first).is_none());
        assert!(!enter_expired(7));
        assert!(keys.buffer_key_at(event(0x41, true), first));
        assert!(keys.buffer_key_at(event(0x41, false), first + Duration::from_millis(50)));
        let deadline = first + TYPING_TIMEOUT;
        assert!(keys
            .take_replay(None, 22, 44, deadline - Duration::from_millis(1))
            .is_none());
        assert_eq!(keys.take_replay(None, 22, 44, deadline).unwrap().len, 2);
        assert!(enter_expired(7));
        assert!(!claim_injection(7));
        finish_enter(7);

        let mut keys = start_enter(8);
        let limit = keys.enter.as_ref().unwrap().deadline;
        assert_eq!(keys.take_replay(None, 22, 44, limit).unwrap().len, 0);
        assert!(enter_expired(8));
        finish_enter(8);
    }

    #[test]
    fn watchdog_cannot_release_typing_during_injection_or_before_notification() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        let start = keys.enter.as_ref().unwrap().deadline - ENTER_HARD_LIMIT;
        let deadline = start + TYPING_TIMEOUT;
        let a = event(0x41, true);
        let b = event(0x42, true);
        assert!(keys.buffer_key_at(a, start));
        assert!(claim_injection(7));
        assert!(!claim_injection(7));
        assert!(keys.take_replay(None, 22, 44, deadline).is_none());
        assert!(keys.buffer_key_at(b, deadline));
        assert!(!enter_expired(7));
        paste_then_notify(Some(7), || Ok(true), |_| {}).unwrap();
        let replay = keys.take_replay(None, 22, 44, deadline).unwrap();
        assert_eq!(&replay.events[..replay.len], &[a, b]);
        assert!(keys.take_replay(Some(7), 22, 44, deadline).is_none());
        assert!(claim_injection(9)); // no pending Enter, e.g. a click
    }

    #[test]
    fn stalled_paste_flushes_once_at_time_or_capacity_and_then_passes_through() {
        let _guard = VIEW_TEST.lock().unwrap();
        for count in [1, FLUSH_AT] {
            let mut keys = start_enter(7);
            let start = keys.enter.as_ref().unwrap().deadline - ENTER_HARD_LIMIT;
            let deadline = start + TYPING_TIMEOUT;
            for _ in 0..count {
                assert!(keys.buffer_key_at(event(0x41, true), start));
            }
            let now = if count == 1 {
                assert!(keys.take_replay(None, 22, 44, start).is_none());
                deadline
            } else {
                start
            };
            assert!(!enter_expired(7));
            assert_eq!(keys.take_replay(None, 22, 44, now).unwrap().len, count);
            assert!(enter_expired(7));
            assert!(!enter_expired(9));
            assert!(!keys.buffer_key(event(0x42, true)));
            assert_eq!(keys.press(0x42, true, Some(SUPPRESS_ONLY)), (false, false));
            assert!(keys.take_replay(Some(7), 22, 44, now).is_none());
            assert_eq!(PENDING_ENTER.load(Ordering::Relaxed), 0);
            assert!(!enter_expired(7));
        }
    }

    #[test]
    fn watchdog_keeps_typing_but_never_submits_a_retry_or_its_repeats() {
        let _guard = VIEW_TEST.lock().unwrap();
        for released in [false, true] {
            let mut keys = start_enter(7);
            let deadline = keys.enter.as_ref().unwrap().deadline;
            let typing = [event(0x41, true), event(0x41, false)];
            for key in [
                event(vk::RETURN, false),
                typing[0],
                typing[1],
                event(positions::LCONTROL, true),
                event(0x56, true),
                event(positions::LCONTROL, false),
                event(0x56, false),
                event(vk::RETURN, true),
            ] {
                assert!(keys.buffer_key(key));
            }
            if released {
                assert!(keys.buffer_key(event(vk::RETURN, false)));
            }
            let replay = keys.take_replay(None, 22, 44, deadline).unwrap();
            assert_eq!(&replay.events[..replay.len], &typing);
            assert_eq!(
                keys.press(vk::RETURN, true, Some(vk::RETURN)),
                (true, false)
            );
            keys.sync(None);
            assert!(keys.take_replay(Some(7), 22, 44, deadline).is_none());
            assert_eq!(keys.press(vk::RETURN, true, None), (true, false));
            assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
            assert_eq!(keys.press(vk::RETURN, true, None), (false, false));
        }
    }

    #[test]
    fn timeout_pairs_repeated_typing_across_a_shortcut_and_rejects_unicode_return() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        let deadline = keys.enter.as_ref().unwrap().deadline;
        let letter = event(0x41, true);
        let up = event(0x41, false);
        for key in [
            letter,
            event(positions::LCONTROL, true),
            letter,
            up,
            event(positions::LCONTROL, false),
            KeyEvent {
                scan: 13,
                ..event(vk::PACKET, true)
            },
        ] {
            assert!(keys.buffer_key(key));
        }
        let replay = keys.take_replay(None, 22, 44, deadline).unwrap();
        assert_eq!(&replay.events[..replay.len], &[letter, letter, up]);
        end_session();
    }

    #[test]
    fn unresolved_focus_replays_typing_only_to_the_original_foreground() {
        let _guard = VIEW_TEST.lock().unwrap();
        for pasted in [None, Some(7)] {
            let mut keys = start_enter(7);
            let buffer = keys.enter.as_mut().unwrap();
            buffer.focus = 0;
            assert!(!buffer.matches_target(0, 0));
            assert!(!buffer.matches_target(33, 0));
            let deadline = buffer.deadline;
            let typing = [event(0x41, true), event(0x41, false)];
            for key in typing {
                assert!(keys.buffer_key(key));
            }
            let replay = keys.take_replay(pasted, 22, 0, deadline).unwrap();
            assert_eq!(&replay.events[..replay.len], &typing);
            end_session();
        }
    }

    #[test]
    fn changed_or_missing_control_cancels_replay_even_in_the_same_window() {
        let _guard = VIEW_TEST.lock().unwrap();
        for pasted in [None, Some(7)] {
            for focus in [0, 55] {
                let mut keys = start_enter(7);
                let deadline = keys.enter.as_ref().unwrap().deadline;
                assert!(keys.buffer_key(event(vk::RETURN, false)));
                assert!(keys.buffer_key(event(vk::RETURN, true)));
                assert!(keys.take_replay(pasted, 22, focus, deadline).is_none());
                assert_eq!(keys.press(vk::RETURN, false, None), (true, false));
                end_session();
            }
        }
    }

    #[test]
    fn switching_apps_during_paste_stops_capture_and_prevents_replay_on_return() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        keys.check_foreground(11);
        keys.check_foreground(0);
        keys.check_foreground(22);
        assert!(keys.buffer_key(event(0xA0, true))); // Shift
        keys.check_foreground(33);
        assert!(!keys.buffer_key(event(0x41, true)));
        assert!(enter_expired(7));
        assert!(keys.take_replay(Some(7), 22, 44, Instant::now()).is_none());
        assert_eq!(keys.press(0xA0, false, None), (true, false));
    }

    #[test]
    fn reinstall_clears_release_ownership_and_abandons_any_buffer() {
        let _guard = VIEW_TEST.lock().unwrap();
        let mut keys = start_enter(7);
        assert!(keys.buffer_key(event(0x41, true)));
        assert!(!keys.session_started(8));
        assert_eq!(PENDING_ENTER.load(Ordering::Relaxed), 0);
        assert_eq!(keys.press(vk::RETURN, false, None), (false, false));
        assert!(!keys.buffer_key(event(0x41, false)));
        assert_eq!(keys.press(0x41, false, None), (false, false));
    }

    #[test]
    fn typing_after_release_and_hide_passes_both_halves() {
        let mut keys = active_keys();
        assert_eq!(keys.press(0x41, true, Some(SUPPRESS_ONLY)), (true, false));
        assert_eq!(keys.press(0x41, false, None), (true, false));
        keys.sync(None);
        assert_eq!(keys.press(0x41, true, None), (false, false));
        assert_eq!(keys.press(0x41, false, None), (false, false));
    }

    #[test]
    fn unicode_packets_and_ime_keys_never_match_typing_or_shortcut_scans() {
        assert_eq!(popup_code(0, 1, vk::ESCAPE, false, LIST), Some(vk::ESCAPE));
        for key in (0x15..=0x1A)
            .chain(0x1C..=0x1F)
            .chain(0x92..=0x96)
            .chain([0xE5, 0xE7])
            .chain(0xF0..=0xF5)
        {
            let mut keys = active_keys();
            for mods in [0, SHIFT, CTRL] {
                let action = popup_code(mods, 0x2e, key, false, LIST);
                assert_eq!(action, None);
                assert_eq!(keys.press(key, true, action), (false, false));
            }
            keys.sync(None);
            assert_eq!(keys.press(key, true, None), (false, false));
            assert_eq!(keys.press(key, false, None), (false, false));
        }
    }

    #[test]
    fn forwarded_down_keeps_its_release_and_tab_passes_after_activation() {
        let mut keys = active_keys();
        assert_eq!(keys.press(vk::SPACE, true, None), (false, false));
        assert_eq!(keys.press(vk::SPACE, true, Some(vk::SPACE)), (false, false));
        assert_eq!(keys.press(vk::SPACE, false, None), (false, false));
        let tab = popup_code(0, 0, vk::TAB, false, LIST);
        assert_eq!(keys.press(vk::TAB, true, tab), (true, true));
        keys.sync(None);
        assert_eq!(keys.press(vk::TAB, true, tab), (true, false));
        assert_eq!(keys.press(vk::TAB, false, None), (true, false));
        assert_eq!(keys.press(vk::TAB, true, tab), (false, false));
        assert_eq!(keys.press(vk::TAB, false, None), (false, false));
    }

    #[test]
    fn undo_is_view_independent_and_does_not_repeat_or_leak_its_release() {
        let _guard = VIEW_TEST.lock().unwrap();
        for view in [0, LIST, IMAGE, UNDO, LIST | UNDO, IMAGE | UNDO] {
            VIEW.store(view, Ordering::Relaxed);
            assert_eq!(can_undo(), view & UNDO != 0);
            assert_eq!(
                shortcut_code(CTRL, 0x2c, vk::Z, false),
                can_undo().then_some(vk::Z)
            );
            assert_eq!(
                popup_code(0, 0x4E, vk::ADD, false, view) == Some(vk::ADD),
                view & IMAGE != 0
            );
            assert_eq!(
                navigation_code(vk::F10, true, view).is_some(),
                view & LIST != 0
            );
        }
        VIEW.store(0, Ordering::Relaxed);
        let mut keys = active_keys();
        assert_eq!(keys.press(vk::Z, true, Some(vk::Z)), (true, true));
        assert_eq!(keys.press(vk::Z, true, Some(vk::Z)), (true, false));
        assert_eq!(keys.press(vk::Z, false, None), (true, false));
        assert_eq!(keys.press(vk::Z, true, None), (false, false));
        assert_eq!(keys.press(vk::Z, false, None), (false, false));
    }

    #[test]
    fn first_delete_owns_immediate_undo_until_success_failure_or_hide() {
        let _guard = VIEW_TEST.lock().unwrap();
        let undo = || shortcut_code(CTRL, 0x2c, vk::Z, false);
        for success in [true, false] {
            begin_session(7);
            VIEW.store(LIST, Ordering::Relaxed);
            assert!(!post_delete(7, || false));
            assert_eq!(undo(), None);
            assert!(post_delete(7, || true));
            assert_eq!(undo(), Some(vk::Z));
            finish_delete(8);
            assert_eq!(undo(), Some(vk::Z));
            if success {
                VIEW.fetch_or(UNDO, Ordering::Relaxed);
            }
            finish_delete(7);
            assert_eq!(undo(), success.then_some(vk::Z));
            end_session();
        }
        begin_session(8);
        assert!(post_delete(8, || true));
        assert!(post_delete(8, || true));
        finish_delete(8);
        assert_eq!(undo(), Some(vk::Z));
        end_session();
        begin_session(9);
        finish_delete(8);
        assert_eq!(undo(), None);
        end_session();
    }

    #[test]
    fn delete_and_immediate_undo_stay_with_the_popup_while_the_session_is_busy() {
        let _guard = VIEW_TEST.lock().unwrap();
        begin_session(7);
        {
            let _busy = SESSION.lock().unwrap();
            assert!(post_delete(7, || true));
            assert!(!post_delete(7, || false));
            assert_eq!(shortcut_code(CTRL, 0x2c, vk::Z, false), Some(vk::Z));
        }
        confirm(7, None, false, Some(true));
        assert!(can_undo());
        finish_delete(7);
        assert!(!can_undo());
        end_session();
    }

    #[test]
    fn late_delete_acknowledgement_cannot_rearm_an_already_consumed_undo() {
        let _guard = VIEW_TEST.lock().unwrap();
        begin_session(7);
        assert!(post_delete(7, || true));
        VIEW.store(IMAGE | UNDO, Ordering::Relaxed);
        VIEW.fetch_and(!UNDO, Ordering::Relaxed);
        finish_delete(7);
        assert_eq!(shortcut_code(CTRL, 0x2c, vk::Z, false), None);
        assert_eq!(VIEW.load(Ordering::Relaxed), IMAGE);
        end_session();
    }

    #[test]
    fn orphan_up_is_not_swallowed() {
        assert_eq!(active_keys().press(vk::SPACE, false, None), (false, false));
    }

    #[test]
    fn queued_navigation_does_not_reach_a_new_or_inactive_mode() {
        let mut delivered = Vec::new();
        dispatch_navigation_if_current(1, 1, false, || delivered.push("inactive"));
        dispatch_navigation_if_current(1, 2, true, || delivered.push("stale"));
        dispatch_navigation_if_current(2, 2, true, || delivered.push("current"));
        assert_eq!(delivered, ["current"]);
    }

    #[test]
    fn readiness_handoff_checks_mode_at_delivery_not_when_queued() {
        use std::cell::Cell;

        for (current, active, expected) in [(7, true, 1), (8, true, 0), (7, false, 0)] {
            let generation = Cell::new(7);
            let mode = Cell::new(true);
            let ready = Cell::new(false);
            let delivered = Cell::new(0);
            let queued = || {
                dispatch_navigation_if_current(7, generation.get(), mode.get(), || {
                    if ready.get() {
                        delivered.set(delivered.get() + 1);
                    }
                });
            };
            ready.set(true);
            generation.set(current);
            mode.set(active);
            queued();
            assert_eq!(delivered.get(), expected);
        }
    }
}

pub(crate) mod vk {
    pub const DBE_SBCSCHAR: u32 = 0xF3;
    pub const DBE_DBCSCHAR: u32 = 0xF4;
    pub const PACKET: u32 = 0xE7;
    pub const Z: u32 = 0x5A;
    pub const APPS: u32 = 0x5D;
    pub const F10: u32 = 0x79;
    pub const ADD: u32 = 0x6B;
    pub const SUBTRACT: u32 = 0x6D;
    pub const NUMPAD0: u32 = 0x60;
    pub const UP: u32 = 0x26;
    pub const DOWN: u32 = 0x28;
    pub const LEFT: u32 = 0x25;
    pub const RIGHT: u32 = 0x27;
    pub const RETURN: u32 = 0x0D;
    pub const ESCAPE: u32 = 0x1B;
    pub const HOME: u32 = 0x24;
    pub const END: u32 = 0x23;
    pub const PRIOR: u32 = 0x21; // Page Up
    pub const NEXT: u32 = 0x22; // Page Down
    pub const SPACE: u32 = 0x20;
    pub const TAB: u32 = 0x09;
}

/// Marks Shift+Tab in the key code posted to the hotkey thread.
pub(crate) const SHIFT_FLAG: u32 = 0x100;

/// Thread ID of the hook thread — used for messages (reinstall, shutdown).
#[cfg(target_os = "windows")]
static HOOK_THREAD_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// Thread ID of the hotkey thread — nav key events are posted here via WM_NAV_KEY.
/// Set by `set_hotkey_thread_id()` during startup.
#[cfg(target_os = "windows")]
static HOTKEY_THREAD_ID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// Custom message: reinstall hooks (sent on every no-focus show).
#[cfg(target_os = "windows")]
const WM_REINSTALL_HOOKS: u32 = 0x0400 + 42; // WM_USER + 42
#[cfg(target_os = "windows")]
const WM_CLEAR_KEYS: u32 = WM_REINSTALL_HOOKS + 1;
#[cfg(target_os = "windows")]
const WM_PASTE_SENT: u32 = WM_REINSTALL_HOOKS + 2;
#[cfg(target_os = "windows")]
const WM_CHECK_KEYS: u32 = WM_REINSTALL_HOOKS + 3;
#[cfg(target_os = "windows")]
const WM_CHECK_FOREGROUND: u32 = WM_REINSTALL_HOOKS + 4;

/// Tell the keyboard hook which thread to post WM_NAV_KEY to.
#[cfg(target_os = "windows")]
pub fn set_hotkey_thread_id(tid: u32) {
    HOTKEY_THREAD_ID.store(tid, std::sync::atomic::Ordering::SeqCst);
}

/// Install the keyboard + mouse hooks. Call once at startup.
#[cfg(target_os = "windows")]
pub fn install() {
    // No worker thread needed — nav events are posted to the hotkey thread
    // via PostThreadMessageW(WM_NAV_KEY), keeping the hook callback ultra-fast.

    std::thread::Builder::new()
        .name("keyboard-hook".into())
        .spawn(|| {
            use windows::Win32::System::Threading::GetCurrentThreadId;
            use windows::Win32::UI::WindowsAndMessaging::{
                GetMessageW, KillTimer, SetTimer, SetWindowsHookExW, UnhookWindowsHookEx, MSG,
                WH_KEYBOARD_LL, WH_MOUSE_LL, WM_TIMER,
            };

            // SAFETY: GetCurrentThreadId always succeeds and returns the caller's
            // thread ID; no pointers involved.
            let tid = unsafe { GetCurrentThreadId() };
            HOOK_THREAD_ID.store(tid, std::sync::atomic::Ordering::SeqCst);

            // SAFETY: SetWindowsHookExW with WH_KEYBOARD_LL and thread-id=0
            // installs a global low-level keyboard hook. `keyboard_hook_proc` is
            // a valid `unsafe extern "system"` fn with the required signature;
            // hmod=None is correct for LL hooks (OS-managed).
            let mut kb_hook =
                unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook_proc), None, 0) };
            // SAFETY: Same invariants as the keyboard hook above — WH_MOUSE_LL,
            // `mouse_hook_proc` is a valid `unsafe extern "system"` fn, hmod=None.
            let mut mouse_hook =
                unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), None, 0) };

            match (&kb_hook, &mouse_hook) {
                (Ok(_), Ok(_)) => debug!("keyboard + mouse hooks installed"),
                (Ok(_), Err(e)) => warn!("keyboard hook ok, mouse hook failed: {e}"),
                (Err(e), Ok(_)) => warn!("keyboard hook failed: {e}, mouse hook ok"),
                (Err(e1), Err(e2)) => warn!("both hooks failed: kb={e1}, mouse={e2}"),
            }

            use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent};
            use windows::Win32::UI::WindowsAndMessaging::{
                EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT,
            };
            // SAFETY: the static callback stays valid until this thread exits.
            let foreground_hook = unsafe {
                SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    None,
                    Some(foreground_changed),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                )
            };
            cache_foreground(crate::commands::current_foreground_hwnd());
            let mut rearm_when_idle = false;
            let mut timer = 0;
            let mut msg = MSG::default();
            loop {
                // SAFETY: GetMessageW writes into `msg` (stack-allocated MSG);
                // hwnd=None means retrieve messages for any window on this thread;
                // min=0/max=0 means no filtering — all messages are retrieved.
                let ret = unsafe { GetMessageW(&mut msg, None, 0, 0) };
                if !ret.as_bool() {
                    break; // WM_QUIT
                }

                if msg.message == WM_CHECK_FOREGROUND {
                    let hwnd = crate::commands::current_foreground_hwnd();
                    if FOREGROUND.get().0 != hwnd {
                        cache_foreground(hwnd);
                    }
                    continue;
                }
                let mut reinstall_keyboard = false;
                if matches!(
                    msg.message,
                    WM_PASTE_SENT | WM_CHECK_KEYS | WM_TIMER | WM_CLEAR_KEYS
                ) {
                    if msg.message == WM_CLEAR_KEYS {
                        finish_opening(msg.wParam.0 as u64);
                    }
                    // Watch only while buffering. An idle keyboard must flush too.
                    if msg.message == WM_CHECK_KEYS && timer == 0 {
                        // SAFETY: a thread-message timer with no callback or HWND.
                        timer = unsafe { SetTimer(None, 0, 50, None) };
                    }
                    let pasted = (msg.message == WM_PASTE_SENT).then_some(msg.wParam.0 as u64);
                    let foreground = crate::commands::current_foreground_hwnd();
                    let focus = crate::window::focused_control(foreground);
                    let popup = input_popup();
                    let (replay, pending) = NAVIGATION_KEYS.with(|keys| {
                        let mut keys = keys.borrow_mut();
                        let now = Instant::now();
                        let mut popup = popup;
                        if timer == 0 && msg.message == WM_CHECK_KEYS {
                            // Flush immediately if SetTimer failed.
                            if let Some(buffer) = &mut keys.enter {
                                buffer.deadline = now;
                            }
                            popup = popup.filter(|(_, _, confirmed)| *confirmed);
                        }
                        let replay = keys
                            .drain_startup(popup, foreground, focus, post_action)
                            .or_else(|| keys.take_replay(pasted, foreground, focus, now));
                        (replay, keys.buffering())
                    });
                    if !pending && timer != 0 {
                        // SAFETY: this thread owns the timer returned by SetTimer.
                        let _ = unsafe { KillTimer(None, timer) };
                        timer = 0;
                    }
                    // SendInput may reenter the hook. Release the RefCell borrow first.
                    if let Some(buffer) = replay {
                        replay_keys(&buffer);
                    }
                    if msg.message == WM_CLEAR_KEYS && popup.is_none() {
                        clear_keys();
                    }
                    if rearm_when_idle
                        && NAVIGATION_KEYS.with(|keys| {
                            keys.borrow()
                                .idle(crate::WINDOW_VISIBLE.load(Ordering::SeqCst))
                        })
                    {
                        reinstall_keyboard = true;
                        rearm_when_idle = false;
                    }
                }
                if msg.message == WM_REINSTALL_HOOKS {
                    let generation = msg.wParam.0 as u64;
                    if generation != crate::NOFOCUS_GENERATION.load(Ordering::SeqCst) {
                        // A fast hide can beat this message. Defer to its clear
                        // without resetting keys owned by a newer popup.
                        rearm_when_idle |= finish_opening(generation);
                        continue;
                    }
                    // Windows can already have routed the next keystroke to the old
                    // hook. Removing it loses that event even if a new hook is live.
                    rearm_when_idle =
                        NAVIGATION_KEYS.with(|keys| keys.borrow_mut().session_started(generation));
                    reinstall_keyboard = !rearm_when_idle;
                    if let Ok(ref h) = mouse_hook {
                        // SAFETY: same as kb_hook — live HHOOK being released.
                        unsafe {
                            let _ = UnhookWindowsHookEx(*h);
                        }
                    }
                    // SAFETY: same invariants as the initial WH_MOUSE_LL install above.
                    mouse_hook =
                        unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), None, 0) };
                }
                if reinstall_keyboard {
                    // Keep the old hook if replacement fails.
                    // SAFETY: same invariants as the initial WH_KEYBOARD_LL install above.
                    match unsafe {
                        SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook_proc), None, 0)
                    } {
                        Ok(replacement) => {
                            if let Ok(old) = std::mem::replace(&mut kb_hook, Ok(replacement)) {
                                // SAFETY: release the previous handle from SetWindowsHookExW.
                                unsafe {
                                    let _ = UnhookWindowsHookEx(old);
                                }
                            }
                        }
                        Err(e) => warn!("keyboard hook replacement failed: {e}"),
                    }
                }
                if reinstall_keyboard || msg.message == WM_REINSTALL_HOOKS {
                    info!(
                        "hooks ready: kb={}, mouse={}",
                        kb_hook.is_ok(),
                        mouse_hook.is_ok()
                    );
                }
            }

            if let Ok(ref h) = kb_hook {
                // SAFETY: `*h` is a live HHOOK — final cleanup on thread exit.
                unsafe {
                    let _ = UnhookWindowsHookEx(*h);
                }
            }
            if let Ok(ref h) = mouse_hook {
                // SAFETY: `*h` is a live HHOOK — final cleanup on thread exit.
                unsafe {
                    let _ = UnhookWindowsHookEx(*h);
                }
            }
            // SAFETY: release on the same thread that installed the hook.
            unsafe {
                let _ = UnhookWinEvent(foreground_hook);
            }
            debug!("hooks uninstalled");
        })
        .expect("failed to spawn keyboard hook thread");
}

// A transient window can close without a matching foreground event for
// the restored editor. Reconcile on the hook thread outside the callback.
#[cfg(target_os = "windows")]
pub(crate) fn check_foreground() {
    post_hook_message(WM_CHECK_FOREGROUND, 0);
}

/// Reinstall hooks — call on every no-focus show to recover from silent removal.
#[cfg(target_os = "windows")]
pub fn reinstall(generation: u64) {
    post_hook_message(WM_REINSTALL_HOOKS, generation);
}

#[cfg(target_os = "windows")]
fn post_hook_message(message: u32, generation: u64) {
    use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
    let tid = HOOK_THREAD_ID.load(std::sync::atomic::Ordering::SeqCst);
    if tid != 0 {
        // SAFETY: `tid` is the hook thread's ID (stored at thread start);
        // PostThreadMessageW with integer wParam/lParam is always safe to call
        // from any thread for any valid thread ID.
        unsafe {
            use windows::Win32::Foundation::{LPARAM, WPARAM};
            let _ = PostThreadMessageW(tid, message, WPARAM(generation as usize), LPARAM(0));
        }
    }
}

/// Gracefully stop the hook thread (call on app exit).
#[cfg(target_os = "windows")]
pub fn shutdown() {
    post_hook_message(windows::Win32::UI::WindowsAndMessaging::WM_QUIT, 0);
}

#[cfg(not(target_os = "windows"))]
pub fn install() {}

#[cfg(not(target_os = "windows"))]
pub fn reinstall(_generation: u64) {}

#[cfg(not(target_os = "windows"))]
pub fn shutdown() {}

#[cfg(not(target_os = "windows"))]
pub fn set_hotkey_thread_id(_tid: u32) {}

#[cfg(target_os = "windows")]
fn post_nav(posted_vk: u32, generation: u64) -> bool {
    let hotkey_tid = HOTKEY_THREAD_ID.load(std::sync::atomic::Ordering::SeqCst);
    if hotkey_tid == 0 {
        return false;
    }
    // SAFETY: the hook posts only integer values to the registered hotkey thread.
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
        PostThreadMessageW(
            hotkey_tid,
            crate::hotkey::WM_NAV_KEY,
            windows::Win32::Foundation::WPARAM(posted_vk as usize),
            windows::Win32::Foundation::LPARAM(generation as isize),
        )
        .is_ok()
    }
}

#[cfg(target_os = "windows")]
fn post_action(action: u32, generation: u64) -> bool {
    let post = || post_nav(action, generation);
    if shortcut_action(action) == Some("delete") {
        return post_delete(generation, post);
    }
    let posted = post();
    if action == vk::RETURN {
        if posted {
            post_hook_message(WM_CHECK_KEYS, generation);
        } else {
            finish_enter(generation);
        }
    }
    posted
}

#[cfg(target_os = "windows")]
const MENU_MASK_TAG: usize = 0x4252_4D4B;
#[cfg(target_os = "windows")]
pub(crate) const PASTE_TAG: usize = 0x4252_5054;

#[cfg(target_os = "windows")]
pub(crate) fn paste_with_replay(
    generation: Option<u64>,
    paste: impl FnOnce() -> Result<bool, String>,
) -> Result<bool, String> {
    paste_then_notify(generation, paste, |id| post_hook_message(WM_PASTE_SENT, id))
}

#[cfg(any(test, target_os = "windows"))]
fn paste_then_notify(
    generation: Option<u64>,
    paste: impl FnOnce() -> Result<bool, String>,
    notify: impl FnOnce(u64),
) -> Result<bool, String> {
    let result = paste();
    if let Some(id) = generation {
        if matches!(result, Ok(true)) {
            if PENDING_ENTER
                .compare_exchange(
                    id | INJECTING,
                    id | SENT,
                    Ordering::SeqCst,
                    Ordering::SeqCst,
                )
                .is_ok()
            {
                notify(id);
            }
        } else {
            finish_enter(id);
        }
    }
    result
}

#[cfg(target_os = "windows")]
fn replay_keys(buffer: &KeyBuffer) {
    let events = buffer.replay_events(modifiers());
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
        KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY,
    };
    let mut inputs = vec![INPUT::default(); events.len()];
    for (input, event) in inputs.iter_mut().zip(events.iter()) {
        let mut key = KEYBDINPUT {
            wVk: VIRTUAL_KEY(event.vk as u16),
            wScan: event.scan,
            dwExtraInfo: PASTE_TAG,
            ..Default::default()
        };
        if event.vk == vk::PACKET {
            key.wVk = VIRTUAL_KEY(0);
            key.dwFlags = KEYEVENTF_UNICODE;
        } else if event.extended {
            key.dwFlags = KEYEVENTF_EXTENDEDKEY;
        }
        if !event.down {
            key.dwFlags |= KEYEVENTF_KEYUP;
        }
        *input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: key },
        };
    }
    let mut sent = 0;
    while sent < events.len() {
        let focus = crate::window::focused_control(buffer.target);
        if !buffer.matches_target(crate::commands::current_foreground_hwnd(), focus) {
            NAVIGATION_KEYS.with(|keys| keys.borrow_mut().discard_events(&events[sent..]));
            break;
        }
        // SAFETY: only the initialized, unsent suffix is passed to SendInput.
        let count = unsafe {
            SendInput(
                &inputs[sent..events.len()],
                std::mem::size_of::<INPUT>() as i32,
            )
        } as usize;
        if count == 0 {
            NAVIGATION_KEYS.with(|keys| keys.borrow_mut().discard_events(&events[sent..]));
            warn!("replayed {sent}/{} buffered events", events.len());
            break;
        }
        sent += count;
    }
}

// Windows sees the modifier but not the suppressed action key. Send a neutral
// key before release so Alt and Win don't activate the menu bar or Start.
#[cfg(target_os = "windows")]
fn mask_menu() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_NONAME,
    };
    let inputs = [Default::default(), KEYEVENTF_KEYUP].map(|flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VK_NONAME,
                dwFlags: flags,
                dwExtraInfo: MENU_MASK_TAG,
                ..Default::default()
            },
        },
    });
    // SAFETY: both INPUTs are initialized and live for the synchronous call.
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

/// Keyboard hook callback — intercepts navigation keys and posts WM_NAV_KEY.
/// The hotkey thread has a proven message loop and calls app.emit() reliably.
#[cfg(target_os = "windows")]
unsafe extern "system" fn keyboard_hook_proc(
    code: i32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN,
        WM_SYSKEYUP,
    };

    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }

    let msg = wparam.0 as u32;
    let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
    let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;

    if !is_down && !is_up {
        return CallNextHookEx(None, code, wparam, lparam);
    }

    // SAFETY: lparam points to a KBDLLHOOKSTRUCT for the lifetime of this
    // WH_KEYBOARD_LL callback (contract of the low-level keyboard hook API);
    // we only read from it and the struct is valid for the duration of the call.
    let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
    if matches!(kb.dwExtraInfo, MENU_MASK_TAG | PASTE_TAG) {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let vk_code = kb.vkCode;
    let ime_was_down = ime_key_was_down(vk_code, is_down);
    let was_down = || ime_was_down.unwrap_or_else(|| GetAsyncKeyState(vk_code as i32) < 0);
    let extended = kb.flags.contains(LLKHF_EXTENDED);
    let event = KeyEvent {
        vk: vk_code,
        scan: kb.scanCode as u16,
        extended,
        down: is_down,
        mods: 0,
    };
    let buffered = NAVIGATION_KEYS.with(|keys| {
        let mut keys = keys.borrow_mut();
        if keys.enter.is_none() {
            return false;
        }
        keys.check_foreground(crate::commands::current_foreground_hwnd());
        let buffered = keys.buffer_key(event);
        if keys
            .enter
            .as_ref()
            .is_some_and(|b| b.expired(Instant::now()))
        {
            post_hook_message(WM_CHECK_KEYS, 0);
        }
        buffered
    });
    if buffered {
        return windows::Win32::Foundation::LRESULT(1);
    }
    let slot = key_slot(vk_code, extended);
    if is_down
        && !crate::WINDOW_VISIBLE.load(Ordering::SeqCst)
        && MAIN_KEYS.iter().any(|key| {
            let chord = key.load(Ordering::Relaxed);
            chord != 0 && chord & 0xff == vk_code && chord >> 8 == modifiers()
        })
    {
        PINNED_KEY_DOWN.store(false, Ordering::Relaxed);
        let target = crate::commands::current_foreground_hwnd();
        if !was_down() {
            let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst) + 1;
            let (cached, non_terminal) = FOREGROUND.get();
            let opening = Opening::new(
                generation,
                target,
                if non_terminal { cached } else { 0 },
                crate::WINDOW_PINNED.load(Ordering::SeqCst),
                Instant::now(),
            )
            // IME mode can change on the same HWND. Only query for a fresh
            // hotkey that would otherwise start provisional capture.
            .filter(|_| crate::window::foreground::can_capture_at_hotkey(generation, target));
            arm_opening(opening);
        }
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if is_down && crate::WINDOW_PINNED.load(Ordering::Relaxed) {
        PINNED_KEY_DOWN.store(true, Ordering::Relaxed);
    }
    let Some((generation, foreground, confirmed)) = input_popup() else {
        let suppress = NAVIGATION_KEYS.with(|keys| {
            let mut keys = keys.borrow_mut();
            if keys.startup.is_some() {
                keys.check_foreground(crate::commands::current_foreground_hwnd());
                if keys.queue_after_timeout(event) {
                    post_hook_message(WM_CHECK_KEYS, 0);
                    return true;
                }
            }
            keys.sync(None);
            keys.press(slot, is_down, None).0
        });
        if suppress {
            return windows::Win32::Foundation::LRESULT(1);
        }
        return CallNextHookEx(None, code, wparam, lparam);
    };

    let modified = is_down
        && matches!(vk_code, positions::LCONTROL | positions::RCONTROL)
        && crate::commands::physical_modifiers_down();
    let mods = if is_down { modifiers() } else { 0 };
    let posted = if is_down {
        let view = VIEW.load(Ordering::Relaxed);
        popup_code(mods, kb.scanCode, vk_code, extended, view).or_else(|| {
            if extended || view & IMAGE != 0 || mods & !SHIFT != CTRL | ALT {
                return None;
            }
            use windows::Win32::UI::Input::KeyboardAndMouse::VK_RMENU;
            let printable = ALTGR_KEYS.get(vk_code as usize)?.load(Ordering::Relaxed);
            altgr_search(
                mods,
                kb.scanCode,
                vk_code,
                printable,
                GetAsyncKeyState(VK_RMENU.0 as i32) < 0,
            )
        })
    } else {
        None
    };
    // Windows updates the current key's asynchronous state after this hook.
    // A repeat already in progress before confirmation belongs to the target.
    let already_down = posted.is_some() && was_down();
    let (change, (suppress, dispatch), queued) = NAVIGATION_KEYS.with(|keys| {
        let mut keys = keys.borrow_mut();
        keys.sync(Some((generation, foreground)));
        // Unicode packets have no paired release. Capture only after Enter.
        if vk_code == vk::PACKET {
            return (
                None,
                (keys.queue_startup(event, None, confirmed), false),
                false,
            );
        }
        let change = keys
            .positions
            .event(generation, vk_code, is_down, modified)
            .filter(|_| confirmed);
        let action = posted.filter(|_| {
            !already_down
                || keys.down.get(slot as usize).is_some_and(Option::is_some)
                || keys.startup.as_ref().is_some_and(|q| q.held[slot as usize])
        });
        if keys.queue_startup(KeyEvent { mods, ..event }, action, confirmed) {
            let len = keys.startup.as_ref().unwrap().buffer.len;
            if len == 1 || len >= FLUSH_AT {
                post_hook_message(WM_CHECK_KEYS, generation);
            }
            return (change, (true, false), true);
        }
        let live = action.filter(|_| confirmed && keys.startup.is_none());
        (change, keys.press(slot, is_down, live), false)
    });
    if let Some(change) = change {
        post_nav(change, generation);
    }
    if confirmed && !queued && !dispatch && cancels_accent(event) {
        post_nav(CLEAR_ACCENT, generation);
    }
    if !suppress {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if let Some(action) = posted.filter(|_| dispatch) {
        if !post_action(action, generation) {
            clear_keys();
            // Never submit, undo or delete in the target on dispatch failure.
            if shortcut_action(action) != Some("delete") && !matches!(action, vk::RETURN | vk::Z) {
                // This down is being forwarded, so its release must pass too.
                NAVIGATION_KEYS.with(|keys| keys.borrow_mut().press(slot, false, None));
                return CallNextHookEx(None, code, wparam, lparam);
            }
        }
    }
    if needs_menu_mask(mods, dispatch || queued) {
        mask_menu();
    }

    // Suppress key from reaching the foreground app
    windows::Win32::Foundation::LRESULT(1)
}

#[cfg(target_os = "windows")]
fn modifiers() -> u32 {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
    };
    // SAFETY: read-only key state queries. Generic modifier VKs cover both sides.
    unsafe {
        let down = |vk: u16| GetAsyncKeyState(vk as i32) < 0;
        let mut mods = 0;
        if down(VK_MENU.0) {
            mods |= ALT;
        }
        if down(VK_CONTROL.0) {
            mods |= CTRL;
        }
        if down(VK_SHIFT.0) {
            mods |= SHIFT;
        }
        if down(VK_LWIN.0) || down(VK_RWIN.0) {
            mods |= WIN;
        }
        mods
    }
}

/// Mouse hook callback — posts WM_CLICK_OUTSIDE to the hotkey thread on every
/// L/R/NC button-down while no-focus mode is active; the inside/outside rect
/// test runs on the main thread.
/// Window work is done off the hook callback to keep it fast and avoid silent
/// removal by Windows (LowLevelHooksTimeout).
#[cfg(target_os = "windows")]
unsafe extern "system" fn mouse_hook_proc(
    code: i32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_NCLBUTTONDOWN, WM_RBUTTONDOWN,
    };

    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    if code >= 0
        && matches!(
            wparam.0 as u32,
            WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_NCLBUTTONDOWN
        )
        && crate::NO_FOCUS_ACTIVE.load(Ordering::SeqCst)
        && crate::WINDOW_VISIBLE.load(Ordering::SeqCst)
    {
        if let Some(change) = NAVIGATION_KEYS.with(|keys| keys.borrow_mut().positions.cancel()) {
            post_nav(change, generation);
        }
        // SAFETY: lparam points to an MSLLHOOKSTRUCT for the lifetime of this
        // WH_MOUSE_LL callback (contract of the low-level mouse hook API);
        // we only read ms.pt.x/y and the struct is valid for the duration of
        // the call.  PostThreadMessageW passes the coordinates as plain integers.
        let ms = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        let tid = HOTKEY_THREAD_ID.load(std::sync::atomic::Ordering::SeqCst);
        if tid != 0 {
            use windows::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
            let _ = PostThreadMessageW(
                tid,
                if wparam.0 as u32 == WM_RBUTTONDOWN {
                    crate::hotkey::WM_RIGHT_CLICK_OUTSIDE
                } else {
                    crate::hotkey::WM_CLICK_OUTSIDE
                },
                windows::Win32::Foundation::WPARAM(
                    ((ms.pt.x as u32 as u64) | ((ms.pt.y as u64) << 32)) as usize,
                ),
                windows::Win32::Foundation::LPARAM(generation as isize),
            );
        }
    }

    CallNextHookEx(None, code, wparam, lparam)
}
