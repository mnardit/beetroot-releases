import { useEffect, useRef, useMemo } from "react";
import { IconX } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { displayHotkey } from "../lib/hotkey-utils";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { Kbd } from "./Kbd";
import { Tooltip } from "./Tooltip";
import "../styles/ShortcutsHelp.css";

interface ShortcutsHelpProps {
  onClose: () => void;
  shortcutPinWindow?: string;
  shortcutFollowCursor?: string;
  viewerShortcut?: boolean;
  windowMode?: string;
  pasteMode?: string;
  /** Global hotkeys; one on Ctrl+G takes the key from the tag filter. */
  globalHotkeys?: string[];
}

export function ShortcutsHelp({
  onClose,
  shortcutPinWindow,
  shortcutFollowCursor,
  viewerShortcut = true,
  windowMode,
  pasteMode,
  globalHotkeys = [],
}: ShortcutsHelpProps) {
  // A shortcut saved on Ctrl+G before it opened the tag filter keeps it.
  const ctrlGTaken = [shortcutPinWindow, shortcutFollowCursor, ...globalHotkeys].includes(
    "Ctrl+KeyG",
  );
  const pinDisplay = useMemo(
    () => (shortcutPinWindow ? displayHotkey(shortcutPinWindow) : ""),
    [shortcutPinWindow],
  );
  const followDisplay = useMemo(
    () => (shortcutFollowCursor ? displayHotkey(shortcutFollowCursor) : ""),
    [shortcutFollowCursor],
  );

  const t = useTranslation();
  const copyOnly = windowMode === "pinned" || pasteMode === "copy";
  const shortcuts = useMemo(
    () => [
      {
        keys: "Enter",
        actionKey: copyOnly ? ("shortcuts.copy" as const) : ("shortcuts.paste" as const),
      },
      { keys: "Ctrl+C", actionKey: "shortcuts.copy" as const },
      { keys: "Space", actionKey: "shortcuts.preview" as const },
      { keys: "Alt+T", actionKey: "shortcuts.transform" as const },
      { keys: "Alt+S", actionKey: "shortcuts.pin" as const },
      { keys: "Alt+G", actionKey: "shortcuts.tags" as const },
      { keys: t("shortcuts.tagExample"), actionKey: "shortcuts.tagSearch" as const },
      ...(ctrlGTaken ? [] : [{ keys: "Ctrl+G", actionKey: "shortcuts.tagFilter" as const }]),
      { keys: "Ctrl+Z", actionKey: "undo" as const },
      { keys: "Shift+F10", actionKey: "shortcuts.contextMenu" as const, alternate: "Menu" },
      ...(viewerShortcut ? [{ keys: "Alt+O", actionKey: "ctx.openInViewer" as const }] : []),
      { keys: "Home / End", actionKey: "shortcuts.firstLast" as const },
      { keys: "Alt+Del", actionKey: "shortcuts.deleteItem" as const },
      {
        keys: "Ctrl+1\u20139",
        actionKey: copyOnly ? ("shortcuts.quickCopy" as const) : ("shortcuts.quickPaste" as const),
      },
      { keys: t("shortcuts.ctrlClick"), actionKey: "shortcuts.multiSelect" as const },
      { keys: "Ctrl+Space", actionKey: "shortcuts.multiSelect" as const },
      { keys: t("shortcuts.rightClick"), actionKey: "shortcuts.contextMenu" as const },
      ...(pinDisplay ? [{ keys: pinDisplay, actionKey: "shortcuts.pinWindow" as const }] : []),
      ...(followDisplay
        ? [{ keys: followDisplay, actionKey: "shortcuts.followCursor" as const }]
        : []),
      { keys: "\u2191 \u2193", actionKey: "shortcuts.navigate" as const },
      { keys: "\u2190 \u2192", actionKey: "shortcuts.switchTab" as const },
      { keys: "Esc", actionKey: "shortcuts.closeWindow" as const },
    ],
    [pinDisplay, followDisplay, copyOnly, ctrlGTaken, viewerShortcut, t],
  );
  useRestoreFocus();
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDListElement>(null);
  const trapFocus = useFocusTrap(panelRef);

  useEffect(() => {
    listRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229) return;
      e.stopPropagation();
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        onClose();
        return;
      }
      trapFocus(e);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, trapFocus]);

  return (
    <div className="shortcuts-overlay" onClick={onClose}>
      <div
        className="shortcuts"
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shortcuts__header">
          <h2 id="shortcuts-title" className="shortcuts__title">
            {t("shortcuts.title")}
          </h2>
          <Tooltip text={t("close")} shortcut="Esc">
            <button
              type="button"
              className="bar-button bar-button--ghost shortcuts__close"
              onClick={onClose}
              aria-label={t("close")}
            >
              <IconX stroke={1.5} aria-hidden />
            </button>
          </Tooltip>
        </div>
        <dl className="shortcuts__list" ref={listRef} tabIndex={0}>
          {shortcuts.map((s, i) => (
            <div key={`${i}-${s.keys}`} className="shortcuts__row">
              <dt className="shortcuts__key">
                {s.alternate ? (
                  <Tooltip text={t(s.actionKey)} shortcut={s.alternate}>
                    <Kbd aria-keyshortcuts="Shift+F10 ContextMenu">{s.keys}</Kbd>
                  </Tooltip>
                ) : (
                  <Kbd>{s.keys}</Kbd>
                )}
              </dt>
              <dd className="shortcuts__action">{t(s.actionKey)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
