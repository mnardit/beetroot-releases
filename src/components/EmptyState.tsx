import { useLayoutEffect, useRef } from "react";
import { IconAlertTriangle, IconClipboard, IconSearchOff } from "@tabler/icons-react";
import "../styles/EmptyState.css";
import { onFontChange } from "../lib/textMetrics";
import { useTranslation } from "../lib/i18n";

/** SearchBar announces both strings once. Repeat only a clipped reason visually. */
export function InvalidSearch({ reason, correction }: { reason: string; correction: string }) {
  const repeat = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const label = document.querySelector<HTMLElement>("#search-error [data-tooltip-label]");
    const body = repeat.current;
    if (!label || !body) return;
    const update = () => {
      body.hidden = label.scrollWidth <= label.clientWidth;
    };
    const observer = new ResizeObserver(update);
    observer.observe(label);
    update();
    return () => observer.disconnect();
  }, [reason]);
  return (
    <div className="empty-state" aria-hidden="true">
      <div className="empty-state__inner empty-state__inner--invalid">
        <p ref={repeat} className="empty-state__reason">
          {reason}
        </p>
        <p>{correction}</p>
      </div>
    </div>
  );
}

interface EmptyStateProps {
  hasQuery: boolean;
  failure?: { reason: string; onRetry: () => void };
  /** An active filter besides the search text: a tag, or another one (type, app). */
  filter?: "tag" | "other" | null;
  /** Resets search and every filter; shown as a button while a filter is active. */
  onClearFilters?: () => void;
}

export function EmptyState({ hasQuery, filter = null, onClearFilters, failure }: EmptyStateProps) {
  const t = useTranslation();
  // An empty result under a filter is not an empty history: say so, and offer the way back.
  const noMatch = hasQuery || filter !== null;
  const hint =
    filter === "tag"
      ? t("empty.tagHint")
      : hasQuery
        ? t("empty.noMatchHint")
        : filter === "other"
          ? t("empty.filterHint")
          : t("empty.noItemsHint");
  const Mark = failure ? IconAlertTriangle : noMatch ? IconSearchOff : IconClipboard;
  const action = failure ? failure.onRetry : filter ? onClearFilters : undefined;
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stack = content.current!;
    const area = stack.parentElement!;
    const fit = () => {
      const height = area.clientHeight;
      stack.removeAttribute("data-short");
      stack.removeAttribute("data-tight");
      if (height < 160 || stack.offsetHeight > height) {
        stack.setAttribute("data-tight", "");
        // Keep failure reasons even when the required content must scroll.
        if (!failure && stack.offsetHeight > height) stack.setAttribute("data-short", "");
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    const unsubscribe = onFontChange(fit);
    fit();
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [failure, hint, action]);
  return (
    <div className="empty-state" role={failure ? "alert" : undefined}>
      <div ref={content} className="empty-state__inner">
        <Mark className="empty-state__illustration" aria-hidden="true" stroke={1.5} />
        <p className="empty-state__title">
          {failure ? t("error.title") : noMatch ? t("empty.noMatch") : t("empty.noItems")}
        </p>
        <p className="empty-state__hint">{failure?.reason ?? hint}</p>
        {action && (
          <button type="button" className="empty-state__action" onClick={action}>
            {failure ? t("error.retry") : t("empty.clearFilters")}
          </button>
        )}
      </div>
    </div>
  );
}
