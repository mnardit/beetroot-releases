import { useEffect, useId, useRef, useState } from "react";
import {
  IconAlertCircle,
  IconCheck,
  IconDeviceFloppy,
  IconTrash,
  IconPlugConnected,
  IconRefresh,
} from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { CLOUD_PROVIDERS, type CloudProvider } from "../lib/settings";
import { saveApiKey, deleteApiKey, validateApiKey } from "../lib/tauri";
import { discardLegacyApiKey, hasLegacyApiKey } from "../lib/secrets-migration";
import { Tooltip } from "./Tooltip";

type KeyAction = "save" | "delete" | "test";

interface CloudKeyEditorProps {
  provider: CloudProvider;
  hasKey: boolean;
  ready: boolean;
  migrationError: boolean;
  onKeysChanged: () => Promise<void>;
}

export function CloudKeyEditor({
  provider,
  hasKey,
  ready,
  migrationError,
  onKeysChanged,
}: CloudKeyEditorProps) {
  const t = useTranslation();
  const [key, setKey] = useState("");
  const statusId = useId();
  const errorId = useId();
  const [pending, setPending] = useState<KeyAction | null>(null);
  const busy = pending !== null;
  const [status, setStatus] = useState<"idle" | "valid" | "invalid" | "error">("idle");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run(action: KeyAction) {
    setPending(action);
    setStatus("idle");
    try {
      if (action === "test") {
        await validateApiKey(provider);
        if (mounted.current) setStatus("valid");
      } else {
        if (action === "save") await saveApiKey(provider, key);
        else await deleteApiKey(provider);
        if (mounted.current) setKey("");
        await onKeysChanged();
      }
    } catch {
      if (mounted.current) setStatus(action === "test" ? "invalid" : "error");
    } finally {
      if (mounted.current) setPending(null);
    }
  }

  const failed = status === "error" || migrationError || status === "invalid";
  const valid = !failed && ready && !busy && (status === "valid" || hasKey);
  function statusMessage() {
    if (status === "error") return t("settings.aiKeyStorageError");
    if (migrationError) return t("settings.aiMigrationError");
    if (pending === "save") return t("settings.saving");
    if (pending === "delete") return t("settings.deleting");
    if (pending === "test") return t("settings.aiKeyTesting");
    if (!ready) return t("loading");
    if (status === "valid") return t("settings.aiKeyValid");
    if (status === "invalid") return t("settings.aiKeyInvalid");
    return t(hasKey ? "settings.aiKeySaved" : "settings.aiKeyMissing");
  }

  return (
    <>
      <div className="settings__ai-key-row">
        <input
          type="password"
          className="settings__ai-input"
          autoComplete="off"
          dir="ltr"
          aria-label={t("settings.aiKeyInput")}
          aria-invalid={failed}
          aria-describedby={failed ? errorId : statusId}
          placeholder={t("settings.aiKeyInput")}
          value={key}
          maxLength={1024}
          disabled={!ready || busy}
          onChange={(e) => {
            setKey(e.target.value);
            setStatus("idle");
          }}
        />
        <Tooltip text={t("settings.aiSaveKey")}>
          <button
            type="button"
            className="settings__chip"
            aria-label={t("settings.aiSaveKey")}
            disabled={!ready || busy || !key.trim()}
            onClick={() => void run("save")}
          >
            <IconDeviceFloppy size={16} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip text={t("settings.aiDeleteKey")}>
          <button
            type="button"
            className="settings__chip"
            aria-label={t("settings.aiDeleteKey")}
            disabled={!ready || busy || !hasKey}
            onClick={() => void run("delete")}
          >
            <IconTrash size={16} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip text={t("settings.aiTestKey")}>
          <button
            type="button"
            className="settings__chip"
            aria-label={t("settings.aiTestKey")}
            disabled={!ready || busy || !hasKey || !!key}
            onClick={() => void run("test")}
          >
            <IconPlugConnected size={16} aria-hidden />
          </button>
        </Tooltip>
      </div>
      <div
        id={statusId}
        role="status"
        className={failed ? "sr-only" : valid ? "settings__saved" : "settings__ai-model-desc"}
      >
        {valid && <IconCheck aria-hidden />}
        {!failed && <span>{statusMessage()}</span>}
      </div>
      <div id={errorId} role="alert" className={failed ? "settings__error" : "sr-only"}>
        {failed && <IconAlertCircle aria-hidden />}
        {failed && <span>{statusMessage()}</span>}
      </div>
    </>
  );
}

/** Migration blocks all settings writes, regardless of the provider in use. */
export function KeyMigrationRecovery({ onRetry }: { onRetry: () => void }) {
  const t = useTranslation();
  const [confirmDiscard, setConfirmDiscard] = useState<CloudProvider | null>(null);
  const [failed, setFailed] = useState(false);
  const names = {
    openai: t("settings.aiProviderOpenai"),
    gemini: t("settings.aiProviderGemini"),
    anthropic: t("settings.aiProviderAnthropic"),
    deepseek: t("settings.aiProviderDeepSeek"),
  };
  return (
    <>
      <button type="button" className="settings__btn" onClick={onRetry}>
        <IconRefresh size={16} aria-hidden />
        {t("settings.aiRetryKeys")}
      </button>
      {failed && (
        <div role="alert" className="settings__error">
          {t("settings.aiKeyStorageError")}
        </div>
      )}
      {CLOUD_PROVIDERS.filter(hasLegacyApiKey).map((provider) => (
        <div
          className="settings__ai-key-row"
          role="group"
          aria-label={names[provider]}
          key={provider}
        >
          {confirmDiscard === provider ? (
            <>
              <p role="alert">
                {t("settings.aiDiscardLegacyConfirm", { provider: names[provider] })}
              </p>
              <button
                type="button"
                className="settings__btn"
                onClick={() => {
                  try {
                    discardLegacyApiKey(provider);
                    setConfirmDiscard(null);
                    setFailed(false);
                    onRetry();
                  } catch {
                    setFailed(true);
                  }
                }}
              >
                {t("settings.aiConfirmDiscard")}
              </button>
              <button
                type="button"
                className="settings__btn"
                onClick={() => setConfirmDiscard(null)}
              >
                {t("cancel")}
              </button>
            </>
          ) : (
            <>
              <span>{names[provider]}</span>
              <button
                type="button"
                className="settings__btn"
                onClick={() => setConfirmDiscard(provider)}
              >
                {t("settings.aiDiscardLegacy")}
              </button>
            </>
          )}
        </div>
      ))}
    </>
  );
}
