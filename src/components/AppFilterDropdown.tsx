import { useEscapeLayer } from "../lib/escape-layers";
import { useState, useRef, useEffect, useCallback, useMemo, memo } from "react";
import {
  IconApps,
  IconCheck,
  IconSortAscendingLetters,
  IconSortDescendingNumbers,
  IconClock,
  IconX,
  IconSparkles,
} from "@tabler/icons-react";
import { activateForOverlay, consumeExpectedFocus } from "../lib/activation";
import { FilterTrigger } from "./FilterTrigger";
import { useTranslation } from "../lib/i18n";
import type { AppIconData } from "../hooks/useAppIcons";
import { Tooltip } from "./Tooltip";

type AppSortMode = "last_used" | "most_used" | "alpha";

interface AppFilterDropdownProps {
  appFilter: string | null;
  setAppFilter: (filter: string | null) => void;
  appCounts: Record<string, number>;
  appLastUsed: Record<string, string>;
  appIcons: Record<string, AppIconData>;
}

export const AppFilterDropdown = memo(function AppFilterDropdown({
  appFilter,
  setAppFilter,
  appCounts,
  appLastUsed,
  appIcons,
}: AppFilterDropdownProps) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<AppSortMode>(() => {
    const saved = localStorage.getItem("appSortMode");
    return saved === "most_used" || saved === "alpha" ? saved : "last_used";
  });
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const handleSetSortMode = useCallback((mode: AppSortMode) => {
    setSortMode(mode);
    localStorage.setItem("appSortMode", mode);
  }, []);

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

  // Focus search input when dropdown opens
  useEffect(() => {
    if (open) {
      searchRef.current?.focus();
    }
  }, [open]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Tab") {
        e.preventDefault();
        const stops = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            ".app-filter__search, .app-filter__sort-btn",
          ),
        );
        if (e.shiftKey) stops.reverse();
        const index = stops.indexOf(e.target as HTMLElement);
        stops[(index + 1) % stops.length]?.focus();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }

      const items = ref.current?.querySelectorAll<HTMLButtonElement>(".app-filter__item");
      if (!items || items.length === 0) return;

      const focused = document.activeElement as HTMLElement;
      const index = Array.from(items).indexOf(focused as HTMLButtonElement);

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          if (index === -1) {
            items[0].focus();
          } else {
            items[index < items.length - 1 ? index + 1 : 0].focus();
          }
          break;
        case "ArrowUp":
          e.preventDefault();
          if (index <= 0) {
            // From first item (or not in list), go back to search input
            searchRef.current?.focus();
          } else {
            items[index - 1].focus();
          }
          break;
        case "Home":
          if (focused === searchRef.current) break;
          e.preventDefault();
          items[0].focus();
          break;
        case "End":
          if (focused === searchRef.current) break;
          e.preventDefault();
          items[items.length - 1].focus();
          break;
      }
    },
    [close],
  );

  const apps = useMemo(() => {
    const entries = Object.entries(appCounts);

    // Filter by search
    const filtered = search
      ? entries.filter(([exeName]) => {
          const displayName = appIcons[exeName]?.displayName || exeName;
          return displayName.toLowerCase().includes(search.toLowerCase());
        })
      : entries;

    // Sort
    switch (sortMode) {
      case "alpha":
        return filtered.sort((a, b) => {
          const nameA = appIcons[a[0]]?.displayName || a[0];
          const nameB = appIcons[b[0]]?.displayName || b[0];
          return nameA.localeCompare(nameB);
        });
      case "most_used":
        return filtered.sort((a, b) => b[1] - a[1]);
      case "last_used":
      default:
        return filtered.sort((a, b) => {
          const tA = appLastUsed[a[0]] || "";
          const tB = appLastUsed[b[0]] || "";
          return tB.localeCompare(tA);
        });
    }
  }, [appCounts, appIcons, appLastUsed, search, sortMode]);

  if (Object.keys(appCounts).length === 0) return null;

  const activeLabel = appFilter
    ? appFilter === "AI"
      ? t("filter.aiTransform")
      : appIcons[appFilter]?.displayName || appFilter.replace(/\.exe$/i, "")
    : t("filter.apps");

  const sortOptions: { mode: AppSortMode; icon: typeof IconClock; title: string }[] = [
    { mode: "last_used", icon: IconClock, title: t("filter.sortLastUsed") },
    { mode: "most_used", icon: IconSortDescendingNumbers, title: t("filter.sortMostUsed") },
    { mode: "alpha", icon: IconSortAscendingLetters, title: t("filter.sortAlpha") },
  ];

  return (
    <div className="app-filter" ref={ref}>
      <FilterTrigger
        ref={triggerRef}
        label={activeLabel}
        groupName={appFilter ? t("filter.appActive", { name: activeLabel }) : undefined}
        buttonName={appFilter ? t("filter.changeApp", { name: activeLabel }) : t("filter.byApp")}
        open={open}
        onToggle={() => {
          if (open) close();
          else {
            activateForOverlay();
            setOpen(true);
          }
        }}
        clearLabel={appFilter ? t("filter.clearApp", { name: activeLabel }) : undefined}
        onClear={() => {
          setAppFilter(null);
          close();
        }}
      >
        {appFilter === "AI" ? (
          <IconSparkles className="bar-icon-sm" aria-hidden="true" />
        ) : appFilter && appIcons[appFilter]?.iconBase64 ? (
          <img
            src={`data:image/png;base64,${appIcons[appFilter].iconBase64}`}
            alt=""
            className="bar-icon-sm"
          />
        ) : (
          <IconApps className="bar-icon-sm" aria-hidden="true" />
        )}
      </FilterTrigger>
      {open && (
        <div
          className="app-filter__dropdown"
          tabIndex={-1}
          role="dialog"
          aria-label={t("filter.byApp")}
          onKeyDown={handleKeyDown}
        >
          <div className="app-filter__toolbar">
            <div className="app-filter__search-wrap">
              <input
                ref={searchRef}
                type="text"
                className="app-filter__search"
                placeholder={t("filter.searchApps")}
                aria-label={t("filter.searchApps")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) {
                    e.stopPropagation();
                  } else if (e.key === "Escape" && search) {
                    e.stopPropagation();
                    setSearch("");
                  }
                }}
              />
              {search && (
                <Tooltip text={t("search.clear")}>
                  <button
                    className="bar-button bar-button--ghost app-filter__search-clear"
                    type="button"
                    tabIndex={-1}
                    aria-label={t("search.clear")}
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
            <div className="app-filter__sort-buttons">
              {sortOptions.map(({ mode, icon: Icon, title }) => (
                <Tooltip key={mode} text={title}>
                  <button
                    className="bar-button bar-button--ghost app-filter__sort-btn"
                    aria-label={title}
                    aria-pressed={sortMode === mode}
                    onClick={() => handleSetSortMode(mode)}
                    type="button"
                  >
                    <Icon className="bar-icon-sm" aria-hidden="true" />
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
          <div
            className="app-filter__list"
            role="listbox"
            aria-label={t("filter.apps")}
            aria-hidden={!appFilter && apps.length === 0}
          >
            {appFilter && (
              <button
                className="app-filter__item"
                role="option"
                aria-selected={false}
                tabIndex={-1}
                onClick={() => {
                  setAppFilter(null);
                  close();
                }}
              >
                <span className="app-filter__name">{t("filter.all")}</span>
              </button>
            )}
            {apps.map(([exeName, count]) => {
              const icon = appIcons[exeName];
              const displayName =
                exeName === "AI"
                  ? t("filter.aiTransform")
                  : icon?.displayName || exeName.replace(/\.exe$/i, "");
              return (
                <Tooltip key={exeName} text={displayName} overflowOnly describe>
                  <button
                    className="app-filter__item"
                    role="option"
                    tabIndex={-1}
                    aria-selected={appFilter === exeName}
                    onClick={() => {
                      setAppFilter(exeName);
                      close();
                    }}
                  >
                    {exeName === "AI" ? (
                      <IconSparkles
                        aria-hidden="true"
                        className="app-filter__icon app-filter__icon--ai"
                      />
                    ) : icon?.iconBase64 ? (
                      <img
                        src={`data:image/png;base64,${icon.iconBase64}`}
                        alt=""
                        className="app-filter__icon"
                      />
                    ) : null}
                    <span className="app-filter__name" data-tooltip-label>
                      {displayName}
                    </span>
                    <span className="app-filter__count tabular-nums">{count}</span>
                    <span className="app-filter__check">
                      {appFilter === exeName && (
                        <IconCheck className="bar-icon-sm" aria-hidden="true" />
                      )}
                    </span>
                  </button>
                </Tooltip>
              );
            })}
          </div>
          <div role="status">
            {apps.length === 0 && search && (
              <div className="app-filter__empty">{t("filter.noAppsFound")}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
