import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { IconAlertCircle, IconCheck, IconMinus, IconPlus, IconX } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { dbListTags, dbSetClipTags } from "../lib/tauri";
import { useEscapeLayer } from "../lib/escape-layers";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { sortTagNames, tagKey as key, tagNameError } from "../lib/tags";
import { tagColorMap, tagColorOf, type TagColorMap } from "../lib/tagColors";
import { Kbd } from "./Kbd";
import { TagDot } from "./TagDot";
import { Tooltip } from "./Tooltip";
import type { ClipboardEntry } from "../types/clipboard";
import "../styles/TagEditor.css";

interface TagEditorProps {
  /** Clips to tag. More than one = batch: a tag is checked when all of them have it. */
  items: ClipboardEntry[];
  onClose: () => void;
  /** Called after every saved change so the list can refresh. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TagEditor({ items, onClose, onChanged, onError }: TagEditorProps) {
  const t = useTranslation();
  useRestoreFocus();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const trapFocus = useFocusTrap(panelRef);
  const titleId = useId();
  const errorId = useId();
  const [names, setNames] = useState<string[]>(() =>
    sortTagNames([...new Set(items.flatMap((i) => i.tags ?? []))]),
  );
  // Number of target clips that carry each tag, by tag key.
  const [assigned, setAssigned] = useState<Map<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const tag of items.flatMap((i) => i.tags ?? [])) {
      counts.set(key(tag), (counts.get(key(tag)) ?? 0) + 1);
    }
    return counts;
  });
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState<{ name: string; add: boolean; submitted?: string } | null>(
    null,
  );
  const error = draft ? tagNameError(draft) : null;
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const listRef = useRef<HTMLDivElement>(null);
  const descriptionPrefix = useId();
  const [colors, setColors] = useState<TagColorMap>(() => new Map());
  // Load the full tag list once; the editor keeps its own copy while open.
  useEffect(() => {
    let cancelled = false;
    dbListTags()
      .then((all) => {
        if (cancelled) return;
        setColors(tagColorMap(all));
        setNames((current) => {
          const known = new Set(current.map(key));
          return sortTagNames([
            ...current,
            ...all.map((tag) => tag.name).filter((n) => !known.has(key(n))),
          ]);
        });
      })
      .catch(() => onError(t("tags.saveFailed")));
    inputRef.current?.focus();
    return () => {
      cancelled = true;
    };
    // Load once per open; a new onError or language must not reload the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const escape = useCallback(() => {
    if (!draft) return onClose();
    setDraft("");
    setFailed(null);
    inputRef.current?.focus();
  }, [draft, onClose]);

  useEscapeLayer(true, escape);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      // No editor keys should reach the list or preview below.
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        escape();
        return;
      }
      trapFocus(e);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [escape, trapFocus]);

  const query = key(draft);
  // Typing filters the list: the exact name first, then names that start with the text, then
  // names that contain it. Each group stays in alphabetical order.
  const visible = useMemo(() => {
    if (query === "") return names;
    const exact: string[] = [];
    const prefix: string[] = [];
    const contains: string[] = [];
    for (const name of names) {
      const k = key(name);
      if (k === query) exact.push(name);
      else if (k.startsWith(query)) prefix.push(name);
      else if (k.includes(query)) contains.push(name);
    }
    return [...exact, ...prefix, ...contains];
  }, [names, query]);
  const hasExact = visible.length > 0 && key(visible[0]) === query;
  const showCreate = query !== "" && !error && !hasExact;
  const target = query && !error ? visible[0] : undefined;

  /** Keep the last saved check states until the write succeeds. */
  async function apply(name: string, add: boolean, submitted?: string): Promise<boolean> {
    try {
      await dbSetClipTags(ids, add ? [name] : [], add ? [] : [name]);
    } catch {
      // A write may finish after the editor closes, when the inline retry is gone.
      if (panelRef.current) setFailed({ name, add, submitted });
      else onError(t("tags.saveFailed"));
      return false;
    }
    setFailed(null);
    setAssigned((prev) => new Map(prev).set(key(name), add ? ids.length : 0));
    if (submitted !== undefined) {
      setNames((prev) =>
        prev.some((n) => key(n) === key(name)) ? prev : sortTagNames([...prev, name]),
      );
      // Typing can continue while the database is saving.
      setDraft((current) => (current === submitted ? "" : current));
      inputRef.current?.focus();
    }
    onChanged();
    return true;
  }

  function create() {
    if (showCreate) void apply(draft.trim(), true, draft);
  }

  /** Down and Up move through the list; Up from the first entry returns to the field. */
  function moveFocus(from: HTMLElement | null, step: 1 | -1) {
    const options = [
      ...(listRef.current?.querySelectorAll<HTMLElement>(".tag-editor__option") ?? []),
    ];
    // From a row's remove button, move as from that row's checkbox.
    const own = from
      ?.closest(".tag-editor__row")
      ?.querySelector<HTMLElement>(".tag-editor__option");
    const index = from ? options.indexOf(own ?? from) : -1;
    const next = index + step;
    if (!from && step === -1) options[options.length - 1]?.focus();
    else if (next < 0) inputRef.current?.focus();
    else options[Math.min(next, options.length - 1)]?.focus();
  }

