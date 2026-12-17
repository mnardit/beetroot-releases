//! Probe each installed HKL once. Only the probe thread uses stateful
//! ToUnicodeEx calls. It never shares an input queue with the foreground app.
#[cfg(target_os = "windows")]
use super::{code_to_scancode, layout_vk, DISPLAY_CODES};
use crate::keyboard_hook::{vk, ALTGR_FLAG, SHIFT_FLAG};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

#[derive(Clone, Default, serde::Serialize)]
pub(crate) struct SearchKeys {
    // KeyboardEvent.code with the exact modifier prefix, e.g. Shift+Equal.
    pub dead: HashMap<String, String>,
    pub pairs: HashMap<String, HashMap<String, String>>,
}

#[derive(Default)]
pub(super) struct Layout {
    pub labels: HashMap<String, String>,
    pub search: SearchKeys,
}

static CACHE: LazyLock<Mutex<HashMap<isize, Arc<Layout>>>> = LazyLock::new(Default::default);

pub(super) fn get(hkl: isize) -> Arc<Layout> {
    if hkl == 0 {
        return Arc::default();
    }
    if let Some(keys) = CACHE.lock().unwrap().get(&hkl) {
        return keys.clone();
    }
    #[cfg(target_os = "windows")]
    {
        // A newly installed layout can miss the startup cache. Do not hold
        // the lock during a probe while other layouts are still in use.
        let Ok(layout) = std::thread::spawn(move || probe_windows(hkl)).join() else {
            tracing::warn!(hkl, "keyboard layout probe failed");
            return Arc::default();
        };
        let keys = Arc::new(layout);
        CACHE.lock().unwrap().insert(hkl, keys.clone());
        keys
    }
    #[cfg(not(target_os = "windows"))]
    Arc::default()
}

#[cfg(target_os = "windows")]
fn probe_windows(hkl: isize) -> Layout {
    let keys = DISPLAY_CODES.iter().filter_map(|&(name, code)| {
        let scan = u32::from(code_to_scancode(&code)?);
        let vk = layout_vk(scan, hkl);
        (vk != 0).then_some((name, (scan << 9) | vk))
    });
    probe(keys, |code, stateful| translate(hkl, code, false, stateful))
}

#[cfg(any(test, target_os = "windows"))]
fn probe<'a>(
    keys: impl Iterator<Item = (&'a str, u32)>,
    mut translate: impl FnMut(u32, bool) -> Option<(String, bool)>,
) -> Layout {
    let mut layout = Layout::default();
    let mut accents = HashMap::new();
    let mut bases = HashMap::new();
    for (name, code) in keys {
        for (prefix, flags) in [
            ("", 0),
            ("Shift+", SHIFT_FLAG),
            ("AltGr+", ALTGR_FLAG),
            ("AltGr+Shift+", ALTGR_FLAG | SHIFT_FLAG),
        ] {
            let key = code | flags;
            let Some((text, dead)) = translate(key, false) else {
                continue;
            };
            if flags == 0 {
                layout.labels.insert(name.to_owned(), text.clone());
            }
            if dead {
                layout
                    .search
                    .dead
                    .insert(format!("{prefix}{name}"), text.clone());
                accents.insert(text, key);
            } else {
                bases.insert(text, key);
            }
        }
    }
    bases.insert(" ".into(), vk::SPACE | (0x39 << 9));
    for (accent, dead) in accents {
        let mut pairs = HashMap::new();
        for (base, &key) in &bases {
            if !matches!(translate(dead, true), Some((_, true))) {
                continue;
            }
            match translate(key, true) {
                Some((text, false)) => {
                    // Unsupported pairs normally return two spacing characters.
                    if text != *base && text.chars().count() == 1 {
                        pairs.insert(base.clone(), text);
                    }
                }
                _ => {
                    // Consume any remaining state before probing the next pair.
                    translate(vk::SPACE, true);
                }
            }
        }
        layout.search.pairs.insert(accent, pairs);
    }
    layout
}

