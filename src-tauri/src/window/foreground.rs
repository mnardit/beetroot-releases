use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Mutex;

// The main hotkey captures the paste target again on hide. Keep the window to
// return focus to separately so that a second press cannot overwrite it.
static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

fn ime_window(window: isize, focused_control: impl FnOnce(isize) -> isize) -> isize {
    match focused_control(window) {
        0 => window,
        control => control,
    }
}

const KOREAN: u16 = 0x0412;
const JAPANESE: u16 = 0x0411;
const PINYIN: u16 = 0x0804;

// Keep the focus decision and WebView command from the same control and gesture.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct ImeMode {
    language: u16,
    pub(crate) composing: bool,
    popup: Option<(usize, isize)>,
}

struct ImeVerdict {
    generation: u64,
    target: isize,
    mode: ImeMode,
}

#[derive(Default)]
struct ImeState {
    pending: Mutex<Option<ImeVerdict>>,
    // Most recent first. Keep the hook allocation-free.
    recent: Mutex<[(u32, ImeMode); 16]>,
}

impl ImeState {
    fn resolve(&self, thread: u32, language: u16, status: Option<ImeMode>) -> Option<ImeMode> {
        // The cross-thread query has finished before we take the lock.
        let mut recent = self.recent.lock().unwrap();
        let index = recent.iter().position(|&(id, _)| id == thread);
        let Some(mode) = status else {
            return index
                .map(|i| recent[i].1)
                .filter(|mode| mode.language == language);
        };
        let end = index.unwrap_or(recent.len() - 1);
        recent[..=end].rotate_right(1);
        recent[0] = (thread, mode);
        Some(mode)
    }

    fn can_capture(
        &self,
        generation: u64,
        target: isize,
        query: impl FnOnce(u32) -> Option<ImeMode>,
    ) -> bool {
        let mode = query(10);
        *self.pending.lock().unwrap() = mode.map(|mode| ImeVerdict {
            generation,
            target,
            mode,
        });
        // Only a known Latin result may arm the hook's provisional input queue.
        mode.is_some_and(|mode| !mode.composing)
    }

    fn take_through(&self, generation: u64) -> Option<ImeVerdict> {
        self.pending
            .lock()
            .unwrap()
            .take_if(|v| v.generation <= generation)
    }

    fn for_show(
        &self,
        generation: u64,
        target: isize,
        query: impl FnOnce(u32) -> Option<ImeMode>,
    ) -> ImeMode {
        // An uncached timeout leaves no hook verdict. Retry on the main thread
        // with a longer budget, without caching a second failure as Latin.
        self.take_through(generation)
            .filter(|v| v.generation == generation && v.target == target)
            .map_or_else(|| query(50).unwrap_or_default(), |v| v.mode)
    }
}

#[cfg(target_os = "windows")]
static IME: std::sync::LazyLock<ImeState> = std::sync::LazyLock::new(ImeState::default);

#[cfg(target_os = "windows")]
pub(crate) fn can_capture_at_hotkey(generation: u64, target: isize) -> bool {
    IME.can_capture(generation, target, |timeout| query_ime(target, timeout))
}

#[cfg(target_os = "windows")]
pub(crate) fn cancel_ime(generation: u64) {
    IME.take_through(generation);
}

#[cfg(target_os = "windows")]
pub(super) fn ime_at_show(generation: u64, target: isize) -> ImeMode {
    IME.for_show(generation, target, |timeout| query_ime(target, timeout))
}

// The IMC getters are missing from the windows 0.58 bindings.
const IMC_GETCONVERSIONMODE: usize = 1;
const IMC_SETCONVERSIONMODE: usize = 2;
const IMC_GETOPENSTATUS: usize = 5;
const IMC_SETOPENSTATUS: usize = 6;
const IME_CMODE_NATIVE: usize = 1;
const IME_CMODE_NOCONVERSION: usize = 0x100;