  const title = items.length > 1 ? t("tags.titleMany", { count: items.length }) : t("tags.title");
  const batch = ids.length > 1;

  return (
    <div className="tag-editor-overlay" onClick={onClose}>
      <div
        className="tag-editor"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="tag-editor__header">
          <h2 className="tag-editor__title" id={titleId}>
            {title}
          </h2>
          <Tooltip text={t("close")} shortcut="Esc">
            <button className="tag-editor__close" onClick={onClose} aria-label={t("close")}>
              <IconX stroke={1.5} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
        <div className="tag-editor__field">
          <input
            ref={inputRef}
            type="text"
            className="tag-editor__input"
            placeholder={t("tags.findPlaceholder")}
            aria-label={t("tags.findLabel")}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
            value={draft}
            onChange={(e) => {
              // Keep the first match in view even after scrolling through a long list.
              if (listRef.current) listRef.current.scrollTop = 0;
              setDraft(e.target.value);
              setFailed(null);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                if (target) void apply(target, true, draft);
                else if (draft) create();
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                moveFocus(null, e.key === "ArrowDown" ? 1 : -1);
              }
            }}
          />
          {error && (
            <div className="tag-editor__error" id={errorId} role="alert">
              <IconAlertCircle stroke={1.75} aria-hidden="true" />
              {t(error)}
            </div>
          )}
        </div>
        <div
          className="tag-editor__list"
          role="group"
          aria-label={t("tags.title")}
          ref={listRef}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            // Space is native for checkboxes. Enter should toggle the focused row too.
            if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
              e.preventDefault();
              e.target.click();
              return;
            }
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            moveFocus(e.target as HTMLElement, e.key === "ArrowDown" ? 1 : -1);
          }}
        >
          {names.length === 0 && !draft && (
            <div className="tag-editor__empty">{t("tags.empty")}</div>
          )}
          {visible.map((name, index) => {
            const count = assigned.get(key(name)) ?? 0;
            const all = count === ids.length;
            const mixed = batch && count > 0 && !all;
            const descriptionId = `${descriptionPrefix}-${index}`;
            return (
              <div
                key={name}
                className={`tag-editor__row${name === target ? " tag-editor__row--target" : ""}`}
              >
                <Tooltip text={name} overflowOnly>
                  <label className="tag-editor__label">
                    <input
                      type="checkbox"
                      className="tag-editor__option"
                      checked={all}
                      aria-checked={mixed ? "mixed" : all}
                      aria-describedby={mixed ? descriptionId : undefined}
                      ref={(el) => {
                        if (el) el.indeterminate = mixed;
                      }}
                      onChange={(e) => {
                        // A native click clears the mixed state before the save completes.
                        e.currentTarget.indeterminate = mixed;
                        void apply(name, !all);
                      }}
                    />
                    <span className="tag-editor__check" aria-hidden="true">
                      {mixed && <IconMinus stroke={2.5} />}
                      {all && <IconCheck stroke={2.5} />}
                    </span>
                    <TagDot color={tagColorOf(colors, name)} size={8} reserve />
                    <span className="tag-editor__name" data-tooltip-label>
                      {name}
                    </span>
                    {mixed && (
                      <span className="tag-editor__count" aria-hidden="true">
                        {count}/{ids.length}
                      </span>
                    )}
                  </label>
                </Tooltip>
                {mixed && (
                  <span className="sr-only" id={descriptionId}>
                    {t("tags.mixedCount", { assigned: count, total: ids.length })}
                  </span>
                )}
                {mixed && (
                  <Tooltip text={t("tags.removeFromAll")}>
                    <button
                      type="button"
                      className="tag-editor__remove"
                      aria-label={t("tags.removeFromAll")}
                      onClick={async (e) => {
                        // The button goes away with the mixed state; focus stays on its row.
                        const row = e.currentTarget.closest(".tag-editor__row");
                        const option = row?.querySelector<HTMLElement>(".tag-editor__option");
                        if (await apply(name, false)) option?.focus();
                      }}
                    >
                      <IconMinus stroke={1.75} aria-hidden="true" />
                    </button>
                  </Tooltip>
                )}
                {!mixed && <span className="tag-editor__end" aria-hidden="true" />}
              </div>
            );
          })}
          {showCreate && (
            <button
              type="button"
              className={`tag-editor__option tag-editor__create${!target ? " tag-editor__row--target" : ""}`}
              onClick={create}
            >
              <IconPlus stroke={1.5} aria-hidden="true" />
              <span className="tag-editor__name">{t("tags.create", { name: draft.trim() })}</span>
              {!target && <Kbd aria-hidden>Enter</Kbd>}
            </button>
          )}
        </div>
        {failed && (
          <div className="tag-editor__error tag-editor__status" role="alert">
            <IconAlertCircle stroke={1.75} aria-hidden="true" />
            {t("tags.saveFailed")}
            <button
              type="button"
              className="bar-button"
              onClick={() => {
                inputRef.current?.focus();
                void apply(failed.name, failed.add, failed.submitted);
              }}
            >
              {t("error.retry")}
            </button>
          </div>
        )}
        <div className="tag-editor__footer">
          <span>{t("tags.savedHint")}</span>
          <Kbd>Esc</Kbd>
          {t("close")}
        </div>
      </div>
    </div>
  );
}
