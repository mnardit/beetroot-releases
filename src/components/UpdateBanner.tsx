import {
  IconDownload,
  IconLoader2,
  IconCircleCheck,
  IconAlertCircle,
  IconX,
} from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import type { UpdateStatus } from "../hooks/useUpdater";
import { Tooltip } from "./Tooltip";
import "../styles/UpdateBanner.css";

interface UpdateBannerProps {
  status: UpdateStatus;
  onDownload: () => void;
  onRestart: () => void;
  onDismiss: () => void;
}

export function UpdateBanner({ status, onDownload, onRestart, onDismiss }: UpdateBannerProps) {
  const t = useTranslation();

  let message: string;
  switch (status.state) {
    case "available":
      message = t("update.available", { version: status.version });
      break;
    case "downloading":
      message = t("update.downloading");
      break;
    case "ready":
      message = t("update.ready");
      break;
    case "error":
      message = t("update.error", { error: status.message });
      break;
    default:
      message = "";
  }

  const progress = status.state === "downloading" ? ` ${status.progress}%` : "";
  return (
    <div className={message ? "popup-bar update-banner" : "sr-only"}>
      {status.state === "available" && <IconDownload aria-hidden />}
      {status.state === "downloading" && <IconLoader2 className="icon-spin" aria-hidden />}
      {status.state === "ready" && (
        <IconCircleCheck className="update-banner__success" aria-hidden />
      )}
      {status.state === "error" && <IconAlertCircle className="update-banner__error" aria-hidden />}
      <Tooltip text={message + progress} overflowOnly>
        <span className="update-banner__text" data-tooltip-label>
          <span role="status">{status.state !== "error" && message}</span>
          {status.state === "error" && <span role="alert">{message}</span>}
          {progress && <span aria-live="off">{progress}</span>}
        </span>
      </Tooltip>
      {(status.state === "available" || status.state === "ready") && (
        <>
          <button
            type="button"
            className="bar-button"
            onClick={status.state === "ready" ? onRestart : onDownload}
          >
            {t(status.state === "ready" ? "update.restart" : "update.download")}
          </button>
          <button type="button" className="bar-button bar-button--ghost" onClick={onDismiss}>
            {t("update.later")}
          </button>
        </>
      )}
      {status.state === "error" && (
        <Tooltip text={t("close")}>
          <button
            type="button"
            className="bar-button bar-button--ghost update-banner__close"
            onClick={onDismiss}
            aria-label={t("close")}
          >
            <IconX className="bar-icon-sm" aria-hidden />
          </button>
        </Tooltip>
      )}
    </div>
  );
}
