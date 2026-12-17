import { invoke } from "@tauri-apps/api/core";
import type { ClipboardEntry } from "../types/clipboard";
import type { CloudProvider } from "./settings";

export interface PasteResult {
  status: "pasted" | "copied";
}

type PasteTarget = { generation: number } | { requestId: number };

export async function writePasteClipboard(
  clip:
    | { generation: number; text: string; html?: string }
    | { generation: number; image: string }
    | { requestId: number; sourceSequence: number; text: string },
): Promise<number> {
  const sequence = await invoke<number>("write_paste_clipboard", clip);
  if (!sequence) throw new Error("Clipboard sequence unavailable");
  return sequence;
}

/** Paste only the verified clipboard into the target of this gesture. */
export function pasteSelectedItem(target: PasteTarget, sequence: number): Promise<PasteResult> {
  return invoke<PasteResult>("paste_selected_item", { ...target, sequence });
}

/** Re-register the global shortcut with a new key combination */
export function changeHotkey(shortcutStr: string): Promise<void> {
  return invoke("change_hotkey", { shortcutStr });
}

/** Replace or clear a hotkey and return its actual predecessor for compensation. */
export function replaceHotkey(
  action: "main" | "plain_text",
  shortcutStr: string,
  mode: "assign" | "restore" = "assign",
): Promise<string> {
  return invoke<string>("replace_hotkey", { action, shortcutStr, restore: mode === "restore" });
}

/** Register a plain text paste hotkey (handled in Rust, emits "plain-text-paste" event) */
export function registerPlainTextHotkey(shortcutStr: string): Promise<void> {
  return invoke("register_plain_text_hotkey", { shortcutStr });
}

/** Unregister the plain text paste hotkey */
export function unregisterPlainTextHotkey(expectedShortcut?: string): Promise<void> {
  return expectedShortcut === undefined
    ? invoke("unregister_plain_text_hotkey")
    : invoke("unregister_plain_text_hotkey", { expectedShortcut });
}

/** Open a native folder picker dialog (parented to the main window) */
export function pickFolder(): Promise<string | null> {
  return invoke<string | null>("pick_folder");
}

/** Get the current data directory path */
export function getDataPath(): Promise<string> {
  return invoke<string>("get_data_path");
}

/** Check if a path is on a removable or network drive. Returns drive kind or null. */
export function checkDataPathDrive(path: string): Promise<string | null> {
  return invoke<string | null>("check_data_path_drive", { path });
}

/** Check if a path is inside a cloud sync folder. Returns service name or null. */
export function checkCloudSync(path: string): Promise<string | null> {
  return invoke<string | null>("check_cloud_sync", { path });
}

/** Check the selected folder without creating files or changing the active profile. */
export function isDataFolderEmpty(path: string): Promise<boolean> {
  return invoke("is_data_folder_empty", { path });
}

export function validateMoveTarget(path: string): Promise<void> {
  return invoke("validate_move_target", { path });
}

/** Copy data to a new directory and restart the app */
export function changeDataPath(newPath: string): Promise<void> {
  return invoke("change_data_path", { newPath });
}

/** Switch to a different data directory (no copy) and restart the app */
export function switchDataPath(newPath: string): Promise<void> {
  return invoke("switch_data_path", { newPath });
}

/** Delete an image file by path */
export function deleteImage(path: string): Promise<void> {
  return invoke("delete_image", { path });
}

/** Read an image file as base64 (from app images directory) */
export function readImageBase64(path: string): Promise<string> {
  return invoke<string>("read_image_base64", { path });
}

export interface ImageThumbnail {
  src: string;
  width: number;
  height: number;
}

/**
 * Read a downscaled PNG data URL and the original image dimensions.
 * `maxDim` is the bounding-box dimension in pixels; aspect ratio is preserved.
 * For full-size preview use `readImageBase64`.
 */
export function readImageThumbnail(
  path: string,
  maxDim: number,
  maxHeight?: number,
): Promise<ImageThumbnail> {
  return invoke<ImageThumbnail>("read_image_thumbnail", { path, maxDim, maxHeight });
}

