import { useState, useEffect, useCallback, useId, useMemo, useRef } from "react";
import {
  IconAlertCircle,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconPencil,
  IconPlus,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { useEscapeLayer } from "../lib/escape-layers";
import { ConfirmDialog } from "./ConfirmDialog";
import { Tooltip } from "./Tooltip";
import {
  dbListTags,
  dbRenameTag,
  dbDeleteTag,
  dbCreateTag,
  dbMergeTags,
  dbSetTagColor,
} from "../lib/tauri";
import { TagColorPicker } from "./TagColorPicker";
import type { TagInfo } from "../lib/tauri";
import { tagKey, validTagName } from "../lib/tags";
import { createLogger } from "../lib/log";

const log = createLogger("settings-tags");

interface SettingsTagsProps {
  onError: (error: string) => void;
  onDataChanged?: () => void;
  onTagRenamed?: (old: string, name: string) => void;
  onTagDeleted?: (name: string) => void;
  /** Shows the clips with this tag in the list. */
  onOpenTag?: (name: string) => void;
}

type SortColumn = "name" | "count";

/** The Tags tab: find, rename and delete tags. Changes are saved at once. */
export function SettingsTags({
  onError,
  onDataChanged,
  onTagRenamed,
  onTagDeleted,
  onOpenTag,
}: SettingsTagsProps) {
  const t = useTranslation();
  const [tags, setTags] = useState<TagInfo[] | null>(null);
  const [search, setSearch] = useState("");
  const countIdPrefix = useId();
  const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({
    column: "name",
    descending: false,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [renameError, setRenameError] = useState("");
  const renameErrorId = useId();
  // A rename onto another tag's name waits for the merge confirmation.
  const [merging, setMerging] = useState<{ source: string; target: string } | null>(null);
  // Inline field for a new tag: null while closed. Its error stays until the name changes.
  const [creating, setCreating] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const createErrorId = useId();
  const newTagRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Tag waiting for the delete confirmation.
  const [confirming, setConfirming] = useState<TagInfo | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Row whose rename button gets focus once the list reloads after a delete. Not its delete
  // button: a second Enter would delete the next tag, at once if it has no clips.
  const focusRowRef = useRef<number | null>(null);
  // The one row in the Tab order; arrows, Home and End move it.
  const [activeRow, setActiveRow] = useState(0);
  // Tag whose row takes focus back after its rename field closes from the keyboard or a button.
  const focusTagRef = useRef<string | null>(null);

  const reload = useCallback(() => {
    dbListTags()
      .then(setTags)
      .catch((e) => log.warn("failed to list tags", e));
  }, []);

  useEffect(reload, [reload]);

  // The deleted row's button is gone: keep focus in the list, on the row that took its place.
  useEffect(() => {
    const index = focusRowRef.current;
    if (index === null || !tags) return;
    focusRowRef.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(".settings-tags__rename");
    if (buttons && buttons.length > 0) buttons[Math.min(index, buttons.length - 1)].focus();
    else newTagRef.current?.focus();
  }, [tags]);

  // Names that start with the search come first, then names that contain it.
  const visible = useMemo(() => {
    if (!tags) return [];
    const byName = (a: TagInfo, b: TagInfo) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    const direction = sort.descending ? -1 : 1;
    const sorted = [...tags].sort((a, b) =>
      sort.column === "count"
        ? direction * (a.count - b.count) || byName(a, b)
        : direction * byName(a, b),
    );
    const needle = tagKey(search);
    if (!needle) return sorted;
    return [
      ...sorted.filter((tag) => tagKey(tag.name).startsWith(needle)),
      ...sorted.filter((tag) => {
        const k = tagKey(tag.name);
        return !k.startsWith(needle) && k.includes(needle);
      }),
    ];
  }, [tags, search, sort]);

  // The rename field is gone: focus its row (under the new name, where the list sorted it).
  // The row's own focus handler makes it the row in the Tab order.
  useEffect(() => {
    const name = focusTagRef.current;
    if (name === null || editing !== null) return;
    const index = visible.findIndex((tag) => tagKey(tag.name) === tagKey(name));
    const row = index < 0 ? null : listRef.current?.children[index];
    if (row) {
      focusTagRef.current = null;
      row.querySelector<HTMLElement>(".settings__tag-open")?.focus();
    } else if (tags?.some((tag) => tagKey(tag.name) === tagKey(name))) {
      // Loaded, but the search hides it: stay with the search, and do not jump there later.
      focusTagRef.current = null;
      searchRef.current?.focus();
    }
  }, [editing, visible, tags]);

  function closeCreate() {
    setCreating(null);
    setCreateError("");
    newTagRef.current?.focus();
  }

  /** Create the typed tag. A wrong or taken name stays in the field with the reason. */
  async function create() {
    const name = validTagName(creating ?? "");
    if (!name) {
      setCreateError(t("tags.invalid"));
      return;
    }
    if (tags?.some((tag) => tagKey(tag.name) === tagKey(name))) {
      setCreateError(t("settings.tagExistsNamed", { name }));
      return;
    }
    try {
      await dbCreateTag(name);
      onError("");
      closeCreate();
      reload();
      onDataChanged?.();
    } catch (e) {
      onError(String(e));
    }
  }

  function startRename(name: string) {
    setDraft(name);
    setRenameError("");
    setEditing(name);
  }

  /** Close the rename field; `focusName` is the row to focus afterwards. */
  function stopRename(focusName?: string) {
    setEditing(null);
    setRenameError("");
    if (focusName !== undefined) focusTagRef.current = focusName;
  }

  useEscapeLayer(search !== "", () => setSearch(""));
  useEscapeLayer(creating !== null, closeCreate);
  useEscapeLayer(editing !== null, () => stopRename(editing ?? undefined));

  function handleEditKey(e: React.KeyboardEvent, name?: string) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (name === undefined) closeCreate();
      else stopRename(name);
    } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      if (name === undefined) void create();
      else void rename(name);
    }
  }

  /** Save the new name. A wrong name or a failed save keeps the field open with the draft. */
  async function rename(old: string) {
    const name = validTagName(draft);
    if (!name) {
      setRenameError(t("tags.invalid"));
      return;
    }
    if (name === old) {
      stopRename(old);
      return;
    }
    // Another tag has this name: offer to merge into it. A change of letter case only is a
    // plain rename.
    const other = tags?.find((tag) => tag.name !== old && tagKey(tag.name) === tagKey(name));
    if (other) {
      setMerging({ source: old, target: other.name });
      return;
    }
    try {
      await dbRenameTag(old, name);
      onError("");
      stopRename(name);
      reload();
      onTagRenamed?.(old, name);
      onDataChanged?.();
    } catch (e) {
      onError(String(e));
    }
  }

  async function merge(source: string, target: string) {
    try {
      await dbMergeTags(source, target);
      onError("");
      stopRename(target);
      reload();
      onTagRenamed?.(source, target);
      onDataChanged?.();
    } catch (e) {
      onError(String(e));
    }
  }

  function requestDelete(index: number) {
    const tag = visible[index];
    // The dialog restores focus to the active element, even when Delete came from the row.
    listRef.current?.children[index]
      ?.querySelector<HTMLElement>(".settings__icon-btn--danger")
      ?.focus();
    if (tag.count > 0) setConfirming(tag);
    else void remove(tag.name, 0);
  }

  /** Keys on a row (not in its rename field): arrows, Home, End, F2 and Delete. */
  function handleListKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement) return;
    const rows = [...(listRef.current?.children ?? [])];
    const index = rows.findIndex((row) => row.contains(target));
    const tag = visible[index];
    if (!tag) return;
    let next: number;
    if (e.key === "ArrowDown") next = Math.min(index + 1, rows.length - 1);
    else if (e.key === "ArrowUp") next = Math.max(index - 1, 0);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else if (e.key === "F2") {
      e.preventDefault();
      startRename(tag.name);
      return;
    } else if (e.key === "Delete") {
      e.preventDefault();
      // A held key would delete the rows that move up after each delete.
      if (!e.repeat) requestDelete(index);
      return;
    } else return;
    e.preventDefault();
    setActiveRow(next);
    rows[next]?.querySelector<HTMLElement>(".settings__tag-open")?.focus();
  }

  /** Save a tag's colour; the list, preview and filter show it after `onDataChanged`. */
  async function setColor(name: string, color: number | null) {
    try {
      await dbSetTagColor(name, color);
      onError("");
      setTags((prev) => prev?.map((tag) => (tag.name === name ? { ...tag, color } : tag)) ?? prev);
      onDataChanged?.();
    } catch (e) {
      onError(String(e));
    }
  }

  async function remove(name: string, confirmedCount: number) {
    try {
      const needed = await dbDeleteTag(name, confirmedCount);
      if (needed !== null) {
        setConfirming({ name, count: needed });
        return;
      }
      onError("");
      const index = visible.findIndex((tag) => tag.name === name);
      focusRowRef.current = index;
      setActiveRow(Math.max(0, index));
      reload();
      onTagDeleted?.(name);
      onDataChanged?.();
    } catch (e) {
      onError(String(e));
    }
  }

  function sortHeader(column: SortColumn) {
    const sorted = sort.column === column;
    const byName = column === "name";
    const Arrow = sort.descending ? IconChevronDown : IconChevronUp;
    const label = t(byName ? "settings.sortByName" : "settings.sortByCount");
    return (
      <div
        role="columnheader"
        aria-colindex={byName ? 2 : 3}
        aria-sort={sorted ? (sort.descending ? "descending" : "ascending") : "none"}
      >
        <Tooltip text={label}>
          <button
            type="button"
            className="settings-tags__sort"
            aria-label={label}
            onClick={() => setSort({ column, descending: sorted ? !sort.descending : !byName })}
          >
            <span>{t(byName ? "settings.tagColumn" : "settings.clipsColumn")}</span>
            {sorted && <Arrow stroke={2} aria-hidden="true" />}
          </button>
        </Tooltip>
      </div>
    );
  }

  if (!tags) return null;
  const current = Math.min(activeRow, Math.max(0, visible.length - 1));

  return (
    <div
      className="settings-tags"
      onKeyDownCapture={(e) => {
        // Composition keys belong to the field and must not trigger row or Settings shortcuts.
        if (e.nativeEvent.isComposing || e.keyCode === 229) e.stopPropagation();
      }}
    >
      <h3 className="settings-tags__title">{t("settings.tags")}</h3>
      <div className="settings-tags__toolbar">
        {tags.length > 0 && (
          <input
            type="text"
            ref={searchRef}
            className="settings-tags__search"
            placeholder={t("filter.searchTags")}
            aria-label={t("filter.searchTagsLabel")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // The first Escape clears the search; Settings closes on the next one.
              if (e.key === "Escape" && search) {
                e.stopPropagation();
                setSearch("");
              }
            }}
          />
        )}
        <button
          ref={newTagRef}
          type="button"
          className="settings-tags__new"
          onClick={() => setCreating((current) => current ?? "")}
        >
          <IconPlus stroke={1.5} aria-hidden="true" />
          {t("settings.newTag")}
        </button>
      </div>
      {creating !== null && (
        <div className="settings-tags__edit" onKeyDown={handleEditKey}>
          <input
            className="settings__tag-input"
            aria-label={t("settings.tagName")}
            aria-invalid={createError !== ""}
            aria-describedby={createError ? createErrorId : undefined}
            value={creating}
            autoFocus
            onChange={(e) => {
              setCreating(e.target.value);
              setCreateError("");
            }}
          />
          <Tooltip text={t("settings.createTag")}>
            <button
              className="settings__icon-btn"
              type="button"
              aria-label={t("settings.createTag")}
              onClick={() => void create()}
            >
              <IconCheck stroke={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip text={t("cancel")}>
            <button
              className="settings__icon-btn"
              type="button"
              aria-label={t("cancel")}
              onClick={closeCreate}
            >
              <IconX stroke={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
          {createError && (
            <div className="settings-tags__error" id={createErrorId} role="alert">
              <IconAlertCircle stroke={1.75} aria-hidden="true" />
              {createError}
            </div>
          )}
        </div>
      )}
      {tags.length === 0 ? (
        creating === null && <div className="settings-tags__hint">{t("settings.tagsEmpty")}</div>
      ) : (
        <div role="table" aria-colcount={5} aria-label={t("settings.tags")}>
          <div className="settings-tags__head" role="row">
            {sortHeader("name")}
            {sortHeader("count")}
          </div>
          <div role="rowgroup" ref={listRef} onKeyDown={handleListKey}>
            {visible.map((tag, index) => (
              <div
                key={tag.name}
                role="row"
                className="settings__tag-row"
                onFocus={() => setActiveRow(index)}
              >
                {editing === tag.name ? (
                  <div
                    role="cell"
                    aria-colindex={1}
                    aria-colspan={5}
                    className="settings-tags__edit"
                    onKeyDown={(e) => handleEditKey(e, tag.name)}
                  >
                    <input
                      className="settings__tag-input"
                      aria-label={t("settings.tagRename", { name: tag.name })}
                      aria-invalid={renameError !== ""}
                      aria-describedby={renameError ? renameErrorId : undefined}
                      value={draft}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setRenameError("");
                      }}
                      // Leaving the row cancels, but not for the merge question it raised.
                      onBlur={(e) => {
                        // Tab to the row's save and cancel buttons keeps the rename open.
                        const to = e.relatedTarget;
                        if (to instanceof Node && e.currentTarget.parentElement?.contains(to))
                          return;
                        if (!merging) stopRename();
                      }}
                    />
                    <Tooltip text={t("settings.saveName")}>
                      <button
                        className="settings__icon-btn"
                        type="button"
                        aria-label={t("settings.saveName")}
                        // Keep focus in the field: its blur would cancel the rename.
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void rename(tag.name)}
                      >
                        <IconCheck stroke={1.75} aria-hidden="true" />
                      </button>
                    </Tooltip>
                    <Tooltip text={t("settings.cancelRename")}>
                      <button
                        className="settings__icon-btn"
                        type="button"
                        aria-label={t("settings.cancelRename")}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => stopRename(tag.name)}
                      >
                        <IconX stroke={1.75} aria-hidden="true" />
                      </button>
                    </Tooltip>
                    {renameError && (
                      <div className="settings-tags__error" id={renameErrorId} role="alert">
                        <IconAlertCircle stroke={1.75} aria-hidden="true" />
                        {renameError}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div role="cell">
                      <TagColorPicker
                        name={tag.name}
                        color={tag.color ?? null}
                        tabIndex={index === current ? 0 : -1}
                        onPick={(color) => void setColor(tag.name, color)}
                      />
                    </div>
                    <div role="cell">
                      <Tooltip text={tag.name} overflowOnly>
                        <button
                          type="button"
                          className="settings__tag-open"
                          data-tooltip-label
                          aria-label={t("tags.showClips", { name: tag.name })}
                          aria-describedby={`${countIdPrefix}-${index}`}
                          tabIndex={index === current ? 0 : -1}
                          onClick={() => onOpenTag?.(tag.name)}
                        >
                          {tag.name}
                        </button>
                      </Tooltip>
                    </div>
                    <div role="cell" className="settings__tag-count">
                      <span aria-hidden="true">{tag.count}</span>
                      <span className="sr-only" id={`${countIdPrefix}-${index}`}>
                        {t(tag.count === 1 ? "filter.oneClip" : "aria.listCount", {
                          count: tag.count,
                        })}
                      </span>
                    </div>
                    <div role="cell">
                      <Tooltip text={t("settings.tagRename", { name: tag.name })}>
                        <button
                          className="settings__icon-btn settings-tags__rename"
                          type="button"
                          tabIndex={index === current ? 0 : -1}
                          aria-label={t("settings.tagRename", { name: tag.name })}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => startRename(tag.name)}
                        >
                          <IconPencil stroke={1.75} aria-hidden="true" />
                        </button>
                      </Tooltip>
                    </div>
                    <div role="cell">
                      <Tooltip text={t("settings.tagDelete", { name: tag.name })}>
                        <button
                          className="settings__icon-btn settings__icon-btn--danger"
                          type="button"
                          tabIndex={index === current ? 0 : -1}
                          aria-label={t("settings.tagDelete", { name: tag.name })}
                          onClick={() => requestDelete(index)}
                        >
                          <IconTrash stroke={1.75} aria-hidden="true" />
                        </button>
                      </Tooltip>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {tags.length > 0 && search && (
        <div className="settings-tags__hint" aria-live="polite">
          {visible.length === 0
            ? t("filter.noTagsFound")
            : t("settings.tagsShown", { shown: visible.length, total: tags.length })}
        </div>
      )}
      {merging && (
        <ConfirmDialog
          title={t("confirm.mergeTitle", merging)}
          message={t("confirm.mergeMessage", merging)}
          confirmLabel={t("confirm.mergeButton")}
          onCancel={() => {
            // Back to the field with the typed name.
            setMerging(null);
            setEditing(merging.source);
          }}
          onConfirm={() => {
            setMerging(null);
            void merge(merging.source, merging.target);
          }}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title={t("confirm.deleteTagTitle", { name: confirming.name })}
          message={
            confirming.count === 1
              ? t("confirm.deleteTagOne")
              : t("confirm.deleteTagMany", { count: confirming.count })
          }
          confirmLabel={t("confirm.deleteTagButton")}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            void remove(confirming.name, confirming.count);
          }}
        />
      )}
    </div>
  );
}