fn ime_mode(
    language: u16,
    is_ime: bool,
    query: impl Fn(usize) -> Option<usize>,
) -> Option<ImeMode> {
    // Korean Hangul is the native bit, independent of open status. Probe
    // the focused control even when ImmIsIME doesn't identify the layout.
    let (composing, popup) = if language == KOREAN {
        let conversion = query(IMC_GETCONVERSIONMODE)?;
        // Edge and Terminal can report Hangul together with NOCONVERSION
        // (0xfbb or 0xffff). WebView2 accepts that mask, then closes the IME.
        let conversion = if conversion & IME_CMODE_NOCONVERSION != 0 {
            conversion & IME_CMODE_NATIVE
        } else {
            conversion
        };
        (
            conversion & IME_CMODE_NATIVE != 0,
            Some((IMC_SETCONVERSIONMODE, conversion as isize)),
        )
    } else if is_ime {
        let open = query(IMC_GETOPENSTATUS)? != 0;
        match language {
            JAPANESE => (open, Some((IMC_SETOPENSTATUS, open as isize))),
            PINYIN => {
                // Pinyin stays open in English mode.
                let native = open && query(IMC_GETCONVERSIONMODE)? & IME_CMODE_NATIVE != 0;
                (
                    native,
                    Some((IMC_SETCONVERSIONMODE, if native { 0x401 } else { 0 })),
                )
            }
            _ => (open, None),
        }
    } else {
        (false, None)
    };
    Some(ImeMode {
        language,
        composing,
        popup,
    })
}

#[cfg(target_os = "windows")]
fn ime_control(
    ime: windows::Win32::Foundation::HWND,
    command: usize,
    value: isize,
    timeout_ms: u32,
) -> Option<usize> {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SMTO_ABORTIFHUNG, SMTO_BLOCK, SMTO_ERRORONEXIT, WM_IME_CONTROL,
    };
    if ime.is_invalid() || timeout_ms == 0 {
        return None;
    }
    let mut result = 0;
    // SAFETY: the open and conversion commands take only integers. The result
    // is a local buffer and the bounded wait blocks reentrant callbacks.
    let sent = unsafe {
        SendMessageTimeoutW(
            ime,
            WM_IME_CONTROL,
            WPARAM(command),
            LPARAM(value),
            SMTO_ABORTIFHUNG | SMTO_BLOCK | SMTO_ERRORONEXIT,
            timeout_ms,
            Some(&mut result),
        )
    };
    (sent.0 != 0).then_some(result)
}

/// Forwarded keystrokes bypass IME composition. Check at each show gesture
/// because both the layout and IME mode can change without a foreground event.
#[cfg(target_os = "windows")]
fn query_ime(window: isize, timeout_ms: u32) -> Option<ImeMode> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Input::Ime::{ImmGetDefaultIMEWnd, ImmIsIME};
    use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

    let control = ime_window(window, super::focused_control);

    // SAFETY: These are read-only handle queries. Never pass thread zero
    // (the caller) to GetKeyboardLayout.
    unsafe {
        let hwnd = HWND(control as *mut _);
        let thread = GetWindowThreadProcessId(hwnd, None);
        if thread == 0 {
            return None;
        }
        let layout = GetKeyboardLayout(thread);
        if layout.is_invalid() {
            return None;
        }
        let language = layout.0 as usize as u16;
        // Share a single budget across all queries in the low-level hook.
        let start = std::time::Instant::now();
        let mode = ime_mode(language, ImmIsIME(layout).as_bool(), |command| {
            let remaining = timeout_ms.checked_sub(start.elapsed().as_millis() as u32)?;
            ime_control(ImmGetDefaultIMEWnd(hwnd), command, 0, remaining)
        });
        IME.resolve(thread, language, mode)
    }
}

#[cfg(target_os = "windows")]
fn control_language(control: isize) -> u16 {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    // SAFETY: read-only handle queries. A vanished target has no input language.
    unsafe {
        let thread = GetWindowThreadProcessId(HWND(control as *mut _), None);
        if thread == 0 {
            return 0;
        }
        GetKeyboardLayout(thread).0 as usize as u16
    }
}

#[cfg(any(target_os = "windows", test))]
fn ready_ime(generation: u64, current: u64, language: u16, active: u16) -> bool {
    generation == current && language == active
}

fn apply_popup_mode(target: ImeMode, mut send: impl FnMut(usize, isize) -> Option<usize>) -> bool {
    let Some((command, value)) = target.popup else {
        return true;
    };
    // Do not reset an already active Japanese IME while it is processing
    // the first burst of keys after a layout switch.
    if target.language == JAPANESE {
        // A timeout during layout activation is not evidence that the IME
        // is closed. Retry the query instead of restarting composition.
        let Some(open) = send(IMC_GETOPENSTATUS, 0) else {
            return false;
        };
        if open != value as usize
            && (send(command, value).is_none()
                || send(IMC_GETOPENSTATUS, 0) != Some(value as usize))
        {
            return false;
        }
        return !target.composing || send(IMC_GETCONVERSIONMODE, 0).is_some();
    }
    // A closed WebView can report the Hangul bit but still type Latin.
    // Open its context before copying the target's conversion mode.
    if target.language == KOREAN
        && target.composing
        && (send(IMC_SETOPENSTATUS, 1).is_none() || send(IMC_GETOPENSTATUS, 0) != Some(1))
    {
        return false;
    }
    if send(command, value).is_none() {
        return false;
    }
    // A delivered message can race WebView2 activation. Confirm that the
    // focused Korean context actually adopted the requested conversion mode.
    target.language != KOREAN || send(IMC_GETCONVERSIONMODE, 0) == Some(value as usize)
}

