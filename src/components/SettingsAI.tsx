import { useState, useEffect, useRef } from "react";
import { IconAlertCircle, IconCheck, IconX } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import type {
  AIProvider,
  CloudProvider,
  OpenAIModel,
  GeminiModel,
  AnthropicModel,
  DeepSeekModel,
  CustomAIPrompt,
} from "../lib/settings";
import {
  MAX_QUICK_ACCESS_PROMPTS,
  MAX_CUSTOM_PROMPTS,
  MAX_LOCAL_MODEL_LENGTH,
  getPromptLabel,
  normalizeLocalEndpoint,
} from "../lib/settings";
import { testLocalEndpoint, listLocalModels } from "../lib/tauri";

import { SettingsRow, SettingsSegments, SettingsInput, SettingsSelect } from "./SettingsRow";
import { useSettingsInput } from "../hooks/useSettingsInput";
import { Tooltip } from "./Tooltip";
import { CloudKeyEditor, KeyMigrationRecovery } from "./CloudKeyEditor";

export interface KeySettingsProps {
  keyStatuses: Record<CloudProvider, boolean>;
  keysReady: boolean;
  keysError: boolean;
  onKeysChanged: () => Promise<void>;
  onRetryKeys: () => void;
}

type CommitResult = boolean | void | Promise<boolean | void>;

interface SettingsAIProps extends KeySettingsProps {
  aiProvider: AIProvider;
  openaiModel: OpenAIModel;
  geminiModel: GeminiModel;
  anthropicModel: AnthropicModel;
  deepseekModel: DeepSeekModel;
  localEndpoint: string;
  localModel: string;
  customAIPrompts: CustomAIPrompt[];
  onProviderChange: (provider: AIProvider) => void;
  onModelChange: (model: OpenAIModel) => void;
  onGeminiModelChange: (model: GeminiModel) => void;
  onAnthropicModelChange: (model: AnthropicModel) => void;
  onDeepSeekModelChange: (model: DeepSeekModel) => void;
  onLocalEndpointChange: (endpoint: string, typed?: boolean) => CommitResult;
  onLocalModelChange: (model: string, typed?: boolean) => CommitResult;
  onPromptsChange: (prompts: CustomAIPrompt[], typed?: boolean) => CommitResult;
}

function isBuiltin(id: string): boolean {
  return id.startsWith("builtin-");
}

