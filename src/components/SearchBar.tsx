import { listen } from "@tauri-apps/api/event";
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { IconAlertCircle, IconSearch, IconX } from "@tabler/icons-react";
import "../styles/SearchBar.css";
import { useTranslation } from "../lib/i18n";
import { getSearchKeys, type SearchKeys } from "../lib/tauri";
import { insertInputText } from "../lib/selection";
import { tagKey } from "../lib/tags";
import type { SearchMode } from "../types/clipboard";
import { Tooltip } from "./Tooltip";

interface SearchBarProps {
  value: string;
  blocked?: boolean;
  onChange: (value: string) => void;
  searchMode?: SearchMode;
  onToggleMode?: () => void;
  regexError?: string | null;
  correction?: string;
  resultCount?: number;
  showCount?: boolean;
  listId?: string;
  activeDescendant?: string;
  tags?: ReadonlySet<string>;
}

export const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(
  (
    {
      value,
      blocked,
      onChange,
      searchMode = "fuzzy",
      onToggleMode,
      regexError,
      correction,
      resultCount,
      showCount = true,
      listId,
      activeDescendant,
      tags,
    },
    ref,
  ) => {
    const t = useTranslation();
    const input = useRef<HTMLInputElement>(null);
    const layout = useRef<SearchKeys | null>(null);
    const request = useRef(0);
    const accent = useRef("");
    useImperativeHandle(ref, () => input.current!, []);
    const tokens = useRef<HTMLDivElement>(null);
    const regex = searchMode === "regex";

    function refreshLayout() {
      const id = ++request.current;
      accent.current = "";
      layout.current = null;
      getSearchKeys()
        .then((keys) => {
          if (request.current === id) layout.current = keys;
        })
        .catch(() => {});
    }

    useLayoutEffect(() => {
      refreshLayout();
      const unlisten = listen("keyboard-layout-changed", refreshLayout);
      return () => {
        unlisten.then((stop) => stop()).catch(() => {});
      };
    }, []);

    useLayoutEffect(() => {
      if (blocked) accent.current = "";
    }, [blocked]);

    function syncScroll() {
      if (tokens.current && input.current) tokens.current.scrollLeft = input.current.scrollLeft;
    }
    useLayoutEffect(syncScroll, [value, regex, tags]);

    return (
      <div className="popup-bar search-bar" role="search">
        <IconSearch aria-hidden="true" />
        <div className="search-bar__field">
          {/* Paint only the token backgrounds. The native input owns text, selection and IME. */}
          {!regex && tags && tags.size > 0 && value.includes("#") && (
            <div ref={tokens} className="search-bar__tokens" aria-hidden="true">
              {value
                .split(/(\s+)/)
                .map((word, index) =>
                  word.startsWith("#") && tags.has(tagKey(word.slice(1))) ? (
                    <mark key={index}>{word}</mark>
                  ) : (
                    word
                  ),
                )}
            </div>
          )}
          <input
            ref={input}
            type="text"
            className="search-input"
            dir={regex ? "ltr" : undefined}
            role="combobox"
            aria-controls={listId}
            aria-expanded={!!listId}
            aria-autocomplete="list"
            aria-activedescendant={regexError ? undefined : activeDescendant}
            placeholder={regex ? t("search.regexPlaceholder") : t("search.placeholder")}
            aria-label={t("search.label")}
            aria-invalid={!!regexError}
            aria-describedby={regexError ? "search-error" : undefined}
            value={value}
            onBlur={() => (accent.current = "")}
            onKeyDown={(e) => {
              // On the first focused key after launch WebView2 can report Dead,
              // then deliver the base letter instead of the composed character.
              if (["Shift", "Control", "Alt", "AltGraph", "Meta"].includes(e.key)) return;
              const pending = accent.current;
              accent.current = "";
              const keys = layout.current;
              if (blocked || e.nativeEvent.isComposing || e.keyCode === 229 || !keys) return;
              if (e.key === "Dead") {
                const altGr = e.getModifierState("AltGraph") || (e.ctrlKey && e.altKey);
                const code = (e.shiftKey ? "Shift+" : "") + e.code;
                // WebView can omit AltGr. If this key is dead only with AltGr,
                // the Dead event still identifies it for this Shift state.
                accent.current =
                  (altGr ? undefined : keys.dead[code]) ?? keys.dead["AltGr+" + code] ?? "";
                return;
              }
              // A live dead key owns Space when WebView2 already composed the accent.
              if (pending && e.code === "Space" && e.key === pending) {
                e.stopPropagation();
                return;
              }
              if (!pending || e.ctrlKey || e.altKey || e.metaKey || !/^[a-z ]$/i.test(e.key))
                return;
              const text = keys.pairs[pending]?.[e.key] ?? (e.key === " " ? pending : undefined);
              if (!text) return;
              e.preventDefault();
              e.stopPropagation();
              insertInputText(e.currentTarget, text);
            }}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            onKeyUp={syncScroll}
            onSelect={syncScroll}
            autoFocus
            spellCheck={false}
          />
        </div>
        {regexError && (
          <Tooltip text={regexError} overflowOnly describe>
            <span className="search-error" id="search-error" role="alert">
              <IconAlertCircle className="bar-icon-sm" aria-hidden="true" />
              <span data-tooltip-label>{regexError}</span>
              <span className="sr-only"> {correction ?? t("search.fixRegex")}</span>
            </span>
          </Tooltip>
        )}
        <span
          className={showCount && !regexError ? "search-result-count" : "sr-only"}
          role="status"
        >
          {!regexError &&
            resultCount !== undefined &&
            t(
              showCount
                ? "search.resultCount"
                : resultCount === 1
                  ? "filter.oneClip"
                  : "aria.listCount",
              { count: resultCount },
            )}
        </span>
        {value && (
          <Tooltip text={t("search.clear")}>
            <button
              className="bar-button bar-button--ghost search-clear"
              onClick={() => {
                onChange("");
                input.current?.focus();
              }}
              aria-label={t("search.clear")}
            >
              <IconX className="bar-icon-sm" aria-hidden="true" />
            </button>
          </Tooltip>
        )}
        {onToggleMode && (
          <Tooltip text={t("search.regexTooltip")}>
            <button
              className="search-mode"
              onClick={onToggleMode}
              aria-label={t("search.regexTooltip")}
              aria-pressed={regex}
            >
              .*
            </button>
          </Tooltip>
        )}
      </div>
    );
  },
);

SearchBar.displayName = "SearchBar";
