import { emit } from "@tauri-apps/api/event";
import { insertInputText, ownsTextUndo } from "../lib/selection";
import { inlineStep } from "../lib/direction";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { activateForOverlay, consumeExpectedFocus } from "../lib/activation";
import { hideWindow, setNoFocusView } from "../lib/tauri";
import { RESERVED_POPUP_CHORD } from "../lib/hotkey-utils";
import {
  PREVIEW_TAB_EVENT,
  scrollPreviewContent,
  type PreviewScrollKey,
} from "../lib/preview-scroll";
import type { ClipboardEntry } from "../types/clipboard";

interface ParsedShortcut {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  code: string;
}

function parseShortcut(s: string): ParsedShortcut | null {
  // Older settings could assign these reserved chords to Pin or Follow.
  if (!s || RESERVED_POPUP_CHORD.test(s)) return null;
  const parts = s.split("+");
  const code = parts[parts.length - 1];
  return {
    ctrl: parts.includes("Ctrl") || parts.includes("AltGr"),
    alt: parts.includes("Alt") || parts.includes("AltGr"),
    shift: parts.includes("Shift"),
    meta: parts.includes("Win") || parts.includes("Super") || parts.includes("Cmd"),
    code,
  };
}

function matchesShortcut(e: KeyboardEvent, parsed: ParsedShortcut): boolean {
  // Strict modifier matching — no AltGr leniency needed here.
  // Global hotkeys handle AltGr via Rust register_with_variants().
  // In-app shortcuts should NOT fire on AltGr (which sends Ctrl+Alt).
  return (
    e.code === parsed.code &&
    e.ctrlKey === parsed.ctrl &&
    e.altKey === parsed.alt &&
    e.shiftKey === parsed.shift &&
    e.metaKey === parsed.meta
  );
}

/** A later result must not paste into whatever the user is doing by then. */
const DEFERRED_ENTER_MS = 1000;

const PREVIEW_SCROLL_KEYS: Record<string, PreviewScrollKey | undefined> = {
  PageUp: "pageup",
  PageDown: "pagedown",
  Home: "home",
  End: "end",
  ArrowLeft: "left",
  ArrowRight: "right",
};

function isPreviewScrollKey(direction: string): direction is PreviewScrollKey {
  return Object.values(PREVIEW_SCROLL_KEYS).includes(direction as PreviewScrollKey);
}

const PREVIEW_ACTIONS = [
  "enter",
  "copy",
  "delete",
  "star",
  "transform",
  "tags",
  "open-viewer",
] as const;

function isPreviewAction(action: string): action is PreviewAction {
  return PREVIEW_ACTIONS.some((name) => name === action);
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches("button, a[href], select");
}

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';
export const POPUP_SELECTOR = `[role="menu"], ${DIALOG_SELECTOR}`;

/** Undo stays registered across list and preview transitions. */
export function useNoFocusView(
  view: "list" | "image" | "image-viewer" | "undo",
  active: boolean,
  generation = 0,
) {
  useEffect(() => {
    if (!active) return;
    setNoFocusView(view).catch(() => {});
    return () => {
      setNoFocusView(view === "undo" ? "no-undo" : "none").catch(() => {});
    };
  }, [view, active, generation]);
}

/** Use the toolbar's centre anchor, zoom limits and Fit mode in both keyboard paths. */
const ZOOM_KEYS: Record<string, string | undefined> = {
  "+": "zoom-in",
  "=": "zoom-in",
  "-": "zoom-out",
  "−": "zoom-out",
  "0": "zoom-fit",
};

function zoomPreview(action: string) {
  if (action !== "zoom-in" && action !== "zoom-out" && action !== "zoom-fit") return false;
  if (document.querySelector('[role="menu"]')) return false;
  const button = document.querySelector<HTMLButtonElement>(`[data-zoom="${action}"]`);
  if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") return false;
  button.click();
  return true;
}

function isSearchInput(target: EventTarget | null) {
  return target instanceof HTMLInputElement && target.type === "text";
}

function searchInput() {
  return document.querySelector<HTMLInputElement>("input.search-input");
}

function startSearch(key: string, focus = true) {
  if (key === "?") {
    document.querySelector<HTMLButtonElement>(".footer__help")?.click();
    return;
  }
  const input = searchInput();
  if (!input) return;
  if (focus) input.focus();
  insertInputText(input, key);
}

function shouldHide(onEscape?: () => boolean) {
  const toast = document.activeElement?.closest(".toast");
  if (toast) {
    toast.querySelector<HTMLButtonElement>(".toast__close")?.click();
    return false;
  }
  if (onEscape?.() === false) return false;
  const clear = document.querySelector<HTMLButtonElement>(".search-clear");
  if (!clear) return true;
  clear.click();
  return false;
}

function isTextField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return ["text", "search", "email", "url", "password", "tel", "number"].includes(target.type);
  }
  const editable = target instanceof Element && target.closest("[contenteditable]");
  return !!editable && editable.getAttribute("contenteditable") !== "false";
}

/** Enter in the preview pastes, but not on its controls or in a dialog over it. */
function isPreviewEnterTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest("button, a[href], select, [contenteditable]")) return false;
  const dialog = target.closest('[role="dialog"]');
  return dialog === null || dialog.classList.contains("preview-panel");
}

/** Actions that, while the preview is open, apply to the clip it shows. */
export type PreviewAction = (typeof PREVIEW_ACTIONS)[number] | "close";

