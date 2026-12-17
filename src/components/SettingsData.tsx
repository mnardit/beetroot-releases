import { useState, useEffect, useRef } from "react";
import { getActiveLanguage, useTranslation } from "../lib/i18n";
import {
  getDataPath,
  changeDataPath,
  validateMoveTarget,
  switchDataPath,
  isDataFolderEmpty,
  pickFolder,
  checkDataPathDrive,
  checkCloudSync,
  dbGetStats,
  dbClearHistory,
} from "../lib/tauri";
import { setDialogActive } from "../lib/dialogState";
import type { DbStats } from "../lib/tauri";
import { createLogger } from "../lib/log";

import { IconLoader2 } from "@tabler/icons-react";
import { Tooltip } from "./Tooltip";
import { SettingsRow } from "./SettingsRow";
import { ConfirmDialog } from "./ConfirmDialog";

const log = createLogger("settings-data");

function formatBytes(bytes: number): string {
  const index = bytes < 1024 ? 0 : bytes < 1024 ** 2 ? 1 : 2;
  return new Intl.NumberFormat(getActiveLanguage(), {
    style: "unit",
    unit: ["byte", "kilobyte", "megabyte"][index],
    minimumFractionDigits: index ? 1 : 0,
    maximumFractionDigits: index ? 1 : 0,
  }).format(bytes / 1024 ** index);
}

interface SettingsDataProps {
  /** Opens the Tags tab. */
  onManageTags?: () => void;
  onDataChanged?: () => void;
}

