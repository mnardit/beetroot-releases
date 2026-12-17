import { invoke } from "@tauri-apps/api/core";
import { writeImageBase64 } from "tauri-plugin-clipboard-api";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useClipboardActions } from "../useClipboardActions";
import {
  readImageBase64,
  writePasteClipboard,
  dbGetItem,
  hideWindow,
  showCopyOverlay,
  showInExplorer,
} from "../../lib/tauri";
import { copyToClipboard, pasteItem } from "../../lib/paste";
import type { AppSettings } from "../../lib/settings";
import { defaultSettings, makeEntry } from "../../test/fixtures";

const { isVisible } = vi.hoisted(() => ({ isVisible: vi.fn().mockResolvedValue(true) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ isVisible }) }));

vi.mock("../../lib/tauri", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/tauri")>()),
  writePasteClipboard: vi.fn().mockResolvedValue(42),
  dbGetItem: vi.fn(),
  readImageBase64: vi.fn().mockResolvedValue("image"),
  hideWindow: vi.fn().mockResolvedValue(undefined),
  showInExplorer: vi.fn(),
  showCopyOverlay: vi.fn().mockResolvedValue(undefined),
  ocrImage: vi.fn(),
}));
vi.mock("../../lib/paste", async (original) => {
  const paste = await original<typeof import("../../lib/paste")>();
  return { ...paste, pasteItem: vi.fn(paste.pasteItem), copyToClipboard: vi.fn() };
});

function setup(settings?: Partial<AppSettings>) {
  const deps = {
    settings: defaultSettings(settings),
    addItem: vi.fn(),
    starItem: vi.fn(),
    touchItem: vi.fn(),
    previewItem: null,
    transformItem: null,
    setPreviewItem: vi.fn(),
    setTransformItem: vi.fn(),
    setContextMenu: vi.fn(),
    showError: vi.fn(),
    showInfo: vi.fn(),
    t: (key: string) => key,
  };
  return { ...renderHook(() => useClipboardActions(deps)), deps };
}

