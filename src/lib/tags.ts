/** Longest tag name, in characters. Same limit as the database. */
export const MAX_TAG_NAME_CHARS = 32;

// C0, DEL, C1 and the Unicode line and paragraph separators. Same set as the database.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/**
 * Trimmed tag name, or null when the name is not allowed.
 * Same rules as the database: 1-32 characters, no `#`, no control characters, no line breaks.
 */
export function validTagName(raw: string): string | null {
  return tagNameError(raw) ? null : raw.trim();
}

export function tagNameError(raw: string) {
  const name = raw.trim();
  if (!name) return "tags.nameRequired";
  if (name.includes("#")) return "tags.removeHash";
  if (FORBIDDEN.test(name)) return "tags.removeControls";
  if ([...name].length > MAX_TAG_NAME_CHARS) return "tags.tooLong";
  return null;
}

/**
 * Comparison key of a tag name, as in the database: NFC, then Unicode lowercase.
 * "Код" and "код" are one tag.
 */
export function tagKey(name: string): string {
  return name.trim().normalize("NFC").toLowerCase().normalize("NFC");
}

/** Sort by tag key, as the database does. */
export function sortTagNames(names: string[]): string[] {
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}
