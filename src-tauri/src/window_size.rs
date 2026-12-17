//! Size of the popup window on show. Pure arithmetic with no Tauri or Win32 types, so it is
//! unit-tested on any OS.
//!
//! The preferred size is what the user chose by resizing (logical pixels), or the default.
//! A temporary limit from a small or high-DPI monitor never replaces it.

/// Default size from tauri.conf.json (logical pixels).
pub const DEFAULT_LOGICAL: (f64, f64) = (680.0, 480.0);
/// The default size takes at most this share of the work area, so the popup stays a popup
/// on a small or scaled display (680 x 480 at 150% on 1024 x 768 would fill the screen).
pub const DEFAULT_MAX_SHARE: (f64, f64) = (0.9, 0.85);
/// Smallest size the window is shown at (logical pixels).
pub const MIN_LOGICAL: (f64, f64) = (320.0, 240.0);

/// Physical size to show the window at on a monitor with this work area (physical pixels)
/// and scale. A size the user chose may fill the whole work area; the default may not.
pub fn show_size(
    preferred_logical: Option<(f64, f64)>,
    work_area: (f64, f64),
    scale: f64,
) -> (u32, u32) {
    let scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let ((w, h), (max_w, max_h)) = match preferred_logical {
        Some(size) => (size, work_area),
        None => (
            DEFAULT_LOGICAL,
            (
                work_area.0 * DEFAULT_MAX_SHARE.0,
                work_area.1 * DEFAULT_MAX_SHARE.1,
            ),
        ),
    };
    let fit = |want: f64, max: f64, min: f64| -> u32 {
        let min = (min * scale).min(max);
        // Floor: a size rounded up could pass the cap or the work area by one pixel.
        (want * scale).min(max).max(min).floor().max(1.0) as u32
    };
    (fit(w, max_w, MIN_LOGICAL.0), fit(h, max_h, MIN_LOGICAL.1))
}

/// Keep a window of size `w` x `h` at (x, y) inside the work area (x, y, width, height):
/// a corner margin must not push a window that fills the work area past its edge.
pub fn clamp_to_work_area(
    pos: (f64, f64),
    size: (f64, f64),
    work: (f64, f64, f64, f64),
) -> (f64, f64) {
    let (wx, wy, ww, wh) = work;
    let x = pos.0.min(wx + (ww - size.0).max(0.0)).max(wx);
    let y = pos.1.min(wy + (wh - size.1).max(0.0)).max(wy);
    (x, y)
}

/// A size reported by a resize is the user's choice only when it is not ours (set on show,
/// within `quiet_ms` before) and the window is a normal one (not maximised or minimised).
pub fn is_user_resize(now_ms: u64, last_programmatic_ms: u64, quiet_ms: u64, normal: bool) -> bool {
    normal && now_ms.saturating_sub(last_programmatic_ms) > quiet_ms
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_size_fits_a_small_scaled_screen() {
        // 1024 x 768 at 150% is a 1024 x 768 physical screen with a 48 px taskbar.
        let (w, h) = show_size(None, (1024.0, 720.0), 1.5);
        assert_eq!((w, h), (921, 612));
        assert!(w as f64 <= 1024.0 * 0.9 && h as f64 <= 720.0 * 0.85);
    }

    #[test]
    fn default_size_is_unchanged_on_a_large_screen() {
        assert_eq!(show_size(None, (1536.0, 1092.0), 1.5), (1020, 720));
        assert_eq!(show_size(None, (1920.0, 1040.0), 1.0), (680, 480));
        assert_eq!(show_size(None, (3840.0, 2080.0), 2.0), (1360, 960));
    }

    #[test]
    fn a_chosen_size_may_fill_the_work_area_but_not_more() {
        assert_eq!(
            show_size(Some((1024.0, 720.0)), (1024.0, 728.0), 1.0),
            (1024, 720)
        );
        assert_eq!(
            show_size(Some((1900.0, 1000.0)), (1366.0, 728.0), 1.0),
            (1366, 728)
        );
    }

    #[test]
    fn the_chosen_size_comes_back_on_a_larger_monitor() {
        let preferred = Some((900.0, 700.0));
        assert_eq!(show_size(preferred, (1024.0, 600.0), 1.0), (900, 600));
        assert_eq!(show_size(preferred, (1920.0, 1040.0), 1.0), (900, 700));
    }

    #[test]
    fn never_smaller_than_the_minimum_unless_the_screen_is() {
        assert_eq!(
            show_size(Some((100.0, 50.0)), (1920.0, 1040.0), 1.0),
            (320, 240)
        );
        assert_eq!(
            show_size(Some((100.0, 50.0)), (300.0, 200.0), 1.0),
            (300, 200)
        );
        assert_eq!(show_size(None, (1920.0, 1040.0), f64::NAN), (680, 480));
    }

    #[test]
    fn corner_placement_stays_inside_the_work_area() {
        let work = (0.0, 0.0, 1024.0, 720.0);
        // A window that fills the work area: a 20 px corner margin would push it out.
        assert_eq!(
            clamp_to_work_area((20.0, 20.0), (1024.0, 720.0), work),
            (0.0, 0.0)
        );
        assert_eq!(
            clamp_to_work_area((-20.0, -20.0), (1024.0, 720.0), work),
            (0.0, 0.0)
        );
        // A smaller window keeps its margin.
        assert_eq!(
            clamp_to_work_area((20.0, 20.0), (600.0, 400.0), work),
            (20.0, 20.0)
        );
        assert_eq!(
            clamp_to_work_area((404.0, 300.0), (600.0, 400.0), (0.0, 40.0, 1024.0, 680.0)),
            (404.0, 300.0)
        );
        // A second monitor to the left (negative coordinates).
        assert_eq!(
            clamp_to_work_area(
                (-1900.0, 20.0),
                (1920.0, 1040.0),
                (-1920.0, 0.0, 1920.0, 1040.0)
            ),
            (-1920.0, 0.0)
        );
    }

    #[test]
    fn our_own_resizes_and_maximising_are_not_the_users_choice() {
        assert!(!is_user_resize(1_000, 900, 500, true));
        assert!(is_user_resize(2_000, 900, 500, true));
        assert!(!is_user_resize(2_000, 900, 500, false));
    }
}
