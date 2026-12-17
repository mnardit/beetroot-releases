import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import { hasText, readText } from "tauri-plugin-clipboard-api";
import { usePlainTextHotkey } from "../usePlainTextHotkey";
import {
  registerPlainTextHotkey,
  unregisterPlainTextHotkey,
  pasteSelectedItem,
  writePasteClipboard,
  getClipboardFormats,
  getClipboardSequence,
} from "../../lib/tauri";
import { checkAndResetSuppress } from "../../lib/paste";
import { defaultSettings } from "../../test/fixtures";

vi.mock("../../lib/tauri", () => ({
  registerPlainTextHotkey: vi.fn(() => Promise.resolve()),
  unregisterPlainTextHotkey: vi.fn(() => Promise.resolve()),
  pasteSelectedItem: vi.fn(() => Promise.resolve()),
  writePasteClipboard: vi.fn(() => Promise.resolve(42)),
  getClipboardFormats: vi.fn(() => Promise.resolve([])),
  getClipboardSequence: vi.fn(() => Promise.resolve(1)),
}));

describe("usePlainTextHotkey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getClipboardSequence).mockResolvedValue(1);
    vi.mocked(hasText).mockResolvedValue(true);
  });

  it("registers hotkey on mount with provided shortcut", async () => {
    const settings = { ...defaultSettings(), plainTextHotkey: "Ctrl+Shift+V" };
    renderHook(() => usePlainTextHotkey(settings));
    await vi.waitFor(() => {
      expect(registerPlainTextHotkey).toHaveBeenCalledWith("Ctrl+Shift+V");
    });
  });

  it("does NOT register when hotkey is empty string", () => {
    const settings = { ...defaultSettings(), plainTextHotkey: "" };
    renderHook(() => usePlainTextHotkey(settings));
    expect(registerPlainTextHotkey).not.toHaveBeenCalled();
  });

  it("unregisters previous hotkey when settings change", async () => {
    const settings = { ...defaultSettings(), plainTextHotkey: "Ctrl+Shift+V" };
    const { rerender } = renderHook(({ s }: { s: typeof settings }) => usePlainTextHotkey(s), {
      initialProps: { s: settings },
    });
    await vi.waitFor(() => expect(registerPlainTextHotkey).toHaveBeenCalledWith("Ctrl+Shift+V"));

    const newSettings = { ...settings, plainTextHotkey: "Ctrl+Alt+V" };
    rerender({ s: newSettings });

    await vi.waitFor(() => {
      expect(unregisterPlainTextHotkey).toHaveBeenCalled();
      expect(registerPlainTextHotkey).toHaveBeenLastCalledWith("Ctrl+Alt+V");
    });
  });

  function mountHotkey() {
    type Handler = (event: { payload: { requestId: number; sequence: number } }) => Promise<void>;
    let handler: Handler;
    vi.mocked(listen).mockImplementation(async (_name, cb) => {
      handler = cb as Handler;
      return () => {};
    });
    renderHook(() => usePlainTextHotkey(defaultSettings({ plainTextHotkey: "Ctrl+Shift+V" })));
    return (requestId = 7, sequence = 1) => handler({ payload: { requestId, sequence } });
  }

  it("rewrites only the verified clipboard and pastes that write's sequence", async () => {
    vi.mocked(readText).mockResolvedValue("hello world");
    await mountHotkey()();
    expect(checkAndResetSuppress()).toBe(true);
    expect(writePasteClipboard).toHaveBeenCalledExactlyOnceWith({
      requestId: 7,
      sourceSequence: 1,
      text: "hello world",
    });
    expect(pasteSelectedItem).toHaveBeenCalledExactlyOnceWith({ requestId: 7 }, 42);
  });

  it("plain-text-paste with empty clipboard is a no-op", async () => {
    vi.mocked(readText).mockResolvedValue("");
    await mountHotkey()();
    expect(writePasteClipboard).not.toHaveBeenCalled();
    expect(pasteSelectedItem).not.toHaveBeenCalled();
  });

  it.each([
    [0, 0],
    [2, 2],
    [1, 2],
    [1, 0],
  ])("cancels when clipboard samples are %s and %s", async (before, after) => {
    vi.mocked(readText).mockResolvedValue("replacement");
    vi.mocked(getClipboardSequence).mockResolvedValueOnce(before);
    if (before === 1) vi.mocked(getClipboardSequence).mockResolvedValueOnce(after);
    await mountHotkey()();
    expect(writePasteClipboard).not.toHaveBeenCalled();
    expect(pasteSelectedItem).not.toHaveBeenCalled();
  });

  it.each([
    "excludeclipboardcontentfrommonitorprocessing",
    "CanIncludeInClipboardHistory=0",
    "CanUploadToCloudClipboard=0",
  ])("pastes content marked %s without rewriting the clipboard", async (marker) => {
    vi.mocked(readText).mockResolvedValue("secret");
    vi.mocked(getClipboardFormats).mockResolvedValueOnce([marker]);
    await mountHotkey()();
    expect(pasteSelectedItem).toHaveBeenCalledExactlyOnceWith({ requestId: 7 }, 1);
    expect(writePasteClipboard).not.toHaveBeenCalled();
  });

  it("a superseded read never overwrites or consumes the second request", async () => {
    let complete!: (value: string) => void;
    vi.mocked(readText)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValueOnce("second");
    const dispatch = mountHotkey();
    const first = dispatch(7);
    await vi.waitFor(() => expect(readText).toHaveBeenCalledTimes(1));
    await dispatch(8);
    complete("first");
    await first;
    await dispatch(7); // delayed duplicate event
    expect(writePasteClipboard).toHaveBeenCalledExactlyOnceWith({
      requestId: 8,
      sourceSequence: 1,
      text: "second",
    });
    expect(pasteSelectedItem).toHaveBeenCalledExactlyOnceWith({ requestId: 8 }, 42);
  });

  it("a delayed write completion cannot initiate a superseded paste", async () => {
    let complete!: (value: number) => void;
    vi.mocked(readText).mockResolvedValue("text");
    vi.mocked(writePasteClipboard).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const dispatch = mountHotkey();
    const first = dispatch(7);
    await vi.waitFor(() => expect(writePasteClipboard).toHaveBeenCalledTimes(1));
    const second = dispatch(8);
    await vi.waitFor(() => expect(readText).toHaveBeenCalledTimes(2));
    expect(writePasteClipboard).toHaveBeenCalledTimes(1);
    complete(41);
    await Promise.all([first, second]);
    expect(pasteSelectedItem).toHaveBeenCalledExactlyOnceWith({ requestId: 8 }, 42);
  });

  it("registration failure logs warn but does not throw", async () => {
    vi.mocked(registerPlainTextHotkey).mockRejectedValueOnce(new Error("nope"));
    const settings = { ...defaultSettings(), plainTextHotkey: "Ctrl+Shift+V" };
    expect(() => {
      renderHook(() => usePlainTextHotkey(settings));
    }).not.toThrow();
  });

  it("cleanup on unmount unregisters hotkey", async () => {
    const settings = { ...defaultSettings(), plainTextHotkey: "Ctrl+Shift+V" };
    const { unmount } = renderHook(() => usePlainTextHotkey(settings));
    await vi.waitFor(() => expect(registerPlainTextHotkey).toHaveBeenCalled());
    unmount();
    await vi.waitFor(() => expect(unregisterPlainTextHotkey).toHaveBeenCalled());
  });
});
