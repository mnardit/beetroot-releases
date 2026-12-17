import { inlineStep } from "../lib/direction";
import { ChoiceStrip } from "./ChoiceStrip";
import { useState, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useEscapeLayer } from "../lib/escape-layers";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { IconX, IconGripHorizontal, IconAlertCircle } from "@tabler/icons-react";
import "../styles/Settings.css";
import type { AppSettings } from "../lib/settings";
import {
  SettingsRow,
  SettingsSwitch,
  SettingsSelect,
  SettingsSegments,
  SettingsStatuses,
  type RowStatuses,
  type RowStatus,
} from "./SettingsRow";
import type { TranslationKey } from "../lib/i18n";
import { useTranslation, LANGUAGES } from "../lib/i18n";
import { getTheme, resolveThemeId } from "../lib/themes";
import { customAccent } from "../lib/accent";
import {
  acquireAutostart,
  normalizeLocalEndpoint,
  normalizeLocalModel,
  validPrompts,
} from "../lib/settings";
import { displayHotkey, isUndoHotkey, RESERVED_POPUP_CHORD } from "../lib/hotkey-utils";
import {
  replaceHotkey,
  enableAutostart,
  disableAutostart,
  isAutostartEnabled,
  getKeyLabels,
} from "../lib/tauri";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { resetOnboarding } from "../hooks/useOnboarding";
import type { UpdateStatus } from "../hooks/useUpdater";

import { SettingsAppearance } from "./SettingsAppearance";
import { SettingsAI, type KeySettingsProps } from "./SettingsAI";
import { SettingsTags } from "./SettingsTags";

import { SettingsExcludedApps } from "./SettingsExcludedApps";
import { activateForOverlay } from "../lib/activation";
import { Tooltip } from "./Tooltip";
import { Kbd } from "./Kbd";
import { SettingsData } from "./SettingsData";
import { SettingsShortcuts } from "./SettingsShortcuts";

/** Fields that take typed text. */
const TEXT_FIELDS =
  "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, [contenteditable='true']";
/**
 * Controls that need keyboard focus: text fields, dropdowns (arrow keys, and a popup that
 * must not count as a click outside), shortcut recorders and buttons that open a field
 * (tag rename). Pressing any of them activates the window first.
 */
const KEY_CONTROLS = `${TEXT_FIELDS}, select, button`;

type SettingsTab = "general" | "shortcuts" | "appearance" | "ai" | "tags" | "data" | "about";

interface SettingsUpdater {
  status: UpdateStatus;
  checkForUpdates: () => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  restartApp: () => Promise<void>;
  storeBuild?: boolean;
  isolatedBuild?: boolean;
}

interface SettingsProps extends KeySettingsProps {
  settings: AppSettings;
  onSave: (settings: AppSettings) => boolean | void | Promise<boolean | void>;
  onClose: () => void;
  onShowOnboarding?: () => void;
  updater?: SettingsUpdater;
  /** Called when data shown in the list changed here (tags renamed or deleted). */
  onDataChanged?: () => void;
  /** A tag was renamed here; the list's tag filter follows it. */
  onTagRenamed?: (old: string, name: string) => void;
  /** A tag was deleted here; the list drops a filter on it. */
  onTagDeleted?: (name: string) => void;
  /** Leave Settings and show the clips with this tag. */
  onOpenTag?: (name: string) => void;
}

const AUTO_DELETE_KEYS: { key: TranslationKey; value: number }[] = [
  { key: "settings.never", value: 0 },
  { key: "settings.1day", value: 1 },
  { key: "settings.7days", value: 7 },
  { key: "settings.30days", value: 30 },
];

const HISTORY_OPTIONS: { label: string; value: number }[] = [
  { label: "100", value: 100 },
  { label: "250", value: 250 },
  { label: "500", value: 500 },
  { label: "1000", value: 1000 },
];