/** Read the original bytes and detected image type for an Explorer clipboard copy. */
export function readClipboardImageFile(path: string): Promise<{ base64: string; mime: string }> {
  return invoke("read_clipboard_image_file", { path });
}

export function openImageExternal(id: number): Promise<void> {
  return invoke("open_image_external", { id });
}

/** Open Explorer with the image file selected */
export function showInExplorer(path: string): Promise<void> {
  return invoke("show_in_explorer", { path });
}

/**
 * Enable autostart at the OS level.
 *
 * **Resolves:** `true` when the OS confirms the autostart entry is now active.
 * `false` is theoretically reachable if the OS silently refuses (the Windows
 * `RequestEnableAsync` returns `Disabled` without throwing) — Microsoft does
 * not document this case, so callers should treat `false` as an unexpected
 * failure (do not assume autostart is on).
 *
 * **Rejects:** with a string code or message:
 *   - `"disabled_by_user"`   — user toggled the StartupTask off in Task Manager.
 *                             Cannot be overridden programmatically; user must
 *                             re-enable in Task Manager → Startup apps.
 *   - `"disabled_by_policy"` — group policy or unsupported device.
 *   - `"auto-launch enable: <e>"` — non-MSIX Run-key path failed (rare; e.g.
 *                                   filesystem/permission error). Treat as
 *                                   unexpected and log.
 *
 * MSIX builds use `ApplicationModel.StartupTask`; non-MSIX builds use the
 * `tauri-plugin-autostart` Run-key path. Branching is in Rust.
 */
export function enableAutostart(): Promise<boolean> {
  return invoke<boolean>("autostart_enable");
}

/**
 * Disable autostart at the OS level.
 *
 * **Rejects** with a string message on failure (e.g. `"auto-launch disable: <e>"`
 * for non-MSIX Run-key path, or HRESULT-bearing diagnostic for MSIX).
 * Callers typically log-and-continue.
 */
export function disableAutostart(): Promise<void> {
  return invoke("autostart_disable");
}

/**
 * Query whether autostart is currently enabled at the OS level.
 * Use to reconcile the saved settings flag with reality on app startup —
 * MSIX builds in particular can have OS state diverge from saved settings
 * (e.g. user disables in Task Manager).
 */
export function isAutostartEnabled(): Promise<boolean> {
  return invoke<boolean>("autostart_is_enabled");
}

/** Set the window positioning mode (normal / pinned / follow-cursor) */
export function setWindowMode(mode: string): Promise<void> {
  return invoke("set_window_mode", { mode });
}

/** Set the window position on the monitor (center / top-left / top-right / bottom-left / bottom-right) */
export function setWindowPosition(position: string): Promise<void> {
  return invoke("set_window_position", { position });
}

/** Check if running as MSIX/Store package */
export function isStoreBuild(): Promise<boolean> {
  return invoke<boolean>("is_store_build");
}

/** Development and smoke builds have separate data and no OS autostart/updater. */
export function isIsolatedBuild(): Promise<boolean> {
  return invoke<boolean>("is_isolated_build");
}

/** Extract text from an image using Windows OCR */
export function ocrImage(path: string): Promise<string> {
  return invoke<string>("ocr_image", { path });
}

/** Get custom clipboard format names (used to detect password manager entries) */
export function getClipboardFormats(): Promise<string[]> {
  return invoke<string[]>("get_clipboard_formats");
}

export function getClipboardSequence(): Promise<number> {
  return invoke<number>("get_clipboard_sequence");
}

// --- Database commands (backed by Rust/rusqlite) ---

/** Fetch all clipboard items ordered by last_used DESC */
export function dbGetAllItems(limit?: number): Promise<ClipboardEntry[]> {
  return invoke<ClipboardEntry[]>("db_get_all_items", { limit: limit ?? null });
}

/** Insert or bump a text clipboard item. Returns the upserted row. */
export function dbUpsertItem(
  content: string,
  contentHash: string,
  htmlContent?: string | null,
  sourceApp?: string | null,
  sourceTitle?: string | null,
): Promise<ClipboardEntry> {
  return invoke<ClipboardEntry>("db_upsert_item", {
    content,
    contentHash,
    htmlContent: htmlContent ?? null,
    sourceApp: sourceApp ?? null,
    sourceTitle: sourceTitle ?? null,
  });
}