describe("window mode selection behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isVisible.mockReset().mockResolvedValue(true);
    vi.mocked(showCopyOverlay).mockReset().mockResolvedValue(undefined);
    vi.mocked(dbGetItem).mockImplementation(async (id) => makeEntry(id));
    vi.mocked(invoke).mockResolvedValue({ status: "pasted" });
  });

  it.each(["delay", "lookup", "image", "write", "write failure"])(
    "cancels a reopened popup's old selection during %s",
    async (stage) => {
      const { result, deps } = setup({ pasteMode: "auto" });
      const change = () => {
        window.__beetrootPopup = 11;
        window.dispatchEvent(new Event("beetroot-popup-changed"));
      };
      window.__beetrootPopup = 9;
      vi.mocked(dbGetItem).mockImplementation(async () => {
        if (stage === "lookup") change();
        return stage === "image"
          ? makeEntry(1, { content_type: "image", image_path: "path" })
          : makeEntry(1);
      });
      if (stage === "image")
        vi.mocked(readImageBase64).mockImplementationOnce(async () => {
          change();
          return "old";
        });
      if (stage.startsWith("write"))
        vi.mocked(writePasteClipboard).mockImplementationOnce(async () => {
          change();
          if (stage === "write failure") throw new Error("stale write");
          return 42;
        });
      try {
        await act(async () => {
          const selecting = result.current.handleSelect(makeEntry(1));
          if (stage === "delay") change();
          await selecting;
        });
        if (stage === "delay") expect(dbGetItem).not.toHaveBeenCalled();
        if (stage === "delay" || stage === "lookup") expect(pasteItem).not.toHaveBeenCalled();
        expect(writePasteClipboard).toHaveBeenCalledTimes(stage.startsWith("write") ? 1 : 0);
        expect(deps.showError).not.toHaveBeenCalled();
        expect(writeImageBase64).not.toHaveBeenCalled();
        expect(invoke).not.toHaveBeenCalled();
        expect(deps.touchItem).not.toHaveBeenCalled();
        expect(hideWindow).not.toHaveBeenCalled();
      } finally {
        delete window.__beetrootPopup;
      }
    },
  );

  for (const windowMode of ["normal", "follow-cursor", "pinned"] as const) {
    for (const pasteMode of ["auto", "copy"] as const) {
      it(`${windowMode} with ${pasteMode} selects full content with the correct paste and hide behavior`, async () => {
        const pinned = windowMode === "pinned";
        const autoPaste = pasteMode === "auto" && !pinned;
        const { result, deps } = setup({ windowMode, alwaysOnTop: pinned, pasteMode });
        const full = makeEntry(1, { content: "Full stored content", html_content: "<b>Full</b>" });
        vi.mocked(dbGetItem).mockResolvedValue(full);

        await act(async () => {
          await result.current.handleSelect(makeEntry(1, { content: "Truncated" }));
        });

        expect(pasteItem).toHaveBeenCalledWith(full, autoPaste, "plain", expect.any(Function), 0);
        expect(invoke).toHaveBeenCalledTimes(autoPaste ? 1 : 0);
        expect(hideWindow).toHaveBeenCalledTimes(!autoPaste && !pinned ? 1 : 0);
        expect(deps.touchItem).toHaveBeenCalledWith(1);
        expect(deps.showError).not.toHaveBeenCalled();
        if (pinned) expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
      });
    }
  }

  it("reports native paste failure even when paste already hid the popup", async () => {
    const { result, deps } = setup();
    vi.mocked(invoke).mockImplementationOnce(async () => {
      window.dispatchEvent(new Event("beetroot-popup-changed"));
      throw new Error("SendInput failed");
    });
    await act(async () => result.current.handleSelect(makeEntry(1)));
    expect(deps.showError).toHaveBeenCalledExactlyOnceWith("toast.pasteFailed");
    expect(deps.touchItem).not.toHaveBeenCalled();
  });

  it("keeps pinned image selection copy-only even with auto paste enabled", async () => {
    const { result, deps } = setup({ windowMode: "pinned", alwaysOnTop: true });
    const image = makeEntry(2, { content_type: "image", image_path: "/images/synthetic.png" });
    vi.mocked(dbGetItem).mockResolvedValue(image);
    await act(async () => {
      await result.current.handleSelect(image);
    });
    expect(writeImageBase64).toHaveBeenCalledWith("image");
    expect(invoke).not.toHaveBeenCalled();
    expect(hideWindow).not.toHaveBeenCalled();
    expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
  });

  it("keeps rich format in follow-cursor auto paste", async () => {
    const { result } = setup({ windowMode: "follow-cursor", pasteFormat: "original" });
    const full = makeEntry(3, { html_content: "<b>Rich</b>" });
    vi.mocked(dbGetItem).mockResolvedValue(full);
    await act(async () => {
      await result.current.handleSelect(full);
    });
    expect(pasteItem).toHaveBeenCalledWith(full, true, "original", expect.any(Function), 0);
    expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
  });

  it("announces copy-only without hiding when the original input closed", async () => {
    vi.mocked(invoke).mockResolvedValue({ status: "copied" });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.handleSelect(makeEntry(1));
    });
    expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
    expect(hideWindow).not.toHaveBeenCalled();
    expect(deps.showError).not.toHaveBeenCalled();
    expect(showCopyOverlay).not.toHaveBeenCalled();
  });

  for (const windowMode of ["normal", "follow-cursor"] as const) {
    for (const contentType of ["text", "image"] as const) {
      it(`shows an overlay for late copy-only in ${windowMode} with ${contentType}`, async () => {
        vi.mocked(invoke).mockResolvedValue({ status: "copied" });
        isVisible.mockResolvedValue(false);
        const { result, deps } = setup({
          windowMode,
          overlayPosition: "top-center",
          overlayDuration: "visible",
          overlayAnimation: "fade",
        });
        const item = makeEntry(1, { content_type: contentType, image_path: "/images/a.png" });
        vi.mocked(dbGetItem).mockResolvedValue(item);
        await act(async () => {
          await result.current.handleSelect(item);
        });
        expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
        expect(showCopyOverlay).toHaveBeenCalledWith("overlay.copied", "top-center", 2500, "fade");
        expect(vi.mocked(invoke).mock.invocationCallOrder[0]).toBeLessThan(
          isVisible.mock.invocationCallOrder[0],
        );
        expect(hideWindow).not.toHaveBeenCalled();
        expect(deps.showError).not.toHaveBeenCalled();
      });
    }
  }

  it("respects disabled copy overlays after the popup has hidden", async () => {
    vi.mocked(invoke).mockResolvedValue({ status: "copied" });
    isVisible.mockResolvedValue(false);
    const { result, deps } = setup({ showCopiedOverlay: false });
    await act(async () => {
      await result.current.handleSelect(makeEntry(1));
    });
    expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
    expect(showCopyOverlay).not.toHaveBeenCalled();
  });

  it("does not show copy-only feedback after a successful paste", async () => {
    vi.mocked(invoke).mockResolvedValue({ status: "pasted" });
    isVisible.mockResolvedValue(false);
    const { result, deps } = setup();
    await act(async () => {
      await result.current.handleSelect(makeEntry(1));
    });
    expect(showCopyOverlay).not.toHaveBeenCalled();
    expect(deps.showInfo).not.toHaveBeenCalled();
  });

  for (const failure of ["visibility", "overlay"] as const) {
    it(`does not report a failed paste or retry it when ${failure} feedback fails`, async () => {
      vi.mocked(invoke).mockResolvedValue({ status: "copied" });
      isVisible.mockResolvedValue(false);
      if (failure === "visibility") isVisible.mockRejectedValue(new Error("Window unavailable"));
      else vi.mocked(showCopyOverlay).mockRejectedValue(new Error("Overlay unavailable"));
      const { result, deps } = setup();
      await act(async () => {
        await result.current.handleSelect(makeEntry(1));
      });
      expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
      expect(deps.showError).not.toHaveBeenCalled();
      expect(pasteItem).toHaveBeenCalledTimes(1);
      expect(result.current.pastingItemId).toBeNull();
    });
  }

  it.each(["stale write", "current write", "injection"])(
    "reports transform failures only for current writes or native injection (%s)",
    async (stage) => {
      const { result, deps } = setup();
      window.__beetrootPopup = 7;
      const fail = async () => {
        if (stage !== "current write") window.__beetrootPopup = 9;
        throw new Error("Paste rejected");
      };
      if (stage === "injection") vi.mocked(invoke).mockImplementationOnce(fail);
      else vi.mocked(writePasteClipboard).mockImplementationOnce(fail);
      try {
        await act(async () => result.current.handleApplyTransform("Transformed", 1));
        if (stage === "stale write") expect(deps.showError).not.toHaveBeenCalled();
        else expect(deps.showError).toHaveBeenCalledExactlyOnceWith("toast.pasteFailed");
        expect(deps.addItem).not.toHaveBeenCalled();
      } finally {
        delete window.__beetrootPopup;
      }
    },
  );

  it("shows late copy-only feedback for a transformed item", async () => {
    vi.mocked(invoke).mockResolvedValue({ status: "copied" });
    isVisible.mockResolvedValue(false);
    const { result, deps } = setup();
    await act(async () => {
      await result.current.handleApplyTransform("Transformed", 1);
    });
    expect(showCopyOverlay).toHaveBeenCalledTimes(1);
    expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
    expect(deps.showInfo).not.toHaveBeenCalledWith("toast.pasted");
    expect(deps.addItem).toHaveBeenCalledWith("Transformed");
    expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
    expect(hideWindow).not.toHaveBeenCalled();
  });

  it("does not announce a paste when a transform only copied to the clipboard", async () => {
    vi.mocked(invoke).mockResolvedValue({ status: "copied" });
    const { result, deps } = setup();
    await act(async () => {
      await result.current.handleApplyTransform("Transformed", 1);
    });
    expect(deps.showInfo).toHaveBeenCalledWith("toast.copied");
    expect(deps.showInfo).not.toHaveBeenCalledWith("toast.pasted");
    expect(deps.addItem).toHaveBeenCalledWith("Transformed");
    expect(hideWindow).not.toHaveBeenCalled();
  });

  it("lets the native Explorer command own the handoff and shows its errors", async () => {
    vi.mocked(showInExplorer).mockRejectedValue(new Error("Shell failure"));
    const { result, deps } = setup();
    await act(async () => {
      await result.current.handleShowInExplorer("/images/a.png");
    });
    expect(showInExplorer).toHaveBeenCalledWith("/images/a.png");
    expect(hideWindow).not.toHaveBeenCalled();
    expect(deps.showError).toHaveBeenCalledWith("toast.explorerFailed");
  });
});

describe("OCR", () => {
  it("returns preview text without adding a clip, copying or showing toasts", async () => {
    const { ocrImage } = await import("../../lib/tauri");
    vi.mocked(ocrImage).mockResolvedValue("  INV-1  ");
    const { result, deps } = setup();
    const image = makeEntry(1, { content_type: "image", image_path: "/images/a.png" });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.handleOcr(image, false);
    });
    expect(outcome).toEqual({ status: "ok", text: "INV-1" });
    expect(deps.addItem).not.toHaveBeenCalled();
    expect(copyToClipboard).not.toHaveBeenCalled();
    expect(deps.showInfo).not.toHaveBeenCalled();
    vi.mocked(ocrImage).mockRejectedValue(new Error("no engine"));
    await act(async () => {
      outcome = await result.current.handleOcr(image, false);
    });
    expect(outcome).toEqual({ status: "error" });
    expect(deps.showError).not.toHaveBeenCalled();
  });
});
