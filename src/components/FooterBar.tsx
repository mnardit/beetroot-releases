import { activateForOverlay, consumeExpectedFocus } from "../lib/activation";
import { pushEscapeLayer } from "../lib/escape-layers";
import { memo, useLayoutEffect, useCallback, useEffect, useRef, useState } from "react";
import {
  IconHelpCircle,
  IconPlayerPause,
  IconPin,
  IconChevronDown,
  IconCheck,
  IconTrash,
  IconPlayerPlay,
  IconSettings,
  IconFocusCentered,
  IconTag,
  IconX,
} from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import "../styles/Footer.css";
import { Tooltip } from "./Tooltip";
import { Kbd } from "./Kbd";

interface FooterBarProps {
  multiSelectedCount: number;
  separator: string;
  onBatchCopy: (separator: string) => void;
  onBatchDelete: () => void;
  /** Opens the tag editor for the selected clips. */
  onBatchTags?: () => void;
  onCancelSelection: () => void;
  onShowShortcuts: () => void;
  monitorPaused: boolean;
  onTogglePause: () => void;
  onTogglePin: () => void;
  windowMode: "normal" | "pinned" | "follow-cursor";
  pasteMode: "auto" | "copy";
  onToggleFollowCursor: () => void;
  onShowSettings: () => void;
  hasSearchQuery?: boolean;
  isPreviewOpen?: boolean;
  hasTarget?: boolean;
  /** No tag exists yet: end the hint with how to tag a clip. */
  showTagHint?: boolean;
}

const SEP_OPTIONS = [
  { key: "sep.newline", value: "\n" },
  { key: "sep.comma", value: ", " },
  { key: "sep.space", value: " " },
  { key: "sep.tab", value: "\t" },
  { key: "sep.none", value: "" },
] as const;

