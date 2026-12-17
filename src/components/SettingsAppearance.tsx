import { useEffect, useRef, useState } from "react";
import { useTranslation } from "../lib/i18n";
import type { TranslationKey } from "../lib/i18n";
import { SettingsRow, SettingsSelect, SettingsSegments } from "./SettingsRow";
import { themes, resolveThemeId, getTheme, watchSystemTheme } from "../lib/themes";
import type { FontSize, WindowEffect } from "../lib/settings";
import { FONT_SIZE_PX, UI_FONTS, CODE_FONTS } from "../lib/settings";
import { getOsBuild } from "../lib/tauri";

interface SettingsAppearanceProps {
  theme: string;
  accentColor: string;
  fontSize: FontSize;
  uiFont: string;
  codeFont: string;
  windowEffect: WindowEffect;
  onThemeChange: (theme: string) => void;
  onAccentColorChange: (color: string) => void;
  onFontSizeChange: (size: FontSize) => void;
  onUIFontChange: (font: string) => void;
  onCodeFontChange: (font: string) => void;
  onWindowEffectChange: (effect: WindowEffect) => void;
}

export function SettingsAppearance({
  theme,
  accentColor,
  fontSize,
  uiFont,
  codeFont,
  windowEffect,
  onThemeChange,
  onAccentColorChange,
  onFontSizeChange,
  onUIFontChange,
  onCodeFontChange,
  onWindowEffectChange,
}: SettingsAppearanceProps) {
  const t = useTranslation();
  const baseTheme = getTheme(resolveThemeId(theme));
  const currentAccent = accentColor || baseTheme.colors["--accent"];
  const pickerRef = useRef<HTMLInputElement>(null);

  const previous = useRef({ theme, accentColor });
  useEffect(() => {
    const before = previous.current;
    previous.current = { theme, accentColor };
    // Rechecking the saved value refreshes the row status without another write.
    // A theme change that dropped the accent already reported a fresh refusal.
    const recheck = () => onAccentColorChange(accentColor);
    if (theme !== before.theme && accentColor === before.accentColor) recheck();
    if (theme === "auto") return watchSystemTheme(recheck);
  }, [theme, accentColor, onAccentColorChange]);

  useEffect(() => {
    if (pickerRef.current) pickerRef.current.value = currentAccent;
  }, [currentAccent]);

  // React's onChange also fires for intermediate input events. Only commit the
  // native picker's final choice, keeping the saved swatch until the write succeeds.
  useEffect(() => {
    const picker = pickerRef.current;
    if (!picker) return;
    const commit = () => {
      const pick = picker.value;
      picker.value = currentAccent;
      onAccentColorChange(pick);
    };
    picker.addEventListener("change", commit);
    return () => picker.removeEventListener("change", commit);
  }, [currentAccent, onAccentColorChange]);

  const [osBuild, setOsBuild] = useState(99999); // assume Win11 until known
  useEffect(() => {
    getOsBuild()
      .then(setOsBuild)
      .catch(() => {});
  }, []);
  const isWin11 = osBuild >= 22000;
  const effectOptions: { value: WindowEffect; key: TranslationKey }[] = [
    ...(isWin11 ? [{ value: "mica" as const, key: "settings.effectMica" as const }] : []),
    { value: "acrylic", key: "settings.effectAcrylic" },
    { value: "solid", key: "settings.effectSolid" },
  ];

  return (
    <>
      <SettingsRow field="theme" label={t("settings.theme")}>
        <SettingsSelect value={theme} onChange={onThemeChange}>
          <option value="auto">{t("settings.system")}</option>
          {themes.map((th) => (
            <option key={th.id} value={th.id}>
              {th.name}
            </option>
          ))}
        </SettingsSelect>
      </SettingsRow>
      <SettingsRow field="accentColor" label={t("settings.accentColor")}>
        <input
          type="color"
          className="settings__color-picker"
          aria-label={t("settings.accentColor")}
          ref={pickerRef}
          defaultValue={currentAccent}
        />
        {accentColor && (
          <button className="settings__btn" onClick={() => onAccentColorChange("")}>
            {t("settings.resetAccent")}
          </button>
        )}
      </SettingsRow>
      <SettingsRow
        field="windowEffect"
        label={t("settings.windowEffect")}
        description={t("settings.windowEffectHint")}
        stacked
      >
        <SettingsSegments
          value={windowEffect}
          options={effectOptions.map(({ key, value }) => ({ value, label: t(key) }))}
          onChange={onWindowEffectChange}
        />
      </SettingsRow>
      <hr className="settings__separator" />
      <SettingsRow field="fontSize" label={t("settings.fontSize")}>
        <SettingsSelect value={fontSize} onChange={onFontSizeChange}>
          {(
            [
              { value: "compact", key: "settings.fontCompact" },
              { value: "small", key: "settings.fontSmall" },
              { value: "default", key: "settings.fontDefault" },
              { value: "large", key: "settings.fontLarge" },
              { value: "larger", key: "settings.fontLarger" },
              { value: "largest", key: "settings.fontLargest" },
            ] as const
          ).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {t(opt.key)} ({FONT_SIZE_PX[opt.value]}px)
            </option>
          ))}
        </SettingsSelect>
      </SettingsRow>
      <SettingsRow
        field="uiFont"
        label={t("settings.uiFont")}
        description={t("settings.uiFontHint")}
      >
        <SettingsSelect value={uiFont} onChange={onUIFontChange}>
          {UI_FONTS.map((font) => (
            <option key={font.value} value={font.value} style={{ fontFamily: font.family }}>
              {font.value === "system" ? t("settings.system") : font.label}
            </option>
          ))}
        </SettingsSelect>
      </SettingsRow>
      <SettingsRow
        field="codeFont"
        label={t("settings.codeFont")}
        description={t("settings.codeFontHint")}
      >
        <SettingsSelect value={codeFont} onChange={onCodeFontChange}>
          {CODE_FONTS.map((font) => (
            <option key={font.value} value={font.value} style={{ fontFamily: font.family }}>
              {font.value === "system" ? t("settings.system") : font.label}
            </option>
          ))}
        </SettingsSelect>
      </SettingsRow>
    </>
  );
}
