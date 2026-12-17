import {
  useState,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  type SetStateAction,
} from "react";
import { setDocumentLanguage } from "../lib/direction";
import { updateNote } from "../lib/db";
import { useDeleteHistory } from "./useDeleteHistory";
import { useDatabase } from "./useDatabase";
import { useClipboardMonitor } from "./useClipboardMonitor";
import { useWindowVisibility } from "./useWindowVisibility";
import { POPUP_SELECTOR, useKeyboardNav, type PreviewAction } from "./useKeyboardNav";
import { useUpdater } from "./useUpdater";
import { useSearchAndFilter } from "./useSearchAndFilter";
import { useAppIcons } from "./useAppIcons";
import { useOnboarding } from "./useOnboarding";
import { useClipboardActions } from "./useClipboardActions";
import { useBatchOperations } from "./useBatchOperations";
import { useWindowPosition } from "./useWindowPosition";
import { usePreferredWindowSize } from "./usePreferredWindowSize";
import { usePlainTextHotkey } from "./usePlainTextHotkey";
import { useBackgroundJobs } from "./useBackgroundJobs";
import type { JobCompletedPayload } from "./useBackgroundJobs";
import { copyToClipboard } from "../lib/paste";
import { dialogActive } from "../lib/dialogState";
import { activateForOverlay } from "../lib/activation";
import { tagKey } from "../lib/tags";
import { selectedTextIn } from "../lib/selection";
import { isLikelySecret } from "../lib/secrets";
import { closeTopEscapeLayer } from "../lib/escape-layers";
import { textEntry } from "../lib/clipboard-utils";
import { listen } from "@tauri-apps/api/event";
import {
  CLOUD_PROVIDERS,
  type CloudProvider,
  acquireAutostart,
  loadSettings,
  saveSettings,
  FONT_SIZE_PX,
  resolveUIFontFamily,
  resolveCodeFontFamily,
  OVERLAY_DURATION_MS,
  type AppSettings,
} from "../lib/settings";
import { applyTheme, watchSystemTheme } from "../lib/themes";
import {
  changeHotkey,
  checkRecoveryNotice,
  confirmNoFocus,
  dbGetItem,
  disableAutostart,
  enableAutostart,
  getOsBuild,
  getApiKeyStatus,
  isAutostartEnabled,
  isIsolatedBuild,
  setNoFocusView,
  setWindowMode,
  setWindowPosition,
  showCopyOverlay,
  dbListTags,
} from "../lib/tauri";
import { tagColorMap, type TagColorMap } from "../lib/tagColors";
import { useToast } from "./useToast";
import { createLogger } from "../lib/log";
import { createTranslator, loadLanguage, type TranslationDictionary } from "../lib/i18n";
import { TYPE_FILTER_VALUES, type TypeFilter } from "../types/clipboard";
import type { ClipboardEntry } from "../types/clipboard";

import type { AIConfig } from "../lib/openai";
import { migrateSecretsFromLocalStorage } from "../lib/secrets-migration";
import {
  MAX_EXCLUDED_APPS,
  canExcludeMore,
  excludedAppLabel,
  isExcludedApp,
  normalizeExeName,
} from "../lib/excludedApps";
import { loadKnownApps } from "../lib/knownApps";
import { getAppDisplayName } from "../lib/appNames";

const log = createLogger("app");
const LAST_FILTER_KEY = "beetroot_last_type_filter";
/** Set once a clip has been tagged so the footer hint stays dismissed. */
const TAG_HINT_DONE_KEY = "beetroot_tag_hint_done";

function rememberedTypeFilter(): TypeFilter {
  const saved = localStorage.getItem(LAST_FILTER_KEY);
  return TYPE_FILTER_VALUES.find((filter) => filter === saved) ?? "all";
}

