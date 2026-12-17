import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useClipboardMonitor } from "../useClipboardMonitor";
import { MAX_TEXT_SIZE, MAX_IMAGE_SIZE } from "../../lib/constants";
import { copyToClipboard, checkAndResetSuppress } from "../../lib/paste";
import { makeEntry } from "../../test/fixtures";
import {
  startMonitor,
  stopMonitor,
  hasFiles,
  hasImage,
  hasText,
  hasHTML,
  readFiles,
  readImageBase64,
  readHtml,
  readText,
} from "tauri-plugin-clipboard-api";

const mockListen = vi.fn();
vi.mock("@tauri-apps/api/event", () => ({
  listen: (...args: unknown[]) => mockListen(...args),
}));
vi.mock("tauri-plugin-clipboard-api", () => ({
  startMonitor: vi.fn(),
  stopMonitor: vi.fn(),
  hasFiles: vi.fn(),
  hasImage: vi.fn(),
  hasHTML: vi.fn(),
  hasText: vi.fn(),
  readFiles: vi.fn(),
  readImageBase64: vi.fn(),
  readHtml: vi.fn(),
  readText: vi.fn(),
  writeHtmlAndText: vi.fn().mockResolvedValue(undefined),
  writeText: vi.fn().mockResolvedValue(undefined),
  writeImageBase64: vi.fn().mockResolvedValue(undefined),
  MONITOR_UPDATE_EVENT: "plugin:clipboard://clipboard-monitor/update",
}));
const mockCacheWrapperSource = vi.fn();
const mockGetClipboardFormats = vi.fn();
const mockGetClipboardSource = vi.fn();
const mockGetClipboardSequence = vi.fn();
const mockReadClipboardImageFile = vi.fn();
vi.mock("../../lib/tauri", () => ({
  cacheWrapperSource: (source: unknown) => mockCacheWrapperSource(source),
  getClipboardFormats: () => mockGetClipboardFormats(),
  getClipboardSequence: () => mockGetClipboardSequence(),
  getClipboardSource: () => mockGetClipboardSource(),
  readClipboardImageFile: (...args: unknown[]) => mockReadClipboardImageFile(...args),
}));
let sequence: number;
let listener: (event: { payload: string }) => Promise<void>;
let unlisten: ReturnType<typeof vi.fn>;
async function settle() {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}
async function mount(paused = false) {
  const onText = vi.fn(),
    onImage = vi.fn(),
    onWarning = vi.fn();
  const hook = renderHook(() => useClipboardMonitor(onText, onImage, paused, onWarning));
  await act(settle);
  return { ...hook, onText, onImage, onWarning };
}
async function update() {
  await act(async () => {
    await listener({ payload: "clipboard update" });
    await settle();
  });
}
async function text(value: string) {
  sequence++;
  vi.mocked(hasImage).mockResolvedValue(false);
  vi.mocked(hasText).mockResolvedValue(true);
  vi.mocked(readText).mockResolvedValue(value);
  await update();
}
async function image(value: string) {
  sequence++;
  vi.mocked(hasImage).mockResolvedValue(true);
  vi.mocked(hasText).mockResolvedValue(false);
  vi.mocked(readImageBase64).mockResolvedValue(value);
  await update();
}