export function SettingsAI({
  aiProvider,
  keyStatuses,
  keysReady,
  keysError,
  onKeysChanged,
  onRetryKeys,
  openaiModel,
  geminiModel,
  anthropicModel,
  deepseekModel,
  localEndpoint,
  localModel,
  customAIPrompts,
  onProviderChange,
  onModelChange,
  onGeminiModelChange,
  onAnthropicModelChange,
  onDeepSeekModelChange,
  onLocalEndpointChange,
  onLocalModelChange,
  onPromptsChange,
}: SettingsAIProps) {
  const t = useTranslation();
  const mountedRef = useRef(true);
  const localRequestRef = useRef(0);
  const modelRef = useRef(localModel);
  useEffect(() => {
    modelRef.current = localModel;
  }, [localModel]);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      timers.forEach(clearTimeout);
    };
  }, []);
  const safeTimeout = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      if (mountedRef.current) fn();
    }, ms);
    timersRef.current.push(id);
  };
  const [localTestStatus, setLocalTestStatus] = useState<
    "idle" | "testing" | "connected" | "failed"
  >("idle");
  const { input: endpoint, commit: commitEndpoint } = useSettingsInput(
    localEndpoint,
    (v) => onLocalEndpointChange(v, true),
    () => {
      localRequestRef.current++;
      setLocalTestStatus("idle");
    },
  );
  const localPreset =
    localEndpoint === "http://127.0.0.1:1234"
      ? "lmstudio"
      : localEndpoint === "http://127.0.0.1:11434"
        ? "ollama"
        : "custom";
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const canonicalEndpoint = normalizeLocalEndpoint(localEndpoint);
  // Auto-fetch Ollama models on mount
  useEffect(() => {
    const generation = localRequestRef.current;
    if (localPreset === "ollama" && canonicalEndpoint) {
      listLocalModels(canonicalEndpoint)
        .then((models) => models.filter((m) => m.length <= MAX_LOCAL_MODEL_LENGTH))
        .then((models) => {
          if (mountedRef.current && generation === localRequestRef.current)
            setAvailableModels(models);
        })
        .catch(() => {});
    }
  }, [localPreset, canonicalEndpoint, aiProvider]);

  const builtinPrompts = customAIPrompts.filter((p) => isBuiltin(p.id));
  const userPrompts = customAIPrompts.filter((p) => !isBuiltin(p.id));
  const textQuickCount = customAIPrompts.filter(
    (p) => p.quickAccess && (p.type || "text") === "text",
  ).length;
  const imageQuickCount = customAIPrompts.filter(
    (p) => p.quickAccess && (p.type || "text") === "image",
  ).length;

  function quickMenuFull(type = "text") {
    return (type === "image" ? imageQuickCount : textQuickCount) >= MAX_QUICK_ACCESS_PROMPTS;
  }

  async function handleTestLocalConnection() {
    const ep = normalizeLocalEndpoint(endpoint.value);
    const generation = ++localRequestRef.current;
    const current = () => mountedRef.current && generation === localRequestRef.current;
    if (!(await commitEndpoint()) || !ep || !current()) return;
    if (endpoint.value === localEndpoint && ep !== localEndpoint) {
      if ((await onLocalEndpointChange(ep)) === false || !current()) return;
    }
    setLocalTestStatus("testing");
    try {
      const result = await testLocalEndpoint(ep);
      if (!current()) return;
      if (result.ok) {
        setLocalTestStatus("connected");
        safeTimeout(() => {
          if (current()) setLocalTestStatus("idle");
        }, 3000);
        listLocalModels(ep)
          .then((models) => models.filter((m) => m.length <= MAX_LOCAL_MODEL_LENGTH))
          .then((models) => {
            if (!current()) return;
            setAvailableModels(models);
            if (models.length > 0 && !models.includes(modelRef.current)) {
              onLocalModelChange(models[0]);
            }
          })
          .catch(() => {});
      } else {
        setLocalTestStatus("failed");
        safeTimeout(() => {
          if (current()) setLocalTestStatus("idle");
        }, 3000);
      }
    } catch {
      if (!current()) return;
      setLocalTestStatus("failed");
      safeTimeout(() => {
        if (current()) setLocalTestStatus("idle");
      }, 3000);
    }
  }

  function handleAddPrompt() {
    if (customAIPrompts.length >= MAX_CUSTOM_PROMPTS) return;
    onPromptsChange([...customAIPrompts, { id: crypto.randomUUID(), name: "", prompt: "" }]);
  }

  function handleUpdatePrompt(id: string, field: "name" | "prompt" | "type", value: string) {
    return onPromptsChange(
      customAIPrompts.map((p) => {
        if (p.id !== id) return p;
        const updated = { ...p, [field]: value };
        if (field === "type" && p.quickAccess && quickMenuFull(value)) updated.quickAccess = false;
        return updated;
      }),
      field !== "type",
    );
  }

  function handleToggleQuickAccess(id: string, checked: boolean) {
    onPromptsChange(customAIPrompts.map((p) => (p.id === id ? { ...p, quickAccess: checked } : p)));
  }

  function handleDeletePrompt(id: string) {
    onPromptsChange(customAIPrompts.filter((p) => p.id !== id));
  }

  return (
    <>
      <SettingsRow field="aiProvider" label={t("settings.aiProvider")} stacked>
        <SettingsSegments
          value={aiProvider}
          options={
            [
              { value: "openai", label: t("settings.aiProviderOpenai") },
              { value: "gemini", label: t("settings.aiProviderGemini") },
              { value: "anthropic", label: t("settings.aiProviderAnthropic") },
              { value: "deepseek", label: t("settings.aiProviderDeepSeek") },
              { value: "local", label: t("settings.aiProviderLocal") },
            ] as const
          }
          onChange={(provider) => {
            localRequestRef.current++;
            setLocalTestStatus("idle");
            onProviderChange(provider);
          }}
        />
      </SettingsRow>
      {(aiProvider !== "local" || keysError) && (
        <SettingsRow
          label={t("settings.aiKeyInput")}
          error={keysError && aiProvider === "local" ? t("settings.aiMigrationError") : undefined}
          stacked
        >
          {aiProvider !== "local" && (
            <CloudKeyEditor
              key={aiProvider}
              provider={aiProvider}
              hasKey={keyStatuses[aiProvider]}
              ready={keysReady}
              migrationError={keysError}
              onKeysChanged={onKeysChanged}
            />
          )}
          {keysError && <KeyMigrationRecovery onRetry={onRetryKeys} />}
        </SettingsRow>
      )}
      {aiProvider === "openai" && (
        <SettingsRow
          field="openaiModel"
          label={t("settings.aiModel")}
          description={t("settings.aiDescription")}
          stacked
        >
          <SettingsSegments
            value={openaiModel}
            options={
              [
                { value: "gpt-6-luna", label: "gpt-6-luna" },
                { value: "gpt-6.1-terra", label: "gpt-6.1-terra" },
              ] as const
            }
            onChange={onModelChange}
          />
          <div className="settings__ai-model-desc">
            {openaiModel === "gpt-6-luna"
              ? t("settings.aiModelNanoDesc")
              : t("settings.aiModelMiniDesc")}
          </div>
        </SettingsRow>
      )}
      {aiProvider === "gemini" && (
        <SettingsRow
          field="geminiModel"
          label={t("settings.aiModel")}
          description={t("settings.geminiDescription")}
          stacked
        >
          <SettingsSegments
            value={geminiModel}
            options={
              [
                { value: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite" },
                { value: "gemini-3.8-flash", label: "gemini-3.8-flash" },
              ] as const
            }
            onChange={onGeminiModelChange}
          />
          <div className="settings__ai-model-desc">
            {geminiModel === "gemini-3.5-flash-lite"
              ? t("settings.geminiModelFlashLiteDesc")
              : t("settings.geminiModelFlashDesc")}
          </div>
        </SettingsRow>
      )}
      {aiProvider === "anthropic" && (
        <SettingsRow
          field="anthropicModel"
          label={t("settings.aiModel")}
          description={t("settings.anthropicDescription")}
          stacked
        >
          <SettingsSegments
            value={anthropicModel}
            options={
              [
                { value: "claude-haiku-5-5", label: "claude-haiku-5-5" },
                { value: "claude-sonnet-5-5", label: "claude-sonnet-5-5" },
              ] as const
            }
            onChange={onAnthropicModelChange}
          />
          <div className="settings__ai-model-desc">
            {anthropicModel === "claude-haiku-5-5"
              ? t("settings.anthropicModelHaikuDesc")
              : t("settings.anthropicModelSonnetDesc")}
          </div>
        </SettingsRow>
      )}
      {aiProvider === "deepseek" && (
        <SettingsRow
          field="deepseekModel"
          label={t("settings.aiModel")}
          description={t("settings.deepseekDescription")}
          stacked
        >
          <SettingsSegments
            value={deepseekModel}
            options={
              [
                { value: "deepseek-flash", label: "deepseek-flash" },
                { value: "deepseek-flash-thinking", label: "deepseek-flash-thinking" },
              ] as const
            }
            onChange={onDeepSeekModelChange}
          />
          <div className="settings__ai-model-desc">
            {deepseekModel === "deepseek-flash"
              ? t("settings.deepseekModelChatDesc")
              : t("settings.deepseekModelReasonerDesc")}
          </div>
        </SettingsRow>
      )}

      {aiProvider === "local" && (
        <>
          <SettingsRow
            field="localEndpoint"
            label={t("settings.localEndpoint")}
            description={t("settings.localEndpointHint")}
            stacked
          >
            <SettingsSegments
              label={t("settings.aiLocalPreset")}
              value={localPreset}
              options={
                [
                  { value: "lmstudio", label: "LM Studio" },
                  { value: "ollama", label: "Ollama" },
                  { value: "custom", label: t("settings.localCustom") },
                ] as const
              }
              onChange={(preset) => {
                localRequestRef.current++;
                setLocalTestStatus("idle");
                setAvailableModels([]);
                onLocalEndpointChange(
                  preset === "custom"
                    ? ""
                    : preset === "ollama"
                      ? "http://127.0.0.1:11434"
                      : "http://127.0.0.1:1234",
                );
              }}
            />
            <div className="settings__ai-key-row">
              <input
                type="text"
                className="settings__ai-input"
                dir="ltr"
                placeholder="http://127.0.0.1:1234"
                aria-label={t("settings.localEndpoint")}
                {...endpoint}
                autoComplete="off"
              />
              <button
                className={`settings__chip ${localTestStatus === "connected" ? "settings__chip--success" : ""} ${localTestStatus === "failed" ? "settings__chip--danger" : ""}`}
                // Keep the draft until Test validates it, even when blur would revert it.
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleTestLocalConnection}
                aria-busy={localTestStatus === "testing"}
                disabled={!endpoint.value.trim() || localTestStatus === "testing"}
              >
                {localTestStatus === "testing" && t("settings.aiKeyTesting")}
                {localTestStatus === "connected" && (
                  <>
                    <IconCheck aria-hidden /> <span>{t("settings.localConnectedShort")}</span>
                  </>
                )}
                {localTestStatus === "failed" && (
                  <>
                    <IconAlertCircle aria-hidden /> <span>{t("settings.localFailed")}</span>
                  </>
                )}
                {localTestStatus === "idle" && t("settings.localTestConnect")}
              </button>
              <span role="status" className="sr-only">
                {localTestStatus === "connected" && t("settings.localConnectedShort")}
                {localTestStatus === "failed" && t("settings.localFailed")}
              </span>
            </div>
          </SettingsRow>
          {(localPreset !== "lmstudio" || localModel) && (
            <SettingsRow field="localModel" label={t("settings.localModel")} stacked>
              {localPreset === "lmstudio" ? (
                <div className="settings__ai-model-info">{localModel}</div>
              ) : localPreset === "ollama" && availableModels.length > 0 ? (
                <SettingsSelect value={localModel} onChange={onLocalModelChange}>
                  {!availableModels.includes(localModel) && (
                    <option value={localModel}>{localModel || t("settings.localModelHint")}</option>
                  )}
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </SettingsSelect>
              ) : (
                <SettingsInput
                  className="settings__ai-input"
                  placeholder={localPreset === "ollama" ? "qwen3:8b" : t("settings.localModelHint")}
                  aria-label={t("settings.localModel")}
                  value={localModel}
                  maxLength={MAX_LOCAL_MODEL_LENGTH}
                  onCommit={(v) => onLocalModelChange(v, true)}
                  autoComplete="off"
                />
              )}
            </SettingsRow>
          )}
        </>
      )}
      <hr className="settings__separator" />
      <SettingsRow
        field="customAIPrompts"
        label={t("settings.aiPrompts")}
        description={t("settings.aiQuickAccessHint")}
        stacked
      >
        <div className="settings__ai-prompts">
          {customAIPrompts.length > 0 && (
            <div className="settings__ai-column-header tabular-nums">
              {t("settings.aiQuickHeader")} · {t("settings.promptTypeText")} {textQuickCount}/
              {MAX_QUICK_ACCESS_PROMPTS}
              {" · "}
              {t("settings.promptTypeImage")} {imageQuickCount}/{MAX_QUICK_ACCESS_PROMPTS}
            </div>
          )}
          {builtinPrompts.map((p) => (
            <div key={p.id} className="settings__ai-prompt-row">
              <Tooltip text={t("settings.aiQuickAccess")}>
                <label className="settings__ai-check">
                  <input
                    type="checkbox"
                    className="settings__ai-checkbox"
                    checked={p.quickAccess ?? false}
                    disabled={!p.quickAccess && quickMenuFull(p.type)}
                    aria-label={t("settings.aiQuickAccess")}
                    onChange={(e) => handleToggleQuickAccess(p.id, e.target.checked)}
                  />
                </label>
              </Tooltip>
              <span className="settings__ai-flex-fill">{getPromptLabel(p, t)}</span>
              <span className="settings__ai-type-badge">
                {p.type === "image" ? t("settings.promptTypeImage") : t("settings.promptTypeText")}
              </span>
            </div>
          ))}
          {userPrompts.length > 0 && (
            <div className="settings__ai-prompt-row settings__ai-custom settings__ai-column-header">
              <span aria-hidden="true" />
              <span>{t("settings.aiPromptName")}</span>
              <span>{t("settings.promptType")}</span>
            </div>
          )}
          {userPrompts.map((p) => (
            <div key={p.id} className="settings__ai-prompt-row settings__ai-custom">
              <Tooltip text={t("settings.aiQuickAccess")}>
                <label className="settings__ai-check">
                  <input
                    type="checkbox"
                    className="settings__ai-checkbox"
                    checked={p.quickAccess ?? false}
                    disabled={!p.quickAccess && quickMenuFull(p.type)}
                    aria-label={t("settings.aiQuickAccess")}
                    onChange={(e) => handleToggleQuickAccess(p.id, e.target.checked)}
                  />
                </label>
              </Tooltip>
              <SettingsInput
                className="settings__ai-input"
                placeholder={t("settings.aiPromptName")}
                aria-label={t("settings.aiPromptName")}
                value={p.name}
                maxLength={20}
                onCommit={(v) => handleUpdatePrompt(p.id, "name", v)}
              />
              <SettingsSelect
                value={p.type || "text"}
                label={t("settings.promptType")}
                onChange={(v) => handleUpdatePrompt(p.id, "type", v)}
              >
                <option value="text">{t("settings.promptTypeText")}</option>
                <option value="image">{t("settings.promptTypeImage")}</option>
              </SettingsSelect>
              <SettingsInput
                className="settings__ai-input settings__ai-input--prompt"
                placeholder={t("settings.aiPromptText")}
                aria-label={t("settings.aiPromptText")}
                value={p.prompt}
                maxLength={500}
                onCommit={(v) => handleUpdatePrompt(p.id, "prompt", v)}
              />
              <Tooltip text={t("delete")}>
                <button
                  className="settings__ai-delete"
                  onClick={() => handleDeletePrompt(p.id)}
                  aria-label={t("delete")}
                >
                  <IconX size={14} aria-hidden />
                </button>
              </Tooltip>
            </div>
          ))}
          <button
            className="settings__btn settings__btn--ghost"
            onClick={handleAddPrompt}
            disabled={customAIPrompts.length >= MAX_CUSTOM_PROMPTS}
          >
            {t("settings.aiAddPrompt")}
          </button>
        </div>
      </SettingsRow>
    </>
  );
}
