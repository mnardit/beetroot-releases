import { readFileSync } from "node:fs";
import { invoke } from "@tauri-apps/api/core";
import { useImageThumb } from "../../hooks/useImageThumb";
import { TagColorsContext } from "../../lib/tagColors";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, act, cleanup, within } from "@testing-library/react";
import { PreviewPanel } from "../PreviewPanel";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import { makeEntry } from "../../test/fixtures";
import * as pasteModule from "../../lib/paste";
import { writeText } from "tauri-plugin-clipboard-api";

vi.mock("../../hooks/useImageThumb", () => ({
  useImageThumb: vi.fn(() => null),
  THUMB_ERROR: "__error__",
  invalidatePreviewImage: vi.fn(),
}));

vi.mock("../../lib/content-detect", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/content-detect")>()),
  detectContentType: vi.fn(() => "plain"),
}));

vi.mock("../../lib/lang-detect", () => ({
  detectLanguage: vi.fn().mockResolvedValue("typescript"),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.dir = "ltr";
});

const textItem = makeEntry(1, { content: "preview text content" });

const imageItem = makeEntry(2, {
  content_type: "image",
  image_path: "/images/test.png",
});

describe("PreviewPanel", () => {
  it("renders text content in a pre element", () => {
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const pre = container.querySelector(".preview-panel__text");
    expect(pre).not.toBeNull();
    expect(pre?.textContent).toBe("preview text content");
  });

  it("shows full text content without truncation", () => {
    const longContent = "a".repeat(3000);
    const item = { ...textItem, content: longContent };
    const { container } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
    const pre = container.querySelector(".preview-panel__text");
    expect(pre?.textContent?.length).toBe(3000);
  });

  it("opens the image from the toolbar or a double-click and preserves click zoom", () => {
    const onOpenInViewer = vi.fn();
    const props = { onClose: vi.fn(), onOpenInViewer };
    const { container, rerender, getByRole, queryByRole } = render(
      <PreviewPanel item={textItem} {...props} />,
    );
    const name = "Open in viewer";
    expect(queryByRole("button", { name })).toBeNull();
    vi.mocked(useImageThumb).mockReturnValue("data:image/png;base64,AA");
    try {
      rerender(<PreviewPanel item={imageItem} {...props} />);
      const button = getByRole("button", { name });
      expect(button).toHaveAttribute("aria-keyshortcuts", "Alt+O");
      fireEvent.click(button);
      expect(onOpenInViewer).toHaveBeenCalledWith(imageItem);
      onOpenInViewer.mockClear();

      const img = container.querySelector("img")!;
      Object.defineProperties(img, {
        naturalWidth: { value: 1600 },
        naturalHeight: { value: 900 },
      });
      fireEvent.load(img);
      fireEvent.click(img, { detail: 1 });
      expect(img.style.width).toBe("1600px");
      expect(onOpenInViewer).not.toHaveBeenCalled();
      img.parentElement!.scrollLeft = 123;
      fireEvent.click(img, { detail: 1 });
      fireEvent.click(img, { detail: 2 });
      fireEvent.doubleClick(img);
      expect(onOpenInViewer).toHaveBeenCalledExactlyOnceWith(imageItem);
      expect(img.style.width).toBe("1600px");
      expect(img.parentElement!.scrollLeft).toBe(123);
    } finally {
      vi.mocked(useImageThumb).mockReturnValue(null);
    }
  });

  it("suspends image keys while More or the note editor is open", () => {
    vi.mocked(useImageThumb).mockReturnValue("data:image/png;base64,AA");
    try {
      const { container, getByRole } = render(
        <PreviewPanel item={imageItem} onClose={vi.fn()} onUpdateNote={vi.fn()} noFocusKeys />,
      );
      const img = container.querySelector("img")!;
      Object.defineProperties(img, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
      fireEvent.load(img);
      const check = (view: string) =>
        expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view });
      check("image");
      vi.mocked(invoke).mockClear();
      fireEvent.click(getByRole("button", { name: "More actions" }));
      check("none");
      vi.mocked(invoke).mockClear();
      fireEvent.click(getByRole("menuitem", { name: "Add note" }));
      expect(invoke).not.toHaveBeenCalledWith("set_no_focus_view", { view: "image" });
      expect(container.querySelector(".preview-panel__note-input")).not.toBeNull();
    } finally {
      vi.mocked(useImageThumb).mockReturnValue(null);
    }
  });

  it("keeps dimensions reported by a cached image on mount and scopes them to that clip", () => {
    vi.mocked(useImageThumb).mockReturnValue("data:image/png;base64,AA");
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const width = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(320);
    const height = vi
      .spyOn(HTMLImageElement.prototype, "naturalHeight", "get")
      .mockReturnValue(240);
    try {
      const { container, rerender } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
      rerender(<PreviewPanel item={imageItem} onClose={vi.fn()} />);
      expect(container.querySelector(".preview-panel__meta")).toHaveTextContent("320 × 240");
      vi.mocked(useImageThumb).mockReturnValue(null);
      rerender(
        <PreviewPanel
          item={{ ...imageItem, id: 3, image_path: "/images/other.png" }}
          onClose={vi.fn()}
        />,
      );
      expect(container.querySelector(".preview-panel__meta")).not.toHaveTextContent("320 × 240");
    } finally {
      complete.mockRestore();
      width.mockRestore();
      height.mockRestore();
      vi.mocked(useImageThumb).mockReturnValue(null);
    }
  });

  it("shows loading state for images", () => {
    const { getByText, getByRole } = render(<PreviewPanel item={imageItem} onClose={vi.fn()} />);
    expect(getByText("Loading...")).toHaveAttribute("role", "status");
    expect(getByRole("radio", { name: "Fit" })).toBeDisabled();
    expect(getByRole("radio", { name: "Fit" })).not.toHaveAttribute("aria-keyshortcuts");
    expect(getByRole("button", { name: "Zoom out" })).not.toHaveAttribute("aria-keyshortcuts");
    expect(getByRole("button", { name: "Zoom in" })).not.toHaveAttribute("aria-keyshortcuts");
    expect(getByRole("radio", { name: "Fit" })).toHaveAttribute("aria-checked", "false");
  });

  it("closes on overlay click", () => {
    const onClose = vi.fn();
    const { container } = render(<PreviewPanel item={textItem} onClose={onClose} />);
    fireEvent.click(container.querySelector(".preview-overlay")!);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not close when clicking the panel itself", () => {
    const onClose = vi.fn();
    const { container } = render(<PreviewPanel item={textItem} onClose={onClose} />);
    fireEvent.click(container.querySelector(".preview-panel")!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Space key", () => {
    const onClose = vi.fn();
    render(<PreviewPanel item={textItem} onClose={onClose} />);
    fireEvent.keyDown(window, { key: " " });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape key", () => {
    const onClose = vi.fn();
    render(<PreviewPanel item={textItem} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("leaves the preview open when another layer already handled Escape", () => {
    const onClose = vi.fn();
    render(<PreviewPanel item={imageItem} onClose={onClose} />);
    document.addEventListener("keydown", (e) => e.preventDefault(), { once: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renders header with type badge and close button", () => {
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const badge = container.querySelector(".preview-panel__type-badge");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("Text");
    // Only close button in header
    const headerBtns = container.querySelectorAll(".preview-panel__header-btn");
    expect(headerBtns.length).toBe(1);
  });

  it("shows Image badge for image items", () => {
    const { container } = render(<PreviewPanel item={imageItem} onClose={vi.fn()} />);
    const badge = container.querySelector(".preview-panel__type-badge");
    expect(badge?.textContent).toBe("Image");
  });

  it("renders action bar with Copy button", () => {
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const actions = container.querySelector(".preview-panel__actions");
    expect(actions).not.toBeNull();
    const actionBtns = container.querySelectorAll(".preview-panel__action-btn");
    expect(actionBtns.length).toBeGreaterThanOrEqual(1);
  });

  it("shows human-readable app name from exe", () => {
    const item = makeEntry(1, { content: "test", source_app: "chrome.exe" });
    const { container } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
    const title = container.querySelector(".preview-panel__title");
    expect(title?.textContent).toContain("Chrome");
  });

  it("shows relative timestamp in header", () => {
    const item = makeEntry(1, {
      content: "test",
      last_used: new Date().toISOString().replace("Z", ""),
    });
    const { container } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
    const meta = container.querySelector(".preview-panel__meta");
    // The list's formatter: "now", not "in 0 sec."
    expect(meta?.textContent).toContain("now");
  });

  it("closes when clicking header close button", () => {
    const onClose = vi.fn();
    const { container } = render(<PreviewPanel item={textItem} onClose={onClose} />);
    const closeBtn = container.querySelector(".preview-panel__header-btn");
    fireEvent.click(closeBtn!);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows collapsed note toggle with 'Add note' when no note exists", () => {
    const item = makeEntry(1, { content: "test", note: undefined });
    const { container } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onUpdateNote={vi.fn()} />,
    );
    const toggle = container.querySelector(".preview-panel__note-toggle");
    expect(toggle).not.toBeNull();
    expect(toggle?.textContent).toContain("Add note");
    const input = container.querySelector(".preview-panel__note-input");
    expect(input).toBeNull();
  });

  it("shows collapsed note toggle with note text when note exists", () => {
    const item = makeEntry(1, { content: "test", note: "my note" });
    const { container } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onUpdateNote={vi.fn()} />,
    );
    const toggle = container.querySelector(".preview-panel__note-toggle--has-note");
    expect(toggle).not.toBeNull();
    expect(toggle?.textContent).toBe("my note");
  });

  it("expands note input when toggle is clicked", () => {
    const item = makeEntry(1, { content: "test", note: undefined });
    const { container } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onUpdateNote={vi.fn()} />,
    );
    const toggle = container.querySelector(".preview-panel__note-toggle");
    fireEvent.click(toggle!);
    const input = container.querySelector(".preview-panel__note-input");
    expect(input).not.toBeNull();
  });

  it("leads the toolbar with Paste, then Copy through the app's copy path", () => {
    const onPaste = vi.fn();
    const onCopy = vi.fn();
    const { container, getByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onPaste={onPaste} onCopy={onCopy} />,
    );
    const buttons = container.querySelectorAll(".preview-panel__actions > button");
    expect(buttons[0]).toHaveTextContent("Paste");
    fireEvent.click(buttons[0]);
    expect(onPaste).toHaveBeenCalledWith(textItem);
    fireEvent.click(getByRole("button", { name: "Copy" }));
    expect(onCopy).toHaveBeenCalledWith(textItem);
  });

  it("keeps Paste and More while dropping hints before secondary labels on overflow", () => {
    let resize!: () => void;
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe = observe;
        disconnect() {}
      },
    );
    const { getByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onPaste={vi.fn()} onTransform={vi.fn()} />,
    );
    const bar = getByRole("toolbar", { name: "Clip actions" });
    const paste = getByRole("button", { name: "Paste" });
    expect([...bar.querySelectorAll("kbd")].map((key) => key.textContent)).toEqual([
      "Enter",
      "Ctrl+C",
      "Alt+T",
    ]);
    expect(observe).toHaveBeenCalledWith(bar);
    expect(observe).toHaveBeenCalledWith(paste.querySelector("span"));
    // happy-dom has no layout. Each probe has a different intrinsic width.
    const widths: Record<string, number> = { tight: 540, labels: 450, icons: 300 };
    let available = 550;
    Object.defineProperty(bar, "clientWidth", { get: () => available });
    const clone = bar.cloneNode.bind(bar);
    vi.spyOn(bar, "cloneNode").mockImplementation((deep) => {
      const probe = clone(deep) as HTMLElement;
      Object.defineProperty(probe, "scrollWidth", {
        get: () => {
          expect(probe.parentElement?.childElementCount).toBe(3);
          expect(probe.parentElement?.inert).toBe(true);
          return widths[probe.dataset.fit ?? ""] ?? 600;
        },
      });
      return probe;
    });
    resize();
    expect(bar.dataset.fit).toBe("tight");
    available = 500;
    resize();
    expect(bar.dataset.fit).toBe("labels");
    available = 400;
    resize();
    expect(bar.dataset.fit).toBe("icons");
    expect(paste).toHaveClass("preview-panel__action-btn--primary");
    expect(getByRole("button", { name: "Transform" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Alt+T",
    );
    expect(getByRole("button", { name: "More actions" })).toBeEnabled();
    available = 650;
    resize();
    expect(bar).not.toHaveAttribute("data-fit");
  });

  it("leads with Copy and has no second Copy when Enter copies", () => {
    const onPaste = vi.fn();
    const { container, getAllByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onPaste={onPaste} isCopyOnly />,
    );
    expect(container.querySelector(".preview-panel__actions > button")).toHaveTextContent("Copy");
    expect(getAllByRole("button", { name: /^Copy/ })).toHaveLength(1);
  });

  it("offers the other paste format only for clips with formatting", () => {
    const onPasteAlternate = vi.fn();
    const html = { ...textItem, html_content: "<b>x</b>" };
    const open = (item: typeof textItem, format: "plain" | "original") => {
      cleanup();
      const view = render(
        <PreviewPanel
          item={item}
          onClose={vi.fn()}
          onPasteAlternate={onPasteAlternate}
          pasteFormat={format}
        />,
      );
      fireEvent.click(view.getByRole("button", { name: "More actions" }));
      return view;
    };
    expect(
      open(html, "plain").getByRole("menuitem", { name: "Paste with formatting" }),
    ).toBeTruthy();
    const view = open(html, "original");
    fireEvent.click(view.getByRole("menuitem", { name: "Paste as plain text" }));
    expect(onPasteAlternate).toHaveBeenCalledWith(html);
    expect(view.getByRole("button", { name: "More actions" })).toHaveFocus();
    expect(open(textItem, "original").queryByRole("menuitem", { name: /plain text/ })).toBeNull();
  });

  it("keeps arrow keys inside More and returns focus on Escape", () => {
    const { getByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onStar={vi.fn()} onUpdateNote={vi.fn()} />,
    );
    const trigger = getByRole("button", { name: "More actions" });
    fireEvent.click(trigger);
    expect(getByRole("menu", { name: "More actions" })).toBeInTheDocument();
    const first = getByRole("menuitem", { name: "Star" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowUp" });
    const last = getByRole("menuitem", { name: "Add note" });
    expect(last).toHaveFocus();
    expect(first).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(last, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it.each(["ltr", "rtl"])(
    "anchors More at the inline end and restores focus on hook Escape (%s)",
    (dir) => {
      document.documentElement.dir = dir;
      const { getByRole, queryByRole } = render(
        <PreviewPanel item={textItem} onClose={vi.fn()} onStar={vi.fn()} />,
      );
      const trigger = getByRole("button", { name: "More actions" });
      trigger.getBoundingClientRect = () => new DOMRect(60, 40, 32, 32);
      fireEvent.click(trigger);
      expect(getByRole("menu").style.insetInlineEnd).toBe(
        dir === "rtl" ? "60px" : `${window.innerWidth - 92}px`,
      );
      expect(getByRole("menuitem")).toHaveFocus();
      act(() => {
        expect(closeTopEscapeLayer()).toBe(true);
      });
      expect(queryByRole("menu")).toBeNull();
      expect(trigger).toHaveFocus();
      // Returning keyboard focus to More opens its tooltip, a separate Escape layer.
      if (queryByRole("tooltip")) fireEvent.keyDown(trigger, { key: "Escape" });
      expect(closeTopEscapeLayer()).toBe(false);
    },
  );

  it("isolates paths and lets prose determine its direction", () => {
    const { getByRole, rerender } = render(
      <PreviewPanel item={makeEntry(1, { content: "C:\\docs\\ملف.txt" })} onClose={vi.fn()} />,
    );
    const region = getByRole("region", { name: "Text" });
    expect(region.querySelector("pre")).toHaveAttribute("dir", "ltr");
    rerender(<PreviewPanel item={makeEntry(2, { content: "مرحبا" })} onClose={vi.fn()} />);
    expect(region.querySelector("pre")).toHaveAttribute("dir", "auto");
  });

  it("has Star and Add note in More", () => {
    const onStar = vi.fn();
    const { getByRole, container } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onStar={onStar} onUpdateNote={vi.fn()} />,
    );
    fireEvent.click(getByRole("button", { name: "More actions" }));
    const star = getByRole("menuitem", { name: "Star" });
    expect(star).toHaveAttribute("aria-keyshortcuts", "Alt+S");
    fireEvent.click(star);
    expect(onStar).toHaveBeenCalledWith(textItem);
    fireEvent.click(getByRole("button", { name: "More actions" }));
    fireEvent.click(getByRole("menuitem", { name: "Add note" }));
    expect(container.querySelector(".preview-panel__note-input")).not.toBeNull();
  });

  it("traps Tab from the last note control and leaves the editor on Escape", () => {
    const { container, getByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onUpdateNote={vi.fn()} />,
    );
    fireEvent.click(getByRole("button", { name: "More actions" }));
    fireEvent.click(getByRole("menuitem", { name: "Add note" }));
    const input = container.querySelector(".preview-panel__note-input") as HTMLInputElement;
    const cancel = getByRole("button", { name: "Cancel" });
    act(() => cancel.focus());
    fireEvent.keyDown(cancel, { key: "Tab" });
    const close = getByRole("button", { name: "Close" });
    expect(close).toHaveFocus();
    expect(getByRole("tooltip")).toHaveTextContent("Close");
    fireEvent.keyDown(close, { key: "Escape" });
    expect(input).toBeInTheDocument();
    input.focus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(container.querySelector(".preview-panel__note-input")).toBeNull();
    expect(getByRole("button", { name: "More actions" })).toHaveFocus();
  });

  it("shows the clip's place in the list", () => {
    const { getByText } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} position={{ index: 5, total: 23 }} />,
    );
    expect(getByText("5 of 23")).toBeInTheDocument();
  });

  it("shows minified JSON formatted, and the clip as copied with Formatted off", async () => {
    const { detectContentType } = await import("../../lib/content-detect");
    vi.mocked(detectContentType).mockReturnValue("json");
    const item = makeEntry(8, { content: '{"a":1,"b":[2]}' });
    const onCopy = vi.fn();
    const { container, getByRole } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onCopy={onCopy} />,
    );
    const lines = () =>
      [...container.querySelectorAll(".preview-panel__code-line")].map((l) => l.textContent);
    expect(lines()[1]).toBe('  "a": 1,');
    fireEvent.click(getByRole("button", { name: "Formatted" }));
    expect(lines()).toEqual(['{"a":1,"b":[2]}']);
    fireEvent.click(getByRole("button", { name: "Copy" }));
    expect(onCopy.mock.calls[0][0].content).toBe('{"a":1,"b":[2]}');
    vi.mocked(detectContentType).mockReturnValue("plain");
  });

  it("does not render metadata or source sections separately", () => {
    const item = makeEntry(1, { content: "test", source_app: "notepad.exe" });
    const { container } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
    expect(container.querySelector(".preview-panel__metadata")).toBeNull();
    expect(container.querySelector(".preview-panel__source")).toBeNull();
  });

  it("uses suppressedWrite for the Copy button so the monitor ignores the event", async () => {
    const suppressedWriteSpy = vi.spyOn(pasteModule, "suppressedWrite");
    const writeTextMock = vi.mocked(writeText);
    writeTextMock.mockClear();

    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const copyBtn = container.querySelector(
      ".preview-panel__actions .preview-panel__action-btn",
    ) as HTMLButtonElement | null;
    expect(copyBtn).not.toBeNull();
    fireEvent.click(copyBtn!);

    // Confirms the Copy button routes its write through the suppression
    // wrapper. The wrapper sets the existing suppress flag (covered by
    // pasteItem.test.ts), so the clipboard monitor will ignore the resulting
    // event instead of re-recording the same item.
    await vi.waitFor(() => {
      expect(suppressedWriteSpy).toHaveBeenCalledTimes(1);
      expect(writeTextMock).toHaveBeenCalledWith("preview text content");
    });

    suppressedWriteSpy.mockRestore();
  });

  it.each(["Escape", "Cancel", "no-focus Escape"])("discards the draft on %s", (action) => {
    const onUpdateNote = vi.fn();
    const onClose = vi.fn();
    const { getByRole, queryByRole } = render(
      <PreviewPanel
        item={{ ...textItem, note: "original" }}
        onClose={onClose}
        onUpdateNote={onUpdateNote}
      />,
    );
    fireEvent.click(getByRole("button", { name: /original/ }));
    const input = getByRole("textbox", { name: "Note" });
    fireEvent.change(input, { target: { value: "draft" } });
    if (action === "Escape") fireEvent.keyDown(input, { key: "Escape" });
    else if (action === "Cancel") {
      fireEvent.blur(input);
      fireEvent.click(getByRole("button", { name: "Cancel" }));
    } else {
      act(() => {
        expect(closeTopEscapeLayer()).toBe(true);
      });
    }
    expect(queryByRole("textbox")).toBeNull();
    expect(getByRole("button", { name: /original/ })).toHaveTextContent("original");
    expect(onUpdateNote).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps a failed draft invalid and lets Save retry the Enter action", async () => {
    render(
      <style>
        {["tokens", "PreviewPanel", "focus"]
          .map((name) => readFileSync(`src/styles/${name}.css`, "utf8"))
          .join("\n")}
      </style>,
    );
    const onUpdateNote = vi
      .fn()
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValueOnce(undefined);
    const { getByRole, findByRole } = render(
      <PreviewPanel item={textItem} onClose={vi.fn()} onUpdateNote={onUpdateNote} />,
    );
    fireEvent.click(getByRole("button", { name: "Add note" }));
    const input = getByRole("textbox");
    expect(getComputedStyle(input).outlineOffset).toBe("-1px");
    fireEvent.change(input, { target: { value: " draft " } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onUpdateNote).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    const save = getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toBeEnabled();
    fireEvent.click(save);
    fireEvent.click(getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
    expect(input).toHaveAccessibleDescription("Failed to update note");
    expect(getByRole("alert").querySelector("svg")).toBeInTheDocument();
    expect(input).toHaveValue(" draft ");
    expect(input).toHaveFocus();
    expect(getComputedStyle(input).outlineOffset).toBe("2px");
    fireEvent.click(save);
    expect(await findByRole("button", { name: /draft/ })).toHaveTextContent("draft");
    expect(onUpdateNote.mock.calls).toEqual([
      [1, "draft"],
      [1, "draft"],
    ]);
  });

  it("ignores a late save when editing a different clip", async () => {
    let finish!: () => void;
    const onUpdateNote = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const view = (id: number) => (
      <PreviewPanel item={makeEntry(id)} onClose={vi.fn()} onUpdateNote={onUpdateNote} />
    );
    const { getByRole, rerender, unmount } = render(view(1));
    fireEvent.click(getByRole("button", { name: "Add note" }));
    fireEvent.change(getByRole("textbox"), { target: { value: "first" } });
    fireEvent.click(getByRole("button", { name: "Save" }));
    rerender(view(2));
    fireEvent.click(getByRole("button", { name: "Add note" }));
    fireEvent.change(getByRole("textbox"), { target: { value: "second" } });
    await act(async () => finish());
    expect(getByRole("textbox")).toHaveValue("second");
    unmount();
    expect(onUpdateNote.mock.calls).toEqual([[1, "first"]]);
  });

  it("saves a note changed back to its original text", async () => {
    const onUpdateNote = vi.fn();
    const item = makeEntry(1, { content: "item", note: "first" });
    const { container, getByRole, findByText } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onUpdateNote={onUpdateNote} />,
    );
    for (const value of ["second", "first"]) {
      fireEvent.click(container.querySelector(".preview-panel__note-toggle")!);
      const input = getByRole("textbox");
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: "Enter" });
      await findByText(value);
    }
    expect(onUpdateNote.mock.calls).toEqual([
      [1, "second"],
      [1, "first"],
    ]);
  });

  it("shows every tag with its full name", () => {
    const long = "a-very-long-tag-name-of-32-chars";
    const { container } = render(
      <PreviewPanel
        item={{ ...textItem, tags: [long, `${long.slice(0, 31)}b`] }}
        onClose={vi.fn()}
      />,
    );
    const tags = container.querySelectorAll(".preview-panel__tag");
    expect([...tags].map((t) => t.textContent)).toEqual([long, `${long.slice(0, 31)}b`]);
    expect(container.querySelector(".preview-panel__tags")).toHaveAttribute("role", "group");
  });

  it("names the More button", () => {
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    expect(
      container.querySelector(".preview-panel__more-wrap .preview-panel__action-btn"),
    ).toHaveAccessibleName("More actions");
  });

  describe("tags", () => {
    const tagged = { ...textItem, tags: ["work", "snippets"] };

    it("offers Edit tags… with Alt+G in More, and Add tags… for an untagged clip", () => {
      const onEditTags = vi.fn();
      const { container, getByRole, rerender } = render(
        <PreviewPanel item={tagged} onClose={vi.fn()} onEditTags={onEditTags} />,
      );
      fireEvent.click(
        container.querySelector(".preview-panel__more-wrap .preview-panel__action-btn")!,
      );
      const edit = getByRole("menuitem", { name: "Edit tags…" });
      expect(edit).toHaveAttribute("aria-keyshortcuts", "Alt+G");
      expect(edit).toHaveTextContent("Alt+G");
      fireEvent.click(edit);
      expect(onEditTags).toHaveBeenCalledWith(tagged);

      rerender(
        <PreviewPanel item={{ ...textItem, tags: [] }} onClose={vi.fn()} onEditTags={onEditTags} />,
      );
      fireEvent.click(
        container.querySelector(".preview-panel__more-wrap .preview-panel__action-btn")!,
      );
      expect(getByRole("menuitem", { name: /Add tags…/ })).toBeInTheDocument();
    });

    it("opens the tag editor on Alt+G and stays open", () => {
      const onEditTags = vi.fn();
      const onClose = vi.fn();
      render(<PreviewPanel item={tagged} onClose={onClose} onEditTags={onEditTags} />);
      fireEvent.keyDown(window, { key: "g", code: "KeyG", altKey: true });
      expect(onEditTags).toHaveBeenCalledWith(tagged);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("ignores Ctrl+Alt+G, which is AltGr on some layouts", () => {
      const onEditTags = vi.fn();
      render(<PreviewPanel item={tagged} onClose={vi.fn()} onEditTags={onEditTags} />);
      fireEvent.keyDown(window, { key: "g", code: "KeyG", altKey: true, ctrlKey: true });
      expect(onEditTags).not.toHaveBeenCalled();
    });

    it("shows the clips with a tag when the tag is clicked", () => {
      const onFilterTag = vi.fn();
      const { getByRole } = render(
        <PreviewPanel item={tagged} onClose={vi.fn()} onFilterTag={onFilterTag} />,
      );
      fireEvent.click(getByRole("button", { name: "Show clips tagged “work”" }));
      expect(onFilterTag).toHaveBeenCalledWith("work");
    });
  });

  it("shows a 6 px dot before each coloured tag", () => {
    const { container } = render(
      <TagColorsContext.Provider value={new Map([["snippets", 3]])}>
        <PreviewPanel item={{ ...textItem, tags: ["work", "snippets"] }} onClose={vi.fn()} />
      </TagColorsContext.Provider>,
    );
    const [work, snippets] = container.querySelectorAll(".preview-panel__tag");
    expect(work.querySelector(".tag-dot")).toBeNull();
    expect((snippets.querySelector(".tag-dot--6") as HTMLElement | null)?.style.background).toBe(
      "var(--tag-3)",
    );
  });
});

describe("PreviewPanel clip change", () => {
  it("scrolls back to the top when it shows another clip", () => {
    const { container, rerender } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const body = container.querySelector<HTMLElement>(".preview-panel__body")!;
    body.scrollTop = 120;
    body.scrollLeft = 40;
    rerender(<PreviewPanel item={makeEntry(9, { content: "next" })} onClose={vi.fn()} />);
    expect(body.scrollTop).toBe(0);
    expect(body.scrollLeft).toBe(0);
  });

  it("does not scroll back when the same clip updates", () => {
    const { container, rerender } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const body = container.querySelector<HTMLElement>(".preview-panel__body")!;
    body.scrollTop = 120;
    rerender(<PreviewPanel item={{ ...textItem, note: "saved" }} onClose={vi.fn()} />);
    expect(body.scrollTop).toBe(120);
  });
});

describe("PreviewPanel OCR", () => {
  const image = makeEntry(5, { content_type: "image", image_path: "/images/invoice.png" });

  it("shows the extracted text in the preview, selectable, with Copy text", async () => {
    const onOcr = vi.fn().mockResolvedValue({ status: "ok", text: "INV-2026-0142" });
    const { container, findByText, getByRole } = render(
      <PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr} onTransform={vi.fn()} />,
    );
    const ocr = getByRole("button", { name: "OCR" });
    act(() => ocr.focus());
    fireEvent.click(ocr);
    expect(ocr).toHaveAttribute("aria-disabled", "true");
    expect(ocr).toBeEnabled();
    expect(ocr).toHaveFocus();
    fireEvent.click(ocr);
    expect(onOcr).toHaveBeenCalledOnce();
    expect(ocr).toHaveAttribute("aria-busy", "true");
    expect(getByRole("button", { name: "AI" })).toBeDisabled();
    await findByText("INV-2026-0142");
    expect(onOcr).toHaveBeenCalledWith(image);
    expect(container.querySelector(".preview-panel__ocr-text")?.textContent).toBe("INV-2026-0142");
    const copy = vi.spyOn(pasteModule, "copyToClipboard").mockResolvedValue();
    const copyButton = getByRole("button", { name: "Copy text" });
    expect(getByRole("group", { name: "OCR" })).toContainElement(copyButton);
    fireEvent.click(copyButton);
    expect(copy).toHaveBeenCalledWith(expect.objectContaining({ content: "INV-2026-0142" }));
    copy.mockRestore();
    expect(ocr).toHaveAttribute("aria-pressed", "true");
    expect(getByRole("button", { name: "AI" })).toBeEnabled();
    fireEvent.click(getByRole("button", { name: "Image" }));
    expect(ocr).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(ocr);
    expect(ocr).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(ocr);
    expect(ocr).toHaveAttribute("aria-pressed", "false");
    expect(container.querySelector(".preview-panel__ocr-text")).toBeNull();
    expect(onOcr).toHaveBeenCalledOnce();
  });

  it.each([
    ["empty", "No text found in image"],
    ["error", "OCR failed"],
  ])("shows an inline status for %s OCR", async (status, message) => {
    const onOcr = vi.fn().mockResolvedValue({ status });
    const { findByText, getByRole } = render(
      <PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr} />,
    );
    fireEvent.click(getByRole("button", { name: "OCR" }));
    expect((await findByText(message)).parentElement).toHaveAttribute("role", "status");
  });

  it("drops a result that arrives after moving to another clip", async () => {
    let finish!: (r: unknown) => void;
    const onOcr = vi.fn(() => new Promise((r) => (finish = r)));
    const next = makeEntry(6, { content_type: "image", image_path: "/images/other.png" });
    const { container, rerender, getByRole } = render(
      <PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr as never} />,
    );
    fireEvent.click(getByRole("button", { name: "OCR" }));
    rerender(<PreviewPanel item={next} onClose={vi.fn()} onOcr={onOcr as never} />);
    await act(async () => finish({ status: "ok", text: "old text" }));
    expect(container.querySelector(".preview-panel__ocr-text")).toBeNull();
  });

  it("is not left busy when the result arrives while another clip is shown", async () => {
    let finish!: (r: unknown) => void;
    const onOcr = vi.fn(() => new Promise((r) => (finish = r)));
    const next = makeEntry(6, { content_type: "image", image_path: "/images/other.png" });
    const { rerender, getByRole, findByText } = render(
      <PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr as never} />,
    );
    fireEvent.click(getByRole("button", { name: "OCR" }));
    rerender(<PreviewPanel item={next} onClose={vi.fn()} onOcr={onOcr as never} />);
    await act(async () => finish({ status: "ok", text: "first text" }));
    rerender(<PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr as never} />);
    expect(await findByText("first text")).toBeInTheDocument();
    expect(getByRole("button", { name: "OCR" })).toHaveAttribute("aria-disabled", "false");
  });

  it("masks extracted text that looks like a credential until Reveal", async () => {
    const onRevealChange = vi.fn();
    const text = "password=" + "aZ3kQ9xW".repeat(2);
    const onOcr = vi.fn().mockResolvedValue({ status: "ok", text });
    const { container, getByRole, getAllByRole, findByText } = render(
      <PreviewPanel item={image} onClose={vi.fn()} onOcr={onOcr} onRevealChange={onRevealChange} />,
    );
    fireEvent.click(getByRole("button", { name: "OCR" }));
    await findByText("Sensitive content");
    expect(onRevealChange).toHaveBeenLastCalledWith(null, image.id);
    expect(container.textContent).not.toContain("aZ3kQ9xW");
    expect(getByRole("button", { name: "Copy text" })).toBeInTheDocument();
    fireEvent.click(getAllByRole("button", { name: "Reveal" })[0]);
    expect(container.querySelector(".preview-panel__ocr-text")?.textContent).toBe(text);
    expect(onRevealChange).toHaveBeenLastCalledWith(image.id, null);
  });
});

