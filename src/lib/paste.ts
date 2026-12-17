import { writeText, writeImageBase64, writeHtmlAndText } from "tauri-plugin-clipboard-api";
import { pasteSelectedItem, readImageBase64, writePasteClipboard } from "./tauri";
import { encodeCfHtml } from "./cf-html";
import type { PasteResult } from "./tauri";
import type { ClipboardEntry } from "../types/clipboard";
import type { PasteFormat } from "./settings";

interface WriteIntent {
  remaining: number;
  sequences: Set<number>;
  timer?: ReturnType<typeof setTimeout>;
}
let suppressIntent: WriteIntent | undefined;

/** Auto-reset suppress counter timeout (ms). Prevents counter from being stuck. */
const SUPPRESS_TIMEOUT_MS = 2000;

/** Mark the next N verified clipboard generations as self-initiated.
 * The monitor ignores repeated notifications for a consumed generation. */
export function setSuppressNext(count = 1) {
  const intent: WriteIntent = { remaining: count, sequences: new Set() };
  suppressIntent = intent;
  intent.timer = setTimeout(() => cancelIntent(intent), SUPPRESS_TIMEOUT_MS);
  return intent;
}

/** A write from a paused or stopped monitor cannot claim a later notification. */
export function resetSuppression() {
  if (suppressIntent) cancelIntent(suppressIntent);
  suppressIntent = undefined;
}

function cancelIntent(intent: WriteIntent) {
  intent.remaining = 0;
  intent.sequences.clear();
  clearTimeout(intent.timer);
}

function consumeIntent(intent: WriteIntent | undefined, sequence?: number): boolean {
  if (!intent) return false;
  if (sequence !== undefined && intent.sequences.has(sequence)) return true;
  if (intent.remaining <= 0) return false;
  intent.remaining--;
  if (sequence !== undefined) intent.sequences.add(sequence);
  if (intent.remaining === 0) clearTimeout(intent.timer);
  return true;
}

/** Capture before the attempt's first sequence request, not when its response arrives. */
export function captureSuppression(): (sequence: number) => boolean {
  const intent = suppressIntent;
  return (sequence) => consumeIntent(intent, sequence);
}

/** Consume the current explicit suppression count. Captures use their saved intent. */
export function checkAndResetSuppress(): boolean {
  return consumeIntent(suppressIntent);
}

/** A coherent text, image or combined HTML/text write consumes one generation.
 * Notification multiplicity is not a reliable count of clipboard writes. */
async function writeSuppressed<T>(write: () => Promise<T>, count = 1): Promise<T> {
  const intent = setSuppressNext(count);
  try {
    return await write();
  } catch (e) {
    // A delayed failure must not clear another write's suppression.
    cancelIntent(intent);
    throw e;
  }
}

// Keep the write and native handoff together, even while the popup is hidden.
// A failed operation rejects its caller but must release the next writer.
let clipboardQueue = Promise.resolve();
export function withClipboard<T>(
  operation: (write: typeof writeSuppressed) => Promise<T>,
): Promise<T> {
  const result = clipboardQueue.then(() => operation(writeSuppressed));
  clipboardQueue = result.then(
    () => {},
    () => {},
  );
  return result;
}

export function suppressedWrite<T>(write: () => Promise<T>, count = 1): Promise<T> {
  return withClipboard((suppress) => suppress(write, count));
}

/** Automatic paste needs the sequence captured during the native write. */
async function writeItem(
  item: ClipboardEntry,
  pasteFormat: PasteFormat,
  generation?: number,
  isCurrent?: () => boolean,
): Promise<number | undefined> {
  if (item.content_type === "image") {
    if (!item.image_path) return;
    const image = await readImageBase64(item.image_path);
    if (isCurrent && !isCurrent()) return;
    if (generation !== undefined)
      return writeSuppressed(() => writePasteClipboard({ generation, image }));
    await writeSuppressed(() => writeImageBase64(image));
  } else {
    const text = item.content;
    const html =
      pasteFormat === "original" && item.html_content ? encodeCfHtml(item.html_content) : undefined;
    if (generation !== undefined)
      return writeSuppressed(() => writePasteClipboard({ generation, text, html }));
    if (html) await writeSuppressed(() => writeHtmlAndText(html, text));
    else await writeSuppressed(() => writeText(text));
  }
}

export async function copyToClipboard(
  item: ClipboardEntry,
  pasteFormat: PasteFormat = "plain",
): Promise<void> {
  await pasteItem(item, false, pasteFormat);
}

// Native paste may already have hidden the popup when it reports a failure.
export class PasteInjectionError extends Error {}

/** Write item to system clipboard and optionally simulate Ctrl+V in the active app. */
export function pasteItem(
  item: ClipboardEntry,
  autoPaste = true,
  pasteFormat: PasteFormat = "plain",
  isCurrent?: () => boolean,
  generation = window.__beetrootPopup ?? 0,
): Promise<PasteResult | undefined> {
  return withClipboard<PasteResult | undefined>(async () => {
    if (isCurrent && !isCurrent()) return;
    const sequence = await writeItem(
      item,
      pasteFormat,
      autoPaste ? generation : undefined,
      isCurrent,
    );
    if (!sequence || (isCurrent && !isCurrent())) return;
    try {
      return await pasteSelectedItem({ generation }, sequence);
    } catch (error) {
      throw new PasteInjectionError(String(error));
    }
  });
}
