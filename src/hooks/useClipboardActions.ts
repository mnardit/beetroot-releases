import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { pasteItem, copyToClipboard, PasteInjectionError } from "../lib/paste";
import {
  openImageExternal,
  showInExplorer,
  ocrImage,
  hideWindow,
  dbGetItem,
  showCopyOverlay,
} from "../lib/tauri";
import { textEntry } from "../lib/clipboard-utils";
import { activateForOverlay } from "../lib/activation";
import { OVERLAY_DURATION_MS } from "../lib/settings";
import { createLogger } from "../lib/log";
import type { ClipboardEntry } from "../types/clipboard";
import type { AppSettings } from "../lib/settings";
import type { TFunction } from "../lib/i18n";

const log = createLogger("clipboardActions");

/** Outcome of text recognition on an image clip. */
export type OcrResult = { status: "ok"; text: string } | { status: "empty" } | { status: "error" };

interface UseClipboardActionsDeps {
  settings: AppSettings;
  addItem: (content: string, html?: string, sourceApp?: string, sourceTitle?: string) => void;
  starItem: (id: number, starred: boolean) => Promise<void>;
  touchItem: (id: number) => Promise<void>;
  previewItem: ClipboardEntry | null;
  transformItem: ClipboardEntry | null;
  setPreviewItem: (item: ClipboardEntry | null) => void;
  setTransformItem: (item: ClipboardEntry | null) => void;
  setContextMenu: (menu: { x: number; y: number; item: ClipboardEntry } | null) => void;
  showError: (msg: string) => void;
  showCopy?: (msg: string) => void;
  showInfo: (msg: string, action?: { label: string; onClick: () => void }) => void;
  t: TFunction;
  /** Counts preview requests and closes: a load that is no longer the latest is ignored. */
  previewSeqRef?: React.MutableRefObject<number>;
  /** The clip the preview shows or is loading. */
  previewTargetRef?: React.MutableRefObject<number | null>;
}