describe("PreviewPanel code and copy", () => {
  it("renders Windows code lines once and keeps the original clip for copying", async () => {
    const { detectContentType } = await import("../../lib/content-detect");
    vi.mocked(detectContentType).mockReturnValueOnce("code");
    const content = "const a = 1;\r\nconst b = 2;\r";
    const onCopy = vi.fn();
    const { container, getByRole } = render(
      <PreviewPanel item={{ ...textItem, content }} onClose={vi.fn()} onCopy={onCopy} />,
    );
    expect(
      [...container.querySelectorAll(".preview-panel__code-line")].map((l) => l.textContent),
    ).toEqual(["const a = 1;", "const b = 2;", ""]);
    fireEvent.click(getByRole("button", { name: "Copy" }));
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ content }));
  });

  it("highlights JSON without the language model and numbers lines outside the text", async () => {
    const { detectContentType } = await import("../../lib/content-detect");
    const { detectLanguage } = await import("../../lib/lang-detect");
    vi.mocked(detectLanguage).mockClear();
    vi.mocked(detectContentType).mockReturnValue("json");
    const item = makeEntry(7, { content: '{\n  "a": 1\n}' });
    const { container, findByText } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
    await findByText("JSON");
    await vi.waitFor(() => expect(container.querySelector(".hljs-attr")).not.toBeNull());
    expect(detectLanguage).not.toHaveBeenCalled();
    const lines = container.querySelectorAll(".preview-panel__code-line");
    expect(
      [...lines].map((l) => l.querySelector('[aria-hidden="true"]')?.getAttribute("data-line")),
    ).toEqual(["1", "2", "3"]);
    // Numbers are not text of the clip: copying lines gives only code.
    expect(lines[1].textContent).toBe('  "a": 1');
    vi.mocked(detectContentType).mockReturnValue("plain");
  });

  it("keeps all 2,000 log lines in a single unhighlighted column", async () => {
    document.documentElement.dir = "rtl";
    const { detectContentType } = await import("../../lib/content-detect");
    const { detectLanguage } = await import("../../lib/lang-detect");
    vi.mocked(detectContentType).mockReturnValueOnce("code");
    vi.mocked(detectLanguage).mockClear();
    const content = "log entry\n".repeat(1999) + "end";
    const { container } = render(
      <PreviewPanel item={makeEntry(7, { content })} onClose={vi.fn()} />,
    );
    await act(async () => {});
    expect(detectLanguage).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".preview-panel__code-line")).toHaveLength(1);
    expect(container.querySelector(".preview-panel__body")).toHaveAttribute("dir", "ltr");
    expect(container.querySelector("code")?.textContent).toBe(content);
    expect(
      container.querySelector("[data-line]")?.getAttribute("data-line")?.split("\n"),
    ).toHaveLength(2000);
    fireEvent.click(within(container).getByRole("button", { name: "Wrap" }));
    expect(container.querySelector("code")?.textContent).toBe(content);
    expect(container.querySelector("code")?.childElementCount).toBe(0);
    expect(container.querySelector("pre")).toHaveClass("preview-panel__text--wrap");
  });

  it("skips formatting and highlighting oversized JSON", async () => {
    const { detectContentType } = await import("../../lib/content-detect");
    vi.mocked(detectContentType).mockReturnValueOnce("json");
    const content = JSON.stringify({ text: "x".repeat(110_000) });
    const { container, queryByRole } = render(
      <PreviewPanel item={makeEntry(7, { content })} onClose={vi.fn()} />,
    );
    await act(async () => {});
    expect(queryByRole("button", { name: "Formatted" })).toBeNull();
    expect(container.querySelector(".hljs-attr")).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe(content);
  });

  it("samples code for language detection and skips expensive auto-detection on a miss", async () => {
    const { detectContentType } = await import("../../lib/content-detect");
    const { detectLanguage } = await import("../../lib/lang-detect");
    const hljs = (await import("highlight.js/lib/common")).default;
    const auto = vi.spyOn(hljs, "highlightAuto");
    vi.mocked(detectContentType).mockReturnValueOnce("code");
    vi.mocked(detectLanguage).mockResolvedValueOnce("");
    const content = "example log entry ".repeat(500);
    render(<PreviewPanel item={makeEntry(7, { content })} onClose={vi.fn()} />);
    await vi.waitFor(() => expect(detectLanguage).toHaveBeenCalledWith(content.slice(0, 4096)));
    expect(auto).not.toHaveBeenCalled();
    auto.mockRestore();
  });

  it.each([
    [1, 2],
    [9, 2],
    [99, 2],
    [100, 3],
    [1000, 4],
  ])(
    "reserves the same %i-line gutter across wrapped and unwrapped code",
    async (count, digits) => {
      const { detectContentType } = await import("../../lib/content-detect");
      vi.mocked(detectContentType).mockReturnValueOnce("code");
      const item = makeEntry(8, { content: "const a = 1;" + "\n".repeat(count - 1) });
      const { container, getByRole } = render(<PreviewPanel item={item} onClose={vi.fn()} />);
      const code = container.querySelector("pre")!;
      expect(code.style.getPropertyValue("--gutter-digits")).toBe(String(digits));
      const wrap = getByRole("button", { name: "Wrap" });
      fireEvent.click(wrap);
      expect(wrap).toHaveAttribute("aria-pressed", "true");
      expect(code).toHaveClass("preview-panel__text--wrap");
      expect(code.style.getPropertyValue("--gutter-digits")).toBe(String(digits));
    },
  );

  it("copies only the selected part on Ctrl+C", async () => {
    const copy = vi.spyOn(pasteModule, "copyToClipboard").mockResolvedValue();
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    const text = container.querySelector(".preview-panel__text")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 8);
    range.setEnd(text, 12);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.keyDown(window, { code: "KeyC", key: "c", ctrlKey: true });
    await vi.waitFor(() => expect(copy).toHaveBeenCalled());
    expect(copy.mock.calls[0][0].content).toBe("text");
    window.getSelection()!.removeAllRanges();
    copy.mockRestore();
  });
});

