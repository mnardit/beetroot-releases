import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import "../styles/ClipboardList.css";
import { List, useListRef } from "react-window";
import type { CSSProperties, ReactElement } from "react";
import type { ClipboardEntry } from "../types/clipboard";
import type { AppIconData } from "../hooks/useAppIcons";
import { ClipboardItem } from "./ClipboardItem";
import { getActiveLanguage, useTranslation, type TFunction } from "../lib/i18n";
import { onFontChange, textContext } from "../lib/textMetrics";
import { clipDate } from "../lib/time-ago";
import { useNoFocusView } from "../hooks/useKeyboardNav";
import { useClipPositions } from "../hooks/useClipPositions";
import { ITEM_ROW_HEIGHT, VIRTUAL_LIST_OVERSCAN } from "../lib/constants";

interface ClipboardListProps {
  items: ClipboardEntry[];
  selectedIndex: number;
  selectionVersion?: string;
  isNoFocus?: boolean;
  noFocusGeneration?: number;
  hasActiveOverlay?: boolean;
  onSelect: (item: ClipboardEntry) => void;
  onStar: (id: number, starred: boolean) => void;
  onDelete: (item: ClipboardEntry) => void;
  onItemContextMenu?: (x: number, y: number, item: ClipboardEntry) => void;
  matchMap?: Map<number, readonly [number, number][]>;
  titleMatchMap?: Map<number, readonly [number, number][]>;
  noteMatchMap?: Map<number, readonly [number, number][]>;
  newItemId?: number | null;
  pastingItemId?: number | null;
  multiSelected?: Set<number>;
  onToggleMultiSelect?: (id: number) => void;
  onSelectedIndexChange?: (index: number) => void;
  appIcons?: Record<string, AppIconData>;
}

interface RowExtraProps extends ClipboardListProps {
  onRowClick: (index: number) => void;
  groups: Map<number, string>;
  mountedEnd: number;
  showPositions: boolean;
  thumbnailWidth: number;
  dateFits?: (date: string) => boolean;
}

function computeGroups(items: ClipboardEntry[], t: TFunction) {
  const groups: RowExtraProps["groups"] = new Map();
  const now = new Date();
  const today = now.toDateString();
  now.setDate(now.getDate() - 1);
  const yesterday = now.toDateString();
  const format = new Intl.DateTimeFormat(getActiveLanguage(), { dateStyle: "medium" });
  let previousDay = "";
  for (const [index, item] of items.entries()) {
    const date = clipDate(item.last_used);
    const day = date.toDateString();
    if (day !== previousDay) {
      const label =
        day === today
          ? t("group.today")
          : day === yesterday
            ? t("group.yesterday")
            : Number.isNaN(date.getTime())
              ? t("group.older")
              : format.format(date);
      groups.set(index, label);
      previousDay = day;
    }
  }
  return groups;
}

function Row({
  index,
  style,
  items,
  selectedIndex,
  onSelect,
  onStar,
  onDelete,
  onItemContextMenu,
  matchMap,
  titleMatchMap,
  noteMatchMap,
  groups,
  mountedEnd,
  showPositions,
  thumbnailWidth,
  dateFits,
  newItemId,
  pastingItemId,
  multiSelected,
  onToggleMultiSelect,
  onRowClick,
  appIcons,
}: RowExtraProps & {
  ariaAttributes: object;
  index: number;
  style: CSSProperties;
}): ReactElement | null {
  const item = items[index];
  const group = groups.get(index);
  // Only the first option is a DOM child of the group. Own its mounted siblings.
  const owns = useMemo(() => {
    if (!group) return;
    const ids = [];
    for (let i = index + 1; i <= mountedEnd && items[i] && !groups.has(i); i++) {
      ids.push(`clip-item-${items[i].id}`);
    }
    return ids.join(" ") || undefined;
  }, [group, groups, index, items, mountedEnd]);
  const labelId = `clip-group-${item.id}`;
  return (
    <div
      style={style}
      className="clip-list__row"
      role={group ? "group" : undefined}
      aria-labelledby={group ? labelId : undefined}
      aria-owns={owns}
    >
      {group && (
        <div id={labelId} className="clip-list__group-label">
          {group}
        </div>
      )}
      <ClipboardItem
        item={item}
        thumbnailWidth={item.image_path ? thumbnailWidth : undefined}
        dateFits={dateFits}
        index={index}
        totalCount={items.length}
        isSelected={index === selectedIndex}
        onSelect={onSelect}
        onStar={onStar}
        onDelete={onDelete}
        onItemContextMenu={onItemContextMenu}
        matchIndices={matchMap?.get(item.id)}
        titleMatchIndices={titleMatchMap?.get(item.id)}
        noteMatchIndices={noteMatchMap?.get(item.id)}
        isNew={item.id === newItemId}
        isPasting={item.id === pastingItemId}
        showPosition={showPositions && index < 9}
        multiSelect={!!multiSelected?.size}
        isMultiSelected={multiSelected?.has(item.id) ?? false}
        onToggleMultiSelect={onToggleMultiSelect}
        onRowClick={onRowClick}
        appIcon={
          item.source_app && appIcons?.[item.source_app]?.iconBase64
            ? `data:image/png;base64,${appIcons[item.source_app].iconBase64}`
            : undefined
        }
      />
    </div>
  );
}

// The 48px time slot uses the same caption font on every row. Cache the
// localized month/day strings once per list font, including across scrolls.
function dateFitter(probe: HTMLElement) {
  const context = textContext(probe);
  if (!context) return;
  const font = context.font;
  const width = parseFloat(getComputedStyle(probe).getPropertyValue("--trail-slot")) || 48;
  const cache = new Map<string, boolean>();
  return (date: string) => {
    let fits = cache.get(date);
    if (fits === undefined) {
      context.font = font;
      fits = context.measureText(date).width <= width;
      cache.set(date, fits);
    }
    return fits;
  };
}