interface UseKeyboardNavProps {
  items: ClipboardEntry[];
  selectedIndex: number;
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>;
  onSelect: (item: ClipboardEntry) => void | Promise<void>;
  multiSelected?: ReadonlySet<number>;
  onEnter?: (item: ClipboardEntry) => void | Promise<void>;
  onDelete: (item: ClipboardEntry) => void | Promise<boolean>;
  onUndo?: () => boolean;
  onStar: (id: number, starred: boolean) => void;
  onPreview?: (item: ClipboardEntry) => void;
  onTransform?: (item: ClipboardEntry) => void;
  onCopy?: (item: ClipboardEntry) => void;
  onItemContextMenu?: (x: number, y: number, item: ClipboardEntry) => void;
  onToggleMultiSelect?: (id: number) => void;
  onEditTags?: (item: ClipboardEntry) => void;
  /** Alt+G while the preview is open: edit the previewed clip's tags. */
  onEditPreviewTags?: () => void;
  /** Ctrl+G: open the tag filter with focus in its search. */
  onOpenTagFilter?: () => void;
  /** Open the next (1) or previous (-1) tab: All, Starred, Text... */
  onSwitchTab?: (step: 1 | -1) => void;
  onTogglePinWindow?: () => void;
  onToggleFollowCursor?: () => void;
  shortcutPinWindow?: string;
  shortcutFollowCursor?: string;
  hasActiveOverlayRef?: React.MutableRefObject<boolean>;
  isPreviewOpenRef?: React.MutableRefObject<boolean>;
  onPreviewNavigate?: (item: ClipboardEntry) => void;
  /** The clip the preview shows or is loading: Up/Down move from it. */
  previewIdRef?: React.MutableRefObject<number | null>;
  /** Runs an action on the previewed clip. */
  onPreviewAction?: (action: PreviewAction) => void | Promise<void | boolean>;
  /** Closes the Transform menu if it is open; true when it was. */
  onCloseTransform?: () => boolean;
  /** Escape: closes the topmost layer; returns true when nothing was open (then hide). */
  onEscape?: () => boolean;
  isNoFocusRef?: React.MutableRefObject<boolean>;
  /** `items` still belong to the previous search or filter. */
  searchPending?: boolean;
  isNoFocus?: boolean;
}