describe("PreviewPanel sensitive clips", () => {
  const secret = "api_token=tkn_" + "aZ3kQ9xW".repeat(5);
  const item = makeEntry(11, { content: secret });

  it.each(["ltr", "rtl"])("wraps Tab from More when it is the last control (%s)", (dir) => {
    document.documentElement.dir = dir;
    const { getByRole, queryByRole } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onStar={vi.fn()} />,
    );
    fireEvent.click(getByRole("button", { name: "More actions" }));
    const star = getByRole("menuitem", { name: "Star" });
    expect(star).toHaveFocus();
    expect(fireEvent.keyDown(star, { key: "Tab" })).toBe(false);
    expect(queryByRole("menu")).toBeNull();
    expect(getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("masks a likely credential until Reveal, keeps Copy, and blocks Transform", () => {
    const onCopy = vi.fn();
    const onTransform = vi.fn();
    const { container, getByRole, getAllByRole } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onCopy={onCopy} onTransform={onTransform} />,
    );
    expect(container.textContent).not.toContain("tkn_");
    expect(container.textContent).toContain("Sensitive content");
    expect(container.querySelector(".preview-panel__body")).not.toHaveAttribute("tabindex");
    expect(getByRole("button", { name: "Transform" })).toBeDisabled();
    fireEvent.click(getByRole("button", { name: "Copy" }));
    expect(onCopy).toHaveBeenCalledWith(item);
    fireEvent.click(getAllByRole("button", { name: "Reveal" })[0]);
    expect(container.textContent).toContain(secret);
    expect(getByRole("region", { name: "Text" })).toHaveAttribute("tabindex", "0");
    expect(getByRole("button", { name: "Hide" })).toBeInTheDocument();
  });

  it("masks again on the next clip and when the window is hidden", async () => {
    const { listen } = await import("@tauri-apps/api/event");
    const handlers: Record<string, () => void> = {};
    vi.mocked(listen).mockImplementation(async (name, cb) => {
      handlers[name] = cb as () => void;
      return () => {};
    });
    const onRevealChange = vi.fn();
    const { container, getAllByRole, rerender } = render(
      <PreviewPanel item={item} onClose={vi.fn()} onRevealChange={onRevealChange} />,
    );
    fireEvent.click(getAllByRole("button", { name: "Reveal" })[0]);
    expect(onRevealChange).toHaveBeenLastCalledWith(11, null);
    rerender(
      <PreviewPanel item={{ ...item, id: 12 }} onClose={vi.fn()} onRevealChange={onRevealChange} />,
    );
    expect(container.textContent).not.toContain("tkn_");
    expect(onRevealChange).toHaveBeenLastCalledWith(null, 12);
    fireEvent.click(getAllByRole("button", { name: "Reveal" })[0]);
    await act(async () => {});
    act(() => handlers["window-hidden"]());
    expect(container.textContent).not.toContain("tkn_");
    vi.mocked(listen).mockReset();
    vi.mocked(listen).mockResolvedValue(() => {});
  });

  it("never renders the next clip's credential, also not for one frame", () => {
    const other = makeEntry(12, { content: "api_token=tkn_" + "Q7ZK2M4X".repeat(5) });
    const { container, getAllByRole, rerender } = render(
      <PreviewPanel item={item} onClose={vi.fn()} />,
    );
    fireEvent.click(getAllByRole("button", { name: "Reveal" })[0]);
    const seen: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        seen.push(r.target.textContent ?? "");
        r.addedNodes.forEach((n) => seen.push(n.textContent ?? ""));
      }
    });
    observer.observe(container, { subtree: true, childList: true, characterData: true });
    rerender(<PreviewPanel item={other} onClose={vi.fn()} />);
    const records = observer.takeRecords();
    for (const r of records) {
      seen.push(r.target.textContent ?? "");
      r.addedNodes.forEach((n) => seen.push(n.textContent ?? ""));
    }
    observer.disconnect();
    expect(seen.join("|")).not.toContain("Q7ZK2M4X");
  });

  it("does not mask ordinary text", () => {
    const { container } = render(<PreviewPanel item={textItem} onClose={vi.fn()} />);
    expect(container.textContent).not.toContain("Sensitive content");
  });
});