export function dbStageDelete(
  ids: number[],
  token: string,
  confirmedTagged?: number[],
): Promise<void> {
  return invoke("db_stage_delete", { ids, token, confirmedTagged });
}

export function dbUndoDelete(token: string): Promise<number> {
  return invoke("db_undo_delete", { token });
}

export function dbCommitDeletes(tokens: string[]): Promise<void> {
  return invoke("db_commit_deletes", { tokens });
}

/** Toggle star state of a clipboard item */
export function dbToggleStar(id: number, starred: boolean): Promise<void> {
  return invoke("db_toggle_star", { id, starred });
}

/** Bump last_used timestamp of a clipboard item to now */
export function dbTouchItem(id: number): Promise<void> {
  return invoke("db_touch_item", { id });
}

/** Update the note on a clipboard item (empty string clears it) */
export function dbUpdateNote(id: number, note: string): Promise<void> {
  return invoke("db_update_note", { id, note });
}

/** Finalise pending deletes and clear the confirmed selection. */
export function dbClearHistory(includeProtected: boolean, throughId: number): Promise<void> {
  return invoke("db_clear_history", { includeProtected, throughId });
}

/** Delete unstarred items older than N days, return count deleted */
export function dbDeleteOlderThan(days: number): Promise<number> {
  return invoke<number>("db_delete_older_than", { days });
}

/** Prune oldest unstarred items to keep at most maxItems */
export function dbPruneOldItems(maxItems: number): Promise<void> {
  return invoke("db_prune_old_items", { maxItems });
}

/** Database statistics */
export interface DbStats {
  through_id: number;
  /** Distinct starred or tagged clips. */
  protected_items: number;
  total_items: number;
  text_items: number;
  image_items: number;
  starred_items: number;
  /** Clips with at least one tag. */
  tagged_items: number;
  db_size_bytes: number;
  images_dir_size_bytes: number;
}

/** Get database statistics (item counts, sizes) */
export function dbGetStats(): Promise<DbStats> {
  return invoke<DbStats>("db_get_stats");
}

// --- Search command (backed by Rust 5-phase search engine) ---

interface SearchRequest {
  query: string;
  search_mode: string;
  type_filter: string;
  app_filter: string | null;
  tag_filter: string | null;
  limit: number;
}

interface FieldMatch {
  field: string;
  indices: [number, number][];
  excerpt?: { text: string; before: string; after: string };
}

interface SearchResultItem extends ClipboardEntry {
  mask_context?: string;
  matches: FieldMatch[];
}

export interface FilterCounts {
  all: number;
  starred: number;
  text: number;
  image: number;
  notes: number;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total_unfiltered: number;
  filter_counts: FilterCounts;
  app_counts: Record<string, number>;
  app_last_used: Record<string, string>;
  tag_counts: Record<string, number>;
  regex_error: boolean;
}

// --- Tags ---

export interface TagInfo {
  name: string;
  /** Number of clips with this tag. */
  count: number;
  /** Index into the 8 tag colours (`--tag-0`..`--tag-7`); null until the user picks one. */
  color?: number | null;
}

/** All tags, sorted by name. */
export function dbListTags(): Promise<TagInfo[]> {
  return invoke<TagInfo[]>("db_list_tags");
}

/** Add and remove tags on clips. Names in `add` that do not exist yet create tags. */
export function dbSetClipTags(ids: number[], add: string[], remove: string[]): Promise<void> {
  return invoke("db_set_clip_tags", { ids, add, remove });
}

/** Create a tag that no clip has yet. An existing tag stays as it is. */
export function dbCreateTag(name: string): Promise<void> {
  return dbSetClipTags([], [name], []);
}

/** Merge `source` into `target`: its clips get `target`, then `source` is deleted. */
export function dbMergeTags(source: string, target: string): Promise<void> {
  return invoke("db_merge_tags", { source, target });
}

/** Set a tag's colour (0..7), or clear it with null. */
export function dbSetTagColor(name: string, color: number | null): Promise<void> {
  return invoke("db_set_tag_color", { name, color });
}