export function useClipboardActions(deps: UseClipboardActionsDeps) {
  const {
    settings,
    addItem,
    starItem: starItemDb,
    touchItem,
    previewItem,
    transformItem,
    setPreviewItem,
    setTransformItem,
    setContextMenu,
    showError,
    showInfo,
    showCopy = showInfo,
    t,
  } = deps;
  const [pastingItemId, setPastingItemId] = useState<number | null>(null);
  const pasteRef = useRef<AbortController | null>(null);
  useEffect(() => {
    function cancelPaste() {
      pasteRef.current?.abort();
      pasteRef.current = null;
      setPastingItemId(null);
    }
    window.addEventListener("beetroot-popup-changed", cancelPaste);
    return () => {
      window.removeEventListener("beetroot-popup-changed", cancelPaste);
      pasteRef.current?.abort();
    };
  }, []);
  const localPreviewSeqRef = useRef(0);
  const localPreviewTargetRef = useRef<number | null>(null);
  const previewSeqRef = deps.previewSeqRef ?? localPreviewSeqRef;
  const previewTargetRef = deps.previewTargetRef ?? localPreviewTargetRef;
  const showCopyFeedback = useCallback(
    async (message?: string) => {
      showCopy(message ?? t("toast.copied"));
      if (!settings.showCopiedOverlay) return;
      try {
        // A final focus/modifier guard may reject paste after the popup has hidden.
        if (!(await getCurrentWindow().isVisible())) {
          await showCopyOverlay(
            message ?? t("overlay.copied"),
            settings.overlayPosition,
            OVERLAY_DURATION_MS[settings.overlayDuration],
            settings.overlayAnimation,
          );
        }
      } catch (error) {
        // Clipboard writing already succeeded; feedback failure must not retry it.
        log.warn("Copy-only feedback unavailable", error);
      }
    },
    [
      showCopy,
      t,
      settings.showCopiedOverlay,
      settings.overlayPosition,
      settings.overlayDuration,
      settings.overlayAnimation,
    ],
  );
  const loadItem = useCallback(
    async (id: number, signal?: AbortSignal) => {
      try {
        return await dbGetItem(id);
      } catch {
        if (!signal?.aborted) showError(t("toast.loadFailed"));
        return null;
      }
    },
    [showError, t],
  );

  const handleSelect = useCallback(
    /** `format` overrides the paste format setting (the preview's other-format action). */
    async (item: ClipboardEntry, format?: AppSettings["pasteFormat"]) => {
      if (pasteRef.current) return;
      const generation = window.__beetrootPopup ?? 0;
      const request = new AbortController();
      pasteRef.current = request;
      const stale = () => request.signal.aborted || generation !== (window.__beetrootPopup ?? 0);
      // When pinned (alwaysOnTop), always copy-only — window stays visible
      const autoPaste = settings.pasteMode === "auto" && !settings.alwaysOnTop;
      setPastingItemId(item.id);
      // Brief delay so the visual selection feedback renders before window hides for paste
      if (autoPaste) await new Promise((r) => setTimeout(r, 120));
      try {
        if (stale()) return;
        const fullItem = await loadItem(item.id, request.signal);
        if (stale() || !fullItem) return;
        if (fullItem.content_type === "image" && !fullItem.image_path) return;
        const result = await pasteItem(
          fullItem,
          autoPaste,
          format ?? settings.pasteFormat ?? "plain",
          () => !stale(),
          generation,
        );
        if (!result && stale()) return;
        // Bump last_used so the item moves to the top of the list
        touchItem(item.id);
        if (result?.status === "copied") {
          await showCopyFeedback();
        } else if (settings.alwaysOnTop) {
          // Pinned mode: window stays visible, show toast as feedback
          showCopy(t("toast.copied"));
        } else if (!autoPaste) {
          await hideWindow();
        }
      } catch (error) {
        if (!stale() || error instanceof PasteInjectionError) showError(t("toast.pasteFailed"));
      } finally {
        if (pasteRef.current === request) {
          pasteRef.current = null;
          setPastingItemId(null);
        }
      }
    },
    [
      showError,
      showCopy,
      showCopyFeedback,
      touchItem,
      settings.pasteMode,
      settings.pasteFormat,
      settings.alwaysOnTop,
      loadItem,
      t,
    ],
  );

  const handleCopyToClipboard = useCallback(
    async (item: ClipboardEntry, format?: AppSettings["pasteFormat"]) => {
      try {
        const fullItem = await loadItem(item.id);
        if (!fullItem) return;
        await copyToClipboard(fullItem, format ?? settings.pasteFormat ?? "plain");
        touchItem(item.id);
        showCopy(t("toast.copied"));
      } catch {
        showError(t("toast.pasteFailed"));
      }
    },
    [touchItem, showCopy, showError, settings.pasteFormat, t, loadItem],
  );

  const handleStar = useCallback(
    async (id: number, starred: boolean) => {
      // useDatabase already reports the error. The preview awaits this write
      // before showing the new protection state.
      await starItemDb(id, starred);
      showInfo(starred ? t("toast.pinned") : t("toast.unpinned"));
    },
    [starItemDb, showInfo, t],
  );

  // Loads may finish out of order (fast Down presses) or after the preview closed:
  // only the latest request may change what the preview shows.
  const loadPreview = useCallback(
    async (item: ClipboardEntry) => {
      const seq = ++previewSeqRef.current;
      const shownId = previewItem?.id ?? null;
      previewTargetRef.current = item.id;
      const full = await loadItem(item.id);
      if (seq !== previewSeqRef.current) return;
      if (full) setPreviewItem(full);
      else previewTargetRef.current = shownId;
    },
    [setPreviewItem, previewItem?.id, loadItem, previewSeqRef, previewTargetRef],
  );

  const handlePreview = useCallback(
    async (item: ClipboardEntry) => {
      // Toggle: Space opens preview, second Space on same item closes it
      if (previewItem?.id === item.id) {
        previewSeqRef.current++;
        previewTargetRef.current = null;
        setPreviewItem(null);
      } else {
        // Fetch full content for preview (search results are truncated to 200 chars)
        await loadPreview(item);
      }
    },
    [setPreviewItem, previewItem, loadPreview, previewSeqRef, previewTargetRef],
  );

  const handlePreviewNavigate = loadPreview;

  const handleTransform = useCallback(
    /** `allow` decides on the loaded clip (the list may hold only its start). */
    async (item: ClipboardEntry, allow?: (full: ClipboardEntry) => boolean) => {
      // Allow both text and image clips (vision prompts for images)
      // Toggle: Alt+T opens, second Alt+T on same item closes
      if (transformItem?.id === item.id) {
        setTransformItem(null);
      } else {
        // Always fetch full content — search results are truncated to 200 chars
        const full = await loadItem(item.id);
        if (full && (!allow || allow(full))) setTransformItem(full);
      }
    },
    [setTransformItem, transformItem, loadItem],
  );

  const handleApplyTransform = useCallback(
    async (text: string, sourceItemId?: number) => {
      setTransformItem(null);
      const autoPaste = settings.pasteMode === "auto" && !settings.alwaysOnTop;
      const generation = window.__beetrootPopup ?? 0;
      const current = () => generation === (window.__beetrootPopup ?? 0);
      try {
        const result = await pasteItem(textEntry(text), autoPaste, "plain", current, generation);
        if (!result && !current()) return;
        if (sourceItemId) touchItem(sourceItemId);
        addItem(text); // save transformed text to history
        if (result?.status === "copied") await showCopyFeedback();
        else if (autoPaste) showInfo(t("toast.pasted"));
        else showCopy(t("toast.copied"));
      } catch (error) {
        if (current() || error instanceof PasteInjectionError) showError(t("toast.pasteFailed"));
      }
    },
    [
      setTransformItem,
      touchItem,
      addItem,
      showCopy,
      showInfo,
      showCopyFeedback,
      showError,
      settings.pasteMode,
      settings.alwaysOnTop,
      t,
    ],
  );

  const handleItemContextMenu = useCallback(
    (x: number, y: number, item: ClipboardEntry) => {
      // In no-focus mode the keyboard hook hides the window on Escape and arrows move the
      // list: activate so the menu itself gets its keys (Escape closes only the menu).
      activateForOverlay();
      setContextMenu({ x, y, item });
    },
    [setContextMenu],
  );

  const handleOpenInViewer = useCallback(
    async (item: ClipboardEntry) => {
      if (item.content_type !== "image" || !item.image_path) return;
      try {
        await openImageExternal(item.id);
      } catch {
        showError(t("toast.viewerFailed"));
      }
    },
    [showError, t],
  );

  const handleShowInExplorer = useCallback(
    async (path: string) => {
      try {
        await showInExplorer(path);
      } catch {
        showError(t("toast.explorerFailed"));
      }
    },
    [showError, t],
  );

  // Only the context menu adds a clip. The preview shows the result and has its own Copy.
  const handleOcr = useCallback(
    async (item: ClipboardEntry, fromMenu = true): Promise<OcrResult> => {
      if (item.content_type !== "image" || !item.image_path) return { status: "error" };
      if (fromMenu) showInfo(t("toast.ocrStarted"));
      try {
        const text = await ocrImage(item.image_path);
        const trimmed = text.trim();
        if (!trimmed) {
          if (fromMenu) showInfo(t("toast.ocrEmpty"));
          return { status: "empty" };
        }
        if (fromMenu) {
          addItem(trimmed);
          showInfo(t("toast.ocrSuccess"));
        }
        return { status: "ok", text: trimmed };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (fromMenu) showError(t("toast.ocrFailed") + ": " + msg);
        return { status: "error" };
      }
    },
    [addItem, showInfo, showError, t],
  );

  return {
    pastingItemId,
    showCopyFeedback,
    handleSelect,
    handleCopyToClipboard,
    handleStar,
    handlePreview,
    handlePreviewNavigate,
    handleTransform,
    handleApplyTransform,
    handleItemContextMenu,
    handleOpenInViewer,
    handleShowInExplorer,
    handleOcr,
  };
}
