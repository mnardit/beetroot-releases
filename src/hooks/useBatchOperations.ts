import { useState, useCallback, useMemo, useRef } from "react";
import { MAX_TEXT_SIZE } from "../lib/constants";
import type { AppSettings } from "../lib/settings";
import { pasteItem, PasteInjectionError } from "../lib/paste";
import { textEntry } from "../lib/clipboard-utils";
import { dbGetItem } from "../lib/tauri";
import type { ClipboardEntry } from "../types/clipboard";
import type { TFunction } from "../lib/i18n";

interface UseBatchOperationsDeps {
  filtered: ClipboardEntry[];
  settings?: Pick<AppSettings, "pasteMode" | "alwaysOnTop" | "windowMode">;
  hideGenerationRef?: React.RefObject<number>;
  onCopied?: (message?: string) => Promise<void>;
  deleteClips: (ids: number[]) => Promise<boolean>;
  showCopy?: (msg: string) => void;
  showInfo: (msg: string, action?: { label: string; onClick: () => void }) => void;
  showError: (msg: string) => void;
  t: TFunction;
}

export function useBatchOperations(deps: UseBatchOperationsDeps) {
  const { filtered, deleteClips, showInfo, showError, t, settings, hideGenerationRef, onCopied } =
    deps;
  const { showCopy = showInfo } = deps;
  const autoPaste =
    settings?.pasteMode === "auto" && !settings.alwaysOnTop && settings.windowMode !== "pinned";
  const copying = useRef(false);
  const [batchSeparator, setBatchSeparator] = useState("\n");
  const [selectedIds, setMultiSelected] = useState<Set<number>>(new Set());
  // Batch actions touch only what the user can see; a filter hides clips without deselecting them.
  const multiSelected = useMemo(
    () => new Set(filtered.filter((i) => selectedIds.has(i.id)).map((i) => i.id)),
    [filtered, selectedIds],
  );

  const handleToggleMultiSelect = useCallback((id: number) => {
    setMultiSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleBatchDelete = useCallback(async () => {
    const ids = [...multiSelected];
    if (!ids.length || !(await deleteClips(ids))) return false;
    // Keep hidden selections and any new selection made while the write was pending.
    setMultiSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    return true;
  }, [multiSelected, deleteClips]);

  const handleBatchCopy = useCallback(
    async (separator: string) => {
      setBatchSeparator(separator);
      if (copying.current || !multiSelected.size) return;
      const hideGeneration = hideGenerationRef?.current;
      const popupGeneration = window.__beetrootPopup ?? 0;
      const isCurrent = () =>
        hideGeneration === hideGenerationRef?.current &&
        popupGeneration === (window.__beetrootPopup ?? 0);
      const selected = filtered.filter((i) => multiSelected.has(i.id) && i.content_type === "text");
      const image =
        !selected.length && multiSelected.size === 1
          ? filtered.find((i) => multiSelected.has(i.id))
          : undefined;
      if (!selected.length && !image) {
        showInfo(t("toast.oneImage"));
        return;
      }
      if (image && !image.image_path) {
        showError(t("toast.loadFailed"));
        return;
      }
      copying.current = true;
      let writing = false;
      try {
        const encoder = new TextEncoder();
        let bytes = encoder.encode(separator).length * Math.max(0, selected.length - 1);
        const texts: string[] = [];
        // Keep IPC and memory bounded. Promise.all preserves display order within each group.
        for (let i = 0; i < selected.length; i += 4) {
          const rows = await Promise.all(
            selected.slice(i, i + 4).map((item) => dbGetItem(item.id)),
          );
          if (!isCurrent()) return;
          for (const row of rows) {
            bytes += encoder.encode(row.content).length;
            if (row.content_type !== "text" || bytes > MAX_TEXT_SIZE) {
              showError(t("toast.loadFailed"));
              return;
            }
            texts.push(row.content);
          }
        }
        writing = true;
        const result = await pasteItem(
          image ?? textEntry(texts.join(separator)),
          autoPaste,
          "plain",
          isCurrent,
          popupGeneration,
        );
        // Native paste can hide this popup before it returns. Leave a reopened popup alone.
        if (!result && !isCurrent()) return;
        if ((window.__beetrootPopup ?? 0) > popupGeneration + 1) return;
        setMultiSelected((prev) => {
          const next = new Set(prev);
          for (const id of multiSelected) next.delete(id);
          return next;
        });
        const count = image ? 1 : texts.length;
        const skipped = multiSelected.size - count;
        if (result?.status === "pasted") {
          showInfo(
            t(skipped ? "toast.pastedItemsSkipped" : "toast.pastedItems", { count, skipped }),
          );
        } else {
          const message = skipped ? t("toast.copiedItemsSkipped", { count, skipped }) : undefined;
          if (result?.status === "copied" && onCopied) await onCopied(message);
          else showCopy(message ?? t("toast.copied"));
        }
      } catch (error) {
        if (isCurrent() || error instanceof PasteInjectionError)
          showError(t(writing ? "toast.pasteFailed" : "toast.loadFailed"));
      } finally {
        copying.current = false;
      }
    },
    [
      filtered,
      multiSelected,
      autoPaste,
      hideGenerationRef,
      onCopied,
      showCopy,
      showInfo,
      showError,
      t,
    ],
  );

  return {
    batchSeparator,
    multiSelected,
    setMultiSelected,
    handleToggleMultiSelect,
    handleBatchDelete,
    handleBatchCopy,
  };
}
