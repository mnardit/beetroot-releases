import { memo, useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  IconStar,
  IconEye,
  IconWand,
  IconExternalLink,
  IconFolderOpen,
  IconTextScan2,
  IconSparkles,
  IconTrash,
  IconWorld,
  IconClipboardCopy,
  IconCopy,
  IconTag,
  IconEyeOff,
} from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ContextMenuItem, ContextMenuList } from "./ContextMenuList";
import type { ClipboardEntry } from "../types/clipboard";
import type { CustomAIPrompt } from "../lib/settings";
import type { AIConfig } from "../lib/openai";
import { getPromptLabel } from "../lib/settings";
import { getActiveModel, isAIReady } from "../lib/openai";
import { useTranslation } from "../lib/i18n";
import { extractUrls } from "../lib/content-detect";
import { isLikelySecret } from "../lib/secrets";
import { dbGetItem, readImageBase64 } from "../lib/tauri";
import type { SubmitJobParams } from "../lib/tauri";
import { useContentType } from "../hooks/useContentType";
import { getAppDisplayName } from "../lib/appNames";
import { excludedAppLabel, isExcludedApp } from "../lib/excludedApps";
import type { AppIconData } from "../hooks/useAppIcons";
import { exeFileForSource } from "../lib/knownApps";
import { getMimeFromPath } from "../lib/image-utils";

interface ContextMenuProps {
  x: number;
  y: number;
  item: ClipboardEntry;
  onClose: () => void;
  onStar: (id: number, starred: boolean) => void;
  onDelete: (item: ClipboardEntry) => void;
  onPreview: (item: ClipboardEntry) => void;
  onOpenInViewer?: (item: ClipboardEntry) => void;
  onShowInExplorer?: (path: string) => void;
  onTransform?: (item: ClipboardEntry) => void;
  onPaste?: (item: ClipboardEntry) => void;
  onCopy?: (item: ClipboardEntry) => void;
  onOcr?: (item: ClipboardEntry) => void;
  onEditTags?: (item: ClipboardEntry) => void;
  /** Stop storing clips from this executable. */
  /** `exeFile` is the program file to exclude, `sourceApp` the clip's source key. */
  onExcludeApp?: (exeFile: string, sourceApp: string) => void;
  /** Program files already excluded; their clips get no exclude action. */
  excludedApps?: string[];
  /** OS display names, for apps outside the built-in name list. */
  appIcons?: Record<string, AppIconData>;
  isCopyOnly?: boolean;
  quickAccessPrompts?: CustomAIPrompt[];
  aiConfig?: AIConfig;
  submitJob?: (params: SubmitJobParams) => Promise<number | null>;
  onError: (message: string) => void;
}