export function ClipboardList(props: ClipboardListProps) {
  const { items, selectedIndex, multiSelected, onSelectedIndexChange } = props;
  const t = useTranslation();
  const listRef = useListRef(null);
  useNoFocusView(
    "list",
    !!props.isNoFocus && !props.hasActiveOverlay && !!items[selectedIndex],
    props.noFocusGeneration,
  );
  const showPositions = useClipPositions(
    props.isNoFocus,
    props.hasActiveOverlay || (props.isNoFocus && !items[selectedIndex]),
  );
  const [mountedEnd, setMountedEnd] = useState(-1);
  const groups = useMemo(() => computeGroups(items, t), [items, t]);
  const [heights, setHeights] = useState({ row: ITEM_ROW_HEIGHT, group: 28 });
  const [thumbnailWidth, setThumbnailWidth] = useState(0);
  const [dateFits, setDateFits] = useState<ReturnType<typeof dateFitter>>();
  const measure = useRef<HTMLDivElement>(null);

  // react-window needs pixel offsets even for unmounted rows. Measure the CSS
  // minimums once for the whole list and again whenever the text size changes.
  useLayoutEffect(() => {
    const probe = measure.current;
    if (!probe) return;
    const updateDateFont = () => {
      const fits = dateFitter(probe);
      setDateFits(() => fits);
    };
    const fit = () => {
      setThumbnailWidth(probe.offsetWidth || 48);
      const row = probe.firstElementChild!.getBoundingClientRect().height;
      const group = probe.lastElementChild!.getBoundingClientRect().height;
      if (row && group) {
        setHeights((prev) => (prev.row === row && prev.group === group ? prev : { row, group }));
      }
    };
    fit();
    updateDateFont();
    const unsubscribe = onFontChange(updateDateFont);
    const observer = new ResizeObserver(fit);
    observer.observe(probe);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, []);

  const getRowHeight = useMemo(() => {
    return (index: number) => heights.row + (groups.has(index) ? heights.group : 0);
  }, [groups, heights]);
  const listStyle = useMemo(
    () =>
      ({
        "--list-height": `${items.length * heights.row + groups.size * heights.group}px`,
      }) as CSSProperties,
    [items.length, heights, groups.size],
  );

  const previousIndex = useRef(selectedIndex);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const pointerSelection = useRef<{ index: number; source: "move" | "click" } | null>(null);
  function handlePointerMove(event: React.PointerEvent) {
    if (!onSelectedIndexChange || event.pointerType === "touch" || props.hasActiveOverlay) return;
    const { clientX: x, clientY: y } = event;
    // Scrolling can put a different virtual row under the same pointer.
    if (lastPointer.current?.x === x && lastPointer.current.y === y) return;
    lastPointer.current = { x, y };
    const row = (event.target as Element).closest<HTMLElement>("[data-clip-index]");
    if (!row) return;
    const index = Number(row.dataset.clipIndex);
    if (index === selectedIndex) return;
    pointerSelection.current = { index, source: "move" };
    // An immediate Space can read the selection before React commits a pointer move.
    flushSync(() => onSelectedIndexChange(index));
  }
  const handleRowClick = useCallback(
    (index: number) => {
      pointerSelection.current = { index, source: "click" };
      onSelectedIndexChange?.(index);
    },
    [onSelectedIndexChange],
  );
  const scrollToSelection = useEffectEvent(() => {
    const list = listRef.current;
    if (!list || !items[selectedIndex]) return;
    const neighbor = selectedIndex + Math.sign(selectedIndex - previousIndex.current);
    previousIndex.current = selectedIndex;
    const pointer = pointerSelection.current;
    pointerSelection.current = null;
    if (pointer?.index === selectedIndex && pointer.source === "move") return;
    // Clicking the last visible row should not scroll it away.
    if (
      pointer?.index !== selectedIndex &&
      items[neighbor] &&
      neighbor !== selectedIndex &&
      (list.element?.clientHeight ?? 0) >= getRowHeight(neighbor) + getRowHeight(selectedIndex)
    ) {
      list.scrollToRow({ index: neighbor, align: "auto" });
    }
    list.scrollToRow({ index: selectedIndex, align: "auto" });
  });
  // Follow query/filter changes and explicit navigation (even Home on row zero).
  // A background refresh alone doesn't change the version.
  const selectionVersion = props.selectionVersion ?? selectedIndex;
  useEffect(() => {
    scrollToSelection();
  }, [selectionVersion, heights]);

  return (
    <div className="clipboard-list">
      <div className="clip-list__measure" ref={measure} aria-hidden="true">
        <div />
        <div />
      </div>
      <List<RowExtraProps>
        id="clip-list"
        className="clip-list"
        style={listStyle}
        role="listbox"
        onPointerMove={handlePointerMove}
        tabIndex={0}
        aria-label={t("aria.clipboardHistory")}
        aria-multiselectable={multiSelected?.size ? true : undefined}
        aria-activedescendant={
          items[selectedIndex] ? `clip-item-${items[selectedIndex].id}` : undefined
        }
        listRef={listRef}
        onRowsRendered={(_, mounted) => setMountedEnd(mounted.stopIndex)}
        rowCount={items.length}
        rowHeight={getRowHeight}
        rowComponent={Row}
        rowProps={{
          ...props,
          groups,
          mountedEnd,
          showPositions,
          thumbnailWidth,
          dateFits,
          onRowClick: handleRowClick,
        }}
        overscanCount={VIRTUAL_LIST_OVERSCAN}
      />
    </div>
  );
}
