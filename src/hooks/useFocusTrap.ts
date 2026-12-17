import { useCallback, type RefObject } from "react";

const FOCUSABLE_SELECTOR = "a[href], button, input, select, textarea, [tabindex]";

/**
 * Returns a keydown handler that traps Tab/Shift+Tab focus within a container ref.
 * Cycles from the last focusable element back to the first (and vice versa).
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  ownedId?: string,
): (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => void {
  return useCallback(
    (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
      if (e.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const owned = ownedId ? document.getElementById(ownedId) : null;
      const stops = (root: HTMLElement) =>
        Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const focusable = [...stops(container), ...(owned ? stops(owned) : [])].filter(
        (el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert], [hidden]"),
      );
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      // A portalled action is logically last, but outside the dialog in DOM order.
      if (owned && active instanceof HTMLElement && focusable.includes(active)) {
        const index = focusable.indexOf(active);
        const next =
          focusable[(index + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length];
        if (owned.contains(active) || owned.contains(next)) {
          e.preventDefault();
          next.focus();
          return;
        }
      }
      if (
        active === container ||
        !container.contains(active) ||
        active === (e.shiftKey ? first : last)
      ) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    },
    [containerRef, ownedId],
  );
}