export function dbRenameTag(old: string, newName: string): Promise<void> {
  return invoke("db_rename_tag", { old, new: newName });
}

/** Returns the current clip count if deletion needs confirmation. */
export function dbDeleteTag(name: string, confirmedCount: number): Promise<number | null> {
  return invoke("db_delete_tag", { name, confirmedCount });
}

// --- Window management ---

/** The window size the user chose earlier (logical pixels): the next show uses it. */
export function setPreferredWindowSize(width: number, height: number): Promise<void> {
  return invoke("set_preferred_window_size", { width, height });
}

export function confirmNoFocus(generation: number, autoPaste: boolean): Promise<void> {
  return invoke("confirm_no_focus", { generation, autoPaste });
}

/** The top view whose extra navigation keys the no-focus hook may take. */
export function setNoFocusView(
  view:
    | "list"
    | "image"
    | "image-viewer"
    | "none"
    | "undo"
    | "no-undo"
    | "block-search"
    | "allow-search",
  generation?: number,
): Promise<void> {
  return invoke("set_no_focus_view", generation === undefined ? { view } : { view, generation });
}

/** Activate the Beetroot window (remove no-focus mode, bring to foreground) */
export function activateWindow(): Promise<void> {
  return invoke("activate_window");
}

/** Hide the window and clear no-focus state */
export function hideWindow(): Promise<void> {
  return invoke("hide_window");
}

// The standalone overlay has no app stylesheet. Send only the tokens it uses,
// resolved against the current theme and font settings on each copy.
const OVERLAY_TOKENS = [
  "--pill-surface",
  "--pill-border",
  "--pill-ink",
  "--pill-check",
  "--shadow-md",
  "--pill-h",
  "--pill-max-w",
  "--radius-pill",
  "--hairline-w",
  "--icon-sm",
  "--sp-4",
  "--sp-6",
  "--sp-8",
  "--sp-12",
  "--font-ui-system",
  "--text-label-strong-size",
  "--text-label-strong-line-height",
  "--text-label-strong-weight",
];

// Measure the visible pill for cursor placement. Use the same system stack
// in both windows since the standalone page doesn't load the app's webfonts.
function measureCopyPill(label: string): [number, number] {
  const pill = document.createElement("span");
  pill.textContent = label;
  pill.style.cssText = `
    position: fixed; visibility: hidden; white-space: nowrap; box-sizing: border-box;
    width: max-content; max-width: var(--pill-max-w); min-height: var(--pill-h);
    padding-inline: calc(var(--sp-8) + var(--icon-sm) + var(--sp-6)) var(--sp-12);
    border: var(--hairline-w) solid transparent;
    font: var(--text-label-strong-weight) var(--text-label-strong-size) /
      var(--text-label-strong-line-height) var(--font-ui-system);
  `;
  document.body.append(pill);
  const { width, height } = pill.getBoundingClientRect();
  pill.remove();
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return [204, 28];
  }
  return [width, height];
}

/** Show a brief "Copied" overlay */
export function showCopyOverlay(
  label: string,
  position: string,
  durationMs: number,
  animation: string,
): Promise<void> {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const tokens = Object.fromEntries(
    OVERLAY_TOKENS.map((name) => [name, style.getPropertyValue(name).trim()]),
  );
  return invoke("show_copy_overlay", {
    label,
    tokens: { ...tokens, lang: root.lang, dir: root.dir },
    pillSize: measureCopyPill(label),
    position,
    durationMs,
    animation,
  });
}

/** Fetch a single clipboard item with full content (for paste/preview/transform) */
export function dbGetItem(id: number): Promise<ClipboardEntry> {
  return invoke<ClipboardEntry>("db_get_item", { id });
}

/** Save image bytes and insert the row under the same backend lock as cleanup. */
export function dbSaveImageItem(
  base64Data: string,
  contentHash: string,
  sourceApp?: string,
  sourceTitle?: string,
): Promise<ClipboardEntry> {
  return invoke<ClipboardEntry>("db_save_image_item", {
    base64Data,
    contentHash,
    sourceApp,
    sourceTitle,
  });
}