export const FooterBar = memo(function FooterBar({
  multiSelectedCount,
  separator,
  onBatchCopy,
  onBatchDelete,
  onBatchTags,
  onCancelSelection,
  onShowShortcuts,
  monitorPaused,
  onTogglePause,
  onTogglePin,
  windowMode,
  pasteMode,
  onToggleFollowCursor,
  onShowSettings,
  hasSearchQuery,
  isPreviewOpen,
  hasTarget = true,
  showTagHint,
}: FooterBarProps) {
  const t = useTranslation();
  const isBatch = multiSelectedCount > 0;
  const [showSepMenu, setShowSepMenu] = useState(false);
  if (!isBatch && showSepMenu) setShowSepMenu(false);
  const sepMenuOpen = isBatch && showSepMenu;
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const closeSepMenu = useCallback(() => {
    setShowSepMenu(false);
    triggerRef.current?.focus();
  }, []);

  // Escape from the keyboard hook (no-focus mode) closes the menu, not the window.
  useLayoutEffect(() => {
    if (sepMenuOpen) return pushEscapeLayer(closeSepMenu);
  }, [sepMenuOpen, closeSepMenu]);

  useEffect(() => {
    if (sepMenuOpen && menuRef.current) {
      menuRef.current.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    }
  }, [sepMenuOpen]);

  useEffect(() => {
    if (!sepMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setShowSepMenu(false);
      }
    }
    function dismiss(event: Event) {
      if (event.type === "blur" && consumeExpectedFocus()) return;
      setShowSepMenu(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("blur", dismiss);
    window.addEventListener("beetroot-popup-changed", dismiss);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("beetroot-popup-changed", dismiss);
    };
  }, [sepMenuOpen]);

  const handleSepMenuKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(".sep-menu__item");
      if (!items || items.length === 0) return;

      if (e.key === "Tab") {
        closeSepMenu();
        return;
      }
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeSepMenu();
        return;
      }
      const index = Array.from(items).indexOf(document.activeElement as HTMLButtonElement);
      let next: number;
      switch (e.key) {
        case "Home":
          next = 0;
          break;
        case "End":
          next = items.length - 1;
          break;
        case "ArrowDown":
          next = (index + 1) % items.length;
          break;
        case "ArrowUp":
          next = (index + items.length - 1) % items.length;
          break;
        default:
          return;
      }
      e.preventDefault();
      items[next].focus();
    },
    [closeSepMenu],
  );

  const hintsRef = useRef<HTMLDivElement>(null);
  // The batch and normal footers can have different heights at enlarged type.
  useLayoutEffect(() => {
    const footer = hintsRef.current?.parentElement;
    const stack = document.getElementById("toast-container");
    if (!footer || !stack) return;
    const update = () => stack.style.setProperty("--footer-height", footer.offsetHeight + "px");
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    update();
    return () => {
      observer.disconnect();
      stack.style.removeProperty("--footer-height");
    };
  }, [isBatch]);

  // A long translation or a wider font may need to drop another whole hint.
  useLayoutEffect(() => {
    const strip = hintsRef.current;
    if (!strip) return;
    const hints = Array.from(strip.querySelectorAll<HTMLElement>("[data-priority]")).sort(
      (a, b) => Number(b.dataset.priority) - Number(a.dataset.priority),
    );
    const fit = () => {
      for (const hint of hints) hint.hidden = false;
      strip.classList.remove("footer__hint--tight");
      const available = strip.clientWidth;
      let overflow = strip.scrollWidth - available;
      if (overflow <= 0) return;

      // Read all widths together. Container queries already hide some hints.
      const visible = hints
        .map((hint) => ({ hint, width: hint.getBoundingClientRect().width }))
        .filter(({ width }) => width > 0);
      const style = getComputedStyle(strip);
      const gap = parseFloat(style.columnGap);
      const tightGap = parseFloat(style.getPropertyValue("--sp-8"));
      overflow -= (gap - tightGap) * (visible.length - (isBatch ? 0 : 1));
      strip.classList.add("footer__hint--tight");
      for (const { hint, width } of visible) {
        if (overflow <= 0 || hint.dataset.priority === "1") break;
        hint.hidden = true;
        overflow -= width + tightGap;
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(strip);
    const count = strip.querySelector(".footer__count");
    if (count) observer.observe(count);
    fit();
    return () => observer.disconnect();
  }, [isPreviewOpen, hasTarget, showTagHint, hasSearchQuery, windowMode, pasteMode, isBatch, t]);

  if (isBatch) {
    return (
      <div className="popup-bar footer footer--batch">
        <div className="footer__hint" ref={hintsRef}>
          <span className="footer__count tabular-nums" role="status">
            {t("footer.selectedShort", { count: multiSelectedCount })}
          </span>
          <span data-priority="4">
            <Kbd>{t("shortcuts.ctrlClick")}</Kbd> {t("footer.toggle")}
          </span>
        </div>
        <div className="footer__actions" role="toolbar" aria-label={t("footer.selectionActions")}>
          <div className="footer__paste-wrap">
            <button
              ref={triggerRef}
              className="bar-button footer__batch-btn"
              onClick={() => {
                if (!sepMenuOpen) activateForOverlay();
                setShowSepMenu((v) => !v);
              }}
              aria-label={t("footer.separatorMenu")}
              aria-haspopup="menu"
              aria-expanded={sepMenuOpen}
            >
              {t("paste")}
              <IconChevronDown className="bar-icon-xs" aria-hidden="true" />
            </button>
            {sepMenuOpen && (
              <div
                ref={menuRef}
                className="sep-menu"
                role="menu"
                aria-label={t("footer.separatorMenu")}
                onKeyDown={handleSepMenuKeyDown}
              >
                {SEP_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    className="sep-menu__item"
                    role="menuitemradio"
                    aria-checked={opt.value === separator}
                    tabIndex={opt.value === separator ? 0 : -1}
                    onFocus={(e) => {
                      const current =
                        menuRef.current?.querySelector<HTMLButtonElement>('[tabindex="0"]');
                      if (current) current.tabIndex = -1;
                      e.currentTarget.tabIndex = 0;
                    }}
                    onClick={() => {
                      onBatchCopy(opt.value);
                      closeSepMenu();
                    }}
                  >
                    {t(opt.key)}
                    <IconCheck className="bar-icon-sm" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
          {onBatchTags && (
            <Tooltip text={t("footer.tagsLabel", { count: multiSelectedCount })}>
              <button
                className="bar-button footer__batch-btn footer__batch-btn--tags"
                onClick={onBatchTags}
                aria-label={t("footer.tagsLabel", { count: multiSelectedCount })}
              >
                <IconTag className="bar-icon-sm" aria-hidden="true" />
                <span className="footer__batch-label">{t("ctx.tags")}</span>
              </button>
            </Tooltip>
          )}
          <Tooltip text={t("delete")}>
            <button
              className="bar-button footer__batch-btn footer__batch-btn--danger"
              aria-label={t("delete")}
              onClick={onBatchDelete}
            >
              <IconTrash className="bar-icon-sm" aria-hidden="true" />
              <span className="footer__batch-label">{t("delete")}</span>
            </button>
          </Tooltip>
          <Tooltip text={t("cancel")}>
            <button
              className="bar-button bar-button--ghost footer__batch-btn"
              aria-label={t("cancel")}
              onClick={() => {
                onCancelSelection();
                setShowSepMenu(false);
              }}
            >
              <IconX className="bar-icon-sm footer__batch-icon-only" aria-hidden="true" />
              <span className="footer__batch-label">{t("cancel")}</span>
            </button>
          </Tooltip>
        </div>
      </div>
    );
  }

  const enter = windowMode === "pinned" || pasteMode === "copy" ? t("ctx.copy") : t("paste");
  return (
    <div className="popup-bar footer">
      <div className="footer__hint" ref={hintsRef}>
        {isPreviewOpen ? (
          <>
            <span data-priority="2">
              <Kbd>Space</Kbd> {t("close")}
            </span>
            <span data-priority="1">
              <Kbd>Enter</Kbd> {enter}
            </span>
            <span data-priority="3">
              <Kbd>Ctrl+C</Kbd> {t("ctx.copy")}
            </span>
          </>
        ) : hasTarget ? (
          <>
            <span data-priority="3">
              <Kbd>↑↓</Kbd> {t("footer.navigate")}
            </span>
            <span data-priority="1">
              <Kbd>Enter</Kbd> {enter}
            </span>
            {!(hasSearchQuery && windowMode === "pinned") && (
              <span data-priority="2">
                <Kbd>Space</Kbd> {t("ctx.preview")}
              </span>
            )}
            {showTagHint ? (
              <span data-priority="4">
                <Kbd>Alt+G</Kbd> {t("footer.tagHintAction")}
              </span>
            ) : (
              <>
                <span data-priority="4">
                  <Kbd>Alt+T</Kbd> {t("ctx.transform")}
                </span>
                <span data-priority="5">
                  <Kbd>Esc</Kbd> {t("close")}
                </span>
              </>
            )}
          </>
        ) : null}
      </div>
      <div className="footer__actions" role="toolbar" aria-label={t("footer.window")}>
        <Tooltip text={t("footer.shortcuts")} shortcut="?">
          <button
            className="bar-button bar-button--ghost footer__help"
            onClick={onShowShortcuts}
            aria-label={t("footer.shortcuts")}
            aria-haspopup="dialog"
          >
            <IconHelpCircle aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip text={monitorPaused ? t("footer.resumeMonitor") : t("footer.pauseMonitor")}>
          <button
            className={`bar-button bar-button--ghost footer__pause ${monitorPaused ? "footer__pause--active" : ""}`}
            onClick={onTogglePause}
            aria-label={monitorPaused ? t("footer.resumeMonitor") : t("footer.pauseMonitor")}
          >
            {monitorPaused ? (
              <IconPlayerPlay aria-hidden="true" />
            ) : (
              <IconPlayerPause aria-hidden="true" />
            )}
          </button>
        </Tooltip>
        <Tooltip text={t("footer.pinWindow")}>
          <button
            className={`bar-button bar-button--ghost footer__pin ${windowMode === "pinned" ? "footer__pin--active" : ""}`}
            aria-pressed={windowMode === "pinned"}
            onClick={onTogglePin}
            aria-label={t("footer.pinWindow")}
          >
            <IconPin aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip text={t("footer.followCursorOn")}>
          <button
            className={`bar-button bar-button--ghost footer__follow-cursor ${windowMode === "follow-cursor" ? "footer__follow-cursor--active" : ""}`}
            aria-pressed={windowMode === "follow-cursor"}
            onClick={onToggleFollowCursor}
            aria-label={t("footer.followCursorOn")}
          >
            <IconFocusCentered aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip text={t("footer.settings")}>
          <button
            className="bar-button bar-button--ghost footer__settings"
            onClick={onShowSettings}
            aria-label={t("footer.settings")}
            aria-haspopup="dialog"
          >
            <IconSettings aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
});
