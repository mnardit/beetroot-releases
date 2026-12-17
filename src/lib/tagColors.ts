import { createContext, useContext } from "react";
import { tagKey } from "./tags";
import type { TranslationKey } from "./i18n";

/** Number of tag colours: `--tag-0` to `--tag-7`. */
export const TAG_COLOR_COUNT = 8;

/** Accessible names of the tag colours, in index order. */
export const TAG_COLOR_NAMES: TranslationKey[] = [
  "tagColor.0",
  "tagColor.1",
  "tagColor.2",
  "tagColor.3",
  "tagColor.4",
  "tagColor.5",
  "tagColor.6",
  "tagColor.7",
];

/** Colour index by tag key, for tags that have a colour. */
export type TagColorMap = ReadonlyMap<string, number>;

export const TagColorsContext = createContext<TagColorMap>(new Map());

/** The colours of all tags; look one up with `tagColorOf`. */
export function useTagColors(): TagColorMap {
  return useContext(TagColorsContext);
}

/** Colour index of a tag, or null when it has none. */
export function tagColorOf(colors: TagColorMap, name: string): number | null {
  return colors.get(tagKey(name)) ?? null;
}

/** Build the map from the tag list. */
export function tagColorMap(tags: { name: string; color?: number | null }[]): TagColorMap {
  const map = new Map<string, number>();
  for (const tag of tags) {
    if (tag.color != null) map.set(tagKey(tag.name), tag.color);
  }
  return map;
}