beforeEach(() => {
  vi.resetAllMocks();
  while (checkAndResetSuppress()) {
    /* drain */
  }
  sequence = 1;
  unlisten = vi.fn();
  mockListen.mockImplementation(async (_name, callback) => {
    listener = callback;
    return unlisten;
  });
  vi.mocked(startMonitor).mockResolvedValue(undefined);
  vi.mocked(stopMonitor).mockResolvedValue(undefined);
  vi.mocked(hasFiles).mockResolvedValue(false);
  vi.mocked(hasImage).mockResolvedValue(false);
  vi.mocked(hasText).mockResolvedValue(false);
  vi.mocked(hasHTML).mockResolvedValue(false);
  vi.mocked(readText).mockResolvedValue("");
  vi.mocked(readHtml).mockResolvedValue("");
  vi.mocked(readFiles).mockResolvedValue([]);
  vi.mocked(readImageBase64).mockResolvedValue("");
  mockGetClipboardFormats.mockResolvedValue([]);
  mockGetClipboardSource.mockResolvedValue({ app: "Unknown", title: "", exe_name: "" });
  mockGetClipboardSequence.mockImplementation(async () => sequence);
  mockReadClipboardImageFile.mockResolvedValue({ base64: "", mime: "image/png" });
});
afterEach(async () => {
  cleanup();
  await act(settle);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useClipboardMonitor", () => {
  describe("excluded apps", () => {
    async function mountExcluding(apps: string[]) {
      const onText = vi.fn(),
        onImage = vi.fn(),
        onWarning = vi.fn();
      renderHook(() => useClipboardMonitor(onText, onImage, false, onWarning, apps));
      await act(settle);
      return { onText, onImage, onWarning };
    }
    // What the Rust side returns: for an app inside a runtime, exe_name is a display name
    // and exe_file the program file of the clipboard owner.
    const dictation = {
      app: "Dictation Client",
      title: "Dictation Client",
      exe_name: "Dictation Client",
      exe_path: "C:\\Python312\\python.exe",
      exe_file: "python.exe",
    };
    const notepad = {
      has_owner: true,
      app: "Notepad",
      title: "notes.txt - Notepad",
      exe_name: "notepad.exe",
      exe_path: "C:\\Windows\\notepad.exe",
      exe_file: "notepad.exe",
    };
    const explorer = {
      app: "Windows Explorer",
      title: "Pictures",
      exe_name: "explorer.exe",
      exe_path: "C:\\Windows\\explorer.exe",
      exe_file: "explorer.exe",
    };

    it("only caches wrapper metadata after accepting the clip", async () => {
      await mountExcluding(["python.exe"]);
      mockCacheWrapperSource.mockResolvedValue(undefined);
      const wrapper = {
        display_name: "Sensitive title",
        exe_file: "python.exe",
        exe_path: dictation.exe_path,
        icon_base64: "AAAA",
      };
      mockGetClipboardSource.mockResolvedValue({ ...dictation, wrapper });
      await text("private");
      await image("AAAA");
      expect(mockCacheWrapperSource).not.toHaveBeenCalled();
      cleanup();
      await mountExcluding([]);
      await text("accepted");
      expect(mockCacheWrapperSource).toHaveBeenCalledExactlyOnceWith(wrapper);
    });

    it("matches the program file of an app inside a runtime, in any letter case", async () => {
      const { onText, onImage } = await mountExcluding(["PYTHON.exe"]);
      mockGetClipboardSource.mockResolvedValue(dictation);
      await text("dictated words");
      await image("aW1hZ2U=");
      expect(onText).not.toHaveBeenCalled();
      expect(onImage).not.toHaveBeenCalled();
    });

    it("never matches the display name of a source", async () => {
      const { onText } = await mountExcluding(["Dictation Client.exe"]);
      mockGetClipboardSource.mockResolvedValue(dictation);
      await text("kept");
      expect(onText).toHaveBeenCalledWith(
        "kept",
        undefined,
        "Dictation Client",
        "Dictation Client",
        expect.any(Function),
      );
    });

    it("stores clips from other apps and from an unknown source", async () => {
      const { onText, onImage } = await mountExcluding(["python.exe"]);
      mockGetClipboardSource.mockResolvedValue(notepad);
      await text("kept");
      mockGetClipboardSource.mockRejectedValue(new Error("no owner"));
      await image("aW1hZ2U=");
      expect(onText).toHaveBeenCalledWith(
        "kept",
        undefined,
        "notepad.exe",
        "notes.txt - Notepad",
        expect.any(Function),
      );
      expect(onImage).toHaveBeenCalledTimes(1);
    });

    it("does not store an excluded clip again when its app closes and hands it over", async () => {
      const { onText } = await mountExcluding(["notepad.exe"]);
      mockGetClipboardSource.mockResolvedValue(notepad);
      await text("secret note");
      // Notepad closes: the same text is announced again, credited to the window in front.
      mockGetClipboardSource.mockResolvedValue({ ...explorer, has_owner: false });
      await text("secret note");
      expect(onText).not.toHaveBeenCalled();
      // Something new from that window is stored as usual, and so is the old text after it.
      await text("other");
      await text("secret note");
      expect(onText).toHaveBeenCalledTimes(2);
    });

    it("accepts identical content copied by a known allowed owner after exclusion", async () => {
      const { onText, onImage } = await mountExcluding(["python.exe"]);
      mockGetClipboardSource.mockResolvedValue(dictation);
      await text("same");
      mockGetClipboardSource.mockResolvedValue(notepad);
      await text("same");
      expect(onText).toHaveBeenCalledOnce();
      // A later ownerless notification no longer belongs to the excluded copy.
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
      mockGetClipboardSource.mockResolvedValue({ ...notepad, has_owner: false });
      await text("same");
      expect(onText).toHaveBeenCalledTimes(2);
      mockGetClipboardSource.mockResolvedValue(dictation);
      await image("AAAA");
      mockGetClipboardSource.mockResolvedValue(notepad);
      await image("AAAA");
      expect(onImage).toHaveBeenCalledOnce();
    });

    it("stores the same text again once its app is no longer excluded", async () => {
      const onText = vi.fn();
      const { rerender } = renderHook(
        ({ apps }) => useClipboardMonitor(onText, vi.fn(), false, vi.fn(), apps),
        { initialProps: { apps: ["notepad.exe"] } },
      );
      await act(settle);
      mockGetClipboardSource.mockResolvedValue(notepad);
      await text("same-A");
      expect(onText).not.toHaveBeenCalled();
      rerender({ apps: [] });
      await text("same-A");
      expect(onText).toHaveBeenCalledTimes(1);
    });

    it("shows no warning for content an excluded app copied", async () => {
      vi.mocked(hasFiles).mockResolvedValue(true);
      vi.mocked(readFiles).mockResolvedValue(["C:\\Pictures\\photo.tif"]);
      const excluded = await mountExcluding(["explorer.exe"]);
      mockGetClipboardSource.mockResolvedValue(explorer);
      sequence++;
      await update();
      expect(excluded.onWarning).not.toHaveBeenCalled();
      cleanup();
      const allowed = await mountExcluding([]);
      sequence++;
      await update();
      expect(allowed.onWarning).toHaveBeenCalledWith("toast.imageFormatNotSupported");
    });

    /** The owner changes while a capture runs: the first read is discarded and retried. */
    function ownerChangesDuringCapture(first: object, second: object) {
      let calls = 0;
      mockGetClipboardSource.mockImplementation(async () => {
        calls++;
        if (calls === 1) {
          sequence++;
          vi.mocked(readText).mockResolvedValue("second");
          return first;
        }
        return second;
      });
    }

    it("drops a clip when the owner changes from an allowed app to an excluded one", async () => {
      const { onText } = await mountExcluding(["python.exe"]);
      vi.mocked(hasText).mockResolvedValue(true);
      vi.mocked(readText).mockResolvedValue("first");
      ownerChangesDuringCapture(notepad, dictation);
      sequence++;
      await update();
      expect(onText).not.toHaveBeenCalled();
    });

    it("stores a clip when the owner changes from an excluded app to an allowed one", async () => {
      const { onText } = await mountExcluding(["python.exe"]);
      vi.mocked(hasText).mockResolvedValue(true);
      vi.mocked(readText).mockResolvedValue("first");
      ownerChangesDuringCapture(dictation, notepad);
      sequence++;
      await update();
      expect(onText).toHaveBeenCalledTimes(1);
      expect(onText).toHaveBeenCalledWith(
        "second",
        undefined,
        "notepad.exe",
        "notes.txt - Notepad",
        expect.any(Function),
      );
    });
  });

  it("starts monitor after subscribing to raw clipboard notifications", async () => {
    await mount();
    expect(mockListen).toHaveBeenCalledTimes(1);
    expect(startMonitor).toHaveBeenCalledTimes(1);
    expect(mockListen.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(startMonitor).mock.invocationCallOrder[0],
    );
  });
  it("forwards text updates to callback", async () => {
    const app = await mount();
    await text("hello");
    expect(app.onText).toHaveBeenCalledWith("hello", undefined, "", "", expect.any(Function));
  });
  it("forwards image updates to callback", async () => {
    const app = await mount();
    await image("base64data");
    expect(app.onImage).toHaveBeenCalledWith("base64data", "", "", expect.any(Function));
  });
  it("drops image exceeding MAX_IMAGE_SIZE", async () => {
    const app = await mount();
    await image("x".repeat(MAX_IMAGE_SIZE + 1));
    expect(app.onImage).not.toHaveBeenCalled();
  });
  it("dedupes consecutive identical text events", async () => {
    const app = await mount();
    await text("hello");
    await text("hello");
    expect(app.onText).toHaveBeenCalledTimes(1);
  });
  it("saves consecutive distinct text events", async () => {
    const app = await mount();
    await text("a");
    await text("b");
    await text("c");
    expect(app.onText.mock.calls.map((call) => call[0])).toEqual(["a", "b", "c"]);
  });
  it("saves identical text again after the dedup window expires", async () => {
    const app = await mount();
    const date = vi.spyOn(Date, "now").mockReturnValue(1000);
    await text("X");
    date.mockReturnValue(1600);
    await text("X");
    expect(app.onText).toHaveBeenCalledTimes(2);
  });
  it("never pairs old text with HTML when text changes during readHtml", async () => {
    const app = await mount();
    vi.mocked(hasHTML).mockResolvedValue(true);
    vi.mocked(readHtml)
      .mockImplementationOnce(async () => {
        sequence++;
        vi.mocked(readText).mockResolvedValue("B");
        return "<b>B's html</b>";
      })
      .mockResolvedValue("<b>B's html</b>");
    await text("A");
    expect(app.onText.mock.calls).toEqual([["B", "<b>B's html</b>", "", "", expect.any(Function)]]);
  });
  it("drops text exceeding MAX_TEXT_SIZE", async () => {
    const app = await mount();
    await text("a".repeat(MAX_TEXT_SIZE + 1));
    expect(app.onText).not.toHaveBeenCalled();
  });
  it("cleans up listeners on unmount", async () => {
    const app = await mount();
    app.unmount();
    await act(settle);
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
  it.each(["\u00e9", "\u4e2d", "\ud83d\ude00"])(
    "enforces UTF-8 text limits for %s",
    async (character) => {
      const app = await mount();
      const bytes = new TextEncoder().encode(character).length;
      const boundary =
        character.repeat(Math.floor(MAX_TEXT_SIZE / bytes)) + "a".repeat(MAX_TEXT_SIZE % bytes);
      await text(boundary + "a");
      expect(app.onText).not.toHaveBeenCalled();
      await text(boundary);
      expect(app.onText.mock.calls.map((call) => call[0])).toEqual([boundary]);
    },
  );
  it("skips text when password manager format is detected", async () => {
    mockGetClipboardFormats.mockResolvedValue(["CF_CLIPBOARD_VIEWER_IGNORE"]);
    const app = await mount();
    await text("password123");
    expect(app.onText).not.toHaveBeenCalled();
  });
  it("skips text save when getClipboardFormats rejects (fail-closed)", async () => {
    mockGetClipboardFormats.mockRejectedValueOnce(new Error("OpenClipboard failed"));
    const app = await mount();
    await text("possibly-a-password");
    expect(app.onText).not.toHaveBeenCalled();
  });
  it("calls stopMonitor on unmount", async () => {
    const app = await mount();
    app.unmount();
    await act(settle);
    expect(stopMonitor).toHaveBeenCalledTimes(1);
  });
  it("prefers text over bitmap when both present (Excel/Word cell copies)", async () => {
    vi.mocked(hasImage).mockResolvedValue(true);
    vi.mocked(hasText).mockResolvedValue(true);
    vi.mocked(readText).mockResolvedValue("A1\tB1\tC1\nA2\tB2\tC2");
    const app = await mount();
    await update();
    expect(app.onText).toHaveBeenCalledWith(
      "A1\tB1\tC1\nA2\tB2\tC2",
      undefined,
      "",
      "",
      expect.any(Function),
    );
    expect(app.onImage).not.toHaveBeenCalled();
  });
  it.each([
    ["text alongside image is empty", "   "],
    ["text alongside image exceeds MAX_TEXT_SIZE", "a".repeat(MAX_TEXT_SIZE + 1)],
    ["Unicode text exceeds the byte limit", "\u4e2d".repeat(Math.floor(MAX_TEXT_SIZE / 3) + 1)],
  ])("preserves bitmap fallback when %s", async (_label, value) => {
    vi.mocked(hasImage).mockResolvedValue(true);
    vi.mocked(hasText).mockResolvedValue(true);
    vi.mocked(readText).mockResolvedValue(value);
    vi.mocked(readImageBase64).mockResolvedValue("bitmap-data");
    const app = await mount();
    await update();
    expect(app.onImage).toHaveBeenCalledWith("bitmap-data", "", "", expect.any(Function));
    expect(app.onText).not.toHaveBeenCalled();
  });
  it("falls through to bitmap when readText throws while reading text alongside image", async () => {
    vi.mocked(hasImage).mockResolvedValue(true);
    vi.mocked(hasText).mockResolvedValue(true);
    vi.mocked(readText).mockRejectedValueOnce(new Error("clipboard locked"));
    vi.mocked(readImageBase64).mockResolvedValue("bitmap-data");
    const app = await mount();
    await update();
    expect(app.onImage).toHaveBeenCalledWith("bitmap-data", "", "", expect.any(Function));
    expect(app.onText).not.toHaveBeenCalled();
  });
  it("prioritizes bitmap image over files when no text is present", async () => {
    vi.mocked(hasImage).mockResolvedValue(true);
    vi.mocked(hasFiles).mockResolvedValue(true);
    vi.mocked(readImageBase64).mockResolvedValue("bitmap-data");
    const app = await mount();
    await update();
    expect(app.onImage).toHaveBeenCalledWith("bitmap-data", "", "", expect.any(Function));
    expect(mockReadClipboardImageFile).not.toHaveBeenCalled();
  });
  it("falls through to text for non-image files", async () => {
    vi.mocked(hasFiles).mockResolvedValue(true);
    vi.mocked(readFiles).mockResolvedValue(["C:/Docs/readme.txt"]);
    const app = await mount();
    await text("C:/Docs/readme.txt");
    expect(mockReadClipboardImageFile).not.toHaveBeenCalled();
    expect(app.onText).toHaveBeenCalledWith(
      "C:/Docs/readme.txt",
      undefined,
      "",
      "",
      expect.any(Function),
    );
  });
  it("ignores non-update payloads", async () => {
    await mount();
    await listener({ payload: "something else" });
    expect(hasImage).not.toHaveBeenCalled();
    expect(hasFiles).not.toHaveBeenCalled();
    expect(hasText).not.toHaveBeenCalled();
  });
  it("falls through to text when readFiles returns empty array", async () => {
    vi.mocked(hasFiles).mockResolvedValue(true);
    const app = await mount();
    await text("some text");
    expect(mockReadClipboardImageFile).not.toHaveBeenCalled();
    expect(app.onText).toHaveBeenCalledWith("some text", undefined, "", "", expect.any(Function));
  });
  it("does not fall through to file/text when readImageBase64 throws", async () => {
    vi.mocked(hasImage).mockResolvedValue(true);
    vi.mocked(hasFiles).mockResolvedValue(true);
    vi.mocked(readImageBase64).mockRejectedValueOnce(new Error("bitmap read failed"));
    const app = await mount();
    await update();
    expect(mockReadClipboardImageFile).not.toHaveBeenCalled();
    expect(app.onText).not.toHaveBeenCalled();
    expect(app.onImage).not.toHaveBeenCalled();
  });
  it("does not fire callbacks when paused", async () => {
    const app = await mount(true);
    await text("ignored");
    await image("ignored");
    expect(app.onText).not.toHaveBeenCalled();
    expect(app.onImage).not.toHaveBeenCalled();
    expect(readText).not.toHaveBeenCalled();
    expect(readImageBase64).not.toHaveBeenCalled();
  });
  it.each(["tif", "TIFF", "ico", "svg", "heic"])(
    "warns about an unsupported .%s image from Explorer",
    async (ext) => {
      vi.mocked(hasFiles).mockResolvedValue(true);
      vi.mocked(hasText).mockResolvedValue(true);
      vi.mocked(readFiles).mockResolvedValue([`C:/Photos/photo.${ext}`, "C:/Photos/later.png"]);
      const app = await mount();
      await update();
      expect(app.onWarning).toHaveBeenCalledWith("toast.imageFormatNotSupported");
      expect(app.onImage).not.toHaveBeenCalled();
      expect(app.onText).not.toHaveBeenCalled();
      expect(mockReadClipboardImageFile).not.toHaveBeenCalled();
    },
  );
  describe("Explorer image capture", () => {
    const bitmap = { width: 640, height: 480, close: vi.fn() };
    const decode = vi.fn();
    const drawImage = vi.fn();
    const encode = vi.fn();
    let dimensions: number[];
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    });

    beforeEach(() => {
      vi.mocked(hasFiles).mockResolvedValue(true);
      vi.mocked(hasText).mockResolvedValue(true);
      vi.mocked(readText).mockResolvedValue("file path");
      vi.mocked(readFiles).mockResolvedValue(["C:/Photos/photo.jpg"]);
      mockReadClipboardImageFile.mockResolvedValue({ base64: "/9j/", mime: "image/jpeg" });
      vi.stubGlobal("createImageBitmap", decode.mockResolvedValue(bitmap));
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        drawImage,
      } as unknown as CanvasRenderingContext2D);
      vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(encode);
      encode.mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback) {
        dimensions = [this.width, this.height];
        callback(png);
      });
    });

    it.each([
      ["JpG", "jpeg"],
      ["jpeg", "jpeg"],
      ["webp", "webp"],
      ["gif", "gif"],
      ["bmp", "bmp"],
      ["AVIF", "avif"],
    ])("captures a .%s file as a full-size PNG", async (ext, type) => {
      const path = `C:/Photos/photo.${ext}`;
      vi.mocked(readFiles).mockResolvedValue([path, "C:/Photos/later.png"]);
      mockReadClipboardImageFile.mockResolvedValue({ base64: "/9j/", mime: `image/${type}` });
      const app = await mount();
      await update();
      expect(mockReadClipboardImageFile).toHaveBeenCalledWith(path);
      const blob: Blob = decode.mock.calls[0][0];
      expect(blob.type).toBe(`image/${type}`);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
      expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
      expect(encode).toHaveBeenCalledWith(expect.any(Function), "image/png");
      expect(dimensions).toEqual([640, 480]);
      expect(encode.mock.contexts[0]).toMatchObject({ width: 0, height: 0 });
      expect(bitmap.close).toHaveBeenCalledOnce();
      expect(app.onImage).toHaveBeenCalledWith("iVBORw0KGgo=", "", "", expect.any(Function));
      expect(app.onWarning).not.toHaveBeenCalled();
    });

    it("passes PNG bytes through unchanged even when text is available", async () => {
      decode.mockResolvedValueOnce({ ...bitmap, width: 16_385, height: 16_385 });
      vi.mocked(readFiles).mockResolvedValue(["C:/Photos/screenshot.PNG"]);
      mockReadClipboardImageFile.mockResolvedValue({
        base64: "iVBORw0KGgoAAA==",
        mime: "image/png",
      });
      const app = await mount();
      await update();
      expect(mockReadClipboardImageFile).toHaveBeenCalledWith("C:/Photos/screenshot.PNG");
      expect(app.onImage).toHaveBeenCalledWith("iVBORw0KGgoAAA==", "", "", expect.any(Function));
      expect(app.onText).not.toHaveBeenCalled();
      expect(drawImage).not.toHaveBeenCalled();
      expect(encode).not.toHaveBeenCalled();
      expect(bitmap.close).toHaveBeenCalledOnce();
    });

    it.each(["jpeg", "png"])("skips a %s file that fails to decode", async (type) => {
      vi.mocked(readFiles).mockResolvedValue([`C:/Photos/photo.${type}`]);
      mockReadClipboardImageFile.mockResolvedValue({ base64: "AAAA", mime: `image/${type}` });
      decode.mockRejectedValueOnce(new Error("Invalid image"));
      const app = await mount();
      await update();
      expect(decode).toHaveBeenCalledOnce();
      expect(encode).not.toHaveBeenCalled();
      expect(app.onImage).not.toHaveBeenCalled();
      expect(app.onText).not.toHaveBeenCalled();
      expect(app.onWarning).not.toHaveBeenCalled();
    });

    it.each([
      [16_385, 1],
      [1, 16_385],
      [8_000, 5_001],
    ])("skips a %d by %d bitmap before creating a canvas", async (width, height) => {
      decode.mockResolvedValueOnce({ ...bitmap, width, height });
      const app = await mount();
      const create = vi.spyOn(document, "createElement");
      await update();
      expect(create).not.toHaveBeenCalledWith("canvas");
      expect(bitmap.close).toHaveBeenCalledOnce();
      expect(app.onImage).not.toHaveBeenCalled();
      expect(app.onText).not.toHaveBeenCalled();
      expect(app.onWarning).not.toHaveBeenCalled();
    });

    it.each(["null", "oversized"])(
      "skips %s toBlob results before base64 encoding",
      async (result) => {
        if (result === "null") encode.mockImplementationOnce((callback) => callback(null));
        else vi.spyOn(png, "size", "get").mockReturnValue(Math.floor(MAX_IMAGE_SIZE / 4) * 3 + 1);
        const warn = vi.spyOn(console, "warn");
        const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
        const app = await mount();
        await update();
        expect(encode).toHaveBeenCalledOnce();
        expect(read).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
        expect(bitmap.close).toHaveBeenCalledOnce();
        expect(encode.mock.contexts[0]).toMatchObject({ width: 0, height: 0 });
        expect(app.onImage).not.toHaveBeenCalled();
        expect(app.onText).not.toHaveBeenCalled();
        expect(app.onWarning).not.toHaveBeenCalled();
      },
    );

    it("releases the bitmap and canvas when PNG encoding throws", async () => {
      encode.mockImplementationOnce(() => {
        throw new Error("Encoding failed");
      });
      const app = await mount();
      await update();
      expect(encode).toHaveBeenCalledOnce();
      expect(bitmap.close).toHaveBeenCalledOnce();
      expect(encode.mock.contexts[0]).toMatchObject({ width: 0, height: 0 });
      expect(app.onImage).not.toHaveBeenCalled();
      expect(app.onText).not.toHaveBeenCalled();
      expect(app.onWarning).not.toHaveBeenCalled();
    });
  });
  it("does not let an image dedup against a recent text event", async () => {
    const app = await mount();
    await text("hello");
    await image("screenshot-base64-payload");
    expect(app.onText).toHaveBeenCalledTimes(1);
    expect(app.onImage).toHaveBeenCalledTimes(1);
    expect(app.onImage).toHaveBeenCalledWith(
      "screenshot-base64-payload",
      "",
      "",
      expect.any(Function),
    );
  });
  it("does not let text dedup against a recent image fingerprint", async () => {
    const app = await mount();
    await image("screenshot-base64-payload");
    await text("hello");
    expect(app.onText).toHaveBeenCalledTimes(1);
    expect(app.onImage).toHaveBeenCalledTimes(1);
    expect(app.onText).toHaveBeenCalledWith("hello", undefined, "", "", expect.any(Function));
  });
  it.each(["plain", "original"] as const)(
    "suppresses a %s write generation without eating the next genuine copy",
    async (format) => {
      const app = await mount();
      await copyToClipboard(makeEntry(1, { content: "self", html_content: "<b>self</b>" }), format);
      await text("self");
      await update();
      await update(); // Duplicate OS wakeups, same clipboard state.
      expect(app.onText).not.toHaveBeenCalled();
      await text("genuine");
      expect(app.onText.mock.calls).toEqual([["genuine", undefined, "", "", expect.any(Function)]]);
    },
  );
});