/** Search clipboard items using Rust 5-phase search engine */
export function searchItems(request: SearchRequest): Promise<SearchResponse> {
  return invoke<SearchResponse>("search_items", { request });
}

export interface SearchKeys {
  dead: Record<string, string>;
  pairs: Record<string, Record<string, string>>;
}

export function getSearchKeys(): Promise<SearchKeys> {
  return invoke("get_search_keys");
}

/** Get display characters for all key codes on the current keyboard layout */
export function getKeyLabels(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>("get_key_labels");
}

/** Check if DB was recovered from corruption on last startup. Returns notice message or null. */
export function checkRecoveryNotice(): Promise<string | null> {
  return invoke<string | null>("check_recovery_notice");
}

/** Get the Windows build number (e.g. 22621). Build >= 22000 = Win11. */
export function getOsBuild(): Promise<number> {
  return invoke<number>("get_os_build");
}

interface WrapperSource {
  display_name: string;
  exe_file: string;
  icon_base64: string | null;
  exe_path: string;
}

export function cacheWrapperSource(source: WrapperSource): Promise<void> {
  return invoke("cache_wrapper_source", { source });
}

/** Get the source application that owns the current clipboard content */
export function getClipboardSource(): Promise<{
  has_owner: boolean;
  app: string;
  title: string;
  /** Clip source key: program file name, or a display name for apps inside a runtime. */
  exe_name: string;
  exe_path: string;
  /** Program file name used for exclusion, after resolving shared browser and UWP hosts. */
  exe_file: string;
  wrapper: WrapperSource | null;
}> {
  return invoke("get_clipboard_source");
}

/** Get the icon for an application (cached in DB) */
export function getAppIcon(
  exeName: string,
  exePath?: string,
): Promise<{
  exe_name: string;
  display_name: string;
  icon_base64: string | null;
}> {
  return invoke("get_app_icon", { exeName, exePath: exePath ?? null });
}

/** Get all cached app icons in one batch (avoids N+1 IPC on startup) */
export function getAllAppIcons(): Promise<
  {
    exe_name: string;
    display_name: string;
    icon_base64: string | null;
  }[]
> {
  return invoke("get_all_app_icons");
}

/** Clip sources from history and the icon cache with their program file names (no icons). */
export function getKnownApps(): Promise<
  { source_app: string; exe_file: string; display_name: string | null }[]
> {
  return invoke("get_known_apps");
}

/** Test connection to a local OpenAI-compatible endpoint (proxied via Rust to bypass mixed-content) */
export function testLocalEndpoint(endpoint: string): Promise<{
  ok: boolean;
  model: string;
  error: string;
}> {
  return invoke("test_local_endpoint", { endpoint });
}

/** List all available models from a local endpoint */
export function listLocalModels(endpoint: string): Promise<string[]> {
  return invoke("list_local_models", { endpoint });
}

// ── Background Jobs ─────────────────────────────────────────────────────

export interface SubmitJobParams {
  provider: string;
  model: string;
  endpoint?: string;
  prompt: string;
  promptName: string;
  inputText: string;
  imageBase64?: string;
  imageMime?: string;
  source?: "user" | "auto" | "mcp";
}

export function submitJob(params: SubmitJobParams): Promise<number> {
  return invoke<number>("submit_job", { params });
}

export function cancelJob(jobId: number): Promise<boolean> {
  return invoke<boolean>("cancel_job", { jobId });
}

/** Secret entry is the only IPC path that carries a key; jobs carry provider IDs only. */
export function saveApiKey(
  provider: CloudProvider,
  apiKey: string,
  overwrite = true,
): Promise<void> {
  return invoke("save_api_key", { provider, apiKey, overwrite });
}

export function deleteApiKey(provider: CloudProvider): Promise<void> {
  return invoke("delete_api_key", { provider });
}

export function getApiKeyStatus(provider: CloudProvider): Promise<boolean> {
  return invoke("get_api_key_status", { provider });
}

export function validateApiKey(provider: CloudProvider): Promise<void> {
  return invoke("validate_api_key", { provider });
}
