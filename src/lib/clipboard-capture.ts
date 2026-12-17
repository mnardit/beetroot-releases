import {
  hasFiles,
  hasImage,
  hasText,
  hasHTML,
  readFiles,
  readText,
  readHtml,
  readImageBase64,
} from "tauri-plugin-clipboard-api";
import {
  getClipboardFormats,
  getClipboardSequence,
  getClipboardSource,
  readClipboardImageFile,
} from "./tauri";
import { MAX_IMAGE_SIZE, MAX_TEXT_SIZE } from "./constants";
import type { TranslationKey } from "./i18n";
import { createLogger } from "./log";
import { captureSuppression } from "./paste";

const log = createLogger("clipboard");
const encoder = new TextEncoder();
const excludedFormats = [
  "cf_clipboard_viewer_ignore",
  "clipboard viewer ignore",
  "excludeclipboardcontentfrommonitorprocessing",
  "canincludeinclipboardhistory=0",
];
const imageExtensions = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"];
const unsupportedImageExtensions = [".tif", ".tiff", ".ico", ".svg", ".heic"];

/** True when the owner app asks clipboard managers not to record the current content. */
async function isClipboardExcluded(): Promise<boolean> {
  return (await getClipboardFormats()).some(isExcludedFormat);
}

/** Windows compares registered format names without case. */
function isExcludedFormat(format: string): boolean {
  return excludedFormats.includes(format.toLowerCase());
}

/**
 * Clipboard text, and whether it may be written back. `rewritable` is false when a marker
 * would be lost: the text would then reach clipboard history or cloud sync.
 */
export async function readTextForPaste(
  sequence: number,
): Promise<{ text: string; rewritable: boolean } | undefined> {
  // Retrying against a newer sequence could select someone else's copy.
  if (!sequence || sequence !== (await getClipboardSequence())) return;
  const formats = await getClipboardFormats();
  const text = (await hasText()) ? await readText() : "";
  if (!text || sequence !== (await getClipboardSequence())) return;
  const marked = formats.some(
    (format) => isExcludedFormat(format) || format.toLowerCase() === "canuploadtocloudclipboard=0",
  );
  return { text, rewritable: !marked };
}

function isTextWithinLimit(text: string): boolean {
  return text.length <= MAX_TEXT_SIZE && encoder.encode(text).length <= MAX_TEXT_SIZE;
}

type Content = { kind: "text" | "image"; value: string; html?: string };
interface Capture {
  sequence: number;
  suppress: (sequence: number) => boolean;
  content?: Content;
  warning?: TranslationKey;
  source: Awaited<ReturnType<typeof getClipboardSource>> | null;
}

async function optionalRead<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    log.warn("Clipboard representation unavailable", error);
    return undefined;
  }
}

async function readFileAsPng(path: string): Promise<string | undefined> {
  const { base64, mime } = await readClipboardImageFile(path);
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  let canvas: HTMLCanvasElement | undefined;
  try {
    // Check that PNGs decode, but keep their original bytes.
    if (mime === "image/png") return base64;

    const { width, height } = bitmap;
    if (width > 16_384 || height > 16_384 || width * height > 40_000_000) return;

    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas!.toBlob(resolve, "image/png"));
    if (!blob || 4 * Math.ceil(blob.size / 3) > MAX_IMAGE_SIZE) return;

    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(",")[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

function imageContent(value: string | undefined): Content | undefined {
  return value && value.length <= MAX_IMAGE_SIZE ? { kind: "image", value } : undefined;
}

async function readContent(): Promise<Pick<Capture, "content" | "warning">> {
  const files = await hasFiles();
  const image = await hasImage();
  const text = await hasText();
  let content: Content | undefined;
  if (image && text) {
    const value = await optionalRead(readText);
    if (value?.trim() && isTextWithinLimit(value)) content = { kind: "text", value };
  }
  if (!content && image) {
    return { content: imageContent(await optionalRead(readImageBase64)) };
  }
  if (!content && files) {
    const paths = await optionalRead(readFiles);
    for (const path of paths ?? []) {
      const lower = path.toLowerCase();
      if (imageExtensions.some((ext) => lower.endsWith(ext))) {
        return { content: imageContent(await optionalRead(() => readFileAsPng(path))) };
      }
      if (unsupportedImageExtensions.some((ext) => lower.endsWith(ext))) {
        return { warning: "toast.imageFormatNotSupported" };
      }
    }
  }
  if (!content && text) {
    const value = await optionalRead(readText);
    if (value !== undefined && isTextWithinLimit(value)) content = { kind: "text", value };
  }
  if (content?.kind === "text") {
    const html = await optionalRead(async () => ((await hasHTML()) ? readHtml() : undefined));
    if (html && isTextWithinLimit(html)) content.html = html;
  }
  return { content };
}

/** A raw notification is only a wakeup. No value read before this boundary is trusted. */
export async function captureClipboard(isCurrent: () => boolean): Promise<Capture | undefined> {
  for (let attempt = 0; attempt < 3 && isCurrent(); attempt++) {
    try {
      const suppress = captureSuppression();
      const before = await getClipboardSequence();
      if (!before || !isCurrent()) return;
      // Standard Windows history/cloud flags are deliberately not presence-denied.
      if (await isClipboardExcluded()) return;
      const captured = await readContent();
      const source = await getClipboardSource().catch(() => null);
      const after = await getClipboardSequence();
      if (!after || !isCurrent()) return;
      if (before === after) return { ...captured, source, sequence: before, suppress };
      // Delayed rendering can advance the sequence. Discard ALL old values and policy.
    } catch (error) {
      log.warn("Clipboard capture could not be verified", error);
      return;
    }
  }
}
