import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, within, fireEvent, cleanup } from "@testing-library/react";
import { createRef } from "react";
import userEvent from "@testing-library/user-event";
import App from "../../App";
import { useAppState } from "../../hooks/useAppState";
import { activateWindow } from "../../lib/tauri";
import { consumeExpectedFocus } from "../../lib/activation";
import { makeEntry, defaultSettings } from "../../test/fixtures";
import { createTranslator } from "../../lib/i18n";

vi.mock("../../hooks/useAppState");

vi.mock("../../lib/tauri", async () => {
  const actual = await vi.importActual<typeof import("../../lib/tauri")>("../../lib/tauri");
  return {
    ...actual,
    activateWindow: vi.fn().mockResolvedValue(undefined),
  };
});

// Returns a complete state shape matching `useAppState`'s return type. Each
// test spreads this and overrides only the fields it cares about.
function defaultMockAppState() {
  const t = createTranslator("en");
  return {
    // Search
    query: "",
    setQuery: vi.fn(),
    searchRef: createRef<HTMLInputElement>(),
    searchMode: "fuzzy" as const,
    setSearchMode: vi.fn(),
    regexError: null,

    // Items & filtering
    loading: false as const,
    filtered: [],
    matchMap: new Map(),
    titleMatchMap: new Map(),
    noteMatchMap: new Map(),
    filters: ["all", "starred", "text"],
    typeFilter: "all" as const,
    setTypeFilter: vi.fn(),
    filterCounts: { all: 0, starred: 0, text: 0, image: 0, notes: 0 },
    appIcons: {},
    appFilter: null,
    setAppFilter: vi.fn(),
    appCounts: {},
    appLastUsed: {},
    tagFilter: null,
    setTagFilter: vi.fn(),
    tagCounts: {},
    selectedIndex: 0,
    setSelectedIndex: vi.fn(),

    // Overlays
    showSettings: false,
    setShowSettings: vi.fn(),
    previewItem: null,
    setPreviewItem: vi.fn(),
    transformItem: null,
    setTransformItem: vi.fn(),
    contextMenu: null,
    setContextMenu: vi.fn(),
    tagEditorItems: null,
    pendingDelete: null,
    answerPendingDelete: vi.fn(),
    setTagEditorItems: vi.fn(),
    showShortcuts: false,
    setShowShortcuts: vi.fn(),
    onboardingVisible: false,
    setOnboardingVisible: vi.fn(),
    markOnboardingDone: vi.fn(),

    // Item state
    newItemId: null,
    pastingItemId: null,
    multiSelected: new Set<number>(),
    setMultiSelected: vi.fn(),
    monitorPaused: false,
    setMonitorPaused: vi.fn(),
    isNoFocus: false,

    // Settings
    aiConfig: {
      provider: "openai",
      hasKey: { openai: false, gemini: false, anthropic: false, deepseek: false },
      openaiModel: "gpt-6-luna",
      geminiModel: "gemini-3.5-flash-lite",
      anthropicModel: "claude-haiku-5-5",
      deepseekModel: "deepseek-flash",
      localEndpoint: "",
      localModel: "",
    },
    keyStatuses: { openai: false, gemini: false, anthropic: false, deepseek: false },
    keysReady: true,
    keysError: false,
    refreshKeyStatuses: vi.fn().mockResolvedValue(undefined),
    retryKeyMigration: vi.fn(),
    settings: defaultSettings(),
    handleSaveSettings: vi.fn(),

    // Callbacks
    handleSelect: vi.fn(),
    handleCopyToClipboard: vi.fn(),
    handleDelete: vi.fn(),
    handleStar: vi.fn(),
    handlePreview: vi.fn(),
    handleTransform: vi.fn(),
    handleApplyTransform: vi.fn(),
    submitJob: vi.fn(),
    handleItemContextMenu: vi.fn(),
    handleShowInExplorer: vi.fn(),
    handleOcr: vi.fn(),
    handlePreviewOcr: vi.fn(),
    handlePreviewStar: vi.fn(),
    handlePreviewReveal: vi.fn(),
    handlePreviewPasteAlternate: vi.fn(),
    handlePreviewDelete: vi.fn(),
    handlePreviewAction: vi.fn(),
    handleUpdateNote: vi.fn(),
    handleToggleMultiSelect: vi.fn(),
    handleEditTags: vi.fn(),
    handleEditSelectedTags: vi.fn(),
    showTagHint: false,
    tagFilterOpenSignal: 0,
    tagColors: new Map(),
    handleOpenTagFromSettings: vi.fn(),
    handleEditPreviewTags: vi.fn(),
    handleTagsChanged: vi.fn(),
    handleFilterByTag: vi.fn(),
    refreshList: vi.fn(),
    handleBatchDelete: vi.fn(),
    handleBatchCopy: vi.fn(),
    handleTogglePin: vi.fn(),
    handleToggleFollowCursor: vi.fn(),

    // i18n & toast
    t,
    showError: vi.fn(),

    // Updater
    updater: {
      status: { state: "idle" as const },
      checkForUpdates: vi.fn(),
      downloadAndInstall: vi.fn(),
      restartApp: vi.fn(),
      dismiss: vi.fn(),
      storeBuild: false,
    },
  };
}

