import {
  memo,
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  useMemo,
  useId,
  useLayoutEffect,
} from "react";
import { IconAlertCircle, IconLoader2, IconSparkles, IconWand } from "@tabler/icons-react";
import { Kbd } from "./Kbd";
import { Tooltip } from "./Tooltip";
import "../styles/TransformMenu.css";
import { transforms } from "../lib/transforms";
import { getActiveModel, isAIReady } from "../lib/openai";
import type { AIConfig } from "../lib/openai";
import type { ClipboardEntry } from "../types/clipboard";
import type { CustomAIPrompt } from "../lib/settings";
import { getPromptLabel } from "../lib/settings";
import { useTranslation } from "../lib/i18n";
import type { TranslationKey } from "../lib/i18n";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { closeTopEscapeLayer, useEscapeLayer } from "../lib/escape-layers";
import { readImageBase64 } from "../lib/tauri";
import { activateForOverlay } from "../lib/activation";
import type { SubmitJobParams } from "../lib/tauri";
import { getMimeFromPath } from "../lib/image-utils";

interface TransformMenuProps {
  item: ClipboardEntry;
  contentType: "text" | "image";
  onApply: (transformed: string) => void;
  onClose: () => void;
  aiPrompts: CustomAIPrompt[];
  aiConfig: AIConfig;
  submitJob: (params: SubmitJobParams) => Promise<number | null>;
}

const providerKeys: Record<AIConfig["provider"], TranslationKey> = {
  openai: "settings.aiProviderOpenai",
  gemini: "settings.aiProviderGemini",
  anthropic: "settings.aiProviderAnthropic",
  deepseek: "settings.aiProviderDeepSeek",
  local: "settings.aiProviderLocal",
};

const transformKeys: Record<string, TranslationKey> = {
  upper: "transform.upper",
  lower: "transform.lower",
  title: "transform.titleCase",
  trim: "transform.trim",
  nospaces: "transform.nospaces",
  singleline: "transform.singleline",
  sortlines: "transform.sortlines",
  dedup: "transform.dedup",
};

