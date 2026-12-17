/** The most apps one exclusion list keeps. */
export const MAX_EXCLUDED_APPS = 100;

/**
 * Normalize an executable name typed by the user or read from a clip, such as "Typeless" or
 * "C:\Tools\typeless.exe", to "typeless.exe". Returns null for anything that is not a file name.
 */
export function normalizeExeName(input: string): string | null {
  // Explorer's "Copy as path" wraps the path in double quotes.
  const path = input.trim().replace(/^"(.*)"$/, "$1");
  const name = path.split(/[\\/]/).pop()!.trim();
  if (!name || /^\.exe$/i.test(name)) return null;
  // Control characters, quotes and characters Windows forbids in file names.
  if (/[\p{Cc}\p{Zl}\p{Zp}<>:"|?*]/u.test(name)) return null;
  if (name === "." || name === "..") return null;
  const file = /\.exe$/i.test(name) ? name : `${name}.exe`;
  // Windows file names have at most 255 characters, the extension included.
  return file.length > 255 ? null : file;
}

/** True while the list has room for one more app. Settings and the clip menu share this. */
export function canExcludeMore(excluded: string[]): boolean {
  return excluded.length < MAX_EXCLUDED_APPS;
}

/**
 * Name for an app being excluded. A source whose key is not its program file (an app inside
 * a runtime) also shows the file, so "Dictation Client (python.exe)" says that every Python
 * tool is excluded.
 */
export function excludedAppLabel(exeFile: string, sourceApp: string, displayName: string): string {
  if (sourceApp.toLowerCase() === exeFile.toLowerCase()) return displayName || exeFile;
  return `${displayName || sourceApp} (${exeFile})`;
}

/** True when clips from `exeName` must not be stored. Case-insensitive, like Windows. */
export function isExcludedApp(exeName: string | null | undefined, excluded: string[]): boolean {
  if (!exeName || excluded.length === 0) return false;
  const name = exeName.toLowerCase();
  return excluded.some((app) => app.toLowerCase() === name);
}

/** Valid, case-insensitively unique names, in the given order, at most MAX_EXCLUDED_APPS. */
export function sanitizeExcludedApps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const name = normalizeExeName(value);
    if (!name || isExcludedApp(name, result)) continue;
    result.push(name);
    if (result.length === MAX_EXCLUDED_APPS) break;
  }
  return result;
}
