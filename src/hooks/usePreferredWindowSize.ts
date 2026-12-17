import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { setPreferredWindowSize } from "../lib/tauri";
import { createLogger } from "../lib/log";

const log = createLogger("window-size");

/** The size the user chose by resizing (logical pixels). Fits to the monitor are not saved. */
export const PREFERRED_SIZE_KEY = "beetroot_window_size";

interface SavedSize {
  width: number;
  height: number;
}

/** Before this key existed the size was kept with the position (useWindowPosition). */
const LEGACY_POSITION_KEY = "beetroot_window_pos";

function readSize(key: string): SavedSize | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      parsed &&
      Number.isFinite(parsed.width) &&
      Number.isFinite(parsed.height) &&
      parsed.width > 0 &&
      parsed.height > 0
    ) {
      return { width: parsed.width, height: parsed.height };
    }
  } catch {
    // ignore corrupted data
  }
  return null;
}

function loadPreferredSize(): SavedSize | null {
  const saved = readSize(PREFERRED_SIZE_KEY);
  if (saved) return saved;
  if (localStorage.getItem(PREFERRED_SIZE_KEY) !== null) return null;
  // The key is written either way (null: no choice yet), so this happens once: later the
  // position key also holds sizes the app fitted to a monitor, which are not a choice.
  const legacy = readSize(LEGACY_POSITION_KEY);
  // The old position key also saved the default when the window was only moved.
  const chosen = legacy?.width === 680 && legacy.height === 480 ? null : legacy;
  try {
    localStorage.setItem(PREFERRED_SIZE_KEY, JSON.stringify(chosen));
  } catch {
    // localStorage unavailable — ignore
  }
  return chosen;
}

/**
 * Keeps the window size the user chose across restarts. The Rust show path owns the size:
 * it reports a user resize ("preferred-window-size"), which is saved here at once, and gets
 * the saved size back on start. Sizes Rust sets to fit a small monitor are never reported,
 * so they never replace the choice.
 */
export function usePreferredWindowSize(): void {
  useEffect(() => {
    const saved = loadPreferredSize();
    if (saved) {
      setPreferredWindowSize(saved.width, saved.height).catch((e) =>
        log.warn("failed to restore window size", e),
      );
    }
    let unlisten: (() => void) | null = null;
    let disposed = false;
    listen<SavedSize>("preferred-window-size", ({ payload }) => {
      try {
        localStorage.setItem(
          PREFERRED_SIZE_KEY,
          JSON.stringify({ width: payload.width, height: payload.height }),
        );
      } catch {
        // localStorage full or unavailable — ignore
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((e) => log.warn("window size listener setup failed", e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
