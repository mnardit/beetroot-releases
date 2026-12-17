import { onFontChange } from "../lib/textMetrics";
import { measureRowExcerpt } from "../lib/rowExcerpt";
import { formatClipTime } from "../lib/time-ago";
import { isLikelySecret } from "../lib/secrets";
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  IconCheck,
  IconStar,
  IconStarFilled,
  IconLock,
  IconFileText,
  IconPhoto,
  IconX,
  IconWorld,
  IconMail,
  IconCode,
  IconBraces,
  IconSparkles,
  IconTag,
} from "@tabler/icons-react";
import "../styles/ClipboardItem.css";
import { useListThumbnail, THUMB_ERROR } from "../hooks/useImageThumb";
import { useContentType } from "../hooks/useContentType";
import { Tooltip } from "./Tooltip";

import { getAppDisplayName } from "../lib/appNames";
import { getImageFormat, useTranslation, type TranslationKey } from "../lib/i18n";
import { tagColorOf, useTagColors } from "../lib/tagColors";
import { TagDot } from "./TagDot";
import { extractColor, isFilePath, type ContentType } from "../lib/content-detect";
import type { ClipboardEntry } from "../types/clipboard";

const CONTENT_TYPE_LABELS: Record<Exclude<ContentType, "plain">, TranslationKey> = {
  url: "item.type.url",
  email: "item.type.email",
  code: "item.type.code",
  json: "item.type.json",
  color: "item.type.color",
};

interface ClipboardItemProps {
  item: ClipboardEntry;
  index: number;
  totalCount?: number;
  isSelected: boolean;
  onSelect: (item: ClipboardEntry) => void;
  onStar: (id: number, starred: boolean) => void;
  onDelete: (item: ClipboardEntry) => void;
  onItemContextMenu?: (x: number, y: number, item: ClipboardEntry) => void;
  matchIndices?: readonly [number, number][];
  titleMatchIndices?: readonly [number, number][];
  noteMatchIndices?: readonly [number, number][];
  isNew?: boolean;
  isPasting?: boolean;
  multiSelect?: boolean;
  isMultiSelected?: boolean;
  showPosition?: boolean;
  onToggleMultiSelect?: (id: number) => void;
  onRowClick?: (index: number) => void;
  appIcon?: string;
  thumbnailWidth?: number;
  dateFits?: (date: string) => boolean;
}

/** Map Rust character indices to collapsed JavaScript UTF-16 offsets. */
function remapIndices(
  original: string,
  indices: readonly [number, number][],
  preserveSpaces: boolean,
): [number, number][] {
  // Build mapping: original position → collapsed position
  const chars = Array.from(original);
  const map: number[] = new Array(chars.length);
  let col = 0;
  let inWs = false;
  // Account for leading whitespace trim
  let first = 0;
  let last = -1;
  for (let i = 0; i < chars.length; i++) {
    const isWs = !preserveSpaces && /\s/.test(chars[i]);
    if (isWs && last < 0) {
      first++;
      continue;
    }
    if (isWs) {
      if (!inWs) {
        map[i] = col;
        col++;
        inWs = true;
      } else {
        map[i] = col - 1;
      }
    } else {
      last = i;
      map[i] = col;
      col += chars[i].length;
      inWs = false;
    }
  }
  const mapped: [number, number][] = [];
  for (const [s, e] of indices) {
    const start = Math.max(s, first);
    const end = Math.min(e, last);
    if (start <= end) mapped.push([map[start], map[end] + chars[end].length - 1]);
  }
  return mapped;
}