/** Registers global keyboard shortcuts for list navigation, quick-select, pin, and delete. */
export function useKeyboardNav({
  items,
  selectedIndex,
  setSelectedIndex,
  onSelect,
  multiSelected,
  onEnter = onSelect,
  onDelete,
  onUndo,
  onStar,
  onPreview,
  onTransform,
  onCopy,
  onItemContextMenu,
  onToggleMultiSelect,
  onEditTags,
  onEditPreviewTags,
  onOpenTagFilter,
  onSwitchTab,
  onTogglePinWindow,
  onToggleFollowCursor,
  shortcutPinWindow,
  shortcutFollowCursor,
  hasActiveOverlayRef,
  isPreviewOpenRef,
  onPreviewNavigate,
  previewIdRef,
  onPreviewAction,
  onCloseTransform,
  onEscape,
  isNoFocusRef,
  searchPending = false,
  isNoFocus = false,
}: UseKeyboardNavProps) {
  const itemsRef = useRef(items);
  const selectedIndexRef = useRef(selectedIndex);
  const onSelectRef = useRef(onSelect);
  const onEnterRef = useRef(onEnter);
  const multiSelectedRef = useRef(multiSelected);
  const onDeleteRef = useRef(onDelete);
  const onUndoRef = useRef(onUndo);
  const onStarRef = useRef(onStar);
  const onPreviewRef = useRef(onPreview);
  const onTransformRef = useRef(onTransform);
  const onCopyRef = useRef(onCopy);
  const onItemContextMenuRef = useRef(onItemContextMenu);
  const onToggleMultiSelectRef = useRef(onToggleMultiSelect);
  const onEditTagsRef = useRef(onEditTags);
  const onEditPreviewTagsRef = useRef(onEditPreviewTags);
  const onOpenTagFilterRef = useRef(onOpenTagFilter);
  const onSwitchTabRef = useRef(onSwitchTab);
  const onTogglePinWindowRef = useRef(onTogglePinWindow);
  const onToggleFollowCursorRef = useRef(onToggleFollowCursor);
  const onPreviewNavigateRef = useRef(onPreviewNavigate);
  const onPreviewActionRef = useRef(onPreviewAction);
  const onCloseTransformRef = useRef(onCloseTransform);
  const onEscapeRef = useRef(onEscape);
  const parsedPinWindowRef = useRef(parseShortcut(shortcutPinWindow ?? ""));
  const parsedFollowCursorRef = useRef(parseShortcut(shortcutFollowCursor ?? ""));

  // Keep refs in sync with latest props
  const deletingRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const previous = itemsRef.current;
    // A cancelled confirmation leaves the rows in place. Once the user moves
    // on, a later refresh must not restore the cancelled gesture's position.
    if (previous === items && selectedIndex !== selectedIndexRef.current)
      deletingRef.current = null;
    itemsRef.current = items;
    selectedIndexRef.current = selectedIndex;
    if (previous === items || deletingRef.current === null) return;
    const id = deletingRef.current;
    deletingRef.current = null;
    if (searchPending || !items.length) return;
    // A batch may remove several neighbours. Prefer the next surviving ID, then the previous.
    const index = previous.findIndex((entry) => entry.id === id);
    const remaining = new Map(items.map((entry, i) => [entry.id, i]));
    const next =
      previous.slice(index).find((entry) => remaining.has(entry.id)) ??
      previous
        .slice(0, index)
        .reverse()
        .find((entry) => remaining.has(entry.id));
    if (next) setSelectedIndex(remaining.get(next.id)!);
  }, [items, selectedIndex, searchPending, setSelectedIndex]);
  const deleteSelected = useCallback((item: ClipboardEntry) => {
    deletingRef.current = item.id;
    return onDeleteRef.current(item);
  }, []);
  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
    onEnterRef.current = onEnter;
    multiSelectedRef.current = multiSelected;
    onDeleteRef.current = onDelete;
    onUndoRef.current = onUndo;
  }, [onSelect, onEnter, multiSelected, onDelete, onUndo]);
  useEffect(() => {
    onStarRef.current = onStar;
  }, [onStar]);
  useEffect(() => {
    onPreviewRef.current = onPreview;
  }, [onPreview]);
  useEffect(() => {
    onTransformRef.current = onTransform;
  }, [onTransform]);
  useEffect(() => {
    onCopyRef.current = onCopy;
  }, [onCopy]);
  useEffect(() => {
    onItemContextMenuRef.current = onItemContextMenu;
  }, [onItemContextMenu]);
  useEffect(() => {
    onToggleMultiSelectRef.current = onToggleMultiSelect;
  }, [onToggleMultiSelect]);
  useEffect(() => {
    onEditTagsRef.current = onEditTags;
    onEditPreviewTagsRef.current = onEditPreviewTags;
    onOpenTagFilterRef.current = onOpenTagFilter;
  }, [onEditTags, onEditPreviewTags, onOpenTagFilter]);
  useEffect(() => {
    onSwitchTabRef.current = onSwitchTab;
  }, [onSwitchTab]);
  useEffect(() => {
    onTogglePinWindowRef.current = onTogglePinWindow;
  }, [onTogglePinWindow]);
  useEffect(() => {
    onToggleFollowCursorRef.current = onToggleFollowCursor;
  }, [onToggleFollowCursor]);
  useEffect(() => {
    onPreviewNavigateRef.current = onPreviewNavigate;
    onPreviewActionRef.current = onPreviewAction;
    onCloseTransformRef.current = onCloseTransform;
    onEscapeRef.current = onEscape;
  }, [onPreviewNavigate, onPreviewAction, onCloseTransform, onEscape]);
  useEffect(() => {
    const pin = parseShortcut(shortcutPinWindow ?? "");
    const follow = parseShortcut(shortcutFollowCursor ?? "");
    parsedPinWindowRef.current = pin;
    parsedFollowCursorRef.current = follow;
    if (!("__TAURI_INTERNALS__" in window)) return;
    // Win32 MOD_* flags. Rust resolves the same physical code as matchesShortcut.
    const bindings = [pin, follow].map(
      (p) =>
        p && [
          p.code,
          Number(p.alt) | (Number(p.ctrl) << 1) | (Number(p.shift) << 2) | (Number(p.meta) << 3),
        ],
    );
    emit("popup-shortcuts", bindings).catch(() => {});
  }, [shortcutPinWindow, shortcutFollowCursor]);

  // Enter and a queued Ctrl+digit wait for the results of the typed query.
  const searchPendingRef = useRef(searchPending);
  const deferredEnterRef = useRef<{
    time: number;
    selectedIds: number[];
    quickIndex?: number;
    query: string | undefined;
    generation: number | undefined;
    finish?: (result?: void | Promise<void>) => void;
    timer?: number;
  } | null>(null);
  const cancelDeferredEnter = useCallback(() => {
    const pending = deferredEnterRef.current;
    if (!pending) return;
    deferredEnterRef.current = null;
    window.clearTimeout(pending.timer);
    pending.finish?.();
  }, []);
  // A clicked control keeps DOM focus, and there Enter must still paste. `:focus-visible`
  // cannot tell: after a click it turns on with the next key press.
  const tabTarget = useRef<EventTarget | null>(null);
  const tabbing = useRef(false);
  // Whether a popup was open when the key arrived. A key can close it on its way to our
  // listener (Enter on a tag in Settings), and must still not paste then.
  const keyInPopupRef = useRef<{ event: KeyboardEvent; inPopup: boolean } | null>(null);
  const pressEnter = useCallback(
    (fromHook = false, quickIndex?: number) => {
      const item = itemsRef.current[quickIndex ?? selectedIndexRef.current];
      if (searchPendingRef.current) {
        cancelDeferredEnter();
        deferredEnterRef.current = {
          time: Date.now(),
          selectedIds: [...(multiSelectedRef.current ?? [])],
          quickIndex,
          query: searchInput()?.value,
          generation: window.__beetrootPopup,
        };
        if (!fromHook) return;
        const pending = deferredEnterRef.current;
        // Settle the hook action on cancellation, timeout or completion of the paste.
        return new Promise<void>((finish) => {
          pending.finish = finish;
          pending.timer = window.setTimeout(cancelDeferredEnter, DEFERRED_ENTER_MS);
        });
      } else if (item) {
        return quickIndex === undefined ? onEnterRef.current(item) : onSelectRef.current(item);
      }
    },
    [cancelDeferredEnter],
  );
  const openSelectedMenu = useCallback(() => {
    const item = itemsRef.current[selectedIndexRef.current];
    if (!item || !onItemContextMenuRef.current || document.querySelector(POPUP_SELECTOR))
      return false;
    const row = document.getElementById(`clip-item-${item.id}`);
    // Wheel scrolling can leave the selected virtual row unmounted.
    const anchor = row ?? document.getElementById("clip-list");
    if (!anchor) return false;
    row?.scrollIntoView?.({ block: "nearest" });
    const rect = anchor.getBoundingClientRect();
    const x = document.documentElement.dir === "rtl" ? rect.right - 8 : rect.left + 8;
    onItemContextMenuRef.current(x, row ? rect.bottom - 4 : rect.top + 8, item);
    return true;
  }, []);
  // Cancel before the results effect if focus and search change in the same render.
  useLayoutEffect(() => {
    const cancel = () => {
      cancelDeferredEnter();
      tabTarget.current = null;
      tabbing.current = false;
    };
    const onBlur = () => {
      if (!consumeExpectedFocus()) cancel();
    };
    cancelDeferredEnter();
    if (isNoFocus) tabTarget.current = null;
    window.addEventListener("beetroot-popup-changed", cancel);
    window.addEventListener("input", cancel, true);
    window.addEventListener("mousedown", cancel, true);
    window.addEventListener("blur", onBlur);
    return () => {
      cancelDeferredEnter();
      window.removeEventListener("beetroot-popup-changed", cancel);
      window.removeEventListener("input", cancel, true);
      window.removeEventListener("mousedown", cancel, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [isNoFocus, cancelDeferredEnter]);
  useLayoutEffect(() => {
    searchPendingRef.current = searchPending;
    if (searchPending || !deferredEnterRef.current) return;
    const { time, selectedIds, quickIndex, query, generation, finish, timer } =
      deferredEnterRef.current;
    deferredEnterRef.current = null;
    window.clearTimeout(timer);
    if (generation !== window.__beetrootPopup || query !== searchInput()?.value) return finish?.();
    // An empty selection means single paste. A batch must still contain exactly
    // the clips visible at keydown, in the same display order.
    const currentIds = [...(multiSelectedRef.current ?? [])];
    if (
      selectedIds.length !== currentIds.length ||
      selectedIds.some((id, i) => id !== currentIds[i])
    )
      return finish?.();
    const recent = Date.now() - time < DEFERRED_ENTER_MS;
    const item = itemsRef.current[quickIndex ?? selectedIndexRef.current];
    const ready =
      recent && item && !hasActiveOverlayRef?.current && !document.querySelector(POPUP_SELECTOR);
    const paste = quickIndex === undefined ? onEnterRef.current : onSelectRef.current;
    const result = ready ? paste(item) : undefined;
    finish?.(result);
  }, [searchPending, hasActiveOverlayRef]);

  // Helper: arrow navigation while preview is open (shared by focused + no-focus modes)
  const handlePreviewArrow = useCallback(
    (direction: "up" | "down") => {
      const currentItems = itemsRef.current;
      // Move from the previewed clip: the list selection may have been reset by a refresh.
      const previewId = previewIdRef?.current;
      const previewIdx =
        previewId === null || previewId === undefined
          ? -1
          : currentItems.findIndex((i) => i.id === previewId);
      const idx = previewIdx >= 0 ? previewIdx : selectedIndexRef.current;
      const newIdx =
        direction === "down" ? Math.min(idx + 1, currentItems.length - 1) : Math.max(idx - 1, 0);
      if (newIdx !== idx) {
        setSelectedIndex(newIdx);
        if (onPreviewNavigateRef.current && currentItems[newIdx]) {
          onPreviewNavigateRef.current(currentItems[newIdx]);
        }
      }
    },
    [setSelectedIndex, previewIdRef],
  );

  // Mirror handlePreviewArrow into a ref so the keydown listeners below can
  // call the latest version without re-registering on every render. Per the
  // file's "register handler once via refs" pattern.
  const handlePreviewArrowRef = useRef(handlePreviewArrow);
  useEffect(() => {
    handlePreviewArrowRef.current = handlePreviewArrow;
  }, [handlePreviewArrow]);

  // Seen first, in the capture phase: popups stop their keys before the listener below.
  // Tab can start inside a menu, briefly focus its trigger, then land on a toolbar button.
  useEffect(() => {
    let imeKey: string | undefined;
    function clearImeKey() {
      imeKey = undefined;
    }
    function trackKey(e: KeyboardEvent) {
      // WebView2 replays the same physical key after Hangul compositionend,
      // before keyup. That replay must not paste, navigate or clear search.
      if (e.isComposing && e.key === "Process" && e.code && e.target === searchInput()) {
        imeKey = e.code;
      }
      if (e.isComposing || e.keyCode === 229) return;
      if (
        imeKey === e.code &&
        (e.key === "Enter" || e.key === "Escape" || e.key.startsWith("Arrow"))
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === "Escape" && (e.repeat || document.activeElement?.closest(".toast"))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) shouldHide();
        return;
      }
      const inPopup =
        !!hasActiveOverlayRef?.current ||
        (e.target instanceof Element && e.target.closest(POPUP_SELECTOR) !== null);
      keyInPopupRef.current = { event: e, inPopup };
      tabbing.current = e.key === "Tab";
      if (tabbing.current) tabTarget.current = e.target;
      else if (
        inPopup ||
        !["Enter", " ", "Shift", "Control", "Alt", "Meta", "AltGraph"].includes(e.key)
      )
        tabTarget.current = null;
    }
    function trackFocus(e: FocusEvent) {
      // At the end of a strip the hidden arrow hands keyboard focus to its sibling.
      const from = tabTarget.current;
      const arrowHandoff =
        from instanceof HTMLElement &&
        from.hidden &&
        from.matches(".choice-strip__arrow") &&
        e.target instanceof HTMLElement &&
        e.target.matches(".choice-strip__arrow") &&
        from.parentElement === e.target.parentElement;
      if (tabbing.current || arrowHandoff) tabTarget.current = e.target;
      else if (tabTarget.current !== e.target) tabTarget.current = null;
    }
    function releaseKey(e: KeyboardEvent) {
      if (e.code === imeKey) clearImeKey();
      if (e.key === "Tab") tabbing.current = false;
    }
    window.addEventListener("keydown", trackKey, true);
    window.addEventListener("focusin", trackFocus, true);
    window.addEventListener("keyup", releaseKey, true);
    window.addEventListener("blur", clearImeKey);
    return () => {
      window.removeEventListener("keydown", trackKey, true);
      window.removeEventListener("focusin", trackFocus, true);
      window.removeEventListener("keyup", releaseKey, true);
      window.removeEventListener("blur", clearImeKey);
    };
  }, [hasActiveOverlayRef]);

  // Focused-mode keys of the open preview. Typing in its note field is left alone, and
  // Enter or Space on a button reached with Tab presses that button.
  const handlePreviewKey = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target;
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        !target.classList.contains("search-input")
      )
        return;
      if (e.metaKey || e.defaultPrevented || searchPendingRef.current) return;
      if (
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        !(target instanceof Element && target.closest("[contenteditable], select"))
      ) {
        const action = ZOOM_KEYS[e.key];
        if (action && zoomPreview(action)) {
          e.preventDefault();
          return;
        }
      }
      const plain = !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (plain && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        handlePreviewArrowRef.current(e.key === "ArrowDown" ? "down" : "up");
        return;
      }
      // Enter pastes the previewed clip, as in no-focus mode; not on the preview's controls
      // or in a dialog over it.
      if (plain && e.key === "Enter") {
        // A key on the window itself (nothing focused) counts as on the preview.
        if (target instanceof Element && !isPreviewEnterTarget(target)) return;
        e.preventDefault();
        if (onPreviewActionRef.current) onPreviewActionRef.current("enter");
        else pressEnter();
        return;
      }
      const scroll = plain ? PREVIEW_SCROLL_KEYS[e.key] : undefined;
      if (scroll) {
        e.preventDefault();
        scrollPreviewContent(scroll);
        return;
      }
      // Alt alone: Ctrl+Alt is AltGr and types a character. Alt+G is the preview's own.
      if (e.altKey && !e.ctrlKey && !e.shiftKey) {
        if (e.code === "KeyO" && document.querySelector("[data-viewer-shortcut]")) {
          e.preventDefault();
          if (!e.repeat) onPreviewActionRef.current?.("open-viewer");
          return;
        }
        const action: PreviewAction | null =
          e.key === "Delete"
            ? "delete"
            : e.code === "KeyS"
              ? "star"
              : e.code === "KeyT"
                ? "transform"
                : null;
        if (action) {
          e.preventDefault();
          if (action !== "delete" || !e.repeat) onPreviewActionRef.current?.(action);
        }
      }
    },
    [pressEnter],
  );

  // A refresh replaces the selection setter. Keep the key listeners (and any
  // pending Escape release) alive while routing navigation to the latest setter.
  const selectIndex = useEffectEvent(setSelectedIndex);
  useEffect(() => {
    let menuSearch: EventTarget | null = null;
    let menuTime = 0;
    function clearMenuKey() {
      menuSearch = null;
    }
    let escape: { generation: number | undefined } | null = null;
    let imeEnter: number | undefined;
    function cancelImeEnter() {
      window.clearTimeout(imeEnter);
      imeEnter = undefined;
    }
    let deadKey: "pending" | "cancelled" | null = null;
    function cancelEscape() {
      escape = null;
      window.removeEventListener("keyup", releaseEscape);
    }
    function resetKeys() {
      cancelImeEnter();
      deadKey = null;
      cancelEscape();
    }
    function releaseEscape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const current = escape && escape.generation === window.__beetrootPopup;
      cancelEscape();
      if (current && !isNoFocusRef?.current) hideWindow().catch(() => {});
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (imeEnter !== undefined) {
        cancelImeEnter();
        // Commit a real Enter before the next key can move the selection.
        if (!e.isComposing && e.keyCode !== 229) pressEnter();
      }
      clearMenuKey();
      const previousDeadKey = deadKey;
      deadKey = null;
      // In no-focus mode, all keyboard input is handled via Rust nf-* events.
      // Skip the WebView keydown handler to prevent duplicate actions.
      if (isNoFocusRef?.current || e.isComposing) return;
      // Before composition starts, Process outside an editor can hand focus to search.
      if (e.keyCode === 229 && (e.key !== "Process" || isTextField(e.target))) return;
      cancelEscape();
      if (document.querySelector('[role="menu"]')) return;
      cancelDeferredEnter();
      const isPressKey = e.key === "Enter" || e.key === " ";
      const seen = keyInPopupRef.current;
      const overlayAtKey = seen?.event === e ? seen.inPopup : !!hasActiveOverlayRef?.current;
      if (e.key === "Dead" || e.key === "Process") {
        // Let the browser start composition in the input, without synthesizing a key.
        if (
          !e.defaultPrevented &&
          !overlayAtKey &&
          e.target instanceof HTMLElement &&
          !e.target.closest("input, textarea, select, [contenteditable]") &&
          !document.querySelector(POPUP_SELECTOR)
        ) {
          searchInput()?.focus();
        }
        if (e.key === "Dead" && document.activeElement?.matches("input.search-input"))
          deadKey = "pending";
        return;
      }
      // Saved physical bindings stay active if a layout switch moves Z onto them.
      const pin =
        parsedPinWindowRef.current && matchesShortcut(e, parsedPinWindowRef.current)
          ? onTogglePinWindowRef.current
          : undefined;
      const follow =
        parsedFollowCursorRef.current && matchesShortcut(e, parsedFollowCursorRef.current)
          ? onToggleFollowCursorRef.current
          : undefined;
      const windowShortcut = pin ?? follow;
      if (
        e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.metaKey &&
        (!windowShortcut || overlayAtKey) &&
        (e.key.toLowerCase() === "z" || (e.code === "KeyZ" && !/^[a-z]$/i.test(e.key)))
      ) {
        if (e.defaultPrevented || ownsTextUndo(e.target)) return;
        if (document.querySelector(isPreviewOpenRef?.current ? '[role="menu"]' : POPUP_SELECTOR))
          return;
        if ((!overlayAtKey || isPreviewOpenRef?.current) && onUndoRef.current?.()) {
          e.preventDefault();
        }
        return;
      }
      // The preview is the top layer: its keys act on the clip it shows.
      if (hasActiveOverlayRef?.current && isPreviewOpenRef?.current) {
        handlePreviewKey(e);
        return; // Block all other keys when overlay is active
      }
      // Alt+T closes an open Transform menu. Under any other layer it does nothing: the
      // list's selection may not be the clip the user is looking at.
      if (
        hasActiveOverlayRef?.current &&
        e.altKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.metaKey &&
        e.code === "KeyT"
      ) {
        if (onCloseTransformRef.current?.()) e.preventDefault();
        return;
      }
      if (hasActiveOverlayRef?.current || overlayAtKey) return;
      if (e.key !== "Escape" && document.querySelector(POPUP_SELECTOR)) return;

      if (isPressKey && tabTarget.current === e.target && isControl(e.target)) return;

      const currentItems = itemsRef.current;
      const idx = selectedIndexRef.current;

      // Don't handle if typing in search (except navigation keys)
      const isSearch = isSearchInput(e.target);
      // Non-search inputs (settings) — don't intercept Space/Escape
      const isFormInput =
        (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLInputElement && e.target.classList.contains("search-input"));

      // Dynamic shortcuts checked first (before switch) so they work with any key including Space.
      // Skip in form inputs (Settings fields) — only active in main view + search.
      if (!isFormInput && windowShortcut) {
        e.preventDefault();
        windowShortcut();
        return;
      }

      // Win+Space switches the keyboard layout, Win+arrows move windows.
      if (e.metaKey) return;

      // Ctrl+G = tag filter, also from the search field and with no clips listed.
      if (
        e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.code === "KeyG" &&
        !isFormInput &&
        onOpenTagFilterRef.current
      ) {
        e.preventDefault();
        onOpenTagFilterRef.current();
        return;
      }

      if (
        isFormInput ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest("[contenteditable], select"))
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        !isSearch &&
        ((!e.ctrlKey && !e.altKey) || (e.ctrlKey && e.getModifierState("AltGraph"))) &&
        e.key.length === 1 &&
        e.key !== " "
      ) {
        e.preventDefault();
        startSearch(e.key);
        return;
      }
      if (
        searchPendingRef.current &&
        !["Enter", "Escape", "ArrowLeft", "ArrowRight"].includes(e.key)
      )
        return;
      if (isSearch && (e.target as HTMLInputElement).value && (e.key === "Home" || e.key === "End"))
        return;
      // Match the hook's physical number row even when Shift types the digits (AZERTY).
      const quickKey = e.code.startsWith("Digit") ? e.code.slice(5) : e.key;
      // WebView2 can still report the accent for Space after an arrow cancels a dead key.
      if (isSearch && previousDeadKey && e.key.startsWith("Arrow")) deadKey = "cancelled";
      const accentOnSpace =
        isSearch && previousDeadKey === "cancelled" && e.code === "Space" && /^\S$/u.test(e.key);
      const searchEmpty = isSearch && e.target instanceof HTMLInputElement && e.target.value === "";
      const imeSearch =
        searchEmpty &&
        window.__beetrootImePopup !== undefined &&
        window.__beetrootImePopup === window.__beetrootPopup;
      switch (accentOnSpace ? " " : e.key) {
        case "ArrowDown":
          e.preventDefault();
          selectIndex((i) => Math.min(i + 1, currentItems.length - 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          selectIndex((i) => Math.max(i - 1, 0));
          break;
        case "Home":
          if (e.defaultPrevented) break;
          e.preventDefault();
          selectIndex(0);
          break;
        case "End":
          if (e.defaultPrevented) break;
          e.preventDefault();
          selectIndex(currentItems.length - 1);
          break;
        case "PageUp":
          e.preventDefault();
          selectIndex(Math.max(0, idx - 10));
          break;
        case "PageDown":
          e.preventDefault();
          selectIndex(Math.min(currentItems.length - 1, idx + 10));
          break;
        case "ArrowLeft":
        case "ArrowRight": {
          // The tab bar handles its own arrows, and in typed text they move the cursor.
          const hasText = e.target instanceof HTMLInputElement && e.target.value !== "";
          if (e.defaultPrevented || e.ctrlKey || e.altKey || e.shiftKey || isFormInput || hasText)
            return;
          e.preventDefault();
          const step = inlineStep(e.key);
          if (step) onSwitchTabRef.current?.(step);
          break;
        }
        case "Enter":
          e.preventDefault();
          // On switching to Japanese, Enter can arrive just before the
          // first compositionstart. Give that input a chance to cancel paste.
          if (imeSearch) {
            imeEnter = window.setTimeout(() => {
              imeEnter = undefined;
              pressEnter();
            }, 40);
          } else pressEnter();
          break;
        case "ContextMenu":
        case "F10":
          if (
            !e.defaultPrevented &&
            !e.ctrlKey &&
            !e.altKey &&
            !isFormInput &&
            !(isSearch && (e.target as HTMLInputElement).value !== "") &&
            !(e.target instanceof Element && e.target.closest("[contenteditable], select")) &&
            e.shiftKey === (e.key === "F10") &&
            openSelectedMenu()
          ) {
            e.preventDefault();
            if (isSearch) {
              menuSearch = e.target;
              menuTime = performance.now();
            }
          }
          break;
        case "Delete":
          if (e.altKey && !e.ctrlKey && !e.shiftKey && currentItems[idx]) {
            e.preventDefault();
            if (!e.repeat) deleteSelected(currentItems[idx]);
          }
          break;
        default:
          // Alt+S = star/unstar (e.code for layout-independence)
          if (e.altKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyS" && currentItems[idx]) {
            e.preventDefault();
            onStarRef.current(currentItems[idx].id, !currentItems[idx].starred);
          }
          // Alt+T = transform (e.code for layout-independence)
          else if (
            e.altKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            e.code === "KeyT" &&
            currentItems[idx] &&
            onTransformRef.current
          ) {
            e.preventDefault();
            onTransformRef.current(currentItems[idx]);
          }
          // Alt+G = edit tags (e.code for layout-independence). Alt only: not AltGr or Ctrl/Shift+Alt.
          else if (
            e.altKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            !e.metaKey &&
            e.code === "KeyG" &&
            currentItems[idx] &&
            onEditTagsRef.current
          ) {
            e.preventDefault();
            onEditTagsRef.current(currentItems[idx]);
          }
          // Ctrl+C = copy to clipboard without paste
          else if (
            e.ctrlKey &&
            !e.altKey &&
            !e.shiftKey &&
            e.code === "KeyC" &&
            !isSearch &&
            currentItems[idx] &&
            onCopyRef.current
          ) {
            e.preventDefault();
            onCopyRef.current(currentItems[idx]);
          }
          // Ctrl+1..9 quick select
          else if (
            e.ctrlKey &&
            !e.isComposing &&
            !e.altKey &&
            !e.shiftKey &&
            !isFormInput &&
            /^[1-9]$/.test(quickKey) &&
            !document.querySelector(POPUP_SELECTOR)
          ) {
            const quickIdx = Number(quickKey) - 1;
            if (currentItems[quickIdx]) {
              e.preventDefault();
              onSelectRef.current(currentItems[quickIdx]);
            }
          }
          break;
        case " ":
          // Ctrl+Space = toggle multi-select
          if (e.altKey || e.shiftKey) return;
          if (e.ctrlKey && currentItems[idx] && onToggleMultiSelectRef.current) {
            e.preventDefault();
            onToggleMultiSelectRef.current(currentItems[idx].id);
          } else if (!e.ctrlKey && currentItems[idx] && onPreviewRef.current) {
            // Plain Space = preview. In search: only when query is empty (so users can type spaces in queries)
            // Pinyin can deliver a plain Space before composition starts.
            if (!isSearch || (searchEmpty && !imeSearch)) {
              e.preventDefault();
              onPreviewRef.current(currentItems[idx]);
            }
          }
          break;
        case "Escape":
          e.preventDefault();
          if (!shouldHide(onEscapeRef.current)) break;
          // Consume the release here before giving focus back to the application.
          escape = { generation: window.__beetrootPopup };
          window.addEventListener("keyup", releaseEscape);
          break;
      }
    }

    // WebView2 can raise contextmenu even after the Menu key opened our menu.
    const preventBrowserMenu = (event: Event) => {
      const duplicate = event.target === menuSearch && performance.now() - menuTime < 500;
      clearMenuKey();
      if (duplicate || !isTextField(event.target)) event.preventDefault();
    };
    document.addEventListener("pointerdown", clearMenuKey, true);
    document.addEventListener("contextmenu", preventBrowserMenu, true);
    window.addEventListener("keydown", handleKeyDown);
    const resetEvents = ["focus", "blur", "beetroot-popup-changed", "beetroot-cancel-escape"];
    const imeCancelEvents = ["compositionstart", "input"];
    for (const name of imeCancelEvents) window.addEventListener(name, cancelImeEnter, true);
    for (const name of resetEvents) window.addEventListener(name, resetKeys);
    return () => {
      resetKeys();
      document.removeEventListener("pointerdown", clearMenuKey, true);
      document.removeEventListener("contextmenu", preventBrowserMenu, true);
      window.removeEventListener("keydown", handleKeyDown);
      for (const name of imeCancelEvents) window.removeEventListener(name, cancelImeEnter, true);
      for (const name of resetEvents) window.removeEventListener(name, resetKeys);
    };
  }, [
    hasActiveOverlayRef,
    isPreviewOpenRef,
    isNoFocusRef,
    cancelDeferredEnter,
    pressEnter,
    handlePreviewKey,
    openSelectedMenu,
    deleteSelected,
  ]);

  // --- No-focus mode: navigation via window.__beetrootNav / __beetrootAction ---
  // Uses eval() from Rust instead of Tauri event system (which doesn't deliver
  // events to the WebView when the window has no focus).
  useEffect(() => {
    const cleanups: (() => void)[] = [];

    // A startup queue can deliver navigation, typing and Enter in one turn.
    // Commit each change before Enter reads the selection and search status.
    const move = (index: Parameters<typeof selectIndex>[0]) => flushSync(() => selectIndex(index));

    // Global functions called directly from Rust via win.eval()
    window.__beetrootNav = (direction: string) => {
      cancelDeferredEnter();
      if (document.querySelector('[role="menu"]')) return;
      if (searchPendingRef.current && direction !== "left" && direction !== "right") return;
      // In the preview, Up/Down move to the neighbouring clip; the other keys scroll it.
      if (hasActiveOverlayRef?.current && isPreviewOpenRef?.current) {
        if (direction === "down" || direction === "up") {
          handlePreviewArrowRef.current(direction);
        } else if (isPreviewScrollKey(direction)) {
          scrollPreviewContent(direction);
        } else {
          zoomPreview(direction);
        }
        return;
      }
      if (hasActiveOverlayRef?.current) return;
      const currentItems = itemsRef.current;

      switch (direction) {
        case "context-menu":
          openSelectedMenu();
          break;
        case "down":
          move((i) => Math.min(i + 1, currentItems.length - 1));
          break;
        case "up":
          move((i) => Math.max(i - 1, 0));
          break;
        case "left":
        case "right": {
          const step = inlineStep(direction === "right" ? "ArrowRight" : "ArrowLeft");
          if (step) onSwitchTabRef.current?.(step);
          break;
        }
        case "home":
          move(0);
          break;
        case "end":
          move(currentItems.length - 1);
          break;
        case "pageup":
          move((i) => Math.max(0, i - 10));
          break;
        case "pagedown":
          move((i) => Math.min(currentItems.length - 1, i + 10));
          break;
      }
    };

    window.__beetrootAction = (action: string) => {
      cancelDeferredEnter();
      if (
        action !== "escape" &&
        action !== "tab" &&
        action !== "shift-tab" &&
        document.querySelector('[role="menu"]')
      )
        return;
      if (action === "undo") {
        if (document.hasFocus() && ownsTextUndo(document.activeElement)) return;
        // A preview delete closes the preview only after the database write.
        // Its immediate undo must join the same queue while that write runs.
        if (
          isPreviewOpenRef?.current ||
          (!hasActiveOverlayRef?.current && !document.querySelector(POPUP_SELECTOR))
        )
          onUndoRef.current?.();
        return;
      }
      // The hook swallowed the first Tab. Activate here, then native Tab takes over.
      if (action === "tab" || action === "shift-tab") {
        const back = action === "shift-tab";
        if (isPreviewOpenRef?.current) {
          window.dispatchEvent(new CustomEvent(PREVIEW_TAB_EVENT, { detail: { back } }));
          return;
        }
        const popups = document.querySelectorAll(POPUP_SELECTOR);
        const top = popups[popups.length - 1];
        // Enter a filter dialog through its search field unless its menu already has focus.
        const scope = top?.contains(document.activeElement)
          ? top
          : (top?.closest(DIALOG_SELECTOR) ?? top ?? document);
        const controls = scope.querySelectorAll<HTMLElement>(
          "button, input, select, textarea, a[href], [tabindex='0']",
        );
        const stops = Array.from(controls).filter(
          (el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.checkVisibility?.() !== false,
        );
        if (!stops.length) return;
        const current = stops.findIndex((el) => el === document.activeElement);
        const next = back
          ? current <= 0
            ? stops.length - 1
            : current - 1
          : (current + 1) % stops.length;
        activateForOverlay();
        tabTarget.current = stops[next];
        stops[next].focus();
        return;
      }
      // Escape from the keyboard hook: close the topmost layer, or hide when none is open.
      if (action === "escape") {
        const hide = shouldHide(onEscapeRef.current);
        if (hide) hideWindow().catch(() => {});
        return;
      }
      if (searchPendingRef.current && isPreviewOpenRef?.current && isPreviewAction(action)) return;
      // In the preview, keys act on the clip it shows, not on the list's selected one.
      if (isPreviewOpenRef?.current && onPreviewActionRef.current && isPreviewAction(action)) {
        return onPreviewActionRef.current(action);
      }
      // Alt+G in the preview tags the previewed clip, not the list's selected one.
      if (action === "tags" && isPreviewOpenRef?.current) {
        onEditPreviewTagsRef.current?.();
        return;
      }
      // Space closes the preview, whatever the list shows by now (the previewed clip may
      // have left a filter). Under any other layer it does nothing.
      if (action === "space" && isPreviewOpenRef?.current && onPreviewActionRef.current) {
        onPreviewActionRef.current("close");
        return;
      }
      // Alt+T closes an open Transform menu instead of opening one for the list selection.
      if (action === "transform" && hasActiveOverlayRef?.current) {
        onCloseTransformRef.current?.();
        return;
      }
      if (
        hasActiveOverlayRef?.current &&
        !(isPreviewOpenRef?.current && (action === "enter" || action === "copy"))
      )
        return;
      const currentItems = itemsRef.current;
      const idx = selectedIndexRef.current;
      if (action.startsWith("search:") || (action === "space" && searchInput()?.value)) {
        if (document.querySelector(POPUP_SELECTOR)) return;
        const text = action === "space" ? " " : action.slice("search:".length);
        flushSync(() => startSearch(text, false));
        return;
      }
      if (action === "enter") {
        if (tabTarget.current === document.activeElement && isControl(tabTarget.current)) return;
        return pressEnter(true);
      }
      if (action.startsWith("quick-select-") && !document.querySelector(POPUP_SELECTOR)) {
        return pressEnter(true, Number(action.slice("quick-select-".length)));
      }
      if (action === "tag-filter") {
        // A pin or follow shortcut saved on Ctrl+G before it opened the tag filter keeps it.
        const ctrlG = (p: ParsedShortcut | null) =>
          !!p && p.ctrl && !p.alt && !p.shift && !p.meta && p.code === "KeyG";
        if (ctrlG(parsedPinWindowRef.current)) onTogglePinWindowRef.current?.();
        else if (ctrlG(parsedFollowCursorRef.current)) onToggleFollowCursorRef.current?.();
        else onOpenTagFilterRef.current?.();
        return;
      }
      if (action === "pin" && parsedPinWindowRef.current) return onTogglePinWindowRef.current?.();
      if (action === "follow" && parsedFollowCursorRef.current)
        return onToggleFollowCursorRef.current?.();
      if (action === "help") {
        activateForOverlay();
        return startSearch("?");
      }
      if (searchPendingRef.current || !currentItems[idx]) return;

      switch (action) {
        case "multi-select":
          onToggleMultiSelectRef.current?.(currentItems[idx].id);
          break;
        case "space":
          if (onPreviewRef.current) onPreviewRef.current(currentItems[idx]);
          break;
        case "delete":
          return deleteSelected(currentItems[idx]);
        case "star":
          onStarRef.current(currentItems[idx].id, !currentItems[idx].starred);
          break;
        case "transform":
          if (onTransformRef.current) onTransformRef.current(currentItems[idx]);
          break;
        case "tags":
          if (onEditTagsRef.current) onEditTagsRef.current(currentItems[idx]);
          break;
        case "copy":
          if (onCopyRef.current) onCopyRef.current(currentItems[idx]);
          break;
      }
    };

    cleanups.push(() => {
      delete window.__beetrootNav;
      delete window.__beetrootAction;
    });

    return () => cleanups.forEach((fn) => fn());
  }, [
    hasActiveOverlayRef,
    isPreviewOpenRef,
    cancelDeferredEnter,
    pressEnter,
    openSelectedMenu,
    deleteSelected,
  ]);
}
