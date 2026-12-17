/** JSON text without the whitespace between tokens (strings are kept as they are). */
function compact(text: string): string {
  return text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, (_, str: string | undefined) => str ?? "");
}

/** Bound nesting before either stringify and budget the extra newlines and indentation. */
function fitsPreview(text: string): boolean {
  let depth = 0;
  let length = text.length;
  // Skip quoted strings, including escaped quotes, when counting structural tokens.
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[[\]{},:]/g)) {
    if (token.startsWith('"')) continue;
    if (token === "[" || token === "{") depth++;
    if (token === "]" || token === "}") depth--;
    length += token === ":" ? 1 : 1 + 2 * depth;
    if (depth > 128 || length > 100 * 1024) return false;
  }
  return true;
}

/**
 * A JSON clip laid out with two-space indents, or null when the text is not valid JSON or
 * when formatting would change anything but whitespace: an integer beyond 2^53 rounded,
 * 1.0 shown as 1, an escape decoded, a repeated key dropped. Then the clip shows as copied.
 */
export function formatJson(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const minified = compact(trimmed);
    if (!fitsPreview(minified) || JSON.stringify(parsed) !== minified) return null;
    return JSON.stringify(parsed, null, 2);
  } catch {
    return null;
  }
}