const TABS: { id: SettingsTab; labelKey: TranslationKey }[] = [
  { id: "general", labelKey: "settings.tabGeneral" },
  { id: "shortcuts", labelKey: "settings.tabShortcuts" },
  { id: "appearance", labelKey: "settings.tabAppearance" },
  { id: "ai", labelKey: "settings.tabAI" },
  { id: "tags", labelKey: "settings.tags" },
  { id: "data", labelKey: "settings.tabData" },
  { id: "about", labelKey: "settings.tabAbout" },
];

const shortcuts = [
  "hotkey",
  "plainTextHotkey",
  "shortcutPinWindow",
  "shortcutFollowCursor",
] as const;
const reserved = ["Alt+KeyS", "Alt+KeyT", "Alt+KeyG", "Alt+Delete", "Ctrl+KeyC", "Ctrl+KeyG"];

/** Opens a URL externally via tauri-plugin-opener and prevents in-app navigation. */
function tauriLink(url: string) {
  return {
    href: url,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      openUrl(url);
    },
  };
}

export function Settings({
  settings,
  onSave,
  onClose,
  onShowOnboarding,
  updater,
  onDataChanged,
  onTagRenamed,
  onTagDeleted,
  onOpenTag,
  keyStatuses,
  keysReady,
  keysError,
  onKeysChanged,
  onRetryKeys,
}: SettingsProps) {
  const t = useTranslation();
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [current, setCurrent] = useState(settings);
  const saved = useRef(settings);
  // Drafts are displayed in their fields only. Other saves always start from saved.current.
  const [drafts, setDrafts] = useState<Partial<AppSettings>>({});
  const hasDraft = Object.keys(drafts).length > 0;
  useLayoutEffect(() => {
    saved.current = settings;
    setCurrent(settings);
  }, [settings]);
  const [saving, setSaving] = useState(false);
  const saveQueue = useRef<Promise<void> | null>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!saving && pendingFocus.current) {
      if (!pendingFocus.current.isConnected) closeRef.current?.focus();
      else if (document.activeElement === document.body) pendingFocus.current.focus();
      pendingFocus.current = null;
    }
  });
  const rollbackFailed = useRef(false);
  const [error, setError] = useState("");
  const [statuses, setStatuses] = useState<RowStatuses>({});
  const timers = useRef(new Map<keyof AppSettings, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);
  function report(key: keyof AppSettings, status?: RowStatus) {
    clearTimeout(timers.current.get(key));
    setStatuses((prev) => ({ ...prev, [key]: status }));
    if (status === "saved")
      timers.current.set(
        key,
        setTimeout(() => report(key), 2000),
      );
  }
  const tabsRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const trapFocus = useFocusTrap(settingsRef);
  useRestoreFocus();

  // Auto-focus close button on mount
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Layout-aware key display labels (e.g. "²" for Backquote on AZERTY).
  // Rust pre-warms a per-HKL cache at startup, so getKeyLabels() is instant.
  // We use both an event listener (immediate) and a 1s poll (fallback) to
  // ensure labels always update — even if the listener breaks on remount.
  const [keyLabels, setKeyLabels] = useState<Record<string, string>>({});
  const keyLabelsJson = useRef("");
  useEffect(() => {
    let active = true;
    const applyLabels = (labels: Record<string, string>) => {
      if (!active) return;
      const json = JSON.stringify(labels);
      if (json !== keyLabelsJson.current) {
        keyLabelsJson.current = json;
        setKeyLabels(labels);
      }
    };
    getKeyLabels()
      .then(applyLabels)
      .catch(() => {});
    // Primary: event from Rust hotkey timer (0-250ms latency)
    let unlisten: (() => void) | null = null;
    listen<Record<string, string>>("keyboard-layout-changed", (event) =>
      applyLabels(event.payload),
    ).then((fn) => {
      if (active) unlisten = fn;
      else fn(); // already unmounted — clean up immediately
    });
    // Fallback: poll cached labels every 1s (instant, reads from cache)
    const interval = setInterval(() => {
      getKeyLabels()
        .then(applyLabels)
        .catch(() => {});
    }, 1000);
    return () => {
      active = false;
      clearInterval(interval);
      unlisten?.();
    };
  }, []);

  const handleEscape = useCallback(() => {
    if (saveQueue.current) return;
    if (!hasDraft) return onClose();
    setStatuses((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(drafts) as (keyof AppSettings)[]) delete next[key];
      return next;
    });
    setDrafts({});
  }, [drafts, hasDraft, onClose]);

  // The window can be in no-focus mode again after a hotkey reopen with Settings still open;
  // a field then shows a caret but gets no keys. Pressing such a control takes focus first.
  const handleFieldPointerDown = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(KEY_CONTROLS)) activateForOverlay();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Escape during IME composition cancels the composition, not Settings.
      if (e.key === "Escape" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
        // Handled: the list's Escape below must not also hide the window.
        e.preventDefault();
        e.stopPropagation();
        handleEscape();
        return;
      }
      trapFocus(e);
    },
    [handleEscape, trapFocus],
  );
  // Escape from the keyboard hook (no-focus mode) closes Settings the same way.
  useEscapeLayer(true, handleEscape);
  // After a click on plain text, or on a control that then disappears, focus is on the page
  // itself and keys never pass through Settings. Escape there still closes it.
  useEffect(() => {
    function handleWindowKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.target !== document.body && e.target !== document.documentElement) return;
      e.preventDefault();
      handleEscape();
    }
    window.addEventListener("keydown", handleWindowKey);
    return () => window.removeEventListener("keydown", handleWindowKey);
  }, [handleEscape]);

  function prepare<K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
    shortcut: boolean,
    typed: boolean,
  ): Partial<AppSettings> | null | undefined {
    const previous = saved.current;
    const next = { ...previous, [key]: value };
    report(key);
    if (shortcut && value) {
      if (next.hotkey === next.plainTextHotkey) {
        report(key, { message: t("settings.plainTextHotkeyConflict") });
        return;
      }
      if (
        shortcuts.some((field) => field !== key && next[field] === value) ||
        RESERVED_POPUP_CHORD.test(String(value)) ||
        isUndoHotkey(String(value), keyLabels) ||
        (reserved.includes(String(value)) && previous[key] !== value)
      ) {
        report(key, { message: t("settings.shortcutConflict") });
        return;
      }
    }
    if (key === "localEndpoint") {
      const endpoint = normalizeLocalEndpoint(next.localEndpoint);
      if (endpoint === null) {
        report(key, { message: t("settings.invalidEndpoint") });
        return;
      }
      next.localEndpoint = endpoint;
      // Save a preset switch and its model reset together. Typing the LM Studio
      // address also switches to its read-only model display.
      if (endpoint !== previous.localEndpoint && (!typed || endpoint === "http://127.0.0.1:1234"))
        return { localEndpoint: endpoint, localModel: "" };
    }
    if (key === "localModel") {
      const model = normalizeLocalModel(next.localModel);
      if (model === null) {
        report(key, { message: t("settings.reverted") });
        return;
      }
      next.localModel = model;
    }
    if (key === "customAIPrompts" && !validPrompts(next.customAIPrompts)) {
      report(key, { message: t("settings.aiPromptName") + " + " + t("settings.aiPromptText") });
      return;
    }
    let refused = false;
    if ((key === "theme" || key === "accentColor") && next.accentColor) {
      refused = !customAccent(getTheme(resolveThemeId(next.theme)), next.accentColor).accepted;
      if (refused && key === "accentColor") {
        report(key, { message: t("settings.accentRefused") });
        return;
      }
    }
    if (previous[key] === next[key] && !refused) return null;
    return { [key]: next[key], ...(refused && { accentColor: "" }) };
  }

  // Start synchronous saves immediately. Later changes wait for any native write and rollback.
  async function update<K extends keyof AppSettings>(key: K, value: AppSettings[K], typed = false) {
    const prior = saveQueue.current;
    let release!: () => void;
    const done = new Promise<void>((resolve) => {
      release = resolve;
    });
    saveQueue.current = done;
    const shortcut = shortcuts.some((field) => field === key);
    let undo: (() => Promise<unknown>) | undefined;
    let installing = true;
    let releaseAutostart: (() => void) | undefined;
    let success = false;
    try {
      if (prior) await prior;
      if (rollbackFailed.current) return false;
      if (key === "autostart") releaseAutostart = await acquireAutostart();
      const change = prepare(key, value, shortcut, typed);
      if (!change) {
        success = change === null;
        return success;
      }
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && settingsRef.current?.contains(focused)) {
        pendingFocus.current = focused;
      }
      setSaving(true);
      if (key === "hotkey" || key === "plainTextHotkey") {
        const action = key === "hotkey" ? "main" : "plain_text";
        const old = await replaceHotkey(action, String(value));
        undo = () => replaceHotkey(action, old, "restore");
      } else if (key === "autostart") {
        const old = await isAutostartEnabled();
        if (old !== value) {
          await (value ? enableAutostart() : disableAutostart());
          undo = old ? enableAutostart : disableAutostart;
        }
      }
      installing = false;
      // The parent can reconcile other settings while either operation is pending.
      const base = saved.current;
      const next = { ...base, ...change };
      const result = onSave(next);
      if ((result instanceof Promise ? await result : result) === false) throw new Error();
      saved.current = saved.current === base ? next : { ...saved.current, ...change };
      setCurrent(saved.current);
      if (key === "theme" && change.accentColor === "")
        report("accentColor", { message: t("settings.accentRefused") });
      if (typed || shortcut) report(key, "saved");
      success = true;
      return true;
    } catch (e) {
      const code = e instanceof Error ? e.message : String(e);
      let message = t("settings.reverted");
      if (installing && shortcut && value)
        message = t("settings.hotkeyUnavailable", { key: displayHotkey(String(value), keyLabels) });
      if (code === "disabled_by_user") message = t("settings.autostart.disabledByUser");
      if (code === "disabled_by_policy") message = t("settings.autostart.disabledByPolicy");
      if (/rollback failed/i.test(code)) {
        rollbackFailed.current = true;
        message = t("settings.rollbackFailed") + " " + code;
      }
      try {
        if (undo) await undo();
      } catch (failure) {
        rollbackFailed.current = true;
        message = t("settings.rollbackFailed") + " " + String(failure);
      }
      report(key, {
        message,
        retry: rollbackFailed.current ? undefined : () => update(key, value, typed),
      });
      return false;
    } finally {
      if (typed || key === "customAIPrompts" || key === "localEndpoint" || key === "localModel") {
        setDrafts((prev) => {
          if (!success) return { ...prev, [key]: value };
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
      releaseAutostart?.();
      release();
      if (saveQueue.current === done) {
        saveQueue.current = null;
        setSaving(false);
      }
    }
  }

  function renderGeneralTab() {
    return (
      <>
        <SettingsRow field="language" label={t("settings.language")}>
          <SettingsSelect value={current.language} onChange={(v) => update("language", v)}>
            {LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id} lang={lang.id}>
                {lang.label}
              </option>
            ))}
          </SettingsSelect>
        </SettingsRow>
        <SettingsRow
          field="maxHistorySize"
          label={t("settings.historyLimit")}
          description={t("settings.historyLimitHint")}
          stacked
        >
          <SettingsSegments
            value={current.maxHistorySize}
            options={[...HISTORY_OPTIONS, { value: 0, label: t("settings.unlimited") }]}
            onChange={(v) => update("maxHistorySize", v)}
          />
        </SettingsRow>
        <SettingsRow
          field="autoDeleteDays"
          label={t("settings.autoDelete")}
          description={t("settings.autoDeleteHint")}
          stacked
        >
          <SettingsSegments
            value={current.autoDeleteDays}
            options={AUTO_DELETE_KEYS.map(({ value, key }) => ({ value, label: t(key) }))}
            onChange={(v) => update("autoDeleteDays", v)}
          />
        </SettingsRow>
        <SettingsExcludedApps
          apps={current.excludedApps}
          onChange={(apps) => update("excludedApps", apps)}
        />
        <hr className="settings__separator" />
        <SettingsRow
          field="pasteMode"
          label={t("settings.pasteMode")}
          description={t("settings.pasteModeHint")}
        >
          <SettingsSegments
            value={current.pasteMode}
            options={
              [
                { value: "auto", label: t("settings.pasteAuto") },
                { value: "copy", label: t("settings.pasteCopy") },
              ] as const
            }
            onChange={(v) => update("pasteMode", v)}
          />
        </SettingsRow>
        <SettingsRow
          field="pasteFormat"
          label={t("settings.pasteFormat")}
          description={t("settings.pasteFormatHint")}
        >
          <SettingsSegments
            value={current.pasteFormat}
            options={
              [
                { value: "plain", label: t("settings.pasteFormatPlain") },
                { value: "original", label: t("settings.pasteFormatOriginal") },
              ] as const
            }
            onChange={(v) => update("pasteFormat", v)}
          />
        </SettingsRow>
        <hr className="settings__separator" />
        <SettingsRow field="autostart" label={t("settings.autostart")}>
          <SettingsSwitch
            checked={current.autostart}
            onChange={() => update("autostart", !current.autostart)}
            disabled={updater?.isolatedBuild}
          />
        </SettingsRow>
        {!updater?.storeBuild && !updater?.isolatedBuild && (
          <SettingsRow
            field="autoUpdateEnabled"
            label={t("settings.autoUpdate")}
            description={t("settings.autoUpdateHint")}
          >
            <SettingsSwitch
              checked={current.autoUpdateEnabled}
              onChange={() => update("autoUpdateEnabled", !current.autoUpdateEnabled)}
            />
          </SettingsRow>
        )}
        <SettingsRow
          field="rememberTypeFilter"
          label={t("settings.rememberFilter")}
          description={t("settings.rememberFilterHint")}
        >
          <SettingsSwitch
            checked={current.rememberTypeFilter}
            onChange={() => update("rememberTypeFilter", !current.rememberTypeFilter)}
          />
        </SettingsRow>
        <SettingsRow
          field="showCopiedOverlay"
          label={t("settings.copiedOverlay")}
          description={t("settings.copiedOverlayHint")}
        >
          <SettingsSwitch
            checked={current.showCopiedOverlay}
            onChange={() => update("showCopiedOverlay", !current.showCopiedOverlay)}
          />
        </SettingsRow>
        {current.showCopiedOverlay && (
          <>
            <SettingsRow field="overlayPosition" label={t("settings.overlayPosition")}>
              <SettingsSelect
                value={current.overlayPosition}
                onChange={(v) => update("overlayPosition", v)}
              >
                <option value="cursor">{t("settings.overlayPosition.cursor")}</option>
                <option value="top-center">{t("settings.overlayPosition.topCenter")}</option>
                <option value="bottom-center">{t("settings.overlayPosition.bottomCenter")}</option>
              </SettingsSelect>
            </SettingsRow>
            <SettingsRow field="overlayDuration" label={t("settings.overlayDuration")}>
              <SettingsSelect
                value={current.overlayDuration}
                onChange={(v) => update("overlayDuration", v)}
              >
                <option value="quick">{t("settings.overlayDuration.quick")}</option>
                <option value="comfortable">{t("settings.overlayDuration.comfortable")}</option>
                <option value="visible">{t("settings.overlayDuration.visible")}</option>
              </SettingsSelect>
            </SettingsRow>
            <SettingsRow field="overlayAnimation" label={t("settings.overlayAnimation")}>
              <SettingsSelect
                value={current.overlayAnimation}
                onChange={(v) => update("overlayAnimation", v)}
              >
                <option value="fade-down">{t("settings.overlayAnimation.fadeDown")}</option>
                <option value="fade-up">{t("settings.overlayAnimation.fadeUp")}</option>
                <option value="fade">{t("settings.overlayAnimation.fade")}</option>
                <option value="scale-down">{t("settings.overlayAnimation.scaleDown")}</option>
                <option value="pop">{t("settings.overlayAnimation.pop")}</option>
                <option value="blur">{t("settings.overlayAnimation.blur")}</option>
              </SettingsSelect>
            </SettingsRow>
          </>
        )}
        <SettingsRow
          field="windowPosition"
          label={t("settings.windowPosition")}
          description={t("settings.windowPositionHint")}
        >
          <SettingsSelect
            value={current.windowPosition}
            onChange={(v) => update("windowPosition", v)}
          >
            <option value="center">{t("settings.positionCenter")}</option>
            <option value="top-left">{t("settings.positionTopLeft")}</option>
            <option value="top-right">{t("settings.positionTopRight")}</option>
            <option value="bottom-left">{t("settings.positionBottomLeft")}</option>
            <option value="bottom-right">{t("settings.positionBottomRight")}</option>
          </SettingsSelect>
        </SettingsRow>
      </>
    );
  }

  function renderTabContent() {
    switch (activeTab) {
      case "general":
        return renderGeneralTab();
      case "shortcuts":
        return (
          <SettingsShortcuts
            hotkey={current.hotkey}
            plainTextHotkey={current.plainTextHotkey}
            shortcutPinWindow={current.shortcutPinWindow}
            shortcutFollowCursor={current.shortcutFollowCursor}
            keyLabels={keyLabels}
            onHotkeyChange={(v) => update("hotkey", v)}
            onPlainTextHotkeyChange={(v) => update("plainTextHotkey", v)}
            onShortcutPinWindowChange={(v) => update("shortcutPinWindow", v)}
            onShortcutFollowCursorChange={(v) => update("shortcutFollowCursor", v)}
          />
        );
      case "appearance":
        return (
          <SettingsAppearance
            theme={current.theme}
            accentColor={current.accentColor}
            fontSize={current.fontSize}
            uiFont={current.uiFont}
            codeFont={current.codeFont}
            windowEffect={current.windowEffect}
            onThemeChange={(v) => update("theme", v)}
            onAccentColorChange={(v) => update("accentColor", v)}
            onFontSizeChange={(v) => update("fontSize", v)}
            onUIFontChange={(v) => update("uiFont", v)}
            onCodeFontChange={(v) => update("codeFont", v)}
            onWindowEffectChange={(v) => update("windowEffect", v)}
          />
        );
      case "ai":
        return (
          <SettingsAI
            keyStatuses={keyStatuses}
            keysReady={keysReady}
            keysError={keysError}
            onKeysChanged={onKeysChanged}
            onRetryKeys={onRetryKeys}
            aiProvider={current.aiProvider}
            openaiModel={current.openaiModel}
            geminiModel={current.geminiModel}
            localEndpoint={drafts.localEndpoint ?? current.localEndpoint}
            localModel={drafts.localModel ?? current.localModel}
            customAIPrompts={drafts.customAIPrompts ?? current.customAIPrompts}
            onProviderChange={(v) => update("aiProvider", v)}
            onModelChange={(v) => update("openaiModel", v)}
            onGeminiModelChange={(v) => update("geminiModel", v)}
            anthropicModel={current.anthropicModel}
            onAnthropicModelChange={(v) => update("anthropicModel", v)}
            deepseekModel={current.deepseekModel}
            onDeepSeekModelChange={(v) => update("deepseekModel", v)}
            onLocalEndpointChange={(v, typed) => update("localEndpoint", v, typed)}
            onLocalModelChange={(v, typed) => update("localModel", v, typed)}
            onPromptsChange={(v, typed) => update("customAIPrompts", v, typed)}
          />
        );
      case "tags":
        return (
          <SettingsTags
            onError={setError}
            onDataChanged={onDataChanged}
            onTagRenamed={onTagRenamed}
            onTagDeleted={onTagDeleted}
            onOpenTag={onOpenTag}
          />
        );
      case "data":
        return (
          <SettingsData
            onDataChanged={onDataChanged}
            onManageTags={() => {
              setActiveTab("tags");
              tabsRef.current?.querySelector<HTMLElement>("#settings-tab-tags")?.focus();
            }}
          />
        );
      case "about":
        return (
          <div>
            <div className="settings__about">
              <div className="settings__about-name">Beetroot</div>
              <div className="settings__about-version">
                {t("settings.aboutVersion", { version: __APP_VERSION__ })}
              </div>
              {updater && !updater.storeBuild && !updater.isolatedBuild && (
                <div className="settings__about-update">
                  <button
                    className="settings__chip"
                    onClick={updater.checkForUpdates}
                    disabled={
                      updater.status.state === "checking" || updater.status.state === "downloading"
                    }
                  >
                    {updater.status.state === "checking"
                      ? t("update.checking")
                      : t("settings.checkForUpdates")}
                  </button>
                  <span className="settings__about-update-status" role="status">
                    {updater.status.state === "upToDate" && t("update.upToDate")}
                    {updater.status.state === "available" &&
                      t("update.available", { version: updater.status.version })}
                    {updater.status.state === "downloading" && t("update.downloading")}
                    {updater.status.state === "ready" && t("update.ready")}
                  </span>
                  {updater.status.state === "available" && (
                    <button className="settings__btn" onClick={updater.downloadAndInstall}>
                      {t("update.download")}
                    </button>
                  )}
                  {updater.status.state === "downloading" && (
                    <span aria-live="off">{updater.status.progress}%</span>
                  )}
                  {updater.status.state === "ready" && (
                    <button className="settings__btn" onClick={updater.restartApp}>
                      {t("update.restart")}
                    </button>
                  )}
                  {updater.status.state === "error" && (
                    <span
                      className="settings__about-update-status settings__about-update-status--error"
                      role="alert"
                    >
                      <IconAlertCircle size="var(--icon-sm)" stroke={1.75} aria-hidden />
                      {t("update.error", { error: updater.status.message })}
                    </span>
                  )}
                </div>
              )}
              <div className="settings__about-links">
                <a
                  className="settings__about-link"
                  {...tauriLink("https://github.com/mnardit/beetroot-releases")}
                >
                  {t("settings.aboutGithub")}
                </a>
                <a
                  className="settings__about-link"
                  {...tauriLink("https://github.com/mnardit/beetroot-releases/issues")}
                >
                  {t("settings.aboutReportIssue")}
                </a>
              </div>
              <div className="settings__about-links">
                <a
                  className="settings__about-link"
                  {...tauriLink(
                    "https://github.com/mnardit/beetroot-releases/blob/main/PRIVACY.md",
                  )}
                >
                  {t("settings.aboutPrivacy")}
                </a>
                <a
                  className="settings__about-link"
                  {...tauriLink("https://github.com/mnardit/beetroot-releases/blob/main/TERMS.md")}
                >
                  {t("settings.aboutTerms")}
                </a>
              </div>
              <div className="settings__about-credits">{t("settings.aboutCredits")}</div>
            </div>
            {onShowOnboarding && (
              <div className="settings__about-welcome">
                <button
                  className="settings__chip"
                  onClick={() => {
                    resetOnboarding();
                    onShowOnboarding();
                  }}
                >
                  {t("settings.showWelcomeGuide")}
                </button>
              </div>
            )}
          </div>
        );
    }
  }

  return (
    <div
      className="settings"
      ref={settingsRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onKeyDown={handleKeyDown}
      onPointerDown={handleFieldPointerDown}
    >
      {settings.windowMode === "pinned" && (
        <div className="drag-handle" data-tauri-drag-region>
          <IconGripHorizontal size={14} aria-hidden />
        </div>
      )}
      <div className="settings__header">
        <h2 className="settings__title" id="settings-title">
          {t("settings.title")}
        </h2>
        <Tooltip text={t("aria.closeSettings")} shortcut="Esc">
          <button
            className="settings__close"
            ref={closeRef}
            // Initial focus must not open a tooltip that consumes the first Escape.
            onFocus={(e) => {
              if (!settingsRef.current?.contains(e.relatedTarget)) e.stopPropagation();
            }}
            disabled={saving}
            aria-disabled={hasDraft || undefined}
            aria-describedby={hasDraft ? "settings-draft" : undefined}
            onClick={() => {
              if (!saveQueue.current && !hasDraft) onClose();
            }}
            aria-label={t("aria.closeSettings")}
          >
            <IconX aria-hidden />
          </button>
        </Tooltip>
      </div>

      <div className="settings__layout" inert={saving}>
        <ChoiceStrip
          kind="tabs"
          strip={tabsRef}
          selected={TABS.findIndex((tab) => tab.id === activeTab)}
          disabled={hasDraft}
        >
          <div
            className="settings__sidebar"
            role="tablist"
            aria-label={t("settings.title")}
            ref={tabsRef}
            aria-orientation="vertical"
            onKeyDown={(e) => {
              const tabIds = TABS.map((t) => t.id);
              const idx = tabIds.indexOf(activeTab);
              let next = -1;
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              const step = inlineStep(e.key);
              if (e.key === "ArrowDown" || step === 1) next = (idx + 1) % tabIds.length;
              else if (e.key === "ArrowUp" || step === -1)
                next = (idx - 1 + tabIds.length) % tabIds.length;
              else if (e.key === "Home") next = 0;
              else if (e.key === "End") next = tabIds.length - 1;
              if (next >= 0) {
                e.preventDefault();
                if (saveQueue.current || hasDraft) return;
                setError("");
                setActiveTab(tabIds[next]);
                const tablist = e.currentTarget;
                const buttons = tablist.querySelectorAll<HTMLElement>('[role="tab"]');
                buttons[next]?.focus();
              }
            }}
          >
            {TABS.map((tab) => (
              <button
                key={tab.id}
                id={`settings-tab-${tab.id}`}
                className={`settings__sidebar-item ${activeTab === tab.id ? "settings__sidebar-item--active" : ""}`}
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-disabled={hasDraft || undefined}
                aria-describedby={hasDraft ? "settings-draft" : undefined}
                aria-controls="settings-tabpanel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => {
                  if (saveQueue.current || hasDraft) return;
                  setError("");
                  setActiveTab(tab.id);
                }}
              >
                {t(tab.labelKey)}
              </button>
            ))}
          </div>
        </ChoiceStrip>
        <div
          className="settings__content"
          role="tabpanel"
          key={activeTab}
          id="settings-tabpanel"
          aria-labelledby={`settings-tab-${activeTab}`}
        >
          <div className="settings__column">
            <SettingsStatuses value={statuses}>{renderTabContent()}</SettingsStatuses>
          </div>
        </div>
      </div>

      {hasDraft && (
        <div className="settings__error" id="settings-draft">
          <IconAlertCircle aria-hidden />
          <span>
            {t("settings.localFailed")} ·{" "}
            {[
              drafts.localEndpoint !== undefined && t("settings.localEndpoint"),
              drafts.localModel !== undefined && t("settings.localModel"),
              drafts.customAIPrompts && t("settings.aiPrompts"),
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
          <button
            className="settings__btn"
            disabled={saving}
            onClick={handleEscape}
            aria-keyshortcuts="Escape"
          >
            {t("cancel")} <Kbd aria-hidden>Esc</Kbd>
          </button>
        </div>
      )}
      {error && (
        <div className="settings__error" role="alert">
          <IconAlertCircle aria-hidden />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
