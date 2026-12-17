/// <reference lib="es2022.intl" />

import { textContext } from "./textMetrics";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
type Measure = (from: number, to: number) => number;

/** Return UTF-16 bounds including one overflowing grapheme for CSS ellipsis.
 * Keep the first match in view, leaving more context before a match near the end. */
export function fitRowExcerpt(
  text: string,
  width: number,
  measure: Measure,
  match?: readonly [number, number],
  ellipsis = 0,
  omittedLeading = false,
) {
  const segments = graphemes.segment(text);
  let start = 0;
  let available = width - (omittedLeading ? ellipsis : 0);
  if (
    match &&
    measure(0, match[1] + 1) + ellipsis > available &&
    measure(0, text.length) > available
  ) {
    const at = segments.containing(match[0])?.index ?? 0;
    // A shifted window always has exactly one leading ellipsis, even when
    // the backend already omitted the beginning of the clip.
    const shifted = Math.max(0, width - ellipsis);
    const before = Math.max(shifted / 3, shifted - measure(at, text.length));
    let low = 0;
    let high = at;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (measure(mid, at) > before) low = mid + 1;
      else high = mid;
    }
    const first = segments.containing(low);
    start = first && first.index < low ? first.index + first.segment.length : low;
    if (start > 0) available = shifted;
  }

  if (measure(start, text.length) <= available) return { start, end: text.length };
  let low = start + 1;
  let high = text.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (measure(start, mid) > available) high = mid;
    else low = mid + 1;
  }
  const last = segments.containing(low - 1)!;
  return { start, end: last.index + last.segment.length };
}

export function measureRowExcerpt(
  line: HTMLElement,
  text: string,
  match: readonly [number, number],
  omittedLeading: boolean,
) {
  const width = line.getBoundingClientRect().width;
  const context = width && text && textContext(line);
  if (!context) return { start: 0, end: text.length };
  const ellipsis = context.measureText("…").width;
  const style = text.includes("\t") ? getComputedStyle(line) : null;
  const tab =
    style?.whiteSpace === "pre"
      ? (parseFloat(style.tabSize) || 8) * context.measureText(" ").width
      : 0;
  const measure: Measure = (from, to) => {
    const slice = text.slice(from, to);
    if (!tab || !slice.includes("\t")) return context.measureText(slice).width;
    // Canvas treats tabs as spaces. CSS tab stops start at the line edge, including any ellipsis.
    const leading = from > 0 || omittedLeading ? ellipsis : 0;
    let position = leading;
    for (const [i, part] of slice.split("\t").entries()) {
      if (i) position = (Math.floor(position / tab) + 1) * tab;
      if (part) position += context.measureText(part).width;
    }
    return position - leading;
  };
  return fitRowExcerpt(text, width, measure, match, ellipsis, omittedLeading);
}