#[cfg(target_os = "windows")]
pub(super) fn translate(
    hkl: isize,
    code: u32,
    caps: bool,
    stateful: bool,
) -> Option<(String, bool)> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        ToUnicodeEx, HKL, VK_CAPITAL, VK_CONTROL, VK_MENU, VK_SHIFT,
    };
    let mut state = [0u8; 256];
    if code & ALTGR_FLAG != 0 {
        state[VK_CONTROL.0 as usize] = 0x80;
        state[VK_MENU.0 as usize] = 0x80;
    }
    if code & SHIFT_FLAG != 0 {
        state[VK_SHIFT.0 as usize] = 0x80;
    }
    state[VK_CAPITAL.0 as usize] = u8::from(caps);
    let mut text = [0u16; 8];
    // SAFETY: valid HKL, key state and output buffer. Live typing always
    // uses flag 4 to leave the system dead-key state untouched.
    let len = unsafe {
        ToUnicodeEx(
            code & 0xff,
            (code >> 9) & 0xff,
            &state,
            &mut text,
            if stateful { 0 } else { 4 },
            HKL(hkl as *mut _),
        )
    };
    if len == 0 || text[0] < 0x20 {
        return None;
    }
    Some((
        String::from_utf16_lossy(&text[..len.unsigned_abs() as usize]),
        len < 0,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Exercise the real Windows tables when the stock layouts are installed.
    // Never load a keyboard layout or change the user's active one for a test.
    #[cfg(target_os = "windows")]
    #[test]
    fn installed_german_and_french_dead_keys() {
        super::super::warm_label_cache();
        for (hkl, examples) in [
            (
                0x0407_0407,
                [
                    ("Backquote", "e", "ê"),
                    ("Equal", "e", "é"),
                    ("Shift+Equal", "a", "à"),
                ],
            ),
            (
                0x040c_040c,
                [
                    ("BracketLeft", "e", "ê"),
                    ("Shift+BracketLeft", "e", "ë"),
                    ("AltGr+Digit7", "a", "à"),
                ],
            ),
        ] {
            let Some(layout) = CACHE.lock().unwrap().get(&hkl).cloned() else {
                continue;
            };
            for (code, base, expected) in examples {
                let dead = &layout.search.dead[code];
                let pairs = &layout.search.pairs[dead];
                assert_eq!(pairs[base], expected, "{code} followed by {base}");
                assert_eq!(&pairs[" "], dead);
            }
            assert!(!layout.search.pairs["^"].contains_key("s"));
        }
    }

    #[test]
    fn probes_shift_and_altgr_independently_and_keeps_only_layout_pairs() {
        for (shifted, result) in [("¨", "ë"), ("ˇ", "ě"), ("`", "è")] {
            let mut pending = None;
            let layout = probe(
                [("Equal", 1), ("Digit7", 2), ("KeyE", 3), ("KeyS", 4)].into_iter(),
                |code, stateful| {
                    let text = match code {
                        1 => "´",
                        c if c == 1 | SHIFT_FLAG => shifted,
                        2 => "è",
                        c if c == 2 | ALTGR_FLAG => "`",
                        3 => "e",
                        4 => "s",
                        c if c == vk::SPACE | (0x39 << 9) => " ",
                        _ => return None,
                    };
                    let dead = code == 1 || code & (SHIFT_FLAG | ALTGR_FLAG) != 0;
                    if stateful {
                        if dead {
                            assert!(pending.replace(text).is_none());
                        } else {
                            let accent = pending.take().unwrap();
                            return Some((
                                match (accent, text) {
                                    (_, " ") => accent.into(),
                                    ("´", "e") => "é".into(),
                                    ("`", "e") => "è".into(),
                                    (_, "e") => result.into(),
                                    _ => format!("{accent}{text}"),
                                },
                                false,
                            ));
                        }
                    }
                    Some((text.into(), dead))
                },
            );
            assert!(pending.is_none());
            assert_eq!(layout.labels["Digit7"], "è");
            assert!(!layout.search.dead.contains_key("Digit7"));
            assert_eq!(layout.search.dead["AltGr+Digit7"], "`");
            assert_eq!(layout.search.dead["Shift+Equal"], shifted);
            assert_eq!(layout.search.pairs[shifted]["e"], result);
            assert_eq!(layout.search.pairs[shifted][" "], shifted);
            assert_eq!(layout.search.pairs["´"]["e"], "é");
            assert!(!layout.search.pairs["´"].contains_key("s"));
        }
    }
}
