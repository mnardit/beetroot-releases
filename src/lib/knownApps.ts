import { getKnownApps } from "./tauri";

/**
 * Program file names behind clip sources. A clip stores its source key, which is the program
 * file name for ordinary apps but a display name for apps inside a runtime (a Python tool)
 * and for legacy clips. Exclusion always matches the program file name.
 */
const beetroot = /^beetroot(?:\.exe)?$/i;
// Older history may still identify a shared host instead of its app.
const sharedHost = /^(msedgewebview2|cefsharp\.browsersubprocess|applicationframehost)\.exe$/i;
const exeBySource = new Map<string, string>();

/** Remember the program file of a source seen by the clipboard monitor. */
export function rememberSourceExe(sourceApp: string, exeFile: string): void {
  if (sourceApp && exeFile) exeBySource.set(sourceApp, exeFile);
}

/** Program file name for a clip source, or undefined when it is not known. Never guessed. */
export function exeFileForSource(sourceApp: string | null | undefined): string | undefined {
  if (!sourceApp || beetroot.test(sourceApp)) return undefined;
  const known = exeBySource.get(sourceApp);
  if (known) return beetroot.test(known) || sharedHost.test(known) ? undefined : known;
  if (sharedHost.test(sourceApp)) return undefined;
  return /\.exe$/i.test(sourceApp) ? sourceApp : undefined;
}

interface KnownApp {
  sourceApp: string;
  exeFile: string;
  /** Name from the icon cache, when there is one. */
  displayName: string | null;
}

/** Load the sources the database knows, one entry per program file, and remember them. */
export async function loadKnownApps(): Promise<KnownApp[]> {
  const rows = await getKnownApps();
  const byExe = new Map<string, KnownApp>();
  for (const row of rows) {
    if (!row.source_app || !row.exe_file) continue;
    rememberSourceExe(row.source_app, row.exe_file);
    if (!exeFileForSource(row.source_app)) continue;
    const key = row.exe_file.toLowerCase();
    if (!byExe.has(key))
      byExe.set(key, {
        sourceApp: row.source_app,
        exeFile: row.exe_file,
        displayName: row.display_name,
      });
  }
  return [...byExe.values()];
}

/** Test helper. */
export function resetKnownAppsForTests(): void {
  exeBySource.clear();
}
