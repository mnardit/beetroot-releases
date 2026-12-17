import { useEffect, useLayoutEffect, useRef } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { hideWindow } from "../lib/tauri";
import { createLogger } from "../lib/log";
import { BLUR_HIDE_DELAY_MS } from "../lib/constants";

const log = createLogger("window");

declare global {
  interface Window {
    /** Native generation of the popup and its captured paste target. */
    __beetrootPopup?: number;
    __beetrootImePopup?: number;
  }
}

interface WindowVisibilityOptions {
  /** When true, window will not hide on blur (e.g. Settings open). */
  suppressHideOnBlur?: boolean;
}

/** Resets UI state when window becomes visible and hides on blur. */
export function useWindowVisibility(onShow: () => void, options?: WindowVisibilityOptions): void {
  const onShowRef = useRef(onShow);
  const suppressRef = useRef(options?.suppressHideOnBlur ?? false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    onShowRef.current = onShow;
  });

  function cancelHide() {
    if (hideTimerRef.current !== null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    window.dispatchEvent(new Event("beetroot-cancel-escape"));
  }

  useLayoutEffect(() => {
    suppressRef.current = options?.suppressHideOnBlur ?? false;
    cancelHide();
  }, [options?.suppressHideOnBlur]);

  useEffect(() => {
    const appWindow = getCurrentWebviewWindow();
    const cleanups: (() => void)[] = [];
    let disposed = false;
    function registered(unlisten: () => void) {
      if (disposed) unlisten();
      else cleanups.push(unlisten);
    }

    window.addEventListener("beetroot-popup-changed", cancelHide);
    appWindow
      .onFocusChanged(({ payload: focused }) => {
        if (disposed) return;
        cancelHide();
        if (!focused && !suppressRef.current) {
          const generation = window.__beetrootPopup;
          hideTimerRef.current = setTimeout(() => {
            hideTimerRef.current = null;
            if (disposed || suppressRef.current || generation !== window.__beetrootPopup) return;
            hideWindow().catch((e) => log.warn("hide failed", e));
          }, BLUR_HIDE_DELAY_MS);
        }
      })
      .then(registered)
      .catch((e) => log.warn("focus listener setup failed", e));

    appWindow
      .listen("tauri://focus", () => {
        if (disposed) return;
        cancelHide();
        onShowRef.current();
      })
      .then(registered)
      .catch((e) => log.warn("focus event listener setup failed", e));

    appWindow
      .listen("window-hidden", () => {
        if (!disposed) cancelHide();
      })
      .then(registered)
      .catch((e) => log.warn("hide event listener setup failed", e));

    return () => {
      disposed = true;
      window.removeEventListener("beetroot-popup-changed", cancelHide);
      cancelHide();
      cleanups.forEach((fn) => fn());
    };
  }, []);
}