#[cfg(target_os = "windows")]
pub(super) fn set_popup_ime(window: windows::Win32::Foundation::HWND, target: ImeMode) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Input::Ime::ImmGetDefaultIMEWnd;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, IsChild};
    if target.popup.is_none() {
        return;
    }
    let generation = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
    let own = window.0 as isize;
    // The WebView receives focus before its input thread switches layouts.
    // Let activation finish without blocking the UI thread or querying the target again.
    std::thread::spawn(move || {
        use std::time::{Duration, Instant};
        let window = HWND(own as *mut _);
        let hangul = target.language == KOREAN && target.composing;
        let deadline = Instant::now() + Duration::from_millis(if hangul { 85 } else { 50 });
        let mut applied = false;
        while Instant::now() < deadline {
            let control = super::focused_control(own);
            let active = control_language(control);
            let current = crate::NOFOCUS_GENERATION.load(Ordering::SeqCst);
            // SAFETY: only address our focused WebView child, never the paste target.
            unsafe {
                let child = HWND(control as *mut _);
                if ready_ime(generation, current, target.language, active)
                    && GetForegroundWindow() == window
                    && IsChild(window, child).as_bool()
                {
                    let ime = ImmGetDefaultIMEWnd(child);
                    let send = |command, value| {
                        let remaining = deadline.saturating_duration_since(Instant::now());
                        ime_control(ime, command, value, remaining.as_millis().min(10) as u32)
                    };
                    // On first activation the input context can reset after a
                    // successful immediate readback. Check again on the next tick.
                    if applied
                        && send(IMC_GETOPENSTATUS, 0) == Some(1)
                        && send(IMC_GETCONVERSIONMODE, 0) == target.popup.map(|(_, v)| v as usize)
                    {
                        return;
                    }
                    applied = apply_popup_mode(target, send);
                    if applied && !hangul {
                        return;
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    });
}

fn external_window(own: isize, foreground: isize) -> bool {
    foreground != 0 && foreground != own
}

pub(crate) fn remember(own: isize, foreground: isize) {
    if external_window(own, foreground) {
        PREVIOUS.store(foreground, Ordering::SeqCst);
    }
}

pub(crate) fn take(paste_target: Option<isize>) -> isize {
    // A paste has its own target, but every hide ends the current session.
    let previous = PREVIOUS.swap(0, Ordering::SeqCst);
    paste_target.unwrap_or(previous)
}

pub(crate) fn should_restore(own: isize, target: isize, alive: bool, foreground: isize) -> bool {
    own != 0 && external_window(own, target) && alive && foreground == own
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ime_uses_the_focused_editor_or_falls_back_to_the_frame() {
        assert_eq!(
            ime_window(11, |frame| {
                assert_eq!(frame, 11);
                22
            }),
            22
        );
        assert_eq!(ime_window(11, |_| 0), 11);
    }

    fn injected(language: u16, open: bool, conversion: usize) -> ImeMode {
        ime_mode(language, true, |command| match command {
            5 => Some(open as usize),
            1 => Some(conversion),
            _ => panic!("unexpected IME query"),
        })
        .unwrap()
    }

    #[test]
    fn korean_uses_only_the_hangul_bit_and_copies_the_full_mode() {
        for (conversion, composing) in [(1, true), (9, true), (0, false), (8, false)] {
            for is_ime in [true, false] {
                let mode = ime_mode(KOREAN, is_ime, |cmd| {
                    assert_eq!(cmd, 1, "open status cannot distinguish Hangul from English");
                    Some(conversion)
                })
                .unwrap();
                assert_eq!(mode.composing, composing);
                assert_eq!(mode.popup, Some((2, conversion as isize)));
            }
        }
        assert_eq!(ime_mode(KOREAN, true, |_| None), None);
    }

    #[test]
    fn korean_native_with_no_conversion_needs_a_usable_hangul_mode() {
        for reported in [4027, 65535] {
            let mode = injected(KOREAN, true, reported);
            assert!(mode.composing);
            assert_eq!(mode.popup, Some((IMC_SETCONVERSIONMODE, 1)));
        }
    }

    #[test]
    fn korean_popup_retries_until_the_webview_confirms_the_requested_mode() {
        let target = injected(KOREAN, false, 9);
        assert!(!apply_popup_mode(target, |_, _| None));
        for actual in [None, Some(0), Some(1), Some(9)] {
            let mut commands = Vec::new();
            let applied = apply_popup_mode(target, |command, value| {
                commands.push((command, value));
                match command {
                    IMC_SETOPENSTATUS | IMC_SETCONVERSIONMODE => Some(0),
                    IMC_GETOPENSTATUS => Some(1),
                    _ => actual,
                }
            });
            assert_eq!(commands, [(6, 1), (5, 0), (2, 9), (1, 0)]);
            assert_eq!(applied, actual == Some(9));
        }
    }

    #[test]
    fn hangul_needs_an_open_webview_even_when_conversion_already_matches() {
        let hangul = injected(KOREAN, false, 1);
        assert!(!apply_popup_mode(hangul, |cmd, _| Some(usize::from(
            cmd == IMC_GETCONVERSIONMODE
        ))));
        let english = injected(KOREAN, true, 0);
        assert!(apply_popup_mode(english, |cmd, _| {
            assert_ne!(cmd, IMC_SETOPENSTATUS);
            Some(0)
        }));
    }

    #[test]
    fn japanese_does_not_reopen_an_active_input_context() {
        let mut commands = Vec::new();
        assert!(apply_popup_mode(injected(JAPANESE, true, 9), |cmd, _| {
            commands.push(cmd);
            Some(1)
        }));
        assert_eq!(commands, [IMC_GETOPENSTATUS, IMC_GETCONVERSIONMODE]);
    }

    #[test]
    fn japanese_waits_for_a_responsive_context_before_setting_open_status() {
        let kana = injected(JAPANESE, true, 9);
        assert!(!apply_popup_mode(kana, |cmd, _| {
            assert_eq!(cmd, IMC_GETOPENSTATUS);
            None
        }));
        assert!(!apply_popup_mode(kana, |cmd, _| match cmd {
            IMC_GETOPENSTATUS => Some(1),
            IMC_GETCONVERSIONMODE => None,
            _ => panic!("already open"),
        }));
        for confirmed in [false, true] {
            let mut opened = false;
            let ready = apply_popup_mode(kana, |cmd, value| match cmd {
                IMC_GETOPENSTATUS => Some(usize::from(opened && confirmed)),
                IMC_SETOPENSTATUS => {
                    assert_eq!(value, 1);
                    opened = true;
                    Some(0)
                }
                IMC_GETCONVERSIONMODE => Some(9),
                _ => panic!("unexpected IME command"),
            });
            assert!(opened);
            assert_eq!(ready, confirmed);
        }
    }

    #[test]
    fn japanese_kana_and_alphanumeric_follow_open_status() {
        for (open, conversion) in [(true, 0x19), (false, 0x10), (false, 0x19)] {
            let mode = injected(JAPANESE, open, conversion);
            assert_eq!(mode.composing, open);
            assert_eq!(mode.popup, Some((6, open as isize)));
        }
        assert!(
            ime_mode(JAPANESE, true, |cmd| (cmd == 5).then_some(1))
                .unwrap()
                .composing
        );
    }

    #[test]
    fn pinyin_requires_both_open_status_and_native_conversion() {
        for (open, conversion, composing) in [
            (true, 0x401, true),
            (true, 0, false),
            (true, 0x400, false),
            (false, 0x401, false),
        ] {
            let mode = injected(PINYIN, open, conversion);
            assert_eq!(mode.composing, composing);
            assert_eq!(mode.popup, Some((2, if composing { 0x401 } else { 0 })));
        }
        assert_eq!(ime_mode(PINYIN, true, |cmd| (cmd == 5).then_some(1)), None);
    }

    #[test]
    fn ime_waits_for_the_webview_layout_and_never_follows_a_new_show() {
        assert!(!ready_ime(7, 7, 0x0411, 0x0804));
        assert!(!ready_ime(7, 7, 0x0411, 0));
        assert!(ready_ime(7, 7, 0x0411, 0x0411));
        assert!(!ready_ime(7, 8, 0x0411, 0x0411));
    }

    #[test]
    fn first_timeout_defers_capture_and_retries_on_show_with_a_longer_budget() {
        let ime = ImeState::default();
        let kana = injected(JAPANESE, true, 0x19);
        assert!(!ime.can_capture(7, 22, |timeout| {
            assert_eq!(timeout, 10);
            ime.resolve(1, JAPANESE, None)
        }));
        let shown = ime.for_show(7, 22, |timeout| {
            assert_eq!(timeout, 50);
            ime.resolve(1, JAPANESE, Some(kana))
        });
        assert_eq!(shown, kana);
        assert_eq!(ime.resolve(1, JAPANESE, None), Some(kana));
    }

    #[test]
    fn timeouts_use_only_the_last_mode_of_the_same_thread_and_language() {
        let ime = ImeState::default();
        let hangul = Some(injected(KOREAN, false, 9));
        let english = Some(injected(KOREAN, true, 0));
        assert_eq!(ime.resolve(1, KOREAN, hangul), hangul);
        assert_eq!(ime.resolve(2, KOREAN, None), None);
        assert_eq!(ime.resolve(2, KOREAN, english), english);
        assert_eq!(ime.resolve(1, KOREAN, None), hangul);
        assert_eq!(ime.resolve(1, JAPANESE, None), None);
        assert_eq!(ime.resolve(1, KOREAN, english), english);
        assert_eq!(ime.resolve(1, KOREAN, None), english);
        let latin = ime_mode(0x0409, false, |_| panic!("non-IME layout queried"));
        assert!(!latin.unwrap().composing);
        assert_eq!(latin.unwrap().popup, None);
        ime.resolve(1, 0x0409, latin);
        assert_eq!(ime.resolve(1, KOREAN, None), None);
    }

    #[test]
    fn only_english_arms_capture_and_each_mode_is_consumed_once() {
        let ime = ImeState::default();
        for (conversion, capture) in [(9, false), (0, true)] {
            let mode = injected(KOREAN, true, conversion);
            assert_eq!(ime.can_capture(7, 22, |_| Some(mode)), capture);
            assert_eq!(ime.for_show(7, 22, |_| panic!("second query")), mode);
            assert_eq!(ime.for_show(7, 22, |_| None), ImeMode::default());
        }
    }

    #[test]
    fn show_requeries_after_target_change_generation_change_or_cancellation() {
        let ime = ImeState::default();
        let kana = injected(JAPANESE, true, 0x19);
        let latin = injected(JAPANESE, false, 0x10);
        ime.can_capture(7, 22, |_| Some(kana));
        assert_eq!(ime.for_show(7, 33, |_| Some(latin)), latin);
        ime.can_capture(7, 22, |_| Some(kana));
        assert_eq!(ime.for_show(8, 22, |_| Some(latin)), latin);
        ime.can_capture(9, 22, |_| Some(latin));
        ime.take_through(9);
        assert_eq!(ime.for_show(9, 22, |_| Some(kana)), kana);

        // An older show must not consume the next hotkey.
        ime.can_capture(10, 22, |_| Some(kana));
        assert_eq!(ime.for_show(9, 22, |_| Some(latin)), latin);
        assert_eq!(ime.for_show(10, 22, |_| panic!("lost newer verdict")), kana);
    }

    #[test]
    fn activation_remembers_the_last_other_window_for_one_hide() {
        remember(1, 2); // Show over Explorer.
        remember(1, 1); // A native resize already activated Beetroot.
        assert_eq!(take(None), 2);

        remember(1, 2);
        remember(1, 3); // Another app was in front when Beetroot took focus.
        remember(1, 1); // A second activation must not save Beetroot.
        remember(1, 0);
        assert_eq!(take(None), 3);
        assert_eq!(take(None), 0);

        remember(1, 2);
        assert_eq!(take(Some(3)), 3);
        assert_eq!(take(None), 0);
    }

    #[test]
    fn hide_hands_focus_back_only_from_our_own_window() {
        for (own, target, foreground, alive, expected) in [
            (1, 2, 1, true, true),
            (1, 2, 2, true, false),
            (1, 2, 3, true, false),
            (1, 2, 0, true, false),
            (1, 2, 1, false, false),
            (1, 0, 1, true, false),
            (1, 1, 1, true, false),
            (0, 2, 0, true, false),
        ] {
            assert_eq!(should_restore(own, target, alive, foreground), expected);
        }
    }
}