export function useAppState() {
  const [selState, setSelState] = useState({ index: 0, resetKey: "", version: 0 });
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const settingsRef = useRef(settings);
  const [keyStatuses, setKeyStatuses] = useState<Record<CloudProvider, boolean>>({
    openai: false,
    gemini: false,
    anthropic: false,
    deepseek: false,
  });
  const [keysReady, setKeysReady] = useState(false);
  const [keysError, setKeysError] = useState(false);
  const [keyRetry, setKeyRetry] = useState(0);
  const retryKeyMigration = useCallback(() => {
    setKeysError(false);
    setKeyRetry((n) => n + 1);
  }, []);
  const refreshKeyStatuses = useCallback(async () => {
    const statuses = await Promise.all(CLOUD_PROVIDERS.map(getApiKeyStatus));
    setKeyStatuses(
      Object.fromEntries(
        CLOUD_PROVIDERS.map((provider, index) => [provider, statuses[index]]),
      ) as Record<CloudProvider, boolean>,
    );
  }, []);
  const aiConfig: AIConfig = useMemo(
    () => ({
      provider: settings.aiProvider,
      hasKey: keyStatuses,
      openaiModel: settings.openaiModel,
      geminiModel: settings.geminiModel,
      anthropicModel: settings.anthropicModel,
      deepseekModel: settings.deepseekModel,
      localEndpoint: settings.localEndpoint,
      localModel: settings.localModel,
    }),
    [
      settings.aiProvider,
      settings.openaiModel,
      settings.geminiModel,
      settings.anthropicModel,
      settings.deepseekModel,
      settings.localEndpoint,
      settings.localModel,
      keyStatuses,
    ],
  );
  const [monitorPaused, setMonitorPaused] = useState(false);
  const [isNoFocus, setIsNoFocus] = useState(false);
  const [noFocusGeneration, setNoFocusGeneration] = useState(0);
  const [newItemId, setNewItemId] = useState<number | null>(null);
  const prevItemsRef = useRef<ClipboardEntry[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const { showError, showInfo, showCopy = showInfo, dismiss: dismissToast } = useToast();
  const { refreshKey, bump, addItem, addImageItem, starItem, touchItem } = useDatabase(
    settings.maxHistorySize,
    showError,
    settings.autoDeleteDays,
  );

  // --- Sub-hooks ---

  const search = useSearchAndFilter(
    settings.maxHistorySize,
    refreshKey,
    settings.rememberTypeFilter ? rememberedTypeFilter : "all",
  );

  // Search and the filter recognise every tag, including tags with no clips.
  const [tagNames, setTagNames] = useState<string[]>([]);
  const tagKeys = useMemo(() => new Set(tagNames.map(tagKey)), [tagNames]);
  const [tagColors, setTagColors] = useState<TagColorMap>(() => new Map());
  useEffect(() => {
    let live = true;
    dbListTags()
      .then((tags) => {
        if (!live) return;
        setTagNames(tags.map((tag) => tag.name));
        setTagColors(tagColorMap(tags));
      })
      .catch((e) => log.warn("failed to read tags", e));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  const {
    query,
    setQuery,
    searchMode,
    setSearchMode,
    typeFilter,
    setTypeFilter,
    appFilter,
    setAppFilter,
    appCounts,
    appLastUsed,
    tagFilter,
    setTagFilter,
    tagCounts: searchTagCounts,
    filtered,
    matchMap,
    titleMatchMap,
    noteMatchMap,
    filterCounts,
    hasImages,
    hasNotes,
    regexError,
  } = search;

  const tagCounts = useMemo(
    () =>
      Object.fromEntries(
        tagNames.map((name) => {
          const count = searchTagCounts[name];
          return [name, typeof count === "number" ? count : 0];
        }),
      ),
    [tagNames, searchTagCounts],
  );

  // The footer suggests Alt+G until a clip is tagged. Tag counts cover every clip only
  // without a search or a narrower tab, so the hint waits for that view.
  const [tagHintDone, setTagHintDone] = useState(
    () => localStorage.getItem(TAG_HINT_DONE_KEY) === "1",
  );
  const hasTaggedClips = Object.values(searchTagCounts).some((count) => count > 0);
  useEffect(() => {
    if (tagHintDone || !hasTaggedClips) return;
    localStorage.setItem(TAG_HINT_DONE_KEY, "1");
    setTagHintDone(true);
  }, [tagHintDone, hasTaggedClips]);
  const showTagHint =
    !tagHintDone &&
    !hasTaggedClips &&
    filtered.length > 0 &&
    !query &&
    typeFilter === "all" &&
    !appFilter &&
    !tagFilter;

  const appIcons = useAppIcons(filtered);

  const [langDict, setLangDict] = useState<TranslationDictionary | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLanguage(settings.language).then((dict) => {
      if (!cancelled) setLangDict(dict);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.language]);

  const t = useMemo(
    () => createTranslator(settings.language, langDict ?? undefined),
    [settings.language, langDict],
  );

  // --- Overlay state (inlined from useOverlays) ---
  const {
    deleteClips: stageDelete,
    undo,
    finishSession,
    canUndo,
  } = useDeleteHistory(settings.windowMode === "pinned", bump, t, search.hideDuringDelete);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    total: number;
    tagged: number;
    onConfirm: () => void;
    onCancel: () => void;
  } | null>(null);
  const cancelDelete = useRef<(() => void) | null>(null);
  const [showSettings, setSettingsVisible] = useState(false);
  const settingsRequest = useRef(0);
  const setShowSettings = useCallback(
    (open: boolean) => {
      const request = ++settingsRequest.current;
      if (!open) {
        setSettingsVisible(false);
        return;
      }
      cancelDelete.current?.();
      const finishing = finishSession();
      if (!finishing) setSettingsVisible(true);
      else
        void finishing.then(() => {
          if (request === settingsRequest.current) setSettingsVisible(true);
        });
    },
    [finishSession],
  );
  const [previewItem, setPreviewItemState] = useState<ClipboardEntry | null>(null);
  /** The clip the preview shows; read by keyboard actions between renders. */
  const previewItemRef = useRef<ClipboardEntry | null>(null);
  previewItemRef.current = previewItem;
  /** Bumped on every preview request and close: a slower, older load is then ignored. */
  const previewSeqRef = useRef(0);
  /** The clip the preview shows or is loading. Differs from the shown one while loading. */
  const previewTargetRef = useRef<number | null>(null);
  const setPreviewItem = useCallback((item: ClipboardEntry | null) => {
    previewSeqRef.current++;
    previewTargetRef.current = item?.id ?? null;
    previewItemRef.current = item;
    setPreviewItemState(item);
  }, []);
  const [transformItem, setTransformItem] = useState<ClipboardEntry | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: ClipboardEntry;
  } | null>(null);
  // A menu can outlive its row during the exit animation or a failed refresh.
  if (contextMenu && (search.searchPending || search.failure)) setContextMenu(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** Clips whose tags are being edited, or null when the tag editor is closed. */
  const [tagEditorItems, setTagEditorItems] = useState<ClipboardEntry[] | null>(null);
  const { shouldShow: showOnboarding, markDone: markOnboardingDone } = useOnboarding();
  const [onboardingVisible, setOnboardingVisible] = useState(showOnboarding);
  const hasActiveOverlayRef = useRef(false);
  const isPreviewOpenRef = useRef(false);
  const isNoFocusRef = useRef(false);
  isNoFocusRef.current = isNoFocus;

  const abovePreview = !!(
    deleteConfirmation ||
    transformItem ||
    showShortcuts ||
    contextMenu ||
    tagEditorItems ||
    onboardingVisible ||
    showSettings
  );
  const hasActiveOverlay = !!previewItem || abovePreview;
  useEffect(() => {
    hasActiveOverlayRef.current = hasActiveOverlay;
  }, [hasActiveOverlay]);

  // A dead key produces no page action. Tell Rust when search is blocked,
  // including local filter dialogs and menus outside the app overlay state.
  useLayoutEffect(() => {
    if (!isNoFocus) return;
    const generation = window.__beetrootPopup;
    let blocked = false;
    function sync() {
      const next = hasActiveOverlay || !!document.querySelector(POPUP_SELECTOR);
      if (next === blocked) return;
      blocked = next;
      setNoFocusView(blocked ? "block-search" : "allow-search", generation).catch(() => {});
    }
    sync();
    const observer = new MutationObserver(sync);
    if (!hasActiveOverlay) observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (blocked) setNoFocusView("allow-search", generation).catch(() => {});
    };
  }, [hasActiveOverlay, isNoFocus, noFocusGeneration]);

  // The preview takes keys only while it is the top layer.
  const previewOnTop = !!previewItem && !abovePreview;
  useEffect(() => {
    isPreviewOpenRef.current = previewOnTop;
  }, [previewOnTop]);

  useEffect(() => {
    const unlisten = listen("open-settings", () => {
      setTimeout(() => setShowSettings(true), 100);
    }).catch((e) => {
      log.warn("failed to listen for open-settings", e);
      return null;
    });
    return () => {
      unlisten.then((fn) => fn?.()).catch((e) => log.warn("failed to unlisten open-settings", e));
    };
  }, [setShowSettings]);

  // Listen for runtime corruption detection from Rust
  useEffect(() => {
    const unlisten = listen("db-corruption-detected", () => {
      showError(t("notification.dbCorrupted"));
    }).catch((e) => {
      log.warn("failed to listen for db-corruption-detected", e);
      return null;
    });
    return () => {
      unlisten
        .then((fn) => fn?.())
        .catch((e) => log.warn("failed to unlisten db-corruption-detected", e));
    };
  }, [showError, t]);

  // A native edge resize can focus an already visible popup, even in no-focus mode.
  // Only a hide arms the next reset, regardless of how many focus events arrive.
  const shownRef = useRef(document.hasFocus());
  useEffect(() => {
    const unlisten = listen<boolean>("no-focus-changed", ({ payload }) => {
      setIsNoFocus(payload);
      // When entering no-focus mode (window just shown), reset overlays.
      // tauri://focus doesn't fire in no-focus mode, so the onShow callback
      // doesn't run — we handle overlay reset here instead.
      if (payload) {
        cancelDelete.current?.();
        setNoFocusGeneration((n) => n + 1);
        shownRef.current = true;
        setQuery("");
        setSelectedIndex(0);
        setPreviewItem(null);
        setTransformItem(null);
        setContextMenu(null);
        setTagEditorItems(null);
        setShowShortcuts(false);
        if (!loadSettings().rememberTypeFilter) {
          setTypeFilter("all");
        }
        setAppFilter(null);
        setTagFilter(null);
        batch.setMultiSelected(new Set());
      }
    }).catch((e) => {
      log.warn("failed to listen for no-focus-changed", e);
      return null;
    });
    return () => {
      unlisten
        .then((fn) => fn?.())
        .catch((e) => log.warn("failed to unlisten no-focus-changed", e));
    };
    // One-shot listener registration on mount. Listed setters are either stable
    // useState setters or stable useCallbacks; adding `setSelectedIndex` would
    // cause the listener to re-register every time the user types (its deps
    // include `selResetKey`), losing in-flight events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync search focus with window mode:
  // - No-focus mode → blur (the keyboard hook supplies search text)
  // - Pinned mode → focus (user expects to type immediately)
  // Handles mode switches while window is visible (Alt+P toggle).
  const searchFocusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleSearchFocus = useCallback(() => {
    clearTimeout(searchFocusTimer.current);
    searchFocusTimer.current = setTimeout(() => {
      if (
        !dialogActive &&
        !hasActiveOverlayRef.current &&
        !document.querySelector(POPUP_SELECTOR) &&
        previewTargetRef.current === null &&
        !isNoFocusRef.current
      )
        searchRef.current?.focus();
    }, 50);
  }, []);
  useEffect(() => {
    if (isNoFocus) {
      searchRef.current?.blur();
    } else if (settings.windowMode === "pinned") {
      scheduleSearchFocus();
    }
    return () => clearTimeout(searchFocusTimer.current);
  }, [isNoFocus, settings.windowMode, scheduleSearchFocus]);

  // One-time check for DB recovery notice on mount
  useEffect(() => {
    checkRecoveryNotice()
      .then((msg) => {
        if (!msg) return;
        if (msg.includes("restored from backup")) {
          showError(t("notification.dbRestored"));
        } else {
          showError(t("notification.dbFreshCreated"));
        }
      })
      .catch((e) => log.warn("failed to check recovery notice", e));
  }, [showError, t]);

  /** Settings renamed a tag: an active filter on it follows the new name. */
  const handleTagRenamed = useCallback(
    (old: string, name: string) =>
      setTagFilter((current) =>
        current !== null && tagKey(current) === tagKey(old) ? name : current,
      ),
    [setTagFilter],
  );

  /** Settings deleted a tag: an active filter on it goes too. */
  const handleTagDeleted = useCallback(
    (name: string) =>
      setTagFilter((current) =>
        current !== null && tagKey(current) === tagKey(name) ? null : current,
      ),
    [setTagFilter],
  );

  // A preview may still show a clip that has left the current filter. Include its
  // tags as well as those on the latest list rows, and freeze the gesture's IDs.
  const deleteClips = useCallback(
    (ids: number[], single?: ClipboardEntry) => {
      if (cancelDelete.current) return Promise.resolve(false);
      const targets = new Set(ids);
      const tagged = single?.tags?.length
        ? [single.id]
        : filtered.filter((row) => targets.has(row.id) && row.tags?.length).map((row) => row.id);
      if (!tagged.length) return stageDelete(ids);
      setContextMenu(null);
      activateForOverlay();
      return new Promise<boolean>((resolve) => {
        const finish = (confirmed: boolean) => {
          if (cancelDelete.current !== onCancel) return;
          cancelDelete.current = null;
          setDeleteConfirmation(null);
          resolve(confirmed ? stageDelete([...targets], tagged) : false);
        };
        const onCancel = () => finish(false);
        cancelDelete.current = onCancel;
        setDeleteConfirmation({
          total: targets.size,
          tagged: tagged.length,
          onConfirm: () => finish(true),
          onCancel,
        });
      });
    },
    [filtered, stageDelete],
  );
  const handleDelete = useCallback(
    (item: ClipboardEntry) => deleteClips([item.id], item),
    [deleteClips],
  );

  const actions = useClipboardActions({
    settings,
    addItem,
    starItem,
    touchItem,
    setPreviewItem,
    setTransformItem,
    previewItem,
    transformItem,
    setContextMenu,
    showCopy,
    showError,
    showInfo,
    t,
    previewSeqRef,
    previewTargetRef,
  });

  const bgJobs = useBackgroundJobs({
    showInfo,
    showError,
    t,
    onJobCompleted: useCallback(
      (payload: JobCompletedPayload) => {
        if (payload.source === "user") {
          copyToClipboard({
            content: payload.result,
            content_type: "text",
          } as ClipboardEntry).catch(() => {});
        }
        bump();
      },
      [bump],
    ),
  });

  // Invalidate pending batch loads and Transforms when the popup hides.
  const hideGenerationRef = useRef(0);
  const batch = useBatchOperations({
    settings,
    hideGenerationRef,
    onCopied: actions.showCopyFeedback,
    showCopy,
    filtered,
    deleteClips,
    showInfo,
    showError,
    t,
  });

  // --- Updater ---

  const updater = useUpdater(settings.autoUpdateEnabled);

  // --- Window position persistence ---

  useWindowPosition(settings.windowMode ?? "normal", settings.windowPosition);
  usePreferredWindowSize();
  const [mainHotkeyReady, setMainHotkeyReady] = useState(
    !settings.hotkey || settings.hotkey === "Ctrl+Backquote",
  );
  usePlainTextHotkey(settings, mainHotkeyReady);

  // --- Settings effects ---

  const commitSettings = useCallback((next: AppSettings) => {
    if (!saveSettings(next)) return false;
    settingsRef.current = next;
    setSettings(next);
    return true;
  }, []);
  const persist = useCallback(
    (patch: Partial<AppSettings>) => {
      if (commitSettings({ ...settingsRef.current, ...patch })) return true;
      showError(t("toast.settingsSaveFailed"));
      return false;
    },
    [commitSettings, showError, t],
  );

  // Credential migration must finish before any startup path can save settings.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await migrateSecretsFromLocalStorage();
        if (cancelled) return;
        await refreshKeyStatuses();
        if (cancelled) return;
        setKeysError(false);
        setKeysReady(true);
      } catch {
        if (!cancelled) {
          setKeysError(true);
          setKeysReady(false);
        }
        return;
      }
      try {
        const build = await getOsBuild();
        if (cancelled) return;
        const current = settingsRef.current;
        if (build > 0 && build < 22000 && current.windowEffect === "mica") {
          persist({ windowEffect: "acrylic" });
        }
      } catch (e) {
        log.warn("failed to check Windows build", e);
      }
      try {
        if (cancelled || (await isIsolatedBuild())) return;
        const release = await acquireAutostart();
        try {
          if (cancelled) return;
          const osEnabled = await isAutostartEnabled();
          if (cancelled) return;
          const desired = settingsRef.current.autostart;
          if (desired) {
            try {
              await enableAutostart();
            } catch (e) {
              log.warn("autostart enable failed", e);
              if (!cancelled && !osEnabled && settingsRef.current.autostart) {
                persist({ autostart: false });
              }
            }
          } else if (osEnabled) {
            await disableAutostart();
          }
        } finally {
          release();
        }
      } catch (e) {
        log.warn("autostart reconciliation failed", e);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Retry is explicit; language/settings edits must not restart migration or OS reconciliation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyRetry, refreshKeyStatuses]);

  useEffect(() => {
    const apply = () => {
      const accepted = applyTheme(settings.theme, settings.accentColor, settings.windowEffect);
      if (accepted || !settings.accentColor) return;
      persist({ accentColor: "" });
    };
    apply();
    if (settings.theme === "auto") return watchSystemTheme(apply);
  }, [settings.theme, settings.accentColor, settings.windowEffect, persist]);

  useEffect(() => {
    const px = FONT_SIZE_PX[settings.fontSize] ?? FONT_SIZE_PX.default;
    document.documentElement.style.setProperty("--font-size", `${px}px`);
  }, [settings.fontSize]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--font-ui-preset",
      resolveUIFontFamily(settings.uiFont),
    );
  }, [settings.uiFont]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--font-code-preset",
      resolveCodeFontFamily(settings.codeFont),
    );
  }, [settings.codeFont]);

  useEffect(() => {
    setDocumentLanguage(settings.language);
  }, [settings.language]);

  useEffect(() => {
    setWindowMode(settings.windowMode ?? "normal").catch((e) =>
      log.warn("failed to set window mode", e),
    );
  }, [settings.windowMode]);

  useEffect(() => {
    setWindowPosition(settings.windowPosition ?? "center").catch((e) =>
      log.warn("failed to set window position", e),
    );
  }, [settings.windowPosition]);

  // Rust initially owns Ctrl+Backquote. Release it before the plain-text
  // shortcut can claim it. Still try the latter if the main registration fails.
  useEffect(() => {
    if (mainHotkeyReady) return;
    let cancelled = false;
    changeHotkey(settings.hotkey)
      .catch((e) => log.warn("failed to register saved hotkey on startup", e))
      .finally(() => {
        if (!cancelled) setMainHotkeyReady(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Selection & new-item tracking ---

  // A new search or filter moves the viewport with the selection. A refresh
  // can reset the index too, but must leave the user's scroll offset alone.
  const viewKey = JSON.stringify([query, searchMode, typeFilter, appFilter, tagFilter]);
  const selResetKey = `${viewKey}|${filtered.length}|${filtered[0]?.id ?? 0}`;
  const selectedIndex = selState.resetKey === selResetKey ? selState.index : 0;
  const setSelectedIndex = useCallback(
    (action: SetStateAction<number>) => {
      setSelState((prev) => {
        const index =
          typeof action === "function"
            ? action(prev.resetKey === selResetKey ? prev.index : 0)
            : action;
        return { index, resetKey: selResetKey, version: prev.version + 1 };
      });
    },
    [selResetKey],
  );

  /** "Clear filters" in the empty list: back to the whole history. */
  const clearFilters = useCallback(() => {
    setQuery("");
    setTypeFilter("all");
    setAppFilter(null);
    setTagFilter(null);
    setSelectedIndex(0);
  }, [setQuery, setTypeFilter, setAppFilter, setTagFilter, setSelectedIndex]);

  useEffect(() => {
    const prev = prevItemsRef.current;
    prevItemsRef.current = filtered;
    if (prev.length > 0 && filtered.length > prev.length) {
      const prevIds = new Set(prev.map((i) => i.id));
      const added = filtered.find((i) => !prevIds.has(i.id));
      if (added) {
        setNewItemId(added.id);
        const timer = setTimeout(() => setNewItemId(null), 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [filtered]);

  // --- Clipboard monitor ---

  const handleNewClip = useCallback(
    (
      text: string,
      html?: string,
      sourceApp?: string,
      sourceTitle?: string,
      isCurrent?: () => boolean,
    ) => {
      addItem(text, html, sourceApp, sourceTitle, isCurrent);
      if (settings.showCopiedOverlay) {
        showCopyOverlay(
          t("overlay.copied"),
          settings.overlayPosition,
          OVERLAY_DURATION_MS[settings.overlayDuration],
          settings.overlayAnimation,
        ).catch(() => {});
      }
    },
    [
      addItem,
      settings.showCopiedOverlay,
      settings.overlayPosition,
      settings.overlayDuration,
      settings.overlayAnimation,
      t,
    ],
  );

  const handleNewImage = useCallback(
    (base64: string, sourceApp?: string, sourceTitle?: string, isCurrent?: () => boolean) => {
      addImageItem(base64, sourceApp, sourceTitle, isCurrent);
      if (settings.showCopiedOverlay) {
        showCopyOverlay(
          t("overlay.copied"),
          settings.overlayPosition,
          OVERLAY_DURATION_MS[settings.overlayDuration],
          settings.overlayAnimation,
        ).catch(() => {});
      }
    },
    [
      addImageItem,
      settings.showCopiedOverlay,
      settings.overlayPosition,
      settings.overlayDuration,
      settings.overlayAnimation,
      t,
    ],
  );

  useClipboardMonitor(
    handleNewClip,
    handleNewImage,
    monitorPaused,
    (key) => showInfo(t(key)),
    settings.excludedApps,
  );

  // --- Window visibility reset ---

  useWindowVisibility(
    () => {
      if (shownRef.current) return;
      shownRef.current = true;
      if (dialogActive || showSettings) return;
      setQuery("");
      setSelectedIndex(0);
      setShowSettings(false);
      setTypeFilter(settings.rememberTypeFilter ? rememberedTypeFilter() : "all");
      setAppFilter(null);
      setTagFilter(null);
      batch.setMultiSelected(new Set());
      setPreviewItem(null);
      setTransformItem(null);
      setContextMenu(null);
      setTagEditorItems(null);
      setShowShortcuts(false);
      // Only auto-focus search in pinned mode. In normal/follow-cursor (no-focus),
      // the cursor shouldn't blink until the user activates the search field.
      if (settings.windowMode === "pinned") {
        scheduleSearchFocus();
      }
    },
    { suppressHideOnBlur: showSettings || settings.windowMode === "pinned" || isNoFocus },
  );

  // Persist typeFilter for "remember filter" setting
  useEffect(() => {
    if (settings.rememberTypeFilter) {
      localStorage.setItem(LAST_FILTER_KEY, typeFilter);
    } else {
      localStorage.removeItem(LAST_FILTER_KEY);
    }
  }, [typeFilter, settings.rememberTypeFilter]);

  // --- Save settings ---

  const handleSaveSettings = useCallback(
    (next: AppSettings) => {
      // A native write can span a startup correction or a Pin/Follow change.
      if (settings === settingsRef.current) return commitSettings(next);
      const changed = Object.fromEntries(
        Object.entries(next).filter(([key, value]) => settings[key as keyof AppSettings] !== value),
      );
      return commitSettings({ ...settingsRef.current, ...changed });
    },
    [settings, commitSettings],
  );

  const handleTogglePin = useCallback(() => {
    const pinned = settingsRef.current.windowMode !== "pinned";
    persist({ windowMode: pinned ? "pinned" : "normal", alwaysOnTop: pinned });
  }, [persist]);

  const handleToggleFollowCursor = useCallback(() => {
    const follow = settingsRef.current.windowMode !== "follow-cursor";
    persist({ windowMode: follow ? "follow-cursor" : "normal", alwaysOnTop: false });
  }, [persist]);

  // Program files behind display-name sources, so the clip menu can exclude them.
  useEffect(() => {
    loadKnownApps().catch((error) => log.warn("Known apps could not be loaded", error));
  }, []);

  /** Toasts whose Undo would re-include an app; dismissed when Settings opens. */
  const excludeToastsRef = useRef<Set<number>>(new Set());

  /**
   * Stop storing clips from a program file (`exeFile`, e.g. "python.exe"); `sourceApp` is the
   * clip source key, used for the name in the toast. Settings change only after a successful
   * save; the toast offers Undo.
   */
  const handleExcludeApp = useCallback(
    (exeFile: string, sourceApp?: string) => {
      const name = normalizeExeName(exeFile);
      if (!name) return;
      const current = settingsRef.current;
      if (isExcludedApp(name, current.excludedApps)) return;
      if (!canExcludeMore(current.excludedApps)) {
        showError(t("settings.excludedAppsFull", { max: MAX_EXCLUDED_APPS }));
        return;
      }
      if (!persist({ excludedApps: [...current.excludedApps, name] })) return;
      const source = sourceApp ?? name;
      const app = excludedAppLabel(name, source, getAppDisplayName(source, appIcons));
      const toastId = showInfo(t("toast.appExcluded", { app }), {
        label: t("undo"),
        onClick: () => {
          const latest = settingsRef.current;
          const excludedApps = latest.excludedApps.filter(
            (entry) => entry.toLowerCase() !== name.toLowerCase(),
          );
          if (excludedApps.length !== latest.excludedApps.length && !persist({ excludedApps }))
            return;
          excludeToastsRef.current.delete(toastId);
          dismissToast(toastId);
        },
      });
      excludeToastsRef.current.add(toastId);
    },
    [appIcons, persist, dismissToast, showError, showInfo, t],
  );

  // Settings keeps its own draft of the list; an Undo after it opened would be overwritten
  // by the next Save, so the offer ends when Settings opens.
  useEffect(() => {
    if (!showSettings) return;
    for (const id of excludeToastsRef.current) dismissToast(id);
    excludeToastsRef.current.clear();
  }, [showSettings, dismissToast]);

  // A right-click makes its row the keyboard target before the menu opens.
  const openItemContextMenu = actions.handleItemContextMenu;
  const handleItemContextMenu = useCallback(
    (x: number, y: number, item: ClipboardEntry) => {
      const index = filtered.findIndex((entry) => entry.id === item.id);
      if (index >= 0) setSelectedIndex(index);
      openItemContextMenu(x, y, item);
    },
    [filtered, setSelectedIndex, openItemContextMenu],
  );

  // --- Tabs ---

  const filters = useMemo<TypeFilter[]>(
    () => [
      "all",
      "starred",
      "text",
      ...(hasImages || typeFilter === "image" ? (["image"] as const) : []),
      ...(hasNotes || typeFilter === "notes" ? (["notes"] as const) : []),
    ],
    [hasImages, hasNotes, typeFilter],
  );
  const handleSwitchTab = useCallback(
    (step: 1 | -1) => {
      const index = Math.max(0, filters.indexOf(typeFilter));
      setTypeFilter(filters[(index + step + filters.length) % filters.length]);
      setSelectedIndex(0);
    },
    [filters, typeFilter, setTypeFilter, setSelectedIndex],
  );

  // --- Tags ---

  // A clip inside a multi-selection tags the whole selection; otherwise only that clip.
  const handleEditTags = useCallback(
    (item: ClipboardEntry) => {
      const selected = batch.multiSelected;
      const targets =
        selected.size > 1 && selected.has(item.id)
          ? filtered.filter((i) => selected.has(i.id))
          : [item];
      setContextMenu(null);
      // Typing a new tag needs keyboard focus, which no-focus mode does not give.
      activateForOverlay();
      setTagEditorItems(targets);
    },
    [batch.multiSelected, filtered],
  );

  // Preview: More > Edit tags or Alt+G tags the previewed clip. The preview stays open below
  // the editor and shows the new tags when it closes.
  const handleEditPreviewTags = useCallback(
    (item?: ClipboardEntry) => {
      const target = item ?? previewItem;
      // Only the topmost dialog takes keys: not under Transform, which opens over the preview.
      if (!target || transformItem) return;
      activateForOverlay();
      setTagEditorItems([target]);
    },
    [previewItem, transformItem],
  );

  // A saved tag change refreshes the list and the open preview.
  const handleTagsChanged = useCallback(() => {
    bump();
    const id = previewItem?.id;
    if (id === undefined) return;
    dbGetItem(id)
      .then((full) => setPreviewItemState((current) => (current?.id === id ? full : current)))
      .catch(() => {});
  }, [bump, previewItem?.id]);

  // A tag clicked in the preview: close it and show the clips with that tag.
  const handleFilterByTag = useCallback(
    (tag: string) => {
      setPreviewItem(null);
      setTagFilter(tag);
      setSelectedIndex(0);
    },
    [setPreviewItem, setTagFilter, setSelectedIndex],
  );

  // Ctrl+G opens the tag filter: each request bumps this number.
  const [tagFilterOpenSignal, setTagFilterOpenSignal] = useState(0);
  const handleOpenTagFilter = useCallback(() => setTagFilterOpenSignal((n) => n + 1), []);

  // Settings > Tags: show a tag's clips. Search, type and app filters would hide some of them.
  const handleOpenTagFromSettings = useCallback(
    (name: string) => {
      setShowSettings(false);
      clearFilters();
      setTagFilter(name);
    },
    [clearFilters, setTagFilter, setShowSettings],
  );

  // The batch footer tags the selected clips that the list shows.
  const handleEditSelectedTags = useCallback(() => {
    const targets = filtered.filter((i) => batch.multiSelected.has(i.id));
    if (targets.length === 0) return;
    activateForOverlay();
    setTagEditorItems(targets);
  }, [batch.multiSelected, filtered]);

  /** After a delete from the preview: select this row once the deleted one left the list. */
  const [selectAfterDelete, setSelectAfterDelete] = useState<{
    deleted: number;
    next: number;
  } | null>(null);

  // A list refresh resets the selection to the top. While the preview is open, the selection
  // stays on the previewed clip, so Up/Down continue from it.
  useEffect(() => {
    const id = previewTargetRef.current;
    if (id === null) return;
    const index = filtered.findIndex((i) => i.id === id);
    if (index >= 0) setSelectedIndex(index);
  }, [filtered, setSelectedIndex]);

  useEffect(() => {
    if (!selectAfterDelete || filtered.some((i) => i.id === selectAfterDelete.deleted)) return;
    const index = filtered.findIndex((i) => i.id === selectAfterDelete.next);
    if (index >= 0) setSelectedIndex(index);
    setSelectAfterDelete(null);
  }, [filtered, selectAfterDelete, setSelectedIndex]);

  // Delete from the preview: once deleted, the preview closes and the list selects the row
  // that took its place. On failure the preview stays open.
  const handlePreviewDelete = useCallback(
    async (item: ClipboardEntry) => {
      const index = filtered.findIndex((i) => i.id === item.id);
      const neighbour = index >= 0 ? (filtered[index + 1] ?? filtered[index - 1]) : undefined;
      const deleted = await handleDelete(item);
      if (!deleted || previewItemRef.current?.id !== item.id) return false;
      if (neighbour) setSelectAfterDelete({ deleted: item.id, next: neighbour.id });
      setPreviewItem(null);
      return true;
    },
    [filtered, handleDelete, setPreviewItem],
  );

  // A clip that looks like a credential is masked; while it is, it is not sent to transforms
  // (which can call an AI service). The preview reports which clip the user revealed.
  const previewRevealedIdRef = useRef<number | null>(null);
  const previewBlockedIdRef = useRef<number | null>(null);
  const handlePreviewReveal = useCallback((id: number | null, blockedId: number | null) => {
    previewRevealedIdRef.current = id;
    previewBlockedIdRef.current = blockedId;
  }, []);
  const handleTransform = useCallback(
    (item: ClipboardEntry) => {
      if (previewBlockedIdRef.current === item.id) return;
      const generation = hideGenerationRef.current;
      const previewSeq = previewItemRef.current?.id === item.id ? previewSeqRef.current : null;
      const allowed = (full: ClipboardEntry) => {
        if (hideGenerationRef.current !== generation) return false;
        if (previewSeq !== null && previewSeq !== previewSeqRef.current) return false;
        if (previewBlockedIdRef.current === full.id) return false;
        // Decided on the whole clip: the list holds only the start of a long one.
        if (
          !full.image_path &&
          isLikelySecret(full.content) &&
          previewRevealedIdRef.current !== full.id
        ) {
          showInfo(t("toast.revealToTransform"));
          return false;
        }
        return true;
      };
      return actions.handleTransform(item, allowed);
    },
    [actions, showInfo, t],
  );
  // Hiding also invalidates a preview load that has not returned yet.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("window-hidden", () => {
      shownRef.current = false;
      clearTimeout(searchFocusTimer.current);
      setPreviewItem(null);
      cancelDelete.current?.();
      settingsRequest.current++;
      void finishSession();
      hideGenerationRef.current += 1;
      setTransformItem(null);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [setPreviewItem, setTransformItem, finishSession]);

  // The editor needs the write rejection to keep the draft and mark it invalid.
  // useDatabase.updateNote handles errors internally.
  const handleUpdateNote = useCallback(
    async (id: number, note: string) => {
      await updateNote(id, note);
      bump();
    },
    [bump],
  );

  // Star from the preview: the open preview shows the new state at once.
  const handlePreviewStar = useCallback(
    async (item: ClipboardEntry) => {
      const starred = !item.starred;
      await actions.handleStar(item.id, starred);
      setPreviewItemState((current) =>
        current?.id === item.id ? { ...current, starred } : current,
      );
    },
    [actions],
  );

  // Paste (or copy) an HTML clip in the format the setting does not use.
  const handlePreviewPasteAlternate = useCallback(
    (item: ClipboardEntry) =>
      actions.handleSelect(item, settings.pasteFormat === "original" ? "plain" : "original"),
    [actions, settings.pasteFormat],
  );

  // OCR can still be running for an earlier clip after navigating away.
  const previewOcr = useRef(new Map<number, ReturnType<typeof actions.handleOcr>>());

  // Keys in the open preview act on the clip it shows, never on the list selection. While the
  // next clip is still loading, they do nothing: the user has not seen that clip yet.
  const handlePreviewAction = useCallback(
    (action: PreviewAction) => {
      // Closing needs no clip: it also works while the next one is still loading.
      if (action === "close") {
        setPreviewItem(null);
        return;
      }
      const shown = previewItemRef.current;
      if (!shown || previewTargetRef.current !== shown.id) return;
      switch (action) {
        case "enter":
          return actions.handleSelect(shown);
        case "open-viewer":
          return actions.handleOpenInViewer(shown);
        case "copy": {
          // Ctrl+C with text selected in the preview copies the selection, as in focused mode.
          const selected = selectedTextIn(document.querySelector(".preview-panel__body"));
          if (!selected) actions.handleCopyToClipboard(shown);
          else
            copyToClipboard(textEntry(selected)).then(
              () => showCopy(t("toast.copied")),
              () => showError(t("toast.pasteFailed")),
            );
          break;
        }
        case "delete":
          return handlePreviewDelete(shown);
        case "star":
          handlePreviewStar(shown);
          break;
        case "transform":
          if (!previewOcr.current.has(shown.id)) handleTransform(shown);
          break;
        case "tags":
          handleEditPreviewTags(shown);
          break;
      }
    },
    [
      actions,
      handleEditPreviewTags,
      handlePreviewDelete,
      handlePreviewStar,
      handleTransform,
      setPreviewItem,
      showCopy,
      showError,
      t,
    ],
  );

  // Keep the result in the preview until the user chooses Copy.
  const handlePreviewOcr = useCallback(
    (item: ClipboardEntry) => {
      const pending = previewOcr.current.get(item.id);
      if (pending) return pending;
      const result = actions
        .handleOcr(item, false)
        .finally(() => previewOcr.current.delete(item.id));
      previewOcr.current.set(item.id, result);
      return result;
    },
    [actions],
  );

  // Escape closes the topmost layer; only with nothing open does it hide the window.
  // Returns true when the caller should hide. In focused mode the open overlays handle their
  // own Escape, so this runs only for keys that reached the list.
  const overlayStateRef = useRef({
    tagEditorItems,
    contextMenu,
    transformItem,
    showShortcuts,
    onboardingVisible,
    showSettings,
  });
  overlayStateRef.current = {
    tagEditorItems,
    contextMenu,
    transformItem,
    showShortcuts,
    onboardingVisible,
    showSettings,
  };
  const { multiSelected, setMultiSelected } = batch;
  const handleEscape = useCallback((): boolean => {
    if (closeTopEscapeLayer()) return false;
    const o = overlayStateRef.current;
    if (o.tagEditorItems) setTagEditorItems(null);
    else if (o.contextMenu) setContextMenu(null);
    else if (o.transformItem) setTransformItem(null);
    else if (o.showShortcuts) setShowShortcuts(false);
    else if (o.onboardingVisible) {
      markOnboardingDone();
      setOnboardingVisible(false);
    } else if (o.showSettings) setShowSettings(false);
    else if (previewItemRef.current) setPreviewItem(null);
    else if (multiSelected.size > 0) setMultiSelected(new Set());
    else return true;
    return false;
  }, [markOnboardingDone, setShowSettings, setPreviewItem, multiSelected, setMultiSelected]);

  // --- Keyboard navigation ---

  useKeyboardNav({
    items: filtered,
    searchPending: search.searchPending,
    isNoFocus,
    selectedIndex,
    setSelectedIndex,
    onSelect: actions.handleSelect,
    multiSelected,
    onEnter: multiSelected.size ? () => batch.handleBatchCopy(batch.batchSeparator) : undefined,
    onDelete: multiSelected.size ? batch.handleBatchDelete : handleDelete,
    onUndo: undo,
    onStar: actions.handleStar,
    onPreview: actions.handlePreview,
    onTransform: handleTransform,
    onCopy: actions.handleCopyToClipboard,
    onItemContextMenu: handleItemContextMenu,
    onToggleMultiSelect: batch.handleToggleMultiSelect,
    onEditTags: handleEditTags,
    onEditPreviewTags: handleEditPreviewTags,
    onOpenTagFilter: handleOpenTagFilter,
    onSwitchTab: handleSwitchTab,
    onTogglePinWindow: handleTogglePin,
    onToggleFollowCursor: handleToggleFollowCursor,
    shortcutPinWindow: settings.shortcutPinWindow,
    shortcutFollowCursor: settings.shortcutFollowCursor,
    hasActiveOverlayRef,
    isPreviewOpenRef,
    onPreviewNavigate: actions.handlePreviewNavigate,
    previewIdRef: previewTargetRef,
    onPreviewAction: handlePreviewAction,
    onCloseTransform: () => {
      if (!overlayStateRef.current.transformItem) return false;
      setTransformItem(null);
      return true;
    },
    onEscape: handleEscape,
    isNoFocusRef,
  });

  // Only a live document with both keyboard handlers can renew this popup.
  // Capture the generation once so a late timer cannot arm the next popup.
  useEffect(() => {
    const generation = window.__beetrootPopup;
    if (!isNoFocus || generation === undefined) return;
    const autoPaste = settings.pasteMode === "auto" && !settings.alwaysOnTop;
    const confirm = () => {
      if (
        generation === window.__beetrootPopup &&
        !document.hidden &&
        window.__beetrootNav &&
        window.__beetrootAction
      ) {
        confirmNoFocus(generation, autoPaste).catch(() => {});
      }
    };
    confirm();
    const timer = setInterval(confirm, 200);
    return () => clearInterval(timer);
  }, [isNoFocus, noFocusGeneration, settings.pasteMode, settings.alwaysOnTop]);

  return {
    // Search
    query,
    setQuery,
    searchRef,
    searchMode,
    setSearchMode,
    regexError,

    // Items & filtering
    loading: search.searchPending,
    searchFailure: search.failure,
    filtered,
    matchMap,
    titleMatchMap,
    noteMatchMap,
    filters,
    typeFilter,
    setTypeFilter,
    filterCounts,
    appIcons,
    appFilter,
    setAppFilter,
    appCounts,
    appLastUsed,
    tagFilter,
    setTagFilter,
    tagCounts,
    handleTagRenamed,
    handleEditSelectedTags,
    showTagHint,
    tagFilterOpenSignal,
    tagColors,
    tagKeys,
    handleOpenTagFromSettings,
    handleEditPreviewTags,
    handlePreviewAction,
    handlePreviewDelete,
    handlePreviewStar,
    handlePreviewPasteAlternate,
    handleEscape,
    handleTagsChanged,
    handleFilterByTag,
    handleTagDeleted,
    clearFilters,
    selectionVersion: `${selState.version}|${viewKey}`,
    selectedIndex,
    setSelectedIndex,

    // Overlays
    hasActiveOverlay,
    previewOnTop,
    showSettings,
    setShowSettings,
    previewItem,
    setPreviewItem,
    transformItem,
    setTransformItem,
    contextMenu,
    setContextMenu,
    tagEditorItems,
    setTagEditorItems,
    showShortcuts,
    setShowShortcuts,
    onboardingVisible,
    setOnboardingVisible,
    markOnboardingDone,

    // Item state
    newItemId,
    pastingItemId: actions.pastingItemId,
    multiSelected: batch.multiSelected,
    setMultiSelected: batch.setMultiSelected,
    monitorPaused,
    setMonitorPaused,
    canUndo,
    noFocusGeneration,
    isNoFocus,

    // Settings
    aiConfig,
    keyStatuses,
    keysReady,
    keysError,
    refreshKeyStatuses,
    retryKeyMigration,
    settings,
    handleSaveSettings,

    // Callbacks
    handleSelect: actions.handleSelect,
    handleCopyToClipboard: actions.handleCopyToClipboard,
    handleDelete,
    deleteConfirmation,
    handleStar: actions.handleStar,
    handlePreview: actions.handlePreview,
    handleTransform,
    handlePreviewReveal,
    handleApplyTransform: actions.handleApplyTransform,
    submitJob: bgJobs.submitJob,
    handleItemContextMenu,
    handleOpenInViewer: actions.handleOpenInViewer,
    handleShowInExplorer: actions.handleShowInExplorer,
    handleOcr: actions.handleOcr,
    handlePreviewOcr,
    handleUpdateNote,
    handleToggleMultiSelect: batch.handleToggleMultiSelect,
    handleEditTags,
    handleExcludeApp,
    refreshList: bump,
    handleBatchDelete: batch.handleBatchDelete,
    handleBatchCopy: batch.handleBatchCopy,
    batchSeparator: batch.batchSeparator,
    handleTogglePin,
    handleToggleFollowCursor,

    // i18n & toast
    t,
    showError,

    // Updater
    updater,
  };
}
