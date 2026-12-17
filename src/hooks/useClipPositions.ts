import { useEffect, useState } from "react";

import { POPUP_SELECTOR } from "./useKeyboardNav";

/** Forwarded shortcuts bypass DOM focus, including a stale search caret. */
export function useClipPositions(isNoFocus = false, blocked = false) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (blocked) return;
    const held = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function hide() {
      clearTimeout(timer);
      setVisible(false);
    }

    function reset() {
      held.clear();
      hide();
    }

    function ctrlHeld(alone: boolean) {
      hide();
      if (!alone || document.querySelector(POPUP_SELECTOR)) return;
      timer = setTimeout(() => {
        if (!document.querySelector(POPUP_SELECTOR)) setVisible(true);
      }, 150);
    }

    function keyDown(event: KeyboardEvent) {
      if (isNoFocus || event.isComposing) return;
      const key = event.code || event.key;
      if (event.key === "Control" && (event.repeat || held.has(key))) return;
      held.add(key);
      if (
        event.key !== "Control" ||
        held.size !== 1 ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey
      ) {
        hide();
        return;
      }
      ctrlHeld(true);
    }

    function keyUp(event: KeyboardEvent) {
      held.delete(event.code || event.key);
      hide();
    }

    window.__beetrootCtrlHeld = ctrlHeld;
    window.addEventListener("focusin", hide, true);
    window.addEventListener("keydown", keyDown, true);
    window.addEventListener("keyup", keyUp, true);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      hide();
      delete window.__beetrootCtrlHeld;
      window.removeEventListener("focusin", hide, true);
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [isNoFocus, blocked]);

  return !blocked && visible;
}
