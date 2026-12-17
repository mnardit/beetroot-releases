import { useState, useEffect, useCallback, useRef } from "react";
import { isLikelySecret } from "../lib/secrets";
import { getTranslation } from "../lib/i18n";
import { useDebouncedValue } from "./useDebouncedValue";
import { SEARCH_DEBOUNCE_MS } from "../lib/constants";
import { searchItems, type SearchResponse, type FilterCounts } from "../lib/tauri";
import type { ClipboardEntry, SearchMode, TypeFilter } from "../types/clipboard";

function searchKey(...inputs: (string | null)[]): string {
  return JSON.stringify(inputs);
}

const EMPTY_RESULTS: ClipboardEntry[] = [];

export function useSearchAndFilter(
  maxHistorySize: number,
  refreshKey: number,
  initialTypeFilter: TypeFilter | (() => TypeFilter) = "all",
) {
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode>("fuzzy");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(initialTypeFilter);
  const [appFilter, setAppFilter] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);

  // Search result state
  const [filtered, setFiltered] = useState<ClipboardEntry[]>([]);
  const [matchMap, setMatchMap] = useState<Map<number, readonly [number, number][]>>(new Map());
  const [titleMatchMap, setTitleMatchMap] = useState<Map<number, readonly [number, number][]>>(
    new Map(),
  );
  const [noteMatchMap, setNoteMatchMap] = useState<Map<number, readonly [number, number][]>>(
    new Map(),
  );
  const [filterCounts, setFilterCounts] = useState<FilterCounts>({
    all: 0,
    starred: 0,
    text: 0,
    image: 0,
    notes: 0,
  });
  const [appCounts, setAppCounts] = useState<Record<string, number>>({});
  const [appLastUsed, setAppLastUsed] = useState<Record<string, string>>({});
  const [tagCounts, setTagCounts] = useState<Record<string, number>>({});
  const [regexError, setRegexError] = useState<string | null>(null);
  /** The last settled search can lag behind the inputs during debounce and IPC. */
  const [completed, setCompleted] = useState<{ key: string; error?: string } | null>(null);
  const searchPending =
    completed?.key !== searchKey(query, searchMode, typeFilter, appFilter, tagFilter);

  // Stale response protection
  const requestCounter = useRef(0);

  // Remove immediately and keep concurrent search responses from flashing the clips
  // back into view. The database refresh after success or failure is authoritative.
  const deleting = useRef(new Set<number>());
  const hideDuringDelete = useCallback((ids: number[]) => {
    for (const id of ids) deleting.current.add(id);
    const hidden = new Set(ids);
    setFiltered((items) => items.filter((item) => !hidden.has(item.id)));
    return () => {
      requestCounter.current++;
      for (const id of ids) deleting.current.delete(id);
    };
  }, []);

  const doSearch = useCallback(async () => {
    const seq = ++requestCounter.current;
    const key = searchKey(debouncedQuery, searchMode, typeFilter, appFilter, tagFilter);

    // Validate regex client-side for user-friendly error message.
    // Rust also validates (different regex engine), and its result is
    // authoritative — we use the JS message only for display.
    let clientRegexError: string | null = null;
    if (searchMode === "regex" && debouncedQuery) {
      try {
        new RegExp(debouncedQuery);
      } catch (e) {
        const raw = (e as Error).message;
        const detail = raw.match(/: \/.*?\/: (.+)$/);
        clientRegexError = detail ? detail[1] : raw;
      }
    }

    try {
      const response: SearchResponse = await searchItems({
        query: debouncedQuery,
        search_mode: searchMode,
        type_filter: typeFilter,
        app_filter: appFilter,
        tag_filter: tagFilter,
        limit: maxHistorySize,
      });

      // Discard stale responses
      if (seq !== requestCounter.current) return;

      // Extract items and match maps
      const items: ClipboardEntry[] = [];
      const newMatchMap = new Map<number, readonly [number, number][]>();
      const newTitleMatchMap = new Map<number, readonly [number, number][]>();
      const newNoteMatchMap = new Map<number, readonly [number, number][]>();

      for (const result of response.items) {
        if (deleting.current.has(result.id)) continue;
        // A quoted value may end just past the preview. Only the flag belongs on the row.
        const { matches, mask_context, ...entry } = result;
        if (mask_context && isLikelySecret(entry.content + mask_context)) entry.sensitive = true;
        items.push(entry);

        // Build match maps for highlighting
        if (debouncedQuery && matches) {
          for (const m of matches) {
            if (m.indices.length > 0) {
              if (m.field === "content") {
                if (m.excerpt) {
                  const { before, text, after } = m.excerpt;
                  if (isLikelySecret(before + text + after)) entry.sensitive = true;
                  else {
                    // A long run of printable ASCII (including wrapped PEM) can
                    // start before the context. Use the checked prefix and discard
                    // the excerpt's offsets, without masking ordinary unspaced prose.
                    if (/^[!-~]{200,}$/.test(before.replace(/[\r\n]/g, ""))) continue;
                    entry.matchExcerpt = text;
                  }
                }
                newMatchMap.set(entry.id, m.indices);
              } else if (m.field === "source_title") {
                newTitleMatchMap.set(entry.id, m.indices);
              } else if (m.field === "note") {
                newNoteMatchMap.set(entry.id, m.indices);
              }
            }
          }
        }
      }

      setFiltered(items);
      setCompleted({ key });
      setMatchMap(newMatchMap);
      setTitleMatchMap(newTitleMatchMap);
      setNoteMatchMap(newNoteMatchMap);
      setFilterCounts(response.filter_counts);
      setAppCounts(response.app_counts);
      setAppLastUsed(response.app_last_used);
      setTagCounts(response.tag_counts ?? {});
      // Use Rust-side regex_error as authoritative (different engine than JS),
      // but prefer client-side error message for display since it's more descriptive.
      setRegexError(
        response.regex_error ? (clientRegexError ?? getTranslation("search.invalidRegex")) : null,
      );
    } catch (e) {
      if (seq !== requestCounter.current) return;
      setFiltered(EMPTY_RESULTS);
      setRegexError(null);
      setCompleted({ key, error: e instanceof Error ? e.message : String(e) });
      console.error("search_items failed:", e);
    }
  }, [debouncedQuery, searchMode, typeFilter, appFilter, tagFilter, maxHistorySize]);

  // Run search whenever inputs change or refreshKey bumps.
  // The async IPC call sets state in its .then() callback, not synchronously.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    doSearch();
  }, [doSearch, refreshKey]);

  const hasImages = filterCounts.image > 0;
  const hasNotes = filterCounts.notes > 0;

  // Auto-clear app filter when selected app no longer has any items
  useEffect(() => {
    if (appFilter && !appCounts[appFilter]) {
      setAppFilter(null); // eslint-disable-line react-hooks/set-state-in-effect
    }
  }, [appFilter, appCounts]);

  // The tag filter is never cleared on its own: a tab with no clips of the tag must show
  // nothing, not unrelated clips that could be pasted by mistake. Settings clears or
  // renames it when the tag itself is deleted or renamed.

  return {
    query,
    setQuery,
    searchMode,
    setSearchMode,
    typeFilter,
    setTypeFilter,
    appFilter,
    setAppFilter,
    appCounts,
    appLastUsed,
    tagFilter,
    setTagFilter,
    tagCounts,
    // The same rows drive list clicks, keyboard navigation and batch actions.
    filtered: searchPending || regexError ? EMPTY_RESULTS : filtered,
    hideDuringDelete,
    matchMap,
    titleMatchMap,
    noteMatchMap,
    filterCounts,
    hasImages,
    hasNotes,
    regexError: searchPending ? null : regexError,
    searchPending,
    failure:
      !searchPending && completed?.error !== undefined
        ? {
            reason: completed.error,
            onRetry: () => {
              setCompleted(null);
              void doSearch();
            },
          }
        : undefined,
  };
}