export const TransformMenu = memo(function TransformMenu({
  item,
  contentType,
  onApply,
  onClose,
  aiPrompts,
  aiConfig,
  submitJob,
}: TransformMenuProps) {
  const t = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const trapFocus = useFocusTrap(menuRef);
  useRestoreFocus();
  useEscapeLayer(true, onClose);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [target, setTarget] = useState(0);
  const [busy, setBusy] = useState<CustomAIPrompt | null>(null);
  const [failure, setFailure] = useState<{ prompt: CustomAIPrompt; message?: string } | null>(null);

  const typeFilteredPrompts = useMemo(
    () => aiPrompts.filter((p) => (p.type || "text") === contentType),
    [aiPrompts, contentType],
  );

  const totalItems = (contentType === "text" ? transforms.length : 0) + typeFilteredPrompts.length;
  const showSearch = totalItems >= 6;

  useEffect(() => {
    activateForOverlay();
    (searchRef.current ?? listRef.current)?.focus();
  }, [showSearch]);

  const aiReady = !!aiConfig.provider && isAIReady(aiConfig);

  const q = searchQuery.toLowerCase();
  const filteredTransforms = useMemo(
    () =>
      contentType !== "text"
        ? []
        : q
          ? transforms.filter((tr) => {
              const label = t(transformKeys[tr.id]) || tr.label;
              return label.toLowerCase().includes(q);
            })
          : transforms,
    [contentType, q, t],
  );
  const filteredPrompts = useMemo(
    () =>
      q
        ? typeFilteredPrompts.filter((p) => getPromptLabel(p, t).toLowerCase().includes(q))
        : typeFilteredPrompts,
    [q, typeFilteredPrompts, t],
  );

  // Memoize transform previews — avoids re-running transforms on every render
  const previews = useMemo(
    () => new Map(filteredTransforms.map((tr) => [tr.id, tr.fn(item.content).slice(0, 60)])),
    [filteredTransforms, item.content],
  );

  const provider = providerKeys[aiConfig.provider] ? t(providerKeys[aiConfig.provider]) : "";
  const model = aiConfig.provider ? getActiveModel(aiConfig) : "";
  const setup =
    !provider && !model
      ? "transform.setup"
      : aiConfig.provider === "local"
        ? "transform.noEndpoint"
        : "transform.noApiKey";
  const count = filteredTransforms.length + (aiReady ? filteredPrompts.length : 0);
  const index = Math.min(target, count - 1);
  const canApply = index >= 0 && !busy;
  const activeId = canApply ? `${listId}-${index}` : undefined;

  useLayoutEffect(() => {
    if (activeId && index > 0)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
    else if (listRef.current) listRef.current.scrollTop = 0;
  }, [activeId, index, q, failure]);

  // The search input owns the caret. Only its active descendant moves.
  function handleKey(event: KeyboardEvent | React.KeyboardEvent) {
    event.stopPropagation();
    const e = "nativeEvent" in event ? event.nativeEvent : event;
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeTopEscapeLayer();
      return;
    }
    if (e.altKey && e.code === "KeyT" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      onClose();
      return;
    }
    trapFocus(e);
    if (
      busy ||
      !count ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.target instanceof HTMLButtonElement
    )
      return;
    switch (e.key) {
      case "ArrowDown":
        setTarget((index + 1) % count);
        break;
      case "ArrowUp":
        setTarget((index + count - 1) % count);
        break;
      case "Home":
      case "End":
        if (searchQuery) return;
        setTarget(e.key === "Home" ? 0 : count - 1);
        break;
      case "Enter":
        if (!e.repeat) apply(index);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  // DOM keys reach document after tooltip capture and before the preview's window listener.
  const handleFallback = useEffectEvent(handleKey);
  useEffect(() => {
    function handleWindowKey(e: KeyboardEvent) {
      // Keys sent directly to the WebView skip document entirely.
      if (e.target !== e.currentTarget) return;
      e.stopImmediatePropagation();
      handleFallback(e);
    }
    document.addEventListener("keydown", handleFallback);
    window.addEventListener("keydown", handleWindowKey, true);
    return () => {
      document.removeEventListener("keydown", handleFallback);
      window.removeEventListener("keydown", handleWindowKey, true);
    };
  }, []);

  function apply(i: number) {
    if (busy || i < 0 || i >= count) return;
    const transform = filteredTransforms[i];
    if (transform) onApply(transform.fn(item.content));
    else {
      setTarget(i);
      void handleAITransform(filteredPrompts[i - filteredTransforms.length]);
    }
  }

  async function handleAITransform(prompt: CustomAIPrompt) {
    if (!aiReady || busy) return;
    setFailure(null);
    setBusy(prompt);
    (searchRef.current ?? listRef.current)?.focus();

    try {
      let imageBase64: string | undefined;
      let imageMime: string | undefined;
      if (contentType === "image") {
        if (!item.image_path) throw new Error(t("toast.loadFailed"));
        try {
          imageBase64 = await readImageBase64(item.image_path);
          imageMime = getMimeFromPath(item.image_path);
        } catch {
          throw new Error(t("toast.loadFailed"));
        }
      }

      // Once queued, the background job owns progress and completion notifications.
      const job = await submitJob({
        provider: aiConfig.provider,
        model: getActiveModel(aiConfig),
        endpoint: aiConfig.provider === "local" ? aiConfig.localEndpoint : undefined,
        prompt: prompt.prompt,
        promptName: getPromptLabel(prompt, t),
        inputText: contentType === "text" ? item.content : "",
        imageBase64,
        imageMime,
      });
      if (job === null) {
        // The background job hook already announced the error in a toast.
        setFailure({ prompt });
      } else {
        onClose();
      }
    } catch (error) {
      setFailure({ prompt, message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(null);
    }
  }

  function option(i: number, key: string, label: string, preview: string, prompt?: CustomAIPrompt) {
    const selected = i === index;
    const loading = prompt?.id === busy?.id && !!busy;
    const disabled = !!prompt && !aiReady;
    return (
      <Tooltip key={key} text={label} overflowOnly active={selected}>
        <span
          className={
            prompt ? "transform-menu__item transform-menu__item--ai" : "transform-menu__item"
          }
          role="option"
          id={`${listId}-${i}`}
          aria-selected={selected}
          aria-posinset={i + 1}
          aria-setsize={filteredTransforms.length + filteredPrompts.length}
          aria-disabled={disabled || undefined}
          aria-busy={loading || undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply(i)}
        >
          {prompt &&
            (loading ? (
              <IconLoader2 className="icon-spin" aria-hidden="true" />
            ) : (
              <IconSparkles aria-hidden="true" />
            ))}
          <span className="transform-menu__body">
            <span className="transform-menu__label" data-tooltip-label>
              {label}
            </span>
            <span className="transform-menu__preview">
              {loading ? t("toast.aiProcessing", { name: label }) : preview}
            </span>
          </span>
        </span>
      </Tooltip>
    );
  }

  return (
    <div className="transform-overlay" onClick={onClose}>
      <div
        className="transform-menu"
        ref={menuRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={listId + "-title"}
        aria-keyshortcuts="Escape"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKey}
      >
        <div className="transform-menu__header">
          <IconWand aria-hidden="true" />
          <span id={listId + "-title"} className={showSearch ? "sr-only" : undefined}>
            {t("transform.title")}
          </span>
          {showSearch && (
            <input
              ref={searchRef}
              type="text"
              className="transform-menu__search"
              role="combobox"
              aria-label={t("transform.searchPlaceholder")}
              aria-autocomplete="list"
              aria-keyshortcuts={canApply ? "ArrowUp ArrowDown Enter" : undefined}
              aria-controls={listId}
              aria-expanded="true"
              aria-activedescendant={activeId}
              placeholder={t("transform.searchPlaceholder")}
              value={searchQuery}
              readOnly={!!busy}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setTarget(0);
              }}
            />
          )}
        </div>
        <div
          ref={listRef}
          className="transform-menu__list"
          role="listbox"
          id={listId}
          aria-label={t("aria.transformMenu")}
          aria-busy={!!busy}
          aria-keyshortcuts={showSearch || !canApply ? undefined : "ArrowUp ArrowDown Enter"}
          tabIndex={showSearch ? undefined : 0}
          aria-activedescendant={showSearch ? undefined : activeId}
        >
          <div inert={!!busy} role="presentation">
            {filteredTransforms.length > 0 && (
              <div className="transform-menu__section" role="presentation">
                {t("filter.text")}
              </div>
            )}
            {filteredTransforms.map((tr, i) =>
              option(i, tr.id, t(transformKeys[tr.id]) || tr.label, previews.get(tr.id)!),
            )}
            {filteredPrompts.length > 0 && (
              <>
                <div
                  className="transform-menu__section transform-menu__divider"
                  role="presentation"
                >
                  {[t("transform.aiSection"), provider, model].filter(Boolean).join(" · ")}
                </div>
                {filteredPrompts.map((prompt, i) =>
                  option(
                    filteredTransforms.length + i,
                    "ai-" + prompt.id,
                    getPromptLabel(prompt, t),
                    aiReady ? t("transform.sendsTo", { provider }) : t(setup),
                    prompt,
                  ),
                )}
              </>
            )}
            {!filteredTransforms.length && !filteredPrompts.length && (
              <div className="transform-menu__cta" role="status">
                {t("transform.noResults")}
              </div>
            )}
          </div>
        </div>
        {failure && (
          <div role={failure.message ? "alert" : undefined} className="transform-menu__failure">
            <IconAlertCircle aria-hidden="true" />
            <span>
              {failure.message
                ? t("toast.aiFailed", {
                    name: getPromptLabel(failure.prompt, t),
                    error: failure.message,
                  })
                : getPromptLabel(failure.prompt, t)}
            </span>
            <button
              type="button"
              className="bar-button"
              onClick={() => handleAITransform(failure.prompt)}
            >
              {t("error.retry")}
            </button>
          </div>
        )}
        <div className="transform-menu__footer" aria-hidden="true">
          {canApply && (
            <>
              <span>
                <Kbd>↑↓</Kbd>
                {t("footer.navigate")}
              </span>
              <span>
                <Kbd>Enter</Kbd>
                {t("transform.apply")}
              </span>
            </>
          )}
          <span>
            <Kbd>Esc</Kbd>
            {t("close")}
          </span>
        </div>
      </div>
    </div>
  );
});
