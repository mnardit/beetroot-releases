import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, fireEvent, act } from "@testing-library/react";
import { ContextMenuList, ContextMenuItem } from "../ContextMenuList";
import { ContextMenu } from "../ContextMenu";
import { makeEntry } from "../../test/fixtures";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import { rememberSourceExe, resetKnownAppsForTests } from "../../lib/knownApps";
import type { AIConfig } from "../../lib/openai";
import { openUrl } from "@tauri-apps/plugin-opener";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const textItem = makeEntry(1, { content: "test content" });

const imageItem = makeEntry(2, {
  content_type: "image",
  image_path: "/images/abc.png",
});

function renderMenu(overrides: Partial<Parameters<typeof ContextMenu>[0]> = {}) {
  const props = {
    x: 100,
    y: 200,
    item: textItem,
    onClose: vi.fn(),
    onError: vi.fn(),
    onCopy: vi.fn(),
    onStar: vi.fn(),
    onDelete: vi.fn(),
    onPreview: vi.fn(),
    onShowInExplorer: vi.fn(),
    onTransform: vi.fn(),
    ...overrides,
  };
  const result = render(<ContextMenu {...props} />);
  return { ...result, props };
}

describe("ContextMenu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    document.documentElement.dir = "ltr";
    vi.useRealTimers();
    resetKnownAppsForTests();
  });

  it.each(["ltr", "rtl"])("positions and navigates menus in %s", (dir) => {
    document.documentElement.dir = dir;
    const rtl = dir === "rtl";
    const { getByRole, queryByRole } = render(
      <ContextMenuList label="Actions" x={300} y={100} onClose={vi.fn()}>
        <ContextMenuItem
          label="More"
          icon={null}
          submenu={<ContextMenuItem label="Child" icon={null} />}
        />
      </ContextMenuList>,
    );
    const root = getByRole("menu", { name: "Actions" });
    const trigger = getByRole("menuitem", { name: "More" });
    trigger.getBoundingClientRect = () => new DOMRect(200, 120, 100, 30);
    fireEvent.keyDown(trigger, { key: rtl ? "ArrowLeft" : "ArrowRight" });
    const submenu = getByRole("menu", { name: "More" });
    Object.defineProperty(root, "offsetWidth", { value: 100 });
    Object.defineProperty(submenu, "offsetWidth", { value: 80 });
    fireEvent.resize(window);
    expect(root.style.left).toBe(rtl ? "200px" : "300px");
    expect(submenu.style.left).toBe(rtl ? "120px" : "300px");
    const child = getByRole("menuitem", { name: "Child" });
    expect(child).toHaveFocus();
    fireEvent.keyDown(child, { key: rtl ? "ArrowRight" : "ArrowLeft" });
    expect(queryByRole("menu", { name: "More" })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("renders copy, pin, preview, transform, delete for text items", () => {
    const { container } = renderMenu();
    const items = container.querySelectorAll("[role^='menuitem']");
    expect(items.length).toBe(5); // copy, pin, preview, transform, delete
  });

  it("moves a single tab stop, wraps, and activates the keyboard target", () => {
    const { getByRole, container, props } = renderMenu({ item: { ...textItem, starred: true } });
    expect(getByRole("menu", { name: "Clip actions" })).toBeInTheDocument();
    const copy = getByRole("menuitem", { name: "Copy" });
    const star = getByRole("menuitem", { name: "Unstar" });
    expect(copy).toHaveFocus();
    expect(copy).toHaveAttribute("aria-keyshortcuts", "Control+C");
    expect(copy.querySelector("kbd")).toHaveAttribute("aria-hidden", "true");
    expect(copy.querySelector("kbd")).toHaveClass("kbd--plain");
    fireEvent.keyDown(copy, { key: "ArrowDown" });
    expect(star).toHaveFocus();
    fireEvent.keyDown(star, { key: "Home" });
    expect(copy).toHaveFocus();
    fireEvent.keyDown(copy, { key: "ArrowUp" });
    const last = getByRole("menuitem", { name: "Delete" });
    expect(last).toHaveFocus();
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    fireEvent.keyDown(last, { key: "ArrowDown" });
    expect(copy).toHaveFocus();
    fireEvent.keyDown(copy, { key: "End" });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: "Enter", isComposing: true });
    expect(props.onDelete).not.toHaveBeenCalled();
    fireEvent.keyDown(last, { key: "Enter" });
    expect(props.onDelete).toHaveBeenCalledOnce();
  });

  it("keeps one tab stop and navigates from the menu container", () => {
    const { getByRole, container } = renderMenu();
    const menu = getByRole("menu");
    menu.focus();
    expect(menu.tabIndex).toBe(-1);
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(getByRole("menuitem", { name: "Delete" })).toHaveFocus();
    menu.focus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(getByRole("menuitem", { name: "Copy" })).toHaveFocus();
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it("closes on Tab and restores focus to the trigger on unmount", () => {
    const trigger = render(<button>Clip</button>).getByRole("button");
    trigger.focus();
    const { getByRole, props, unmount } = renderMenu();
    const copy = getByRole("menuitem", { name: "Copy" });
    expect(copy).toHaveFocus();
    expect(fireEvent.keyDown(copy, { key: "Tab" })).toBe(true);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalledOnce();
    unmount();
    expect(trigger).toHaveFocus();
  });

  it("keeps the menu open when pressing the portaled tooltip", () => {
    const { getByRole, getByText, props } = renderMenu();
    Object.defineProperty(getByText("Copy"), "scrollWidth", { value: 100 });
    fireEvent.mouseEnter(getByRole("menuitem", { name: "Copy" }));
    act(() => vi.advanceTimersByTime(500));
    fireEvent.mouseDown(getByRole("tooltip"));
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("skips disabled actions and returns focus when leaving a submenu", () => {
    const close = vi.fn();
    const { getByText } = render(
      <ContextMenuList label="Actions" onClose={close}>
        <ContextMenuItem label="Unavailable" icon={null} disabled />
        <ContextMenuItem
          label="More"
          icon={null}
          submenu={<ContextMenuItem label="Child" icon={null} />}
        />
      </ContextMenuList>,
    );
    const more = getByText("More").closest("button")!;
    expect(more).toHaveFocus();
    fireEvent.keyDown(more, { key: "ArrowDown" });
    expect(more).toHaveFocus();
    fireEvent.keyDown(more, { key: "ArrowRight" });
    const child = getByText("Child").closest("button")!;
    expect(child).toHaveFocus();
    fireEvent.keyDown(child, { key: "ArrowLeft" });
    expect(more).toHaveFocus();
    fireEvent.keyDown(more, { key: "ArrowRight" });
    fireEvent.keyDown(getByText("Child"), { key: "Escape" });
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(more, { key: "ArrowRight" });
    act(() => {
      expect(closeTopEscapeLayer()).toBe(true);
    });
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(close).not.toHaveBeenCalled();
  });

  it("keeps a scrollable menu inside the inset after a resize to 320 by 240", () => {
    const { getByRole } = renderMenu({ x: 315, y: 239 });
    const menu = getByRole("menu");
    menu.style.setProperty("--sp-8", "8px");
    Object.defineProperties(menu, { offsetWidth: { value: 222 }, offsetHeight: { value: 208 } });
    vi.stubGlobal("innerWidth", 320);
    vi.stubGlobal("innerHeight", 240);
    try {
      fireEvent.resize(window);
      expect(menu.style.left).toBe("90px");
      expect(menu.style.top).toBe("24px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("opens the full URL even when search returned just its prefix", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    const content = "https://example.com/?q=" + "a".repeat(600);
    vi.mocked(invoke).mockResolvedValueOnce({ ...textItem, content });
    const { getByText } = renderMenu({ item: { ...textItem, content: content.slice(0, 200) } });
    await act(async () => fireEvent.click(getByText("Open in browser")));
    expect(openUrl).toHaveBeenCalledWith(content);
  });

  it("reports failure to open a URL", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    const item = { ...textItem, content: "https://example.com" };
    vi.mocked(invoke).mockResolvedValueOnce(item);
    vi.mocked(openUrl).mockRejectedValueOnce(new Error("failed"));
    const { getByText, props } = renderMenu({ item });
    await act(async () => fireEvent.click(getByText("Open in browser")));
    expect(props.onError).toHaveBeenCalledWith("Could not load the full clip. Try again.");
  });

  it("shows Copy as first menu item", () => {
    const { container } = renderMenu();
    const firstItem = container.querySelector("[role^='menuitem']")!;
    expect(firstItem.textContent).toContain("Copy");
  });

  it("shows unpin label for starred items", () => {
    const { container } = renderMenu({ item: { ...textItem, starred: true } });
    const items = container.querySelectorAll("[role^='menuitem']");
    expect(items[1].textContent).toContain("Unstar");
  });

  it("shows pin label for unpinned items", () => {
    const { container } = renderMenu();
    const items = container.querySelectorAll("[role^='menuitem']");
    expect(items[1].textContent).toContain("Star");
  });

  it("calls onCopy and onClose when copy is clicked", () => {
    const { container, props } = renderMenu();
    const copyBtn = container.querySelector("[role^='menuitem']")!;
    fireEvent.click(copyBtn);
    expect(props.onCopy).toHaveBeenCalledWith(textItem);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("calls onStar and onClose when star is clicked", () => {
    const { container, props } = renderMenu();
    const items = container.querySelectorAll("[role^='menuitem']");
    fireEvent.click(items[1]); // pin is second after copy
    expect(props.onStar).toHaveBeenCalledWith(1, true);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("calls onDelete and onClose when delete is clicked", () => {
    const { container, props } = renderMenu();
    const buttons = container.querySelectorAll("[role^='menuitem']");
    const deleteBtn = buttons[buttons.length - 1];
    fireEvent.click(deleteBtn);
    expect(props.onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalled();
  });

  it.each([
    ["Preview", "onPreview"],
    ["Transform", "onTransform"],
    ["Tags…", "onEditTags"],
  ] as const)("hands focus to %s without a delayed close", (name, action) => {
    const search = render(<input className="search-input" />).getByRole("textbox");
    search.focus();
    const { getByRole, props, unmount } = renderMenu({ onEditTags: vi.fn() });
    fireEvent.click(getByRole("menuitem", { name }));
    expect(props[action]).toHaveBeenCalledWith(textItem);
    expect(props.onClose).toHaveBeenCalledOnce();
    unmount();
    expect(search).not.toHaveFocus();
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("leaves focus on the outside click target during the exit animation", () => {
    const { getByRole } = render(
      <>
        <button>Clip</button>
        <input />
      </>,
    );
    getByRole("button").focus();
    const menu = renderMenu();
    const input = getByRole("textbox");
    fireEvent.mouseDown(input);
    input.focus();
    act(() => vi.advanceTimersByTime(100));
    menu.unmount();
    expect(input).toHaveFocus();
  });

  it("cancels a pending close when unmounted", () => {
    const { props, unmount } = renderMenu();
    fireEvent.keyDown(document, { key: "Escape" });
    unmount();
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("opens only image clips in the viewer and closes the menu", () => {
    const onOpenInViewer = vi.fn();
    const text = renderMenu({ onOpenInViewer });
    expect(text.queryByText("Open in viewer")).toBeNull();
    text.unmount();
    const { getByRole, props } = renderMenu({ item: imageItem, onOpenInViewer });
    fireEvent.click(getByRole("menuitem", { name: "Open in viewer" }));
    expect(onOpenInViewer).toHaveBeenCalledWith(imageItem);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("shows Show in Explorer for image items", () => {
    const { container } = renderMenu({ item: imageItem, onOcr: vi.fn() });
    const items = container.querySelectorAll("[role^='menuitem']");
    // image: copy, pin, preview, transform, show in explorer, OCR, delete
    expect(items.length).toBe(7);
    const texts = Array.from(items).map((i) => i.textContent);
    expect(texts.some((t) => t?.includes("Explorer"))).toBe(true);
  });

  it("shows transform for image items", () => {
    const { container } = renderMenu({ item: imageItem });
    const texts = Array.from(container.querySelectorAll("[role^='menuitem']")).map(
      (i) => i.textContent,
    );
    expect(texts.some((t) => t?.includes("Transform"))).toBe(true);
  });

  it("shows OCR button for image items and calls onOcr", () => {
    const onOcr = vi.fn();
    const { container, props } = renderMenu({ item: imageItem, onOcr });
    const items = container.querySelectorAll("[role^='menuitem']");
    const texts = Array.from(items).map((i) => i.textContent);
    expect(texts.some((t) => t?.includes("OCR"))).toBe(true);
    const ocrBtn = Array.from(items).find((i) => i.textContent?.includes("OCR"))!;
    fireEvent.click(ocrBtn);
    expect(onOcr).toHaveBeenCalledWith(imageItem);
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("hides OCR button for text items", () => {
    const { container } = renderMenu({ onOcr: vi.fn() });
    const texts = Array.from(container.querySelectorAll("[role^='menuitem']")).map(
      (i) => i.textContent,
    );
    expect(texts.some((t) => t?.includes("OCR"))).toBe(false);
  });

  it("closes on Escape even after focus has left the menu", () => {
    const { getByRole, props } = renderMenu();
    getByRole("menuitem", { name: "Copy" }).blur();
    expect(document.body).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    act(() => vi.advanceTimersByTime(100));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("renders AI quick-access prompts when provided", () => {
    const prompts = [
      { id: "p1", name: "Summarize", prompt: "Summarize this", quickAccess: true },
      { id: "p2", name: "Fix grammar", prompt: "Fix grammar", quickAccess: true },
    ];
    const { container } = renderMenu({
      quickAccessPrompts: prompts,
      aiConfig: {
        provider: "openai" as const,
        hasKey: { openai: true, gemini: false, anthropic: false, deepseek: false },
        openaiModel: "gpt-6-luna" as const,

        geminiModel: "gemini-3.5-flash-lite" as const,

        anthropicModel: "claude-haiku-5-5" as const,

        deepseekModel: "deepseek-flash" as const,
        localEndpoint: "",
        localModel: "",
      },
      submitJob: vi.fn().mockResolvedValue(1),
    });

    const items = container.querySelectorAll("[role^='menuitem']");
    const texts = Array.from(items).map((i) => i.textContent);
    expect(texts.some((t) => t?.includes("Summarize"))).toBe(true);
    expect(texts.some((t) => t?.includes("Fix grammar"))).toBe(true);
  });

  describe("AI prompts and sensitive clips", () => {
    // Model ids do not matter here; only the provider and its key do.
    const aiConfig = {
      provider: "openai" as const,
      hasKey: { openai: true, gemini: false, anthropic: false, deepseek: false },
      localEndpoint: "",
      localModel: "",
    } as unknown as AIConfig;
    const prompts = [{ id: "p1", name: "Summarize", prompt: "Summarize this", quickAccess: true }];
    const secret = "password=" + "aZ3kQ9xW".repeat(2);

    it("offers no AI prompt for a masked clip", () => {
      const { container } = renderMenu({
        item: { ...textItem, content: secret },
        quickAccessPrompts: prompts,
        aiConfig,
        submitJob: vi.fn(),
      });
      expect(container.textContent).not.toContain("Summarize");
    });

    it("does not send a clip whose full text is sensitive past the list's preview", async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      vi.mocked(invoke).mockResolvedValueOnce({
        ...textItem,
        content: "x".repeat(300) + "\n" + secret,
      });
      const submitJob = vi.fn().mockResolvedValue(1);
      const { container, props } = renderMenu({
        item: { ...textItem, content: "x".repeat(200) },
        quickAccessPrompts: prompts,
        aiConfig,
        submitJob,
      });
      const button = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Summarize"),
      )!;
      await act(async () => {
        fireEvent.click(button);
      });
      expect(submitJob).not.toHaveBeenCalled();
      expect(props.onError).toHaveBeenCalled();
    });
  });

  it("does not render AI prompts without a saved key", () => {
    const prompts = [{ id: "p1", name: "Summarize", prompt: "Summarize this", quickAccess: true }];
    const { container } = renderMenu({
      quickAccessPrompts: prompts,
      aiConfig: {
        provider: "openai" as const,
        hasKey: { openai: false, gemini: false, anthropic: false, deepseek: false },
        openaiModel: "gpt-6-luna" as const,

        geminiModel: "gemini-3.5-flash-lite" as const,

        anthropicModel: "claude-haiku-5-5" as const,

        deepseekModel: "deepseek-flash" as const,
        localEndpoint: "",
        localModel: "",
      },
      submitJob: vi.fn().mockResolvedValue(1),
    });

    const texts = Array.from(container.querySelectorAll("[role^='menuitem']")).map(
      (i) => i.textContent,
    );
    expect(texts.some((t) => t?.includes("Summarize"))).toBe(false);
  });

  it("offers to stop saving clips from the clip's app", () => {
    const onExcludeApp = vi.fn();
    const onClose = vi.fn();
    const { container } = renderMenu({
      item: { ...textItem, source_app: "Code.exe" },
      onExcludeApp,
      onClose,
    });
    const button = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Don't save clips from VS Code",
    )!;
    const row = button.parentElement!;
    expect(row.previousElementSibling).toHaveAttribute("role", "separator");
    expect(row.nextElementSibling).toHaveAttribute("role", "separator");
    fireEvent.click(button);
    expect(onExcludeApp).toHaveBeenCalledWith("Code.exe", "Code.exe");
  });

  it("excludes the program file behind an app inside a runtime and names it", () => {
    rememberSourceExe("Dictation Client", "python.exe");
    const onExcludeApp = vi.fn();
    const { container } = renderMenu({
      item: { ...textItem, source_app: "Dictation Client" },
      onExcludeApp,
    });
    const button = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Don't save clips from Dictation Client (python.exe)",
    )!;
    fireEvent.click(button);
    expect(onExcludeApp).toHaveBeenCalledWith("python.exe", "Dictation Client");
  });

  it.each([
    ["Beetroot", "portable.exe"],
    ["BEETROOT.exe", "BEETROOT.exe"],
    ["Old name", "beetroot.exe"],
  ])("never offers to exclude Beetroot for source %s", (source, exe) => {
    rememberSourceExe(source, exe);
    const { container } = renderMenu({
      item: { ...textItem, source_app: source },
      onExcludeApp: vi.fn(),
    });
    expect(container.textContent).not.toContain("Don't save clips from");
  });

  it("has no exclude action when the app is already excluded", () => {
    const { container } = renderMenu({
      item: { ...textItem, source_app: "Code.exe" },
      onExcludeApp: vi.fn(),
      excludedApps: ["code.EXE"],
    });
    expect(container.textContent).not.toContain("Don't save clips from");
  });

  it("names the app with its OS name when the built-in list has none", () => {
    const { container } = renderMenu({
      item: { ...textItem, source_app: "olk.exe" },
      onExcludeApp: vi.fn(),
      appIcons: { "olk.exe": { displayName: "Outlook", iconBase64: null } },
    });
    expect(container.textContent).toContain("Don't save clips from Outlook");
  });

  it("has no exclude action when the program file of a source is not known", () => {
    const { container } = renderMenu({
      item: { ...textItem, source_app: "Old Wrapper Tool" },
      onExcludeApp: vi.fn(),
    });
    expect(container.textContent).not.toContain("Don't save clips from");
  });

  it("has no exclude action without a source app or for AI results", () => {
    const onExcludeApp = vi.fn();
    const plain = renderMenu({ onExcludeApp });
    expect(plain.container.textContent).not.toContain("Don't save clips from");
    plain.unmount();
    const ai = renderMenu({ item: { ...textItem, source_app: "AI" }, onExcludeApp });
    expect(ai.container.textContent).not.toContain("Don't save clips from");
  });

  it("shows Tags with the Alt+G hint and calls onEditTags", () => {
    const onEditTags = vi.fn();
    const { getByText } = renderMenu({ onEditTags });
    const item = getByText("Tags…").closest("button")!;
    expect(item.textContent).toContain("Alt+G");
    fireEvent.click(item);
    expect(onEditTags).toHaveBeenCalledWith(textItem);
  });

  it("hides Tags when no handler is given", () => {
    const { container } = renderMenu();
    expect(container.textContent).not.toContain("Tags…");
  });
});
