import { activateWindow } from "./tauri";

/** One activation can briefly take focus from the WebView more than once on Windows. */
const EXPECT_FOCUS_MS = 500;
let expectFocusUntil = 0;

/**
 * Give the window keyboard focus for an overlay or the first Tab in no-focus mode.
 * Windows can move focus to the window frame and back during activation.
 */
export function activateForOverlay(): void {
  expectFocusUntil = Date.now() + EXPECT_FOCUS_MS;
  activateWindow().catch(() => {
    expectFocusUntil = 0;
  });
}

/** Dropdowns and keyboard navigation ignore transient window blur during activation. */
export function consumeExpectedFocus(): boolean {
  return Date.now() < expectFocusUntil;
}