export const ContextMenu = memo(function ContextMenu({
  x,
  y,
  item,
  onClose,
  onStar,
  onDelete,
  onPreview,
  onOpenInViewer,
  onShowInExplorer,
  onPaste,
  onCopy,
  onTransform,
  onOcr,
  onEditTags,
  onExcludeApp,
  excludedApps,
  appIcons,
  isCopyOnly,
  quickAccessPrompts,
  aiConfig,
  submitJob,
  onError,
}: ContextMenuProps) {
  const t = useTranslation();
  // Only a source whose program file is known can be excluded; a display name is never guessed.
  const sourceExe = item.source_app !== "AI" ? exeFileForSource(item.source_app) : undefined;
  const excludeExe =
    sourceExe && !isExcludedApp(sourceExe, excludedApps ?? []) ? sourceExe : undefined;
  const restoreFocusRef = useRef(true);
  const shouldRestoreFocus = useCallback(() => restoreFocusRef.current, []);
  const [isExiting, setIsExiting] = useState(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (exitTimer.current !== null) clearTimeout(exitTimer.current);
    },
    [],
  );

  const handleClose = useCallback(() => {
    if (exitTimer.current !== null) return;
    setIsExiting(true);
    exitTimer.current = setTimeout(onClose, 100);
  }, [onClose]);

  function openOverlay(open: (item: ClipboardEntry) => void) {
    restoreFocusRef.current = false;
    onClose();
    open(item);
  }

  const { isImage, contentType } = useContentType(item);
  const urls = useMemo(
    () => (contentType === "url" ? extractUrls(item.content) : []),
    [contentType, item.content],
  );

  const matchingPrompts = useMemo(() => {
    if (!quickAccessPrompts) return [];
    // A masked credential is not offered to AI prompts (they send the text to a provider).
    if (!isImage && (item.sensitive || isLikelySecret(item.content))) return [];
    const promptType = isImage ? "image" : "text";
    return quickAccessPrompts.filter((p) => (p.type || "text") === promptType);
  }, [quickAccessPrompts, isImage, item.content, item.sensitive]);

  return (
    <ContextMenuList
      x={x}
      y={y}
      label={t("preview.actions")}
      exiting={isExiting}
      shouldRestoreFocus={shouldRestoreFocus}
      onClose={handleClose}
    >
      {!isCopyOnly && onPaste && (
        <ContextMenuItem
          icon={<IconClipboardCopy />}
          label={t("ctx.paste")}
          shortcut="Enter"
          onClick={() => {
            onPaste(item);
            handleClose();
          }}
        />
      )}
      {onCopy && (
        <ContextMenuItem
          icon={<IconCopy />}
          label={t("ctx.copy")}
          shortcut="Ctrl+C"
          onClick={() => {
            onCopy(item);
            handleClose();
          }}
        />
      )}
      <ContextMenuItem
        icon={<IconStar />}
        label={item.starred ? t("ctx.unpin") : t("ctx.pin")}
        shortcut="Alt+S"
        onClick={() => {
          onStar(item.id, !item.starred);
          handleClose();
        }}
      />
      {onEditTags && (
        <ContextMenuItem
          icon={<IconTag />}
          label={t("ctx.tags")}
          shortcut="Alt+G"
          onClick={() => openOverlay(onEditTags)}
        />
      )}
      <ContextMenuItem
        icon={<IconEye />}
        label={t("ctx.preview")}
        shortcut="Space"
        onClick={() => openOverlay(onPreview)}
      />
      {onTransform && (
        <ContextMenuItem
          icon={<IconWand />}
          label={t("ctx.transform")}
          shortcut="Alt+T"
          onClick={() => openOverlay(onTransform)}
        />
      )}
      {isImage && onOpenInViewer && (
        <ContextMenuItem
          icon={<IconExternalLink />}
          label={t("ctx.openInViewer")}
          onClick={() => {
            onOpenInViewer(item);
            handleClose();
          }}
        />
      )}
      {isImage && item.image_path && onShowInExplorer && (
        <ContextMenuItem
          icon={<IconFolderOpen />}
          label={t("ctx.showInExplorer")}
          onClick={() => {
            onShowInExplorer(item.image_path!);
            handleClose();
          }}
        />
      )}
      {isImage && onOcr && (
        <ContextMenuItem
          icon={<IconTextScan2 />}
          label={t("ctx.ocr")}
          onClick={() => {
            onOcr(item);
            handleClose();
          }}
        />
      )}
      {urls.length > 0 && (
        <ContextMenuItem
          icon={<IconWorld />}
          label={t("ctx.openUrl")}
          onClick={async () => {
            handleClose();
            try {
              // Search results may contain only the first 200 characters.
              const full = await dbGetItem(item.id);
              const url = extractUrls(full.content)[0];
              if (url) await openUrl(url);
              else onError(t("toast.loadFailed"));
            } catch {
              onError(t("toast.loadFailed"));
            }
          }}
        />
      )}
      {matchingPrompts.length > 0 && submitJob && aiConfig && isAIReady(aiConfig) && (
        <>
          <div className="context-menu__separator" role="separator" />
          {matchingPrompts.map((p) => (
            <ContextMenuItem
              key={p.id}
              icon={<IconSparkles />}
              label={getPromptLabel(p, t)}
              onClick={async () => {
                let full: ClipboardEntry;
                try {
                  full = await dbGetItem(item.id);
                } catch {
                  onError(t("toast.loadFailed"));
                  handleClose();
                  return;
                }
                // The list holds only the start of a long clip: check the whole of it.
                if (full.content_type !== "image" && isLikelySecret(full.content)) {
                  onError(t("toast.revealToTransform"));
                  handleClose();
                  return;
                }
                let inputText = full.content;
                let imageBase64: string | undefined;
                let imageMime: string | undefined;

                if (full.content_type === "image" && full.image_path) {
                  try {
                    imageBase64 = await readImageBase64(full.image_path);
                    imageMime = getMimeFromPath(full.image_path);
                    inputText = "";
                  } catch {
                    onError(t("toast.loadFailed"));
                    handleClose();
                    return;
                  }
                } else if (full.content_type === "image") {
                  // Image clip without image_path — can't process
                  onError(t("toast.loadFailed"));
                  handleClose();
                  return;
                }

                try {
                  await submitJob({
                    provider: aiConfig!.provider,
                    model: getActiveModel(aiConfig!),
                    endpoint: aiConfig!.provider === "local" ? aiConfig!.localEndpoint : undefined,
                    prompt: p.prompt,
                    promptName: getPromptLabel(p, t),
                    inputText,
                    imageBase64,
                    imageMime,
                  });
                } finally {
                  handleClose();
                }
              }}
            />
          ))}
        </>
      )}
      {onExcludeApp && excludeExe && (
        <>
          <div className="context-menu__separator" role="separator" />
          <ContextMenuItem
            icon={<IconEyeOff />}
            label={t("ctx.excludeApp", {
              app: excludedAppLabel(
                excludeExe,
                item.source_app!,
                getAppDisplayName(item.source_app, appIcons),
              ),
            })}
            onClick={() => {
              onExcludeApp(excludeExe, item.source_app!);
              handleClose();
            }}
          />
        </>
      )}
      <div className="context-menu__separator" role="separator" />
      <ContextMenuItem
        icon={<IconTrash />}
        label={t("delete")}
        shortcut="Alt+Del"
        danger
        onClick={() => {
          onDelete(item);
          handleClose();
        }}
      />
    </ContextMenuList>
  );
});