function RowExcerpt({
  text,
  single,
  indices,
  omittedLeading,
  className,
  dir,
}: {
  text: string;
  single: string;
  indices: readonly [number, number][];
  omittedLeading: boolean;
  className: string;
  dir?: string;
}) {
  const line = useRef<HTMLSpanElement>(null);
  const [bounds, setBounds] = useState({ start: 0, end: single.length });
  const [first, last] = indices[0];
  useLayoutEffect(() => {
    const element = line.current!;
    const fit = () => {
      const next = measureRowExcerpt(element, single, [first, last], omittedLeading);
      setBounds((old) => (old.start === next.start && old.end === next.end ? old : next));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    const unsubscribe = onFontChange(fit);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [single, first, last, className, omittedLeading]);
  const leading = bounds.start > 0 || omittedLeading;
  return (
    <Tooltip text={text.trim()} overflowOnly={!leading && bounds.end === single.length} describe>
      <span ref={line} className={className} dir={dir} data-tooltip-label>
        {leading && "…"}
        {highlightRange(single, bounds.start, bounds.end, indices)}
      </span>
    </Tooltip>
  );
}

function HighlightedText({
  text,
  maxLen,
  omittedLeading = false,
  indices,
  mode,
  className,
  dir,
}: {
  text: string;
  maxLen?: number;
  omittedLeading?: boolean;
  indices?: readonly [number, number][];
  mode?: "code" | "middle";
  className: string;
  dir?: string;
}) {
  const single =
    mode === "middle"
      ? text.trim()
      : mode
        ? text.replace(/[\r\n]/g, " ")
        : text.replace(/\s+/g, " ").trim();

  // Remap backend character indices to collapsed UTF-16 positions.
  const leading = mode === "middle" ? text.length - text.trimStart().length : 0;
  const mapped = indices?.length
    ? remapIndices(text, indices, !!mode).map(([start, end]): [number, number] => [
        start - leading,
        end - leading,
      ])
    : indices;

  if (mode === "middle") {
    // Keep the last path segment and its query together. Never split the scheme.
    const query = single.search(/[?#]/);
    const path = query < 0 ? single : single.slice(0, query);
    const slash = Math.max(
      path.lastIndexOf("/", path.length - 2),
      path.lastIndexOf("\\", path.length - 2),
    );
    const scheme = path.indexOf("://");
    const split = slash > (scheme < 0 ? 0 : scheme + 2) ? slash : query;
    if (split > 0) {
      // Each half can be ellipsized independently by the flex layout.
      const limit = 100; // Each path half has its own bounded tooltip trigger.
      const cut = split > limit || single.length > split + limit;
      return (
        <span className={className} dir={dir}>
          <span className="clip-item__middle" dir="ltr">
            <Tooltip text={single} overflowOnly={!cut} describe>
              <span className="clip-item__head" data-tooltip-label>
                {highlightRange(single, 0, Math.min(split, limit), mapped)}
                {split > limit && "…"}
              </span>
            </Tooltip>
            <Tooltip text={single} overflowOnly={!cut} describe>
              <span className="clip-item__tail" data-tooltip-label>
                {highlightRange(single, split, split + limit, mapped)}
                {single.length > split + limit && "…"}
              </span>
            </Tooltip>
          </span>
        </span>
      );
    }
  }

  if (maxLen === undefined) {
    if (!mapped?.length) {
      // The backend already bounds the preview. CSS handles the pixel edge
      // without measuring, observing or updating each recycled list row.
      return (
        <Tooltip text={text.trim()} overflowOnly={!omittedLeading} describe>
          <span className={className} dir={dir} data-tooltip-label>
            {omittedLeading && "…"}
            {single}
          </span>
        </Tooltip>
      );
    }
    return (
      <RowExcerpt
        text={text}
        single={single}
        indices={mapped}
        omittedLeading={omittedLeading}
        className={className}
        dir={dir}
      />
    );
  }
  // Determine visible window: shift to first match if it's beyond maxLen
  let offset = 0;
  if (mapped && mapped.length > 0 && mapped[0][0] >= maxLen && single.length > maxLen) {
    // Center the window around the first match
    const matchStart = mapped[0][0];
    const matchEnd = mapped[mapped.length - 1]?.[1] ?? matchStart;
    const matchSpan = matchEnd - matchStart + 1;
    const contextBefore = Math.max(10, Math.floor((maxLen - matchSpan) / 3));
    offset = Math.max(0, matchStart - contextBefore);
    // Don't overshoot past end
    if (offset + maxLen > single.length) offset = Math.max(0, single.length - maxLen);
  }

  const end = offset + maxLen;
  return (
    <Tooltip text={text.trim()} overflowOnly={single.length <= maxLen} describe>
      <span className={className} dir={dir} data-tooltip-label>
        {offset > 0 && "…"}
        {highlightRange(single, offset, end, mapped)}
        {end < single.length && "…"}
      </span>
    </Tooltip>
  );
}

function highlightRange(
  text: string,
  from: number,
  to: number,
  indices?: readonly [number, number][],
): ReactNode {
  if (!indices?.length) return text.slice(from, to);
  to = Math.min(to, text.length);
  const parts: ReactNode[] = [];
  let cursor = from;
  for (const [start, end] of indices) {
    if (end < cursor) continue;
    const sliceStart = Math.max(start, cursor);
    if (sliceStart >= to) break;
    if (cursor < sliceStart) parts.push(text.slice(cursor, sliceStart));
    cursor = Math.min(to, end + 1);
    parts.push(
      <mark key={sliceStart} className="clip-item__highlight">
        {text.slice(sliceStart, cursor)}
      </mark>,
    );
  }
  if (cursor < to) parts.push(text.slice(cursor, to));
  return parts;
}

export const ClipboardItem = memo(function ClipboardItem({
  item,
  index,
  totalCount,
  isSelected,
  onSelect,
  onStar,
  onDelete,
  onItemContextMenu,
  matchIndices,
  titleMatchIndices,
  noteMatchIndices,
  isNew,
  isPasting,
  multiSelect,
  isMultiSelected,
  showPosition,
  onToggleMultiSelect,
  onRowClick,
  appIcon,
  thumbnailWidth,
  dateFits,
}: ClipboardItemProps) {
  const t = useTranslation();
  const { isImage, contentType } = useContentType(item);
  const thumbnail = useListThumbnail(isImage ? item.image_path : null, thumbnailWidth);
  const masked = !isImage && (item.sensitive || isLikelySecret(item.content));
  const code = contentType === "code" || contentType === "json" || contentType === "color";
  const trimmed = item.content.trim();
  const isPath = !code && isFilePath(trimmed);
  const middle = isPath || (contentType === "url" && !/\s/.test(trimmed));
  const time = formatClipTime(item.last_used);
  const colorValue = useMemo(
    () => (contentType === "color" ? extractColor(item.content) : null),
    [contentType, item.content],
  );
  const tagColors = useTagColors();
  const tagNames = item.tags?.join(", ") ?? "";
  const appName =
    item.source_app === "AI" ? t("filter.aiTransform") : getAppDisplayName(item.source_app);
  const icon =
    item.source_app === "AI" ? (
      <span className="clip-item__app-icon clip-item__app-icon--ai" aria-hidden="true">
        <IconSparkles />
      </span>
    ) : appIcon ? (
      <img src={appIcon} alt="" className="clip-item__app-icon" />
    ) : (
      <span className="clip-item__app-icon clip-item__app-icon--fallback" aria-hidden="true">
        {isImage ? <IconPhoto /> : <IconFileText />}
      </span>
    );
  const details = ((titleMatchIndices && item.source_title) || item.note) && (
    <span className="clip-item__details">
      {titleMatchIndices && item.source_title && (
        <HighlightedText
          className="clip-item__source-title"
          text={item.source_title}
          maxLen={60}
          indices={titleMatchIndices}
        />
      )}
      {item.note && (
        <HighlightedText
          className={`clip-item__subtitle${noteMatchIndices ? " clip-item__subtitle--matched" : ""}`}
          text={item.note}
          maxLen={80}
          indices={noteMatchIndices}
        />
      )}
    </span>
  );
  return (
    <div
      id={`clip-item-${item.id}`}
      data-clip-index={index}
      role="option"
      aria-selected={multiSelect ? !!isMultiSelected : isSelected}
      aria-posinset={index + 1}
      aria-setsize={totalCount ?? -1}
      className={`clip-item ${isSelected ? "clip-item--selected" : ""} ${item.starred ? "clip-item--starred" : ""} ${isMultiSelected ? "clip-item--multi" : ""} ${isNew ? "clip-item--new" : ""} ${isPasting ? "clip-item--pasting" : ""}`}
      onClick={(e) => {
        if (e.ctrlKey && onToggleMultiSelect) {
          e.preventDefault();
          onToggleMultiSelect(item.id);
        } else {
          onRowClick?.(index);
          onSelect(item);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (onItemContextMenu) {
          onItemContextMenu(e.clientX, e.clientY, item);
        } else {
          onStar(item.id, !item.starred);
        }
      }}
    >
      {multiSelect && (
        <span
          className="clip-item__check"
          aria-hidden="true"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMultiSelect?.(item.id);
          }}
        >
          {isMultiSelected && <IconCheck stroke={2.5} />}
        </span>
      )}
      {showPosition && index < 9 ? (
        <span className="clip-item__index" aria-hidden="true">
          {index + 1}
        </span>
      ) : appName ? (
        <Tooltip text={appName}>{icon}</Tooltip>
      ) : (
        icon
      )}
      {isImage ? (
        <span className="clip-item__content clip-item__content--image">
          {thumbnail?.src === THUMB_ERROR ? null : thumbnail ? (
            <img src={thumbnail.src} alt={t("item.imageAlt")} className="clip-item__thumbnail" />
          ) : (
            <span
              className="clip-item__thumbnail clip-item__thumbnail--loading"
              role="img"
              aria-label={t("item.imageLoading")}
            />
          )}
          <span className="clip-item__image-info">
            {thumbnail?.src === THUMB_ERROR ? (
              <span className="clip-item__text">{t("item.imageError")}</span>
            ) : (
              thumbnail && (
                <span className="clip-item__text tabular-nums" dir="ltr">
                  {thumbnail.width} × {thumbnail.height} · {getImageFormat(item.image_path)}
                </span>
              )
            )}
            {details}
          </span>
        </span>
      ) : (
        <span className="clip-item__content">
          {masked ? (
            <span className="clip-item__masked">
              <IconLock aria-hidden="true" />
              <span className="clip-item__text">{t("preview.sensitive")}</span>
              <span aria-hidden="true">••••••••</span>
            </span>
          ) : (
            <HighlightedText
              className={`clip-item__text${code || isPath ? " text-code" : ""}`}
              dir={code || middle || contentType === "email" ? "ltr" : undefined}
              text={item.matchExcerpt ?? item.content}
              omittedLeading={!!item.matchExcerpt}
              indices={matchIndices}
              mode={middle && !item.matchExcerpt ? "middle" : code ? "code" : undefined}
            />
          )}
          {details}
        </span>
      )}
      {item.tags && item.tags.length > 0 && (
        <span
          className="clip-item__tags"
          role="group"
          aria-label={t("item.tags", { tags: tagNames })}
        >
          {/* All width variants are rendered; CSS shows the one that fits the window:
              two names (wide), one name (medium), or a tag icon with the total (narrow).
              Each +N counts the tags its variant does not name. The group label reads them all. */}
          {item.tags.slice(0, 2).map((tag, i) => (
            <Tooltip key={tag} text={tag} overflowOnly>
              <span
                className={`clip-item__tag clip-item__tag--name${i === 1 ? " clip-item__tag--second" : ""}`}
                aria-hidden="true"
              >
                <TagDot color={tagColorOf(tagColors, tag)} size={6} />
                <span data-tooltip-label>{tag}</span>
              </span>
            </Tooltip>
          ))}
          {item.tags.length > 2 && (
            <Tooltip text={tagNames}>
              <span
                className="clip-item__tag clip-item__tag--more clip-item__tag--more-wide"
                aria-hidden="true"
              >
                +{item.tags.length - 2}
              </span>
            </Tooltip>
          )}
          {item.tags.length > 1 && (
            <Tooltip text={tagNames}>
              <span
                className="clip-item__tag clip-item__tag--more clip-item__tag--more-mid"
                aria-hidden="true"
              >
                +{item.tags.length - 1}
              </span>
            </Tooltip>
          )}
          <Tooltip text={tagNames}>
            <span className="clip-item__tag clip-item__tag--compact" aria-hidden="true">
              <IconTag />
              {item.tags.length}
            </span>
          </Tooltip>
        </span>
      )}
      {!masked && colorValue && (
        <span
          className="clip-item__swatch"
          style={{ backgroundColor: colorValue }}
          role="img"
          aria-label={colorValue}
        />
      )}
      {!masked && contentType !== "plain" && contentType !== "color" && (
        <span
          className="clip-item__badge"
          role="img"
          aria-label={t(CONTENT_TYPE_LABELS[contentType])}
        >
          {contentType === "url" && <IconWorld />}
          {contentType === "email" && <IconMail />}
          {contentType === "code" && <IconCode />}
          {contentType === "json" && <IconBraces />}
        </span>
      )}
      <span className="clip-item__slot">
        <Tooltip text={time.full}>
          <span className="clip-item__time" aria-hidden="true">
            {time.numeric && dateFits && !dateFits(time.short) ? time.numeric : time.short}
          </span>
        </Tooltip>
        <span className="sr-only">{time.full}</span>
        <Tooltip text={t("delete")} shortcut="Alt+Del">
          <button
            className="clip-item__delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item);
            }}
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            aria-label={t("delete")}
            aria-hidden="true"
          >
            <IconX />
          </button>
        </Tooltip>
      </span>
      {item.starred && <span className="sr-only">{t("filter.pinned")}</span>}
      <Tooltip text={item.starred ? t("item.unpin") : t("item.pin")} shortcut="Alt+S">
        <button
          className="clip-item__star"
          onClick={(e) => {
            e.stopPropagation();
            onStar(item.id, !item.starred);
          }}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          aria-label={item.starred ? t("item.unpin") : t("item.pin")}
          aria-hidden="true"
        >
          {item.starred ? <IconStarFilled /> : <IconStar />}
        </button>
      </Tooltip>
    </div>
  );
});
