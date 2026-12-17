import { listen } from "@tauri-apps/api/event";
import { flushSync } from "react-dom";
import { useId, useEffect, useLayoutEffect, useRef, useMemo, useState, useCallback } from "react";
import {
  IconX,
  IconAlertCircle,
  IconCheck,
  IconLoader2,
  IconFileText,
  IconPhoto,
  IconExternalLink,
  IconCopy,
  IconSparkles,
  IconPencil,
  IconWand,
  IconTextWrap,
  IconDots,
  IconClipboardCheck,
  IconClipboardText,
  IconBraces,
  IconStar,
  IconStarOff,
  IconEyeOff,
  IconLock,
  IconTrash,
  IconEye,
  IconTag,
} from "@tabler/icons-react";
import "../styles/PreviewPanel.css";
import { PreviewImage } from "./PreviewImage";
import { getImageFormat, useTranslation } from "../lib/i18n";
import { tagColorOf, useTagColors } from "../lib/tagColors";
import { TagDot } from "./TagDot";
import { activateForOverlay } from "../lib/activation";
import type { ClipboardEntry } from "../types/clipboard";
import { useContentType } from "../hooks/useContentType";
import { extractColor, isFilePath } from "../lib/content-detect";
import { detectLanguage } from "../lib/lang-detect";
import { splitHighlightedLines } from "../lib/highlight-lines";
import { selectedTextIn } from "../lib/selection";
import { pushEscapeLayer, useEscapeLayer } from "../lib/escape-layers";
import { PREVIEW_TAB_EVENT } from "../lib/preview-scroll";
import { placeMenu } from "../lib/menu-placement";
import { formatJson } from "../lib/json-view";
import { formatTimeAgo } from "../lib/time-ago";
import { isLikelySecret } from "../lib/secrets";
import { writeText, writeImageBase64 } from "tauri-plugin-clipboard-api";
import { useToast } from "../hooks/useToast";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { readImageBase64 } from "../lib/tauri";
import { suppressedWrite, copyToClipboard } from "../lib/paste";
import { textEntry } from "../lib/clipboard-utils";
import type { OcrResult } from "../hooks/useClipboardActions";
import { Tooltip } from "./Tooltip";
import { Kbd } from "./Kbd";

import type { AppIconData } from "../hooks/useAppIcons";
import { getAppDisplayName } from "../lib/appNames";

// Bound synchronous formatting and highlighting without truncating the displayed clip.
const MAX_CODE_LENGTH = 100 * 1024;
const MAX_CODE_LINES = 1500;
const LANGUAGE_SAMPLE_LENGTH = 4096;

// Tooltip anchors place the icon buttons one level below the bar.
const iconButtonStyle = { inlineSize: "var(--control-sm)", padding: 0 };

interface PreviewPanelProps {
  noFocusKeys?: boolean;
  item: ClipboardEntry;
  onClose: () => void;
  onUpdateNote?: (id: number, note: string) => void | Promise<void>;
  /** The Enter action: paste, or copy when the window is pinned or set to copy only. */
  onPaste?: (item: ClipboardEntry) => void;
  /** Copy the whole clip in the configured format. */
  onCopy?: (item: ClipboardEntry) => void;
  /** Paste (or copy) an HTML clip in the other format than the configured one. */
  onPasteAlternate?: (item: ClipboardEntry) => void;
  /** Star or unstar the clip. */
  onStar?: (item: ClipboardEntry) => void;
  /** Enter copies instead of pasting (pinned window or copy-only setting). */
  isCopyOnly?: boolean;
  /** The configured paste format: decides the label of the alternate format action. */
  pasteFormat?: "plain" | "original";
  /** Keep keyboard transforms in sync with the preview, including masked OCR. */
  onRevealChange?: (revealedId: number | null, blockedId: number | null) => void;
  /** The clip's place in the filtered list, shown as "5 of 23". */
  position?: { index: number; total: number };
  onDelete?: (item: ClipboardEntry) => void;
  onTransform?: (item: ClipboardEntry) => void;
  onOpenInViewer?: (item: ClipboardEntry) => void;
  viewerShortcut?: boolean;
  /** Returns the text of an image for inline preview without adding a clip. */
  onOcr?: (item: ClipboardEntry) => Promise<OcrResult>;
  /** Opens the tag editor for this clip (More menu, Alt+G). */
  onEditTags?: (item: ClipboardEntry) => void;
  /** Shows the clips with this tag: a click on a tag. */
  onFilterTag?: (tag: string) => void;
  appIcons?: Record<string, AppIconData>;
}

