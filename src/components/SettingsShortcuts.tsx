import { useState, useRef } from "react";
import { useEscapeLayer } from "../lib/escape-layers";
import { Kbd } from "./Kbd";
import { SettingsRow } from "./SettingsRow";
import type { TranslationKey } from "../lib/i18n";
import { useTranslation } from "../lib/i18n";
import {
  DEFAULT_HOTKEY,
  buildHotkey,
  displayHotkey,
  MODIFIER_MAP,
  applyAltGrStrip,
} from "../lib/hotkey-utils";

interface SettingsShortcutsProps {
  hotkey: string;
  plainTextHotkey: string;
  shortcutPinWindow: string;
  shortcutFollowCursor: string;
  keyLabels: Record<string, string>;
  onHotkeyChange: (v: string) => void;
  onPlainTextHotkeyChange: (v: string) => void;
  onShortcutPinWindowChange: (v: string) => void;
  onShortcutFollowCursorChange: (v: string) => void;
}

interface RecorderConfig {
  field: "hotkey" | "plainTextHotkey" | "shortcutPinWindow" | "shortcutFollowCursor";
  labelKey: TranslationKey;
  hintKey?: TranslationKey;
  value: string;
  defaultValue: string;
  onChange: (v: string) => void;
  /** Whether the shortcut is optional (can be cleared). */
  optional: boolean;
}

export function SettingsShortcuts({
  hotkey,
  plainTextHotkey,
  shortcutPinWindow,
  shortcutFollowCursor,
  keyLabels,
  onHotkeyChange,
  onPlainTextHotkeyChange,
  onShortcutPinWindowChange,
  onShortcutFollowCursorChange,
}: SettingsShortcutsProps) {
  const t = useTranslation();

  const recorders: RecorderConfig[] = [
    {
      labelKey: "settings.shortcutGlobalHotkey",
      field: "hotkey",
      value: hotkey,
      defaultValue: DEFAULT_HOTKEY,
      onChange: onHotkeyChange,
      optional: false,
    },
    {
      labelKey: "settings.shortcutPlainText",
      hintKey: "settings.plainTextHotkeyHint",
      field: "plainTextHotkey",
      value: plainTextHotkey,
      defaultValue: "",
      onChange: onPlainTextHotkeyChange,
      optional: true,
    },
    {
      labelKey: "settings.shortcutPinWindow",
      hintKey: "settings.shortcutPinWindowHint",
      field: "shortcutPinWindow",
      value: shortcutPinWindow,
      defaultValue: "Alt+KeyP",
      onChange: onShortcutPinWindowChange,
      optional: true,
    },
    {
      labelKey: "settings.shortcutFollowCursor",
      field: "shortcutFollowCursor",
      value: shortcutFollowCursor,
      defaultValue: "Alt+KeyF",
      onChange: onShortcutFollowCursorChange,
      optional: true,
    },
  ];

  return (
    <>
      <div className="settings__data-hint">{t("settings.shortcutsGlobalHint")}</div>

      {recorders.slice(0, 2).map((rec) => (
        <ShortcutRecorder key={rec.labelKey} config={rec} keyLabels={keyLabels} />
      ))}

      <hr className="settings__separator" />
      <div className="settings__data-hint">{t("settings.shortcutsLocalHint")}</div>

      {recorders.slice(2).map((rec) => (
        <ShortcutRecorder key={rec.labelKey} config={rec} keyLabels={keyLabels} />
      ))}
    </>
  );
}

function ShortcutRecorder({
  config,
  keyLabels,
}: {
  config: RecorderConfig;
  keyLabels: Record<string, string>;
}) {
  const t = useTranslation();
  const [recording, setRecording] = useState(false);
  const [liveModifiers, setLiveModifiers] = useState("");
  const modifiersRef = useRef(new Set<string>());

  function stop() {
    setRecording(false);
    modifiersRef.current.clear();
    setLiveModifiers("");
  }
  useEscapeLayer(recording, stop);
  const recorderRef = useRef<HTMLButtonElement>(null);
  const defaultDisplay = config.defaultValue ? displayHotkey(config.defaultValue, keyLabels) : "";
  const showReset = config.value !== config.defaultValue;

  return (
    <SettingsRow
      field={config.field}
      label={t(config.labelKey)}
      description={config.hintKey && t(config.hintKey)}
      stacked
    >
      <div
        className="settings__hotkey-row"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) stop();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (recording && event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            stop();
            recorderRef.current?.focus();
          }
        }}
      >
        {!recording && (
          <span className="settings__keys" dir={config.value ? "ltr" : undefined}>
            {config.value
              ? config.value
                  .split("+")
                  .map((part) => <Kbd key={part}>{displayHotkey(part, keyLabels)}</Kbd>)
              : t("settings.plainTextHotkeyNone")}
          </span>
        )}
        <button
          className={`settings__hotkey-recorder ${recording ? "settings__hotkey-recorder--recording" : ""}`}
          ref={recorderRef}
          dir={liveModifiers ? "ltr" : undefined}
          onClick={() => {
            if (recording) stop();
            else setRecording(true);
          }}
          onKeyDown={(e) => {
            if (!recording || e.key === "Tab" || e.nativeEvent.isComposing || e.keyCode === 229)
              return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") {
              stop();
              return;
            }
            const mod = MODIFIER_MAP[e.code];
            if (mod) modifiersRef.current.add(mod);
            modifiersRef.current = applyAltGrStrip(modifiersRef.current, e.code);
            if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) {
              const mods = [...modifiersRef.current].join("+");
              setLiveModifiers(mods ? `${mods}+...` : "");
              return;
            }
            const combo = buildHotkey(modifiersRef.current, e.code);
            if (combo) {
              config.onChange(combo);
              stop();
            }
          }}
          onKeyUp={(e) => {
            if (!recording) return;
            if (e.code === "AltRight") modifiersRef.current.delete("AltGr");
            const mod = MODIFIER_MAP[e.code];
            if (mod) modifiersRef.current.delete(mod);
            const mods = [...modifiersRef.current].join("+");
            setLiveModifiers(mods ? `${mods}+...` : "");
          }}
          aria-live="polite"
          aria-label={recording ? undefined : `${t("settings.change")} ${t(config.labelKey)}`}
        >
          {recording ? liveModifiers || t("settings.hotkeyRecording") : t("settings.change")}
        </button>
        {recording && (
          <button
            className="settings__btn settings__btn--ghost"
            onClick={() => {
              stop();
              recorderRef.current?.focus();
            }}
          >
            {t("cancel")}
          </button>
        )}
        {!recording && showReset && (
          <button
            className="settings__chip"
            onClick={() => {
              config.onChange(config.defaultValue);
              setRecording(false);
            }}
          >
            {defaultDisplay
              ? `${t("settings.hotkeyReset")} (${defaultDisplay})`
              : t("settings.hotkeyReset")}
          </button>
        )}
        {!recording && config.optional && config.value && (
          <button
            className="settings__chip"
            onClick={() => {
              config.onChange("");
              setRecording(false);
            }}
          >
            {t("settings.shortcutClear")}
          </button>
        )}
      </div>
    </SettingsRow>
  );
}
