import { useEffect, useId, useState } from "react";
import { Tooltip } from "./Tooltip";
import { SettingsRow, SettingsSelect } from "./SettingsRow";
import { IconAlertCircle, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { getAppDisplayName } from "../lib/appNames";
import {
  canExcludeMore,
  isExcludedApp,
  MAX_EXCLUDED_APPS,
  normalizeExeName,
} from "../lib/excludedApps";
import { loadKnownApps } from "../lib/knownApps";
import { createLogger } from "../lib/log";

const log = createLogger("settings-excluded-apps");

interface Props {
  apps: string[];
  onChange: (apps: string[]) => void;
}

/**
 * Apps whose clips are not stored, by program file name. The picker lists program files seen
 * in history and the icon cache, apps without an icon included.
 */
export function SettingsExcludedApps({ apps, onChange }: Props) {
  const t = useTranslation();
  const [seen, setSeen] = useState<{ exe: string; name: string; source: string }[]>([]);
  const [draft, setDraft] = useState("");
  const errorId = useId();
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadKnownApps()
      .then((known) => {
        if (cancelled) return;
        setSeen(
          known
            .filter((app) => app.sourceApp !== "AI")
            .map((app) => ({
              exe: app.exeFile,
              source: app.sourceApp,
              name: app.displayName || getAppDisplayName(app.sourceApp),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch((e) => log.warn("failed to list apps", e));
    return () => {
      cancelled = true;
    };
  }, []);

  const full = !canExcludeMore(apps);

  function add(value: string): boolean {
    const name = normalizeExeName(value);
    if (!name) return false;
    if (!isExcludedApp(name, apps) && !full) onChange([...apps, name]);
    return true;
  }

  function addTyped() {
    if (!draft.trim()) return;
    if (add(draft)) {
      setDraft("");
      setInvalid(false);
    } else {
      setInvalid(true);
    }
  }

  const choices = seen.filter((app) => !isExcludedApp(app.exe, apps));

  return (
    <SettingsRow
      field="excludedApps"
      label={t("settings.excludedApps")}
      description={t("settings.excludedAppsHint")}
      stacked
    >
      {apps.length === 0 && (
        <div className="settings__data-hint">{t("settings.excludedAppsEmpty")}</div>
      )}
      <ul className="settings__excluded-list">
        {apps.map((exe) => {
          // The OS name of an ordinary app; a runtime such as python.exe keeps its own name,
          // since every tool on it is excluded.
          const known = seen.find(
            (app) =>
              app.exe.toLowerCase() === exe.toLowerCase() &&
              app.source.toLowerCase() === exe.toLowerCase(),
          );
          const name = known?.name ?? getAppDisplayName(exe);
          return (
            <li key={exe}>
              <Tooltip text={name} overflowOnly>
                <span data-tooltip-label>{name}</span>
              </Tooltip>
              <Tooltip text={exe} overflowOnly>
                <span className="settings__excluded-exe" data-tooltip-label>
                  {exe}
                </span>
              </Tooltip>
              <Tooltip text={t("settings.excludedAppRemove", { app: name })}>
                <button
                  className="settings__excluded-remove"
                  type="button"
                  aria-label={t("settings.excludedAppRemove", { app: name })}
                  onClick={() => onChange(apps.filter((app) => app !== exe))}
                >
                  <IconTrash size={14} aria-hidden />
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <div className="settings__excluded-add">
        {choices.length > 0 && (
          <SettingsSelect
            label={t("settings.excludedAppsPick")}
            value=""
            disabled={full}
            onChange={(value) => {
              if (value) add(value);
            }}
          >
            <option value="">{t("settings.excludedAppsPick")}</option>
            {choices.map((app) => (
              <option key={app.exe} value={app.exe}>
                {app.name.toLowerCase() === app.exe.toLowerCase()
                  ? app.exe
                  : `${app.name} (${app.exe})`}
              </option>
            ))}
          </SettingsSelect>
        )}
        <div className="settings__excluded-entry">
          <input
            type="text"
            className="settings__ai-input"
            placeholder="app.exe"
            aria-label={t("settings.excludedAppsType")}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            value={draft}
            maxLength={255}
            disabled={full}
            autoComplete="off"
            onChange={(e) => {
              setDraft(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                addTyped();
              }
            }}
          />
          <button
            className="settings__chip"
            type="button"
            disabled={full || !draft.trim()}
            onClick={addTyped}
          >
            {t("settings.excludedAppsAdd")}
          </button>
        </div>
      </div>
      {full && (
        <div className="settings__data-hint" role="status">
          {t("settings.excludedAppsFull", { max: MAX_EXCLUDED_APPS })}
        </div>
      )}
      {invalid && (
        <div className="settings__error" id={errorId} role="alert">
          <IconAlertCircle aria-hidden />
          {t("settings.excludedAppsInvalid")}
        </div>
      )}
    </SettingsRow>
  );
}