export function SettingsData({ onManageTags, onDataChanged }: SettingsDataProps) {
  const t = useTranslation();
  const [dataPath, setDataPath] = useState("");
  const [migrating, setMigrating] = useState<"move" | "switch" | null>(null);
  const [stats, setStats] = useState<DbStats | null>(null);

  const [destination, setDestination] = useState<{
    mode: "move" | "switch";
    path: string;
    empty: boolean;
  } | null>(null);
  const [history, setHistory] = useState<{
    total: number;
    kept: number;
    include: boolean;
    throughId: number;
  } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [pathError, setPathError] = useState("");
  const [clearError, setClearError] = useState("");
  const busyRef = useRef(false);
  const busy = preparing || clearing || migrating !== null;

  async function askClear() {
    if (busyRef.current) return;
    busyRef.current = true;
    setPreparing(true);
    setClearError("");
    try {
      const {
        total_items: total,
        protected_items: kept,
        through_id: throughId,
      } = await dbGetStats();
      setHistory({ total, kept, throughId, include: false });
    } catch (e) {
      setClearError(String(e));
    } finally {
      busyRef.current = false;
      setPreparing(false);
    }
  }

  async function clear() {
    if (!history || busyRef.current) return;
    busyRef.current = true;
    setHistory(null);
    setClearing(true);
    try {
      await dbClearHistory(history.include, history.throughId);
      onDataChanged?.();
      setStats(await dbGetStats());
    } catch (e) {
      setClearError(String(e));
    } finally {
      busyRef.current = false;
      setClearing(false);
    }
  }

  useEffect(() => {
    getDataPath()
      .then(setDataPath)
      .catch((e) => log.warn("failed to get data path", e));
    dbGetStats()
      .then(setStats)
      .catch((e) => log.warn("failed to get stats", e));
    return () => setDialogActive(false);
  }, []);

  function reportMoveError(error: unknown, preparing: boolean) {
    log.warn("data folder move failed", error);
    if (error === "move_target_not_empty") setPathError(t("settings.moveNotEmpty"));
    else if (error === "move_missing_image") setPathError(t("settings.moveMissingImage"));
    else setPathError(t(preparing ? "settings.moveInvalid" : "settings.moveFailed"));
  }

  async function handleAction(mode: "move" | "switch") {
    if (busyRef.current) return;
    busyRef.current = true;
    setPreparing(true);
    setPathError("");
    try {
      setDialogActive(true);
      const selected = await pickFolder();
      setDialogActive(false);
      if (!selected) return;

      // Block if target is on a removable or network drive
      const driveKind = await checkDataPathDrive(selected);
      if (driveKind) {
        setPathError(t("warning.unstableDrive"));
        return;
      }

      // Block if target is inside a cloud sync folder
      const cloudService = await checkCloudSync(selected);
      if (cloudService) {
        setPathError(t("warning.cloudSync", { service: cloudService }));
        return;
      }

      if (mode === "move") await validateMoveTarget(selected);
      const empty = mode === "switch" && (await isDataFolderEmpty(selected));
      setDestination({ mode, path: selected, empty });
    } catch (e) {
      setDialogActive(false);
      if (mode === "move") reportMoveError(e, true);
      else setPathError(String(e));
    } finally {
      busyRef.current = false;
      setPreparing(false);
    }
  }

  async function relocate() {
    if (!destination || busyRef.current) return;
    busyRef.current = true;
    const { mode, path: selected } = destination;
    setDestination(null);
    try {
      setMigrating(mode);
      if (mode === "move") {
        await changeDataPath(selected);
      } else {
        await switchDataPath(selected);
      }
    } catch (e) {
      setDialogActive(false);
      if (mode === "move") reportMoveError(e, false);
      else setPathError(String(e));
    } finally {
      busyRef.current = false;
      setMigrating(null);
    }
  }

  return (
    <>
      {dataPath && (
        <SettingsRow
          error={pathError}
          label={t("settings.dataLocation")}
          description={t("settings.dataLocationHint")}
          stacked
        >
          <div className="settings__path-row">
            <Tooltip text={dataPath} overflowOnly>
              <span className="settings__path" dir="ltr" data-tooltip-label>
                {dataPath}
              </span>
            </Tooltip>
            <button
              className="settings__btn"
              aria-haspopup="dialog"
              aria-expanded={destination?.mode === "move"}
              onClick={() => handleAction("move")}
              aria-busy={migrating === "move"}
              aria-disabled={busy}
            >
              {migrating === "move" ? t("settings.moving") : t("settings.move") + "…"}
            </button>
            <button
              className="settings__btn"
              aria-haspopup="dialog"
              aria-expanded={destination?.mode === "switch"}
              onClick={() => handleAction("switch")}
              aria-busy={migrating === "switch"}
              aria-disabled={busy}
            >
              {migrating === "switch" ? t("settings.switching") : t("settings.switch") + "…"}
            </button>
          </div>
        </SettingsRow>
      )}
      {destination && (
        <ConfirmDialog
          title={t(destination.mode === "move" ? "settings.moveTitle" : "settings.switchTitle")}
          message={t(
            destination.mode === "move"
              ? "settings.movePath"
              : destination.empty
                ? "settings.switchEmptyPath"
                : "settings.switchPath",
            { path: destination.path },
          )}
          confirmLabel={t(destination.mode === "move" ? "settings.moveRestart" : "settings.switch")}
          confirmKind="primary"
          onCancel={() => setDestination(null)}
          onConfirm={relocate}
        />
      )}
      <SettingsRow
        error={clearError}
        label={t("settings.clearHistory")}
        description={t("settings.clearHint")}
      >
        <button
          className="settings__btn"
          aria-haspopup="dialog"
          aria-expanded={!!history}
          aria-busy={clearing}
          aria-disabled={busy}
          onClick={askClear}
        >
          {clearing && <IconLoader2 className="icon-spin" size={16} aria-hidden />}
          {t("settings.clearHistory")}…
        </button>
      </SettingsRow>
      {history && (
        <ConfirmDialog
          title={t("settings.clearTitle")}
          message={
            history.include
              ? t("settings.clearAll", { total: history.total })
              : t("settings.clearSome", {
                  count: history.total - history.kept,
                  kept: history.kept,
                })
          }
          checkbox={{
            label: t("settings.includeProtected"),
            checked: history.include,
            onChange: (include) => setHistory({ ...history, include }),
          }}
          confirmLabel={t("settings.clearHistory")}
          confirmDisabled={history.total === (history.include ? 0 : history.kept)}
          onCancel={() => setHistory(null)}
          onConfirm={clear}
        />
      )}
      <hr className="settings__separator" />
      {stats && (
        <SettingsRow label={t("settings.data")} stacked>
          <div className="settings__stats-grid">
            <span className="settings__stats-label">{t("stats.totalItems")}</span>
            <span>{stats.total_items}</span>
            <span className="settings__stats-label">{t("stats.textItems")}</span>
            <span>{stats.text_items}</span>
            <span className="settings__stats-label">{t("stats.imageItems")}</span>
            <span>{stats.image_items}</span>
            <span className="settings__stats-label">{t("stats.pinnedItems")}</span>
            <span>{stats.starred_items}</span>
            <span className="settings__stats-label">{t("stats.taggedItems")}</span>
            <span>{stats.tagged_items}</span>
            <span className="settings__stats-label">{t("stats.dbSize")}</span>
            <span>{formatBytes(stats.db_size_bytes)}</span>
            <span className="settings__stats-label">{t("stats.imagesDirSize")}</span>
            <span>{formatBytes(stats.images_dir_size_bytes)}</span>
          </div>
        </SettingsRow>
      )}
      {onManageTags && (
        <div>
          <button type="button" className="settings__btn" onClick={onManageTags}>
            {t("settings.manageTags")}
          </button>
        </div>
      )}
    </>
  );
}
