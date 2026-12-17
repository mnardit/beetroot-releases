import { useEscapeLayer } from "../lib/escape-layers";
import { useState, useRef, useEffect, useCallback, useMemo, memo } from "react";
import { IconCheck, IconTag, IconX } from "@tabler/icons-react";
import { FilterTrigger } from "./FilterTrigger";
import { useTranslation } from "../lib/i18n";
import { activateForOverlay, consumeExpectedFocus } from "../lib/activation";
import { tagKey } from "../lib/tags";
import { tagColorOf, useTagColors } from "../lib/tagColors";
import { TagDot } from "./TagDot";
import { Tooltip } from "./Tooltip";

interface TagFilterDropdownProps {
  tagFilter: string | null;
  setTagFilter: (tag: string | null) => void;
  tagCounts: Record<string, number>;
  /** Each new value opens the list with focus in its search (Ctrl+G). */
  openSignal?: number;
}

/** Tag filter next to the app filter. Shares the app filter's styles and keyboard handling. */
export const TagFilterDropdown = memo(function TagFilterDropdown({
  tagFilter,
  setTagFilter,
  tagCounts,
  openSignal = 0,
}: TagFilterDropdownProps) {
  const t = useTranslation();
  const colors = useTagColors();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setSearch("");
    triggerRef.current?.focus();
  }, []);

  // Escape from the keyboard hook (no-focus mode) closes the list, not the window.
  useEscapeLayer(open, close);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }
    // Hiding the window or switching apps sends no mousedown: close on blur, or the list
    // stays open over the next popup, where its search field cannot take typing. The blur of
    // our own activation (focus moves to the window frame and back) is not leaving.
    function handleBlur() {
      if (consumeExpectedFocus()) return;
      setOpen(false);
      setSearch("");
    }
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      window.removeEventListener("blur", handleBlur);
    };
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  // Ctrl+G: open, or put focus back in the search of the open list. A signal sent before
  // this trigger was shown is not a request to open it.
  // An active tag keeps its trigger even when no clip in this tab has it.
  const hasTrigger = Object.keys(tagCounts).length > 0 || tagFilter !== null;
  const [handledSignal, setHandledSignal] = useState(openSignal);
  if (openSignal !== handledSignal) {
    setHandledSignal(openSignal);
    if (hasTrigger) setOpen(true);
  }
  const shownSignalRef = useRef(openSignal);
  useEffect(() => {
    if (openSignal === shownSignalRef.current) return;
    shownSignalRef.current = openSignal;
    // No tags, no list: keep the focus where the user is.
    if (!hasTrigger) return;
    activateForOverlay();
    searchRef.current?.focus();
    // Only a new signal opens; a change of tags alone must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);

  const toggle = useCallback(() => {
    if (!open) {
      // Typing in the search field needs keyboard focus, which no-focus mode does not give.
      activateForOverlay();
    }
    setOpen(!open);
  }, [open]);

  // Keys inside the open list stay in it: they must not move the clip list, switch tabs
  // or paste. Enter and Space keep their default action (pressing the focused item).
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Tab leaves the list; the app must still see it to know focus moved by keyboard.
      if (e.key === "Tab") {
        close();
        return;
      }
      e.stopPropagation();
      // Ctrl+G in the open list goes back to its search, as the shortcut promises.
      if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.code === "KeyG") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      const items = ref.current?.querySelectorAll<HTMLButtonElement>(".app-filter__item");
      if (!items || items.length === 0) return;
      const index = Array.from(items).indexOf(document.activeElement as HTMLButtonElement);
      const inSearch = document.activeElement === searchRef.current;
      if (e.key === "Home" && !inSearch) {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === "End" && !inSearch) {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        items[index === -1 || index === items.length - 1 ? 0 : index + 1].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (index <= 0) searchRef.current?.focus();
        else items[index - 1].focus();
      }
    },
    [close],
  );

  const tags = useMemo(() => {
    const needle = tagKey(search);
    const entries = Object.entries(tagCounts);
    // The active tag stays listed (with 0) when the current tab has no clips with it.
    if (tagFilter && !entries.some(([name]) => name === tagFilter)) entries.push([tagFilter, 0]);
    return entries
      .filter(([name]) => !needle || tagKey(name).includes(needle))
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: "base" }));
  }, [tagCounts, tagFilter, search]);

  if (!hasTrigger) return null;

  return (
    <div className="app-filter" ref={ref}>
      <FilterTrigger
        ref={triggerRef}
        label={tagFilter ?? t("filter.tags")}
        groupName={tagFilter ? t("filter.tagActive", { name: tagFilter }) : undefined}
        buttonName={
          tagFilter ? t("filter.changeTag", { name: tagFilter }) : t("shortcuts.tagFilter")
        }
        open={open}
        onToggle={toggle}
        clearLabel={tagFilter ? t("filter.clearTag", { name: tagFilter }) : undefined}
        onClear={() => {
          setTagFilter(null);
          close();
        }}
      >
        <IconTag className="bar-icon-sm" aria-hidden="true" />
        {tagFilter && <TagDot color={tagColorOf(colors, tagFilter)} size={8} />}
      </FilterTrigger>
      {open && (
        <div
          className="app-filter__dropdown"
          tabIndex={-1}
          role="dialog"
          aria-label={t("shortcuts.tagFilter")}
          onKeyDown={handleKeyDown}
        >
          <div className="app-filter__toolbar">
            <div className="app-filter__search-wrap">
              <input
                ref={searchRef}
                type="text"
                className="app-filter__search"
                placeholder={t("filter.searchTags")}
                aria-label={t("filter.searchTagsLabel")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) {
                    // Keys during IME composition belong to the composition only.
                    e.stopPropagation();
                    return;
                  }
                  if (e.key === "Escape" && search) {
                    e.stopPropagation();
                    setSearch("");
                  } else if (e.key === "Enter" && tags.length > 0) {
                    // Enter in the search field picks the first matching tag.
                    e.preventDefault();
                    setTagFilter(tags[0][0]);
                    close();
                  }
                }}
              />
              {search && (
                <Tooltip text={t("filter.clearTagSearch")}>
                  <button
                    className="bar-button bar-button--ghost app-filter__search-clear"
                    type="button"
                    tabIndex={-1}
                    aria-label={t("filter.clearTagSearch")}
                    onClick={() => {
                      setSearch("");
                      searchRef.current?.focus();
                    }}
                  >
                    <IconX className="bar-icon-sm" aria-hidden="true" />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
          <div
            className="app-filter__list"
            role="listbox"
            aria-label={t("filter.tags")}
            aria-hidden={!tagFilter && tags.length === 0}
          >
            {tagFilter && (
              <button
                className="app-filter__item"
                role="option"
                aria-selected={false}
                tabIndex={-1}
                onClick={() => {
                  setTagFilter(null);
                  close();
                }}
              >
                <span className="app-filter__name">{t("filter.allTags")}</span>
              </button>
            )}
            {tags.map(([name, count]) => (
              <Tooltip key={name} text={name} overflowOnly describe>
                <button
                  className="app-filter__item"
                  role="option"
                  tabIndex={-1}
                  aria-selected={tagFilter === name}
                  onClick={() => {
                    setTagFilter(name);
                    close();
                  }}
                >
                  <TagDot color={tagColorOf(colors, name)} size={8} reserve={colors.size > 0} />
                  <span className="app-filter__name" data-tooltip-label>
                    {name}
                  </span>
                  <span className="app-filter__count tabular-nums">{count}</span>
                  <span className="app-filter__check">
                    {tagFilter === name && <IconCheck className="bar-icon-sm" aria-hidden="true" />}
                  </span>
                </button>
              </Tooltip>
            ))}
          </div>
          <div role="status">
            {tags.length === 0 && search && (
              <div className="app-filter__empty">{t("filter.noTagsFound")}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