export function PreviewPanel({
  noFocusKeys,
  item,
  onClose,
  onUpdateNote,
  onPaste,
  onCopy,
  onPasteAlternate,
  onStar,
  isCopyOnly = false,
  pasteFormat = "plain",
  position,
  onRevealChange,
  onDelete,
  onTransform,
  onOpenInViewer,
  viewerShortcut = true,
  onOcr,
  onEditTags,
  onFilterTag,
  appIcons,
}: PreviewPanelProps) {
  const t = useTranslation();
  const tagColors = useTagColors();
  const { showInfo, showCopy, dismissCopies } = useToast();
  useLayoutEffect(() => {
    dismissCopies();
    return dismissCopies;
  }, [dismissCopies]);
  useRestoreFocus();
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const trapFocus = useFocusTrap(panelRef, "toast-container");
  const { isImage, contentType } = useContentType(item);
  const [imageAttempt, setImageAttempt] = useState(0);
  const [imageSize, setImageSize] = useState<{ id: number; w: number; h: number } | null>(null);
  const imgDimensions = imageSize?.id === item.id ? imageSize : null;
  const isCode = contentType === "code" || contentType === "json";
  const noteInputRef = useRef<HTMLInputElement>(null);
  const [noteState, setNoteState] = useState<"closed" | "editing" | "saving" | "invalid">("closed");
  const noteErrorId = useId();
  const hasNoteBar = !!onUpdateNote;
  const noteExpanded = noteState !== "closed";
  const [localNote, setLocalNote] = useState(item.note);
  const [wrapCode, setWrapCode] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const noteReturnFocus = useRef<HTMLElement | null>(null);
  const cancelNote = useCallback(() => {
    if (noteState === "saving") return;
    setNoteState("closed");
    noteReturnFocus.current?.focus();
  }, [noteState]);
  useEscapeLayer(noteExpanded, cancelNote);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const closeMore = useCallback(() => {
    setMoreOpen(false);
    moreButtonRef.current?.focus();
  }, []);
  // Escape from the keyboard hook (no-focus mode) closes the menu before the preview.
  useLayoutEffect(() => {
    if (moreOpen) return pushEscapeLayer(closeMore);
  }, [moreOpen, closeMore]);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const [morePlacement, setMorePlacement] = useState<React.CSSProperties | null>(null);
  // The menu is placed against the window like the context menu: below its button, or above
  // when there is more room there, scrolling inside the space it gets.
  useLayoutEffect(() => {
    if (!moreOpen) {
      setMorePlacement(null);
      return;
    }
    const button = moreButtonRef.current;
    const menu = moreMenuRef.current;
    if (!button || !menu) return;
    const rect = button.getBoundingClientRect();
    const place = placeMenu(rect, menu.scrollHeight, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    const { right, ...vertical } = place;
    const insetInlineEnd = document.documentElement.dir === "rtl" ? Math.max(8, rect.left) : right;
    setMorePlacement({ position: "fixed", ...vertical, insetInlineEnd });
  }, [moreOpen]);
  useLayoutEffect(() => {
    if (morePlacement) moreMenuRef.current?.querySelector("button")?.focus();
  }, [morePlacement]);
  const [showRawJson, setShowRawJson] = useState(false);
  const [ocr, setOcr] = useState<
    ({ id: number; status: "running" } | (OcrResult & { id: number })) | null
  >(null);
  const ocrState = ocr?.id === item.id ? ocr : null;
  const ocrBusy = ocrState?.status === "running";
  const [showOcrText, setShowOcrText] = useState(true);
  const showingOcrText = isImage && ocrState?.status === "ok" && showOcrText;
  // The toast stack lives outside the dialog so an Undo keeps its timer.
  // Use untransformed layout sizes even during the panel's entrance animation.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const body = bodyRef.current;
    const stack = document.getElementById("toast-container");
    if (!panel || !body || !stack) return;
    const zoom = panel.querySelector<HTMLElement>(".preview-image__controls");
    const bars = panel.querySelectorAll<HTMLElement>(
      ".preview-panel__note, .preview-panel__note-toggle, .settings__error",
    );
    const update = () => {
      const inset = (window.innerHeight - panel.clientHeight) / 2;
      const zoomHeight = zoom?.offsetHeight ?? 0;
      const bottom = Array.from(bars).reduce(
        (sum, bar) => sum + bar.offsetHeight,
        inset + zoomHeight,
      );
      stack.style.setProperty("--toast-inset", bottom + "px");
      stack.style.setProperty("--toast-space", body.clientHeight - zoomHeight + "px");
    };
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    observer.observe(body);
    if (zoom) observer.observe(zoom);
    bars.forEach((bar) => observer.observe(bar));
    update();
    return () => {
      observer.disconnect();
      stack.style.removeProperty("--toast-inset");
      stack.style.removeProperty("--toast-space");
    };
  }, [isImage, showingOcrText, noteState, item.id, imageAttempt, hasNoteBar]);
  // A likely credential stays masked until revealed on purpose, and masks again on the next
  // clip, on close (unmount) and when the window is hidden. The reveal belongs to one clip
  // id, so the next clip is masked from its first render. For an image, the OCR text shown
  // in its place is checked.
  const previewText = showingOcrText ? ocrState.text : isImage ? null : item.content;
  const sensitive = useMemo(() => isLikelySecret(previewText), [previewText]);
  const [revealedId, setRevealedId] = useState<number | null>(null);
  const revealed = revealedId === item.id;
  const setRevealed = (on: boolean) => setRevealedId(on ? item.id : null);
  const masked = sensitive && !revealed;
  const transformBlocked = masked || ocrBusy;
  // Mask again when the window hides (the Rust hide path reports it).
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("window-hidden", () => setRevealedId(null))
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  useLayoutEffect(() => {
    onRevealChange?.(sensitive && revealed ? item.id : null, transformBlocked ? item.id : null);
    return () => onRevealChange?.(null, null);
  }, [onRevealChange, sensitive, revealed, transformBlocked, item.id]);

  // Reset all state when switching to a different item. Wrap is a reading preference and
  // stays while the preview is open.
  useEffect(() => {
    setNoteState("closed");
    setRevealedId(null);
    setLocalNote(item.note);
    setMoreOpen(false);
    setShowOcrText(true);
    const body = bodyRef.current;
    if (body) {
      body.scrollTop = 0;
      body.scrollLeft = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  // Sync localNote when item.note updates from DB (e.g. after save)
  useEffect(() => {
    setLocalNote(item.note);
  }, [item.note]);

  const colorValue = useMemo(
    () => (contentType === "color" ? extractColor(item.content) : null),
    [contentType, item.content],
  );

  // The input owns the draft. Only a successful, explicit save changes the resting note.
  async function saveNote() {
    const input = noteInputRef.current;
    if (!input || !onUpdateNote || noteState === "saving") return;
    const note = input.value.trim();
    setNoteState("saving");
    try {
      await onUpdateNote(item.id, note);
      // A different clip may have opened while the write was pending.
      if (input !== noteInputRef.current) return;
      setLocalNote(note);
      setNoteState("closed");
      noteReturnFocus.current?.focus();
    } catch {
      if (input !== noteInputRef.current) return;
      setNoteState("invalid");
      input.focus();
    }
  }

  // JSON reads formatted by default (minified JSON is one long line); Copy and Paste
  // always use the clip as it was copied.
  const jsonFormatted = useMemo(
    () =>
      contentType === "json" && !isImage && item.content.length <= MAX_CODE_LENGTH
        ? formatJson(item.content)
        : null,
    [contentType, isImage, item.content],
  );
  const displayText = useMemo(() => {
    if (jsonFormatted !== null && !showRawJson) return jsonFormatted;
    return isCode ? item.content.replace(/\r\n?/g, "\n") : item.content;
  }, [jsonFormatted, showRawJson, isCode, item.content]);
  const rawLines = useMemo(
    () => (isCode && !isImage ? displayText.split("\n") : null),
    [isCode, isImage, displayText],
  );
  const highlightSource =
    rawLines && rawLines.length <= MAX_CODE_LINES && displayText.length <= MAX_CODE_LENGTH
      ? displayText
      : null;
  const [highlightResult, setHighlighted] = useState<{
    source: string;
    html: string;
    language: string;
  } | null>(null);
  // Highlighting is async: until it catches up, the result still belongs to the previous item.
  const highlighted = highlightResult?.source === highlightSource ? highlightResult : null;

  useEffect(() => {
    if (highlightSource === null) {
      setHighlighted(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const hljs = (await import("highlight.js/lib/common")).default;
        // Valid JSON needs no language model.
        const lang =
          contentType === "json"
            ? "json"
            : await detectLanguage(highlightSource.slice(0, LANGUAGE_SAMPLE_LENGTH));
        if (cancelled) return;
        const known = lang && hljs.listLanguages().includes(lang);
        // Auto-detection runs every grammar against the entire source.
        if (!known && highlightSource.length > LANGUAGE_SAMPLE_LENGTH) return;
        const result = known
          ? hljs.highlight(highlightSource, { language: lang, ignoreIllegals: true })
          : hljs.highlightAuto(highlightSource);
        if (!cancelled) {
          const language = result.language ?? lang;
          setHighlighted({
            source: highlightSource,
            html: result.value,
            language: hljs.getLanguage(language)?.name ?? language,
          });
        }
      } catch {
        // highlight.js or ML model failed to load, fall back to plain text
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [highlightSource, contentType]);

  // --- Header ---

  const appName = useMemo(() => {
    if (item.source_app === "AI") return t("filter.aiTransform");
    return getAppDisplayName(item.source_app, appIcons);
  }, [item.source_app, appIcons, t]);

  const headerIcon = useMemo(() => {
    if (item.source_app === "AI") {
      return <IconSparkles className="preview-panel__title-icon--ai" aria-hidden="true" />;
    }
    if (item.source_app && appIcons?.[item.source_app]?.iconBase64) {
      return (
        <img
          src={`data:image/png;base64,${appIcons[item.source_app]!.iconBase64}`}
          alt=""
          className="preview-panel__title-icon"
        />
      );
    }
    return isImage ? <IconPhoto aria-hidden="true" /> : <IconFileText aria-hidden="true" />;
  }, [item.source_app, appIcons, isImage]);

  const typeBadge = useMemo(() => {
    if (isImage) return t("item.type.image");
    if (contentType === "json") return t("item.type.json");
    if (isCode) return highlighted?.language || t("item.type.code");
    if (contentType === "url") return t("item.type.url");
    if (contentType === "email") return t("item.type.email");
    if (contentType === "color") return t("item.type.color");
    return t("item.type.text");
  }, [isImage, isCode, contentType, highlighted?.language, t]);

  // --- Line numbers for code ---

  const compact = !!rawLines && rawLines.length > MAX_CODE_LINES;
  const codeView = useMemo(() => {
    if (!rawLines || masked) return null;
    // A single gutter can't follow wrapped lines. Keep large wrapped clips in one text node.
    if (compact && wrapCode) return <code>{displayText}</code>;
    const gutter = compact ? rawLines.map((_, i) => i + 1).join("\n") : null;
    const lines = highlighted
      ? splitHighlightedLines(highlighted.html)
      : compact
        ? [displayText]
        : rawLines;
    return (
      <code>
        {lines.map((line, i) => (
          <span key={i} className="preview-panel__code-line">
            <span
              className="preview-panel__line-number tabular-nums"
              aria-hidden="true"
              data-line={gutter ?? i + 1}
            />
            {highlighted ? (
              <span dangerouslySetInnerHTML={{ __html: line }} />
            ) : (
              <span>{line}</span>
            )}
          </span>
        ))}
      </code>
    );
  }, [rawLines, masked, compact, wrapCode, displayText, highlighted]);

  const metaInfo = useMemo(() => {
    const time = formatTimeAgo(item.last_used || item.created_at);
    if (isImage && imgDimensions) {
      const format = getImageFormat(item.image_path);
      return [`${imgDimensions.w} × ${imgDimensions.h}`, format, time].filter(Boolean).join(" · ");
    }
    if (isImage || sensitive || colorValue) return time;
    if (rawLines) {
      return `${time} · ${rawLines.length} ${t(rawLines.length === 1 ? "preview.line" : "preview.lines")}`;
    }
    const count = item.content.length;
    return `${time} · ${count} ${t(count === 1 ? "preview.char" : "preview.chars")}`;
  }, [isImage, imgDimensions, item, sensitive, colorValue, rawLines, t]);

  const handleImageSize = useCallback(
    (size: { width: number; height: number }) =>
      setImageSize({ id: item.id, w: size.width, h: size.height }),
    [item.id],
  );

  const isHtml = !isImage && !!item.html_content;
  const alternateLabel =
    pasteFormat === "original"
      ? isCopyOnly
        ? t("preview.copyPlain")
        : t("preview.pasteAsPlain")
      : isCopyOnly
        ? t("preview.copyWithFormatting")
        : t("preview.pasteWithFormatting");

  // Extra JSON/sensitive actions and long translations can exceed the standard layout.
  // Tighten spacing first, then drop whole hints before dropping secondary labels.
  const actionsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = actionsRef.current;
    if (!bar) return;
    const fit = () => {
      // Lay out every candidate together, outside the flex flow. Never resize the live
      // toolbar between measurements (and never include an open menu in its width).
      const probes = document.createElement("div");
      probes.inert = true;
      probes.style.cssText = "position:absolute;visibility:hidden;contain:strict;width:0;height:0";
      const candidates = ["", "tight", "labels"].map((mode) => {
        const probe = bar.cloneNode(true) as HTMLElement;
        probe.querySelector('[role="menu"]')?.remove();
        probe.style.inlineSize = "max-content";
        if (mode) probe.dataset.fit = mode;
        else delete probe.dataset.fit;
        probes.append(probe);
        return probe;
      });
      bar.after(probes);
      const available = bar.clientWidth;
      const best = candidates.find((probe) => probe.scrollWidth <= available);
      const mode = best ? best.dataset.fit : "icons";
      probes.remove();
      if (mode === bar.dataset.fit) return;
      if (mode) bar.dataset.fit = mode;
      else delete bar.dataset.fit;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    // Font changes can resize the primary label without resizing the panel.
    const label = bar.querySelector(".preview-panel__action-btn--primary span");
    if (label) observer.observe(label);
    fit();
    return () => observer.disconnect();
  }, [
    isCopyOnly,
    isImage,
    isCode,
    jsonFormatted,
    sensitive,
    revealed,
    onPaste,
    onOpenInViewer,
    onOcr,
    onTransform,
    t,
  ]);

  // --- Handlers ---

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  /** Copy the whole clip: the app's copy path when given, so format and history match. */
  const copyWhole = useCallback(() => {
    if (onCopy) onCopy(item);
    else handleCopy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onCopy, item]);

  const handleCopy = useCallback(async () => {
    try {
      if (isImage && item.image_path) {
        const b64 = await readImageBase64(item.image_path);
        await suppressedWrite(() => writeImageBase64(b64));
      } else {
        await suppressedWrite(() => writeText(item.content));
      }
      showCopy(t("toast.copied"));
    } catch {
      showInfo(t("toast.pasteFailed"));
    }
  }, [isImage, item.image_path, item.content, showCopy, showInfo, t]);

  // OCR shows its text in the preview. A result belongs to the clip it was started on, and
  // is kept for it when the user has moved on, so that clip is not left busy.
  async function handleOcrClick() {
    if (!onOcr || ocrState?.status === "running") return;
    if (ocrState?.status === "ok") {
      setShowOcrText((show) => !show);
      return;
    }
    const id = item.id;
    setOcr({ id, status: "running" });
    const result = await onOcr(item);
    setOcr((current) => (current?.id === id ? { id, ...result } : current));
  }

  async function copyText(text: string) {
    try {
      await copyToClipboard(textEntry(text));
      showCopy(t("toast.copied"));
    } catch {
      showInfo(t("toast.pasteFailed"));
    }
  }

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (
        (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) &&
        !e.target.classList.contains("search-input")
      )
        return;
      if (e.key === "Escape") {
        // The topmost layer closes first: the More menu, note editor, then the preview.
        e.preventDefault();
        if (moreOpen) closeMore();
        else if (noteExpanded) cancelNote();
        else onClose();
        return;
      }
      if (moreOpen) return;
      // Space on a focused button presses it; elsewhere it closes the preview.
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.code === "KeyC" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        // A selection in the preview copies just that; otherwise the whole clip.
        const selected = selectedTextIn(bodyRef.current);
        if (selected) copyText(selected);
        else copyWhole();
        return;
      }
      // Alt alone: Ctrl+Alt is AltGr on many layouts and types a character.
      if (e.code === "KeyG" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && onEditTags) {
        e.preventDefault();
        onEditTags(item);
        return;
      }
      trapFocus(e);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    onClose,
    isImage,
    isCode,
    item,
    onTransform,
    onEditTags,
    trapFocus,
    moreOpen,
    closeMore,
    noteExpanded,
    cancelNote,
  ]);

  // Tab in no-focus mode: take keyboard focus (paste still goes to the app the popup was
  // opened over) and move it to the first control, or the last one for Shift+Tab.
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  useEffect(() => {
    function handleTab(e: Event) {
      const back = (e as CustomEvent<{ back?: boolean }>).detail?.back === true;
      const controls = panelRef.current?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input, [tabindex='0']",
      );
      if (!controls || controls.length === 0) return;
      activateForOverlay();
      setKeyboardFocus(true);
      (back ? controls[controls.length - 1] : controls[0]).focus();
    }
    window.addEventListener(PREVIEW_TAB_EVENT, handleTab);
    return () => window.removeEventListener(PREVIEW_TAB_EVENT, handleTab);
  }, []);

  // Close More dropdown on outside click
  useEffect(() => {
    if (!moreOpen) return;
    function handleClick() {
      setMoreOpen(false);
    }
    window.addEventListener("click", handleClick);
    return () => window.removeEventListener("click", handleClick);
  }, [moreOpen]);

  return (
    <div className="preview-overlay" onClick={onClose}>
      <div
        className={`preview-panel${keyboardFocus ? " preview-panel--keyboard" : ""}`}
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-title"
        aria-owns="toast-container"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="popup-bar preview-panel__header">
          <span className="sr-only" id="preview-title">
            {t("aria.previewPanel")}
          </span>
          <span className="preview-panel__title">
            {headerIcon}
            {appName && (
              <Tooltip text={appName} overflowOnly describe>
                <span className="preview-panel__app" data-tooltip-label>
                  {appName}
                </span>
              </Tooltip>
            )}
            <span className="preview-panel__type-badge">{typeBadge}</span>
            <Tooltip text={metaInfo} overflowOnly describe>
              <span className="preview-panel__meta tabular-nums" data-tooltip-label>
                {metaInfo}
              </span>
            </Tooltip>
          </span>
          {position && position.total > 0 && (
            <span className="preview-panel__position tabular-nums" role="status">
              {t("preview.position", { index: position.index, total: position.total })}
            </span>
          )}
          <Tooltip text={t("close")} shortcut="Esc">
            <button
              type="button"
              className="bar-button bar-button--ghost preview-panel__header-btn"
              onClick={onClose}
              aria-label={t("close")}
            >
              <IconX aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        {item.tags && item.tags.length > 0 && (
          <div
            className="preview-panel__tags"
            role="group"
            aria-label={t("item.tags", { tags: item.tags.join(", ") })}
          >
            {item.tags.map((tag) =>
              onFilterTag ? (
                <Tooltip key={tag} text={t("tags.showClips", { name: tag })} overflowOnly describe>
                  <button
                    type="button"
                    className="preview-panel__tag"
                    aria-label={t("tags.showClips", { name: tag })}
                    onClick={() => onFilterTag(tag)}
                  >
                    <TagDot color={tagColorOf(tagColors, tag)} size={6} />
                    <span data-tooltip-label>{tag}</span>
                  </button>
                </Tooltip>
              ) : (
                <span key={tag} className="preview-panel__tag">
                  <TagDot color={tagColorOf(tagColors, tag)} size={6} />
                  <span>{tag}</span>
                </span>
              ),
            )}
          </div>
        )}

        {/* Action Bar: the Enter action first, then the clip's own actions, then More. */}
        <div
          ref={actionsRef}
          className="popup-bar preview-panel__actions"
          role="toolbar"
          aria-label={t("preview.actions")}
        >
          {onPaste && (
            <button
              type="button"
              className="bar-button preview-panel__action-btn preview-panel__action-btn--primary"
              aria-label={isCopyOnly ? t("ctx.copy") : t("ctx.paste")}
              onClick={() => onPaste(item)}
              aria-keyshortcuts="Enter"
            >
              {isCopyOnly ? (
                <IconCopy aria-hidden="true" />
              ) : (
                <IconClipboardCheck aria-hidden="true" />
              )}
              <span>{isCopyOnly ? t("ctx.copy") : t("ctx.paste")}</span>
              <Kbd aria-hidden>Enter</Kbd>
            </button>
          )}
          {(!isCopyOnly || !onPaste) && (
            <Tooltip text={t("ctx.copy")} shortcut="Ctrl+C">
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={copyWhole}
                aria-label={t("ctx.copy")}
              >
                <IconCopy aria-hidden="true" />
                <span>{t("ctx.copy")}</span>
                <Kbd aria-hidden>Ctrl+C</Kbd>
              </button>
            </Tooltip>
          )}
          {isImage && onOpenInViewer && (
            <Tooltip
              text={t("ctx.openInViewer")}
              shortcut={viewerShortcut && !showingOcrText ? "Alt+O" : undefined}
            >
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={() => onOpenInViewer(item)}
                aria-label={t("ctx.openInViewer")}
              >
                <IconExternalLink aria-hidden="true" />
                <span>{t("ctx.openInViewer")}</span>
              </button>
            </Tooltip>
          )}
          {isImage && onOcr && (
            <Tooltip text={t("preview.ocr")}>
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={handleOcrClick}
                aria-disabled={ocrBusy}
                aria-busy={ocrBusy}
                aria-pressed={showingOcrText}
                aria-label={t("preview.ocr")}
              >
                {ocrBusy ? (
                  <IconLoader2 className="icon-spin" aria-hidden="true" />
                ) : (
                  <IconEye aria-hidden="true" />
                )}
                <span>{t("preview.ocr")}</span>
              </button>
            </Tooltip>
          )}
          {sensitive && (
            <Tooltip text={revealed ? t("preview.hide") : t("preview.reveal")}>
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={() => setRevealed(!revealed)}
                aria-pressed={revealed}
                aria-label={revealed ? t("preview.hide") : t("preview.reveal")}
              >
                {revealed ? <IconEyeOff aria-hidden="true" /> : <IconEye aria-hidden="true" />}
                <span>{revealed ? t("preview.hide") : t("preview.reveal")}</span>
              </button>
            </Tooltip>
          )}
          {onTransform && (
            <Tooltip
              text={isImage ? t("preview.ai") : t("preview.transform")}
              shortcut={transformBlocked ? undefined : "Alt+T"}
            >
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                // Transforms may send the text to an AI service: not while it is masked.
                disabled={transformBlocked}
                aria-disabled={transformBlocked}
                onClick={() => onTransform(item)}
                aria-label={isImage ? t("preview.ai") : t("preview.transform")}
              >
                {isImage ? <IconSparkles aria-hidden="true" /> : <IconWand aria-hidden="true" />}
                <span>{isImage ? t("preview.ai") : t("preview.transform")}</span>
                {!isImage && !transformBlocked && <Kbd aria-hidden>Alt+T</Kbd>}
              </button>
            </Tooltip>
          )}
          {jsonFormatted !== null && (
            <Tooltip text={t("preview.formatted")}>
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={() => setShowRawJson((raw) => !raw)}
                aria-pressed={!showRawJson}
                aria-label={t("preview.formatted")}
              >
                <IconBraces aria-hidden="true" />
                <span>{t("preview.formatted")}</span>
              </button>
            </Tooltip>
          )}
          {isCode && (
            <Tooltip text={t("preview.wrap")}>
              <button
                type="button"
                className="bar-button bar-button--ghost preview-panel__action-btn preview-panel__action-btn--secondary"
                onClick={() => setWrapCode((w) => !w)}
                aria-pressed={wrapCode}
                aria-label={t("preview.wrap")}
              >
                <IconTextWrap aria-hidden="true" />
                <span>{t("preview.wrap")}</span>
              </button>
            </Tooltip>
          )}
          <div className="preview-panel__more-wrap">
            <Tooltip text={t("preview.moreActions")}>
              <button
                type="button"
                ref={moreButtonRef}
                className="bar-button bar-button--ghost preview-panel__action-btn"
                style={iconButtonStyle}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!moreOpen) activateForOverlay();
                  setMoreOpen((o) => !o);
                }}
                aria-label={t("preview.moreActions")}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
              >
                <IconDots aria-hidden="true" />
              </button>
            </Tooltip>
            {moreOpen && (
              <div
                ref={moreMenuRef}
                className="preview-panel__more-menu"
                role="menu"
                aria-label={t("preview.moreActions")}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Escape" || e.key === "Tab") {
                    e.stopPropagation();
                    if (e.key === "Escape") {
                      e.preventDefault();
                      closeMore();
                    } else {
                      // Remove the menu buttons before the trap looks for the last control.
                      flushSync(closeMore);
                      trapFocus(e);
                    }
                    return;
                  }
                  const items = Array.from(e.currentTarget.querySelectorAll("button"));
                  const index = items.indexOf(e.target as HTMLButtonElement);
                  let next: number;
                  if (e.key === "Home") next = 0;
                  else if (e.key === "End") next = items.length - 1;
                  else if (e.key === "ArrowDown") next = (index + 1) % items.length;
                  else if (e.key === "ArrowUp") next = (index + items.length - 1) % items.length;
                  else return;
                  e.stopPropagation();
                  e.preventDefault();
                  items[next]?.focus();
                }}
                onFocus={(e) => {
                  const previous =
                    e.currentTarget.querySelector<HTMLButtonElement>('button[tabindex="0"]');
                  if (previous) previous.tabIndex = -1;
                  e.target.tabIndex = 0;
                }}
                style={morePlacement ?? { visibility: "hidden" }}
                onClick={(e) => e.stopPropagation()}
              >
                {isHtml && onPasteAlternate && (
                  <button
                    type="button"
                    className="preview-panel__more-item"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      closeMore();
                      onPasteAlternate(item);
                    }}
                  >
                    <IconClipboardText aria-hidden="true" />
                    <span className="preview-panel__more-label">{alternateLabel}</span>
                  </button>
                )}
                {onStar && (
                  <button
                    type="button"
                    className="preview-panel__more-item"
                    aria-keyshortcuts="Alt+S"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      closeMore();
                      onStar(item);
                    }}
                  >
                    {item.starred ? (
                      <IconStarOff aria-hidden="true" />
                    ) : (
                      <IconStar aria-hidden="true" />
                    )}
                    <span className="preview-panel__more-label">
                      {item.starred ? t("ctx.unpin") : t("ctx.pin")}
                    </span>
                    <span className="preview-panel__more-shortcut" aria-hidden="true">
                      Alt+S
                    </span>
                  </button>
                )}
                {onEditTags && (
                  <button
                    type="button"
                    className="preview-panel__more-item"
                    aria-keyshortcuts="Alt+G"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      closeMore();
                      onEditTags(item);
                    }}
                  >
                    <IconTag aria-hidden="true" />
                    <span className="preview-panel__more-label">
                      {item.tags?.length ? t("preview.editTags") : t("preview.addTags")}
                    </span>
                    <span className="preview-panel__more-shortcut" aria-hidden="true">
                      Alt+G
                    </span>
                  </button>
                )}
                {onUpdateNote && (
                  <button
                    type="button"
                    className="preview-panel__more-item"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      closeMore();
                      noteReturnFocus.current = moreButtonRef.current;
                      if (noteExpanded) noteInputRef.current?.focus();
                      else setNoteState("editing");
                    }}
                  >
                    <IconPencil aria-hidden="true" />
                    <span className="preview-panel__more-label">
                      {localNote ? t("ctx.editNote") : t("ctx.addNote")}
                    </span>
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    className="preview-panel__more-item preview-panel__more-item--danger"
                    aria-keyshortcuts="Alt+Delete"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      closeMore();
                      onDelete(item);
                    }}
                  >
                    <IconTrash aria-hidden="true" />
                    <span className="preview-panel__more-label">{t("preview.delete")}</span>
                    <span className="preview-panel__more-shortcut" aria-hidden="true">
                      Alt+Del
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Keep the OCR controls above the scrollable content. */}
        {showingOcrText && ocrState?.status === "ok" && (
          <div
            className="popup-bar preview-panel__ocr-bar"
            role="group"
            aria-label={t("preview.ocr")}
          >
            <button
              type="button"
              className="bar-button bar-button--ghost"
              onClick={() => setShowOcrText(false)}
            >
              {t("item.type.image")}
            </button>
            <button
              type="button"
              className="bar-button bar-button--ghost"
              onClick={() => copyText(ocrState.text)}
            >
              <IconCopy aria-hidden="true" />
              {t("preview.copyText")}
            </button>
          </div>
        )}
        {isImage && (ocrState?.status === "empty" || ocrState?.status === "error") && (
          <div className="popup-bar preview-panel__ocr-bar" role="status">
            <span>{ocrState.status === "empty" ? t("toast.ocrEmpty") : t("toast.ocrFailed")}</span>
          </div>
        )}

        {/* Content */}
        <div
          ref={bodyRef}
          role="region"
          dir={rawLines && !masked ? "ltr" : undefined}
          aria-label={showingOcrText ? t("item.type.text") : typeBadge}
          tabIndex={masked || (isImage && !showingOcrText) ? undefined : 0}
          className={`preview-panel__body${isImage && !showingOcrText ? " preview-panel__body--image" : ""}`}
        >
          {masked ? (
            <div className="preview-panel__masked">
              <IconLock aria-hidden="true" />
              <span>{t("preview.sensitive")}</span>
              <span className="preview-panel__masked-dots" aria-hidden="true">
                ••••••••••••
              </span>
            </div>
          ) : showingOcrText && ocrState?.status === "ok" ? (
            <pre dir="auto" className="preview-panel__text preview-panel__ocr-text">
              {ocrState.text}
            </pre>
          ) : isImage ? (
            <PreviewImage
              noFocusKeys={noFocusKeys && !moreOpen && !noteExpanded}
              key={`${item.id}-${imageAttempt}`}
              imagePath={item.image_path!}
              onRetry={() => setImageAttempt((attempt) => attempt + 1)}
              onOpenInViewer={onOpenInViewer && (() => onOpenInViewer(item))}
              viewerShortcut={viewerShortcut && !!onOpenInViewer}
              alt={t("preview.imageAlt")}
              onSize={handleImageSize}
            />
          ) : isCode && rawLines ? (
            <pre
              dir="ltr"
              className={`preview-panel__text preview-panel__text--code${wrapCode ? " preview-panel__text--wrap" : ""}`}
              style={
                {
                  "--gutter-digits": Math.max(2, String(rawLines.length).length),
                } as React.CSSProperties
              }
            >
              {codeView}
            </pre>
          ) : (
            <>
              {colorValue && (
                <div
                  className="preview-panel__color-swatch"
                  style={{ backgroundColor: colorValue }}
                />
              )}
              <pre
                className="preview-panel__text"
                data-content-type={contentType}
                dir={contentType !== "plain" || isFilePath(displayText.trim()) ? "ltr" : "auto"}
              >
                {displayText}
              </pre>
            </>
          )}
        </div>

        {/* Note Footer */}
        {noteState === "invalid" && (
          <div className="settings__error" id={noteErrorId} role="alert">
            <IconAlertCircle aria-hidden />
            <span>{t("error.updateNote")}</span>
          </div>
        )}
        {onUpdateNote &&
          (noteExpanded ? (
            <div
              className="popup-bar preview-panel__note"
              role="group"
              aria-label={t("preview.note")}
            >
              <input
                key={item.id}
                ref={noteInputRef}
                className="preview-panel__note-input"
                type="text"
                placeholder={t("preview.addNote")}
                aria-label={t("preview.note")}
                aria-invalid={noteState === "invalid"}
                aria-describedby={noteState === "invalid" ? noteErrorId : undefined}
                readOnly={noteState === "saving"}
                autoFocus
                defaultValue={localNote ?? ""}
                onChange={() => {
                  if (noteState === "invalid") setNoteState("editing");
                }}
                onFocus={activateForOverlay}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === "Escape") && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (e.key === "Enter") saveNote();
                    else cancelNote();
                  }
                  // Tab stays inside the preview: the window listener skips inputs.
                  trapFocus(e);
                  e.stopPropagation();
                }}
              />
              <Tooltip text={t("save")} shortcut={noteState === "saving" ? undefined : "Enter"}>
                <button
                  type="button"
                  className="bar-button bar-button--ghost"
                  style={iconButtonStyle}
                  aria-label={t("save")}
                  aria-disabled={noteState === "saving"}
                  onClick={saveNote}
                >
                  <IconCheck aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip text={t("cancel")} shortcut={noteState === "saving" ? undefined : "Esc"}>
                <button
                  type="button"
                  className="bar-button bar-button--ghost"
                  style={iconButtonStyle}
                  aria-label={t("cancel")}
                  aria-disabled={noteState === "saving"}
                  onClick={cancelNote}
                >
                  <IconX aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          ) : (
            <Tooltip text={localNote || t("preview.addNoteShort")} overflowOnly describe>
              <button
                type="button"
                className={`preview-panel__note-toggle${localNote ? " preview-panel__note-toggle--has-note" : ""}`}
                aria-label={
                  localNote ? `${t("ctx.editNote")} ${localNote}` : t("preview.addNoteShort")
                }
                onClick={() => {
                  noteReturnFocus.current = panelRef.current;
                  setNoteState("editing");
                }}
              >
                <IconPencil aria-hidden="true" />
                <span data-tooltip-label>{localNote || t("preview.addNoteShort")}</span>
              </button>
            </Tooltip>
          ))}
      </div>
    </div>
  );
}