function setMockState(overrides: Record<string, unknown> = {}) {
  vi.mocked(useAppState).mockReturnValue({
    ...defaultMockAppState(),
    ...overrides,
  } as unknown as ReturnType<typeof useAppState>);
}

describe("App composition", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    setMockState();
  });

  it("replaces stale results with one described regex correction and preserves editing", () => {
    const filtered = [makeEntry(1)];
    setMockState({ query: "(", searchMode: "regex", filtered });
    const { container, rerender } = render(<App />);
    const ui = within(container);
    const input = ui.getByRole("combobox") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(1, 1);
    setMockState({ query: "(", searchMode: "regex", filtered, regexError: "Unterminated group" });
    rerender(<App />);
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(1);
    expect(input).not.toHaveAttribute("aria-activedescendant");
    expect(ui.queryByRole("listbox")).toBeNull();
    expect(ui.getByRole("alert")).toHaveTextContent("Unclosed group Add a closing parenthesis.");
    expect(container.querySelector(".empty-state")).toHaveTextContent("Add a closing parenthesis.");
    expect(ui.queryByText("No matching clips")).toBeNull();
    expect(container.querySelector(".footer__hint")).toBeEmptyDOMElement();
    expect(ui.queryByText(/found/)).toBeNull();
  });

  it("repeats a clipped reason in full without creating a second alert", () => {
    let room = 84;
    const client = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.matches("#search-error [data-tooltip-label]") ? room : 0;
      });
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.matches("#search-error [data-tooltip-label]") ? 180 : 0;
      });
    try {
      setMockState({ query: "[", searchMode: "regex", regexError: "Unterminated character class" });
      const { container, rerender } = render(<App />);
      const ui = within(container);
      const repeated = container.querySelector(".empty-state__reason")!;
      expect(repeated).toHaveTextContent("Unclosed character class");
      expect(repeated).not.toHaveAttribute("hidden");
      expect(ui.getByRole("combobox")).toHaveAccessibleDescription(
        "Unclosed character class Add a closing bracket.",
      );
      expect(ui.getAllByRole("alert")).toHaveLength(1);
      room = 180;
      setMockState({ query: "(", searchMode: "regex", regexError: "Unterminated group" });
      rerender(<App />);
      expect(repeated).toHaveAttribute("hidden");
      expect(container.querySelector(".empty-state")).toHaveTextContent(
        "Add a closing parenthesis.",
      );
    } finally {
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  it("moves the keyboard target on a row click and leaves it alone on hover", () => {
    const setSelectedIndex = vi.fn();
    const handleSelect = vi.fn();
    const filtered = [makeEntry(1), makeEntry(2)];
    setMockState({ filtered, setSelectedIndex, handleSelect });
    const { container } = render(<App />);
    const second = within(container).getAllByRole("option")[1];
    fireEvent.mouseMove(window);
    fireEvent.mouseEnter(second);
    expect(setSelectedIndex).not.toHaveBeenCalled();
    expect(within(container).getByRole("listbox")).toHaveAttribute(
      "aria-activedescendant",
      "clip-item-1",
    );
    fireEvent.click(second);
    expect(setSelectedIndex).toHaveBeenCalledWith(1);
    expect(handleSelect).toHaveBeenCalledWith(filtered[1]);
  });

  it("renders SearchBar at all times", () => {
    const { container } = render(<App />);
    expect(container.querySelector(".search-bar")).toBeTruthy();
  });

  it("renders EmptyState when no items are present", () => {
    const { container } = render(<App />);
    expect(container.querySelector(".empty-state")).toBeTruthy();
  });

  it("renders ClipboardList (and not EmptyState) when items present", () => {
    const item = makeEntry(1);
    setMockState({ filtered: [item] });
    const { container } = render(<App />);
    expect(container.querySelector(".empty-state")).toBeNull();
    // ClipboardList renders a virtualized list with role="list"
    expect(container.querySelector('[role="list"], .clipboard-list')).toBeTruthy();
  });

  it("describes pinned mode and keeps shortcut prose in the UI direction", () => {
    setMockState({ showSettings: true });
    const { container } = render(<App />);
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Shortcuts" }));
    const pin = ui.getByRole("group", { name: "Pin window on top" });
    expect(pin).toHaveAccessibleDescription(/screen reader/);
    expect(within(pin).getByText("Alt")).toHaveClass("kbd");
    expect(ui.getByText("None")).not.toHaveAttribute("dir");
    const recorder = within(pin).getByRole("button", { name: /Change/ });
    fireEvent.click(recorder);
    expect(recorder).not.toHaveAttribute("dir");
    fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft" });
    expect(recorder).toHaveAttribute("dir", "ltr");
    fireEvent.keyUp(recorder, { key: "Control", code: "ControlLeft" });
    expect(recorder).not.toHaveAttribute("dir");
  });

  it("links the API key field to loading and migration feedback", () => {
    setMockState({ showSettings: true, keysReady: false });
    const { container, rerender } = render(<App />);
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "AI" }));
    const key = ui.getByLabelText("API key", { selector: "input" });
    const status = ui.getByRole("status");
    const alert = ui.getByRole("alert");
    expect(status).toHaveTextContent("Loading...");
    expect(alert).toBeEmptyDOMElement();
    expect(key).toHaveAccessibleDescription("Loading...");
    setMockState({ showSettings: true, keysReady: false, keysError: true });
    rerender(<App />);
    expect(key).toHaveAttribute("aria-invalid", "true");
    expect(key).toHaveAccessibleDescription(/Could not migrate/);
    expect(ui.getByRole("alert")).toBe(alert);
    expect(alert.querySelector("svg")).toBeInTheDocument();
    expect(status).toBeEmptyDOMElement();
    setMockState({ showSettings: true, keysReady: true });
    rerender(<App />);
    expect(ui.getByRole("status")).toBe(status);
    expect(status).not.toBeEmptyDOMElement();
    expect(alert).toBeEmptyDOMElement();
  });

  it("renders Settings overlay when showSettings is true", () => {
    setMockState({ showSettings: true });
    const { container } = render(<App />);
    expect(container.querySelector(".settings")).toBeTruthy();
    // When settings are showing, the search bar (main view) should NOT render
    expect(container.querySelector(".search-bar")).toBeNull();
  });

  it("renders PreviewPanel when previewItem is set", () => {
    const item = makeEntry(1);
    setMockState({
      filtered: [item],
      previewItem: item,
    });
    const { container } = render(<App />);
    expect(container.querySelector(".preview-overlay, .preview-panel")).toBeTruthy();
  });

  it("renders ContextMenu when contextMenu state is set", () => {
    const item = makeEntry(1);
    setMockState({
      filtered: [item],
      contextMenu: { x: 100, y: 200, item },
    });
    const { container } = render(<App />);
    expect(container.querySelector(".context-menu")).toBeTruthy();
  });

  it("renders TransformMenu when transformItem is set", () => {
    const item = makeEntry(1);
    setMockState({
      filtered: [item],
      transformItem: item,
    });
    const { container } = render(<App />);
    expect(container.querySelector(".transform-menu")).toBeTruthy();
  });

  it("activates the welcome dialog on show, not at hidden startup", () => {
    vi.mocked(activateWindow).mockClear();
    setMockState({ onboardingVisible: true });
    const { container, rerender } = render(<App />);
    expect(container.querySelector(".onboarding-overlay")).toBeTruthy();
    expect(activateWindow).not.toHaveBeenCalled();
    setMockState({ onboardingVisible: true, isNoFocus: true });
    rerender(<App />);
    expect(activateWindow).toHaveBeenCalledOnce();
  });

  it("renders ShortcutsHelp overlay when showShortcuts is true", () => {
    setMockState({ showShortcuts: true });
    const { container } = render(<App />);
    expect(container.querySelector(".shortcuts-overlay, .shortcuts")).toBeTruthy();
  });

  it("renders UpdateBanner when status is non-idle and not a store build", () => {
    setMockState({
      updater: {
        status: { state: "ready" as const },
        checkForUpdates: vi.fn(),
        downloadAndInstall: vi.fn(),
        restartApp: vi.fn(),
        dismiss: vi.fn(),
        storeBuild: false,
      },
    });
    const { container } = render(<App />);
    expect(container.querySelector(".update-banner")).toBeTruthy();
  });

  it("keeps the pinned drag region above the update strip", () => {
    setMockState({
      settings: { ...defaultSettings(), windowMode: "pinned" },
      updater: { ...defaultMockAppState().updater, status: { state: "ready" } },
    });
    const { container } = render(<App />);
    const handle = container.querySelector(".popup > :first-child");
    expect(handle).toHaveAttribute("data-tauri-drag-region");
    expect(handle).toHaveAttribute("role", "presentation");
    expect(handle?.nextElementSibling).toHaveClass("update-banner");
  });

  it("does NOT render UpdateBanner when status is idle", () => {
    const { container } = render(<App />);
    expect(container.querySelector(".update-banner")).toBeNull();
  });

  it("does NOT render UpdateBanner on store builds even with non-idle status", () => {
    setMockState({
      updater: {
        status: { state: "ready" as const },
        checkForUpdates: vi.fn(),
        downloadAndInstall: vi.fn(),
        restartApp: vi.fn(),
        dismiss: vi.fn(),
        storeBuild: true,
      },
    });
    const { container } = render(<App />);
    expect(container.querySelector(".update-banner")).toBeNull();
  });

  it("activates window when SearchBar is mousedown'd", () => {
    const { container } = render(<App />);
    const searchBar = container.querySelector(".search-bar")!;
    // The wrapper around SearchBar has the onMouseDown handler
    const wrapper = searchBar.parentElement!;
    wrapper.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(activateWindow).toHaveBeenCalled();
  });

  it("activates the window and opens Settings in the same click", () => {
    const setShowSettings = vi.fn();
    setMockState({ setShowSettings });
    vi.mocked(activateWindow).mockClear();
    const { container } = render(<App />);
    (container.querySelector(".footer__settings") as HTMLButtonElement).click();
    expect(activateWindow).toHaveBeenCalledOnce();
    expect(setShowSettings).toHaveBeenCalledWith(true);
    // The focus event of this activation must not reset the view before Settings renders.
    expect(consumeExpectedFocus()).toBe(true);
  });

  it("resumes monitoring from the paused strip", () => {
    const setMonitorPaused = vi.fn();
    setMockState({ monitorPaused: true, setMonitorPaused });
    const { container } = render(<App />);
    const status = within(container)
      .getByText("Clipboard monitoring paused")
      .closest('[role="status"]') as HTMLElement;
    expect(status).toHaveTextContent("Clipboard monitoring paused");
    fireEvent.click(within(status).getByRole("button", { name: "Resume" }));
    expect(setMonitorPaused).toHaveBeenCalledWith(false);
  });

  describe("filter bar", () => {
    it.each(["ltr", "rtl"])("moves type selection in visual order (%s)", (dir) => {
      const setTypeFilter = vi.fn();
      setMockState({ typeFilter: "starred", setTypeFilter });
      const { container } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      const [all, starred, text] = within(strip).getAllByRole("button");
      try {
        document.documentElement.dir = dir;
        fireEvent.keyDown(starred, { key: dir === "rtl" ? "ArrowLeft" : "ArrowRight" });
        expect(text).toHaveFocus();
        expect(setTypeFilter).toHaveBeenLastCalledWith("text");
        fireEvent.keyDown(starred, { key: dir === "rtl" ? "ArrowRight" : "ArrowLeft" });
        expect(all).toHaveFocus();
        expect(setTypeFilter).toHaveBeenLastCalledWith("all");
      } finally {
        document.documentElement.dir = "ltr";
      }
    });

    const counts = { all: 15, starred: 0, text: 13, image: 2, notes: 0 };

    it("keeps Apps and Tags outside the scrolling type tabs", () => {
      setMockState({ filterCounts: counts, appCounts: { "code.exe": 3 }, tagCounts: { work: 2 } });
      const { container } = render(<App />);
      const tablist = within(container).getByRole("group", { name: "Clip type" });
      expect(tablist).toHaveClass("filter-bar__types");
      expect(tablist.querySelectorAll("button")).toHaveLength(3);
      const triggers = container.querySelectorAll(".app-filter__trigger .filter-bar__chip");
      expect(triggers).toHaveLength(2);
      for (const trigger of triggers) expect(tablist).not.toContainElement(trigger as HTMLElement);
    });

    it("puts each count in its own element and keeps it in the tab's name", () => {
      setMockState({ filterCounts: counts });
      const { container } = render(<App />);
      const all = within(container).getByRole("button", { name: "All, 15 clips" });
      expect(all.querySelector(".filter-bar__count")).toHaveTextContent("15");
    });

    it("shows the result count while a tag or app filter is active, without a query", () => {
      setMockState({
        filterCounts: counts,
        tagFilter: "work",
        tagCounts: { work: 2 },
        filtered: [makeEntry(1), makeEntry(2)],
      });
      const { container } = render(<App />);
      expect(within(container).getByText("2 found")).toBeInTheDocument();
    });

    it("shows no result count without a query or a tag or app filter", () => {
      setMockState({ filterCounts: counts });
      const { container } = render(<App />);
      expect(within(container).queryByText(/found/)).toBeNull();
    });

    it("does not show All as the active tab while a tag filter narrows the list", () => {
      setMockState({ filterCounts: counts, tagFilter: "work", tagCounts: { work: 2 } });
      const { container } = render(<App />);
      const all = within(container).getByRole("button", { name: "All, 15 clips" });
      expect(all).toHaveAttribute("aria-pressed", "true");
      expect(all).not.toHaveClass("filter-bar__chip--active");
    });

    it("measures filter details again when counts change and gives up counts first", () => {
      const filters = ["all", "starred", "text", "image", "notes"];
      setMockState({ filters, filterCounts: counts });
      const { container, rerender } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      const bar = strip.closest<HTMLElement>(".filter-bar")!;
      const sizes: Record<string, number> = { tight: 310, labels: 400, regular: 440, counts: 610 };
      let room = 620;
      Object.defineProperties(strip, {
        clientWidth: { get: () => room },
        scrollWidth: { get: () => sizes[bar.dataset.layout!] },
      });
      for (const [available, layout] of [
        [620, "counts"],
        [560, "regular"],
        [420, "labels"],
        [400, "labels"],
        [399, "tight"],
        [320, "tight"],
        [300, "tight"],
      ] as const) {
        room = available;
        setMockState({ filters, filterCounts: { ...counts, all: room } });
        rerender(<App />);
        expect(bar.dataset.layout).toBe(layout);
        expect(strip.nextElementSibling?.hasAttribute("hidden")).toBe(room >= 310);
        expect(within(strip).getAllByRole("button")).toHaveLength(5);
      }
    });

    it("makes room for the widest type and both arrows before shortening scope names", () => {
      const scopes = {
        appFilter: "Editor",
        appCounts: { Editor: 1 },
        tagFilter: "work",
        tagCounts: { work: 2 },
      };
      setMockState(scopes);
      const { container, rerender } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      const bar = strip.closest<HTMLElement>(".filter-bar")!;
      bar.style.setProperty("--hit-min", "24px");
      Object.defineProperties(strip, { scrollWidth: { value: 320 }, clientWidth: { value: 100 } });
      strip.querySelector("button")!.getBoundingClientRect = () => new DOMRect(0, 0, 92, 24);
      for (const label of bar.querySelectorAll(".app-filter__label")) {
        label.getBoundingClientRect = () => new DOMRect(0, 0, 56, 24);
      }
      setMockState({ ...scopes, filterCounts: counts });
      rerender(<App />);
      expect(bar.style.getPropertyValue("--scope-width")).toBe("36px");
    });

    it("shows arrows only while more chips remain, in either direction", () => {
      const { container } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      Object.defineProperties(strip, { scrollWidth: { value: 300 }, clientWidth: { value: 200 } });
      for (const left of [0, 98, -98, 99, 100, -100]) {
        fireEvent.scroll(strip, { target: { scrollLeft: left } });
        expect(strip.previousElementSibling?.hasAttribute("hidden")).toBe(Math.abs(left) === 0);
        expect(strip.nextElementSibling?.hasAttribute("hidden")).toBe(Math.abs(left) >= 100);
      }
    });

    it.each(["ltr", "rtl"])("reveals whole chips without changing selection (%s)", (dir) => {
      setMockState({ filters: ["all", "starred", "text", "image", "notes"] });
      const { container } = render(
        <>
          <style>{readFileSync("src/styles/ChoiceStrip.css", "utf8")}</style>
          <App />
        </>,
      );
      const strip = within(container).getByRole("group", { name: "Clip type" });
      strip.style.direction = dir;
      strip.style.scrollPaddingInlineStart = "20px";
      strip.getBoundingClientRect = () => new DOMRect(0, 0, 200, 40);
      Object.defineProperties(strip, { scrollWidth: { value: 300 }, clientWidth: { value: 200 } });
      const chips = within(strip).getAllByRole("button");
      const offset = dir === "rtl" ? -1 : 1;
      for (const [i, chip] of chips.entries()) {
        chip.getBoundingClientRect = () =>
          new DOMRect((dir === "rtl" ? 144 : 0) + offset * i * 57 - strip.scrollLeft, 0, 56, 32);
      }
      fireEvent.scroll(strip);
      const label = chips[3].firstElementChild!;
      expect(label).toHaveTextContent("Images");
      expect(getComputedStyle(chips[3]).opacity).not.toBe("0");
      expect(getComputedStyle(chips[3]).pointerEvents).toBe("none");
      expect(getComputedStyle(chips[3]).clipPath).toBe("inset(100%)");
      expect(chips.map((c) => c.hasAttribute("data-clipped"))).toEqual([
        false,
        false,
        false,
        true,
        true,
      ]);
      fireEvent.click(within(container).getByRole("button", { name: "Next filters" }));
      expect(chips[0]).toHaveAttribute("aria-pressed", "true");
      expect(strip.scrollLeft * offset).toBeGreaterThan(0);
      expect(chips[3]).not.toHaveAttribute("data-clipped");
      fireEvent.click(within(container).getByRole("button", { name: "Previous filters" }));
      expect(strip.scrollLeft).toBe(0);
      chips[3].focus();
      expect(chips[3]).not.toHaveAttribute("data-clipped");
      fireEvent.scroll(strip, { target: { scrollLeft: offset * 100 } });
      expect(chips.map((c) => c.hasAttribute("data-clipped"))).toEqual([
        true,
        true,
        false,
        false,
        false,
      ]);
    });

    it("keeps keyboard focus when an arrow hides and preserves the view across count changes", async () => {
      const filters = ["all", "starred", "text"];
      setMockState({ filters, filterCounts: counts });
      const { container, rerender } = render(<App />);
      const ui = within(container);
      const strip = ui.getByRole("group", { name: "Clip type" });
      strip.getBoundingClientRect = () => new DOMRect(0, 0, 120, 40);
      Object.defineProperties(strip, { scrollWidth: { value: 180 }, clientWidth: { value: 120 } });
      const chips = within(strip).getAllByRole("button");
      chips.forEach((chip, i) => {
        chip.getBoundingClientRect = () => new DOMRect(i * 60 - strip.scrollLeft, 0, 60, 32);
      });
      fireEvent.scroll(strip);
      const next = ui.getByRole("button", { name: "Next filters" });
      next.focus();
      await userEvent.keyboard("{Enter}");
      const previous = ui.getByRole("button", { name: "Previous filters" });
      expect(previous).toHaveFocus();
      expect(next).toHaveAttribute("hidden");
      expect(chips[2]).not.toHaveAttribute("data-clipped");
      setMockState({ filters, filterCounts: { ...counts, all: 99 } });
      rerender(<App />);
      expect(strip.scrollLeft).toBe(60);
      expect(chips[2]).not.toHaveAttribute("data-clipped");
      expect(previous).toHaveFocus();
      await userEvent.keyboard(" ");
      expect(previous).toHaveAttribute("hidden");
      expect(next).toHaveFocus();
      expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    });

    it.each(["ltr", "rtl"])(
      "keeps oversized chips reachable and advances past them (%s)",
      (dir) => {
        const { container } = render(<App />);
        const ui = within(container);
        const strip = ui.getByRole("group", { name: "Clip type" });
        strip.style.direction = dir;
        strip.getBoundingClientRect = () => new DOMRect(0, 0, 100, 40);
        Object.defineProperties(strip, {
          scrollWidth: { value: 300 },
          clientWidth: { value: 100 },
        });
        const chips = within(strip).getAllByRole("button");
        const sign = dir === "rtl" ? -1 : 1;
        const widths = [60, 180, 60];
        let offset = 0;
        chips.forEach((chip, i) => {
          const x = sign === 1 ? offset : 100 - offset - widths[i];
          chip.getBoundingClientRect = () => new DOMRect(x - strip.scrollLeft, 0, widths[i], 32);
          offset += widths[i];
        });
        fireEvent.scroll(strip);
        expect(chips[1]).not.toHaveAttribute("data-clipped");
        const next = ui.getByRole("button", { name: "Next filters" });
        fireEvent.click(next);
        expect(strip.scrollLeft).toBe(sign * 60);
        expect(chips[1]).not.toHaveAttribute("data-clipped");
        fireEvent.click(next);
        expect(strip.scrollLeft).toBe(sign * 200);
        expect(chips[2]).not.toHaveAttribute("data-clipped");
        fireEvent.click(ui.getByRole("button", { name: "Previous filters" }));
        expect(strip.scrollLeft).toBe(sign * 60);
      },
    );

    it.each(["ltr", "rtl"])(
      "keeps a wheel-scrolled end in view across count changes (%s)",
      (dir) => {
        const { container, rerender } = render(<App />);
        const strip = within(container).getByRole("group", { name: "Clip type" });
        const previous = strip.previousElementSibling as HTMLButtonElement;
        const next = strip.nextElementSibling as HTMLButtonElement;
        const sign = dir === "rtl" ? -1 : 1;
        strip.style.direction = dir;
        // Each visible arrow takes 24px. The browser clamps scrolling to the current viewport.
        let offset = 0;
        Object.defineProperties(strip, {
          clientWidth: { get: () => 144 - (previous.hidden ? 0 : 24) - (next.hidden ? 0 : 24) },
          scrollWidth: { value: 180 },
          scrollLeft: {
            get: () => offset,
            set: (left: number) => {
              offset = sign * Math.min(Math.abs(left), strip.scrollWidth - strip.clientWidth);
            },
          },
        });
        strip.getBoundingClientRect = () => new DOMRect(0, 0, strip.clientWidth, 40);
        const last = within(strip).getAllByRole("button")[2];
        last.getBoundingClientRect = () =>
          new DOMRect((dir === "rtl" ? strip.clientWidth - 180 : 120) - offset, 0, 60, 32);
        fireEvent.scroll(strip);
        fireEvent.scroll(strip, { target: { scrollLeft: sign * 60 } });
        expect(next).toHaveAttribute("hidden");
        setMockState({ filterCounts: counts });
        rerender(<App />);
        expect(strip.scrollLeft).toBe(sign * 60);
        expect(next).toHaveAttribute("hidden");
        expect(last).not.toHaveAttribute("data-clipped");
      },
    );

    it("keeps the selected type in view as a scope squeezes the strip", () => {
      setMockState({ typeFilter: "text" });
      const { container, rerender } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      let room = 180;
      Object.defineProperties(strip, {
        scrollWidth: { value: 180 },
        clientWidth: { get: () => room },
      });
      strip.getBoundingClientRect = () => new DOMRect(0, 0, room, 40);
      const text = within(strip).getAllByRole("button")[2];
      text.getBoundingClientRect = () => new DOMRect(120 - strip.scrollLeft, 0, 60, 32);
      for (room of [180, 120, 100]) {
        setMockState({
          typeFilter: "text",
          tagFilter: room < 180 ? "work" : null,
          filterCounts: { ...counts, all: room },
        });
        rerender(<App />);
        expect(strip.scrollLeft).toBe(180 - room);
        expect(text).not.toHaveAttribute("data-clipped");
        fireEvent.scroll(strip);
      }
    });

    it("reveals a newly selected type without moving focus into the strip", () => {
      const { container, rerender } = render(<App />);
      const strip = within(container).getByRole("group", { name: "Clip type" });
      strip.style.scrollPaddingInlineStart = "20px";
      strip.getBoundingClientRect = () => new DOMRect(0, 0, 120, 40);
      Object.defineProperties(strip, { scrollWidth: { value: 210 }, clientWidth: { value: 120 } });
      const text = within(strip).getAllByRole("button")[2];
      text.getBoundingClientRect = () => new DOMRect(120 - strip.scrollLeft, 0, 60, 32);
      setMockState({ typeFilter: "text" });
      rerender(<App />);
      expect(strip.scrollLeft).toBeGreaterThan(0);
      expect(text).toHaveAttribute("aria-pressed", "true");
      expect(text).not.toHaveAttribute("data-clipped");
      expect(text).not.toHaveFocus();
    });
  });
});
