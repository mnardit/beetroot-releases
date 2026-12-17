import { readFileSync } from "node:fs";
import { invoke } from "@tauri-apps/api/core";
import { en, LANGUAGES } from "../../lib/i18n";
import { keySettingsProps } from "../../test/fixtures";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, within, waitFor, fireEvent, act, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Settings } from "../Settings";
import { SettingsRow, SettingsSegments } from "../SettingsRow";
import type { AppSettings } from "../../lib/settings";

const defaultSettings: AppSettings = {
  maxHistorySize: 500,
  hotkey: "Ctrl+Backquote",
  plainTextHotkey: "",
  autostart: false,
  autoUpdateEnabled: true,
  theme: "beetroot-dark",
  autoDeleteDays: 0,
  language: "en",
  pasteMode: "auto",
  pasteFormat: "plain",
  accentColor: "",
  fontSize: "default",
  uiFont: "system",
  codeFont: "consolas",
  windowEffect: "mica",
  aiProvider: "openai",

  openaiModel: "gpt-6-luna",

  geminiModel: "gemini-3.5-flash-lite",

  anthropicModel: "claude-haiku-5-5",

  deepseekModel: "deepseek-flash",
  localEndpoint: "http://127.0.0.1:1234",
  localModel: "",
  customAIPrompts: [],
  alwaysOnTop: false,
  windowMode: "normal" as const,
  windowPosition: "center" as const,
  shortcutPinWindow: "Alt+KeyP",
  shortcutFollowCursor: "Alt+KeyF",
  rememberTypeFilter: false,
  showCopiedOverlay: true,
  overlayPosition: "cursor" as const,
  overlayDuration: "comfortable" as const,
  overlayAnimation: "fade-down" as const,
  excludedApps: [],
};

function renderSettings(overrides: Partial<AppSettings> = {}) {
  const props = {
    settings: { ...defaultSettings, ...overrides },
    onSave: vi.fn(),
    onClose: vi.fn(),
  };
  const result = render(<Settings {...keySettingsProps()} {...props} />);
  return { ...result, props };
}

describe("Settings", () => {
  it("takes keyboard focus when a field is pressed, not for other clicks", () => {
    const { container } = renderSettings();
    vi.mocked(invoke).mockClear();
    fireEvent.pointerDown(within(container).getByText("Settings"));
    expect(invoke).not.toHaveBeenCalledWith("activate_window");
    fireEvent.pointerDown(
      within(container).getByRole("textbox", { name: "Program file name, e.g. app.exe" }),
    );
    expect(invoke).toHaveBeenCalledWith("activate_window");
  });

  it("takes keyboard focus for dropdowns and shortcut recorders", () => {
    const { container } = renderSettings();
    vi.mocked(invoke).mockClear();
    fireEvent.pointerDown(container.querySelector("select")!);
    expect(invoke).toHaveBeenCalledWith("activate_window");
    fireEvent.click(within(container).getByRole("tab", { name: "Shortcuts" }));
    vi.mocked(invoke).mockClear();
    fireEvent.pointerDown(container.querySelector(".settings__hotkey-recorder")!);
    expect(invoke).toHaveBeenCalledWith("activate_window");
  });

  it("does not activate on focus alone, which would loop with the WebView refocusing", () => {
    const { container } = renderSettings();
    vi.mocked(invoke).mockClear();
    fireEvent.focusIn(
      within(container).getByRole("textbox", { name: "Program file name, e.g. app.exe" }),
    );
    expect(invoke).not.toHaveBeenCalledWith("activate_window");
  });

  it("takes keyboard focus when a button that opens a field is pressed", () => {
    const { container } = renderSettings();
    vi.mocked(invoke).mockClear();
    fireEvent.pointerDown(within(container).getByRole("tab", { name: "AI" }));
    expect(invoke).toHaveBeenCalledWith("activate_window");
  });

  it("keeps Settings open when Escape ends an IME composition", () => {
    const { container, props } = renderSettings();
    const input = within(container).getByRole("textbox", {
      name: "Program file name, e.g. app.exe",
    });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalled();
  });

  it("renders Settings title", () => {
    const { container } = renderSettings();
    expect(within(container).getByText("Settings")).toBeInTheDocument();
  });

  it("renders the seven Settings tabs in order", () => {
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const labels = Array.from(tabs).map((t) => t.textContent?.trim());
    expect(labels).toEqual(["General", "Shortcuts", "Appearance", "AI", "Tags", "Data", "About"]);
  });

  it("opens the Tags tab from the Data tab", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === "get_data_path" ? "C:\\data" : cmd === "db_list_tags" ? [] : undefined,
    );
    const user = userEvent.setup();
    const { container } = renderSettings();
    const ui = within(container);
    await user.click(ui.getByRole("tab", { name: "Data" }));
    await user.click(await ui.findByRole("button", { name: "Manage tags" }));
    expect(ui.getByRole("tab", { name: "Tags" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows General tab as active by default", () => {
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const generalTab = Array.from(tabs).find((t) => t.textContent?.trim() === "General");
    expect(generalTab).toHaveAttribute("aria-selected", "true");
  });

  it("puts the language picker first in General with each language's own name", async () => {
    const { container, props, unmount } = renderSettings({ language: "ja" });
    const general = within(container).getByRole("tabpanel", { name: "General" });
    const row = within(general).getAllByRole("group")[0];
    expect(row).toHaveAccessibleName("Language");
    expect(row.querySelector(".settings__label svg")).toBeNull();
    const select = within(row).getByRole("combobox", { name: "Language" });
    expect(select).toHaveDisplayValue("日本語");
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(LANGUAGES.map(({ label }) => label));
    within(container).getByRole("tab", { name: "General" }).focus();
    await userEvent.tab();
    expect(select).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(props.onClose).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("stacks a control wider than a third of the measured column", () => {
    let resize!: () => void;
    vi.stubGlobal(
      "ResizeObserver",
      class extends ResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          resize = () => callback([], this);
        }
      },
    );
    try {
      const { container } = render(
        <SettingsRow label="Theme">
          <button>Option</button>
        </SettingsRow>,
      );
      const row = within(container).getByRole("group");
      const group = row.querySelector(".settings__control")!;
      let available = 360;
      Object.defineProperty(row, "clientWidth", { get: () => available });
      Object.defineProperty(group, "offsetWidth", { value: 120 });
      for (const width of [360, 359, 480]) {
        available = width;
        resize();
        expect(row.hasAttribute("data-wide-control")).toBe(width < 360);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reveals the selected tab on open, keyboard navigation, resize and reopen", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    let resize!: () => void;
    vi.stubGlobal(
      "ResizeObserver",
      class extends ResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          this.resizeTarget = () => callback([], this);
        }
        private resizeTarget: () => void;
        override observe(target: Element) {
          if (target.classList.contains("choice-strip--tabs")) resize = this.resizeTarget;
          super.observe(target);
        }
      },
    );
    try {
      const { container } = renderSettings();
      const ui = within(container);
      const tabs = ui.getByRole("tablist");
      const expectRevealed = (name: string) => {
        expect(scroll).toHaveBeenLastCalledWith({ block: "nearest", inline: "nearest" });
        expect(scroll.mock.contexts).toContain(ui.getByRole("tab", { name }));
        scroll.mockClear();
      };
      expectRevealed("General");
      tabs.style.flexDirection = "row";
      act(resize);
      expect(tabs).toHaveAttribute("aria-orientation", "horizontal");
      fireEvent.keyDown(tabs, { key: "ArrowLeft" });
      expectRevealed("About");
      act(resize);
      expectRevealed("About");
      fireEvent(document, new Event("visibilitychange"));
      expectRevealed("About");
    } finally {
      scroll.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("scrolls tabs in either direction without selecting or replacing the panel", async () => {
    const { container } = renderSettings();
    const ui = within(container);
    const list = ui.getByRole("tablist");
    list.style.flexDirection = "row";
    list.getBoundingClientRect = () => new DOMRect(0, 0, 220, 36);
    Object.defineProperties(list, { clientWidth: { value: 220 }, scrollWidth: { value: 560 } });
    const tabs = ui.getAllByRole("tab");
    tabs.forEach((tab, i) => {
      tab.getBoundingClientRect = () => new DOMRect(i * 80 - list.scrollLeft, 0, 76, 28);
    });
    const panel = ui.getByRole("tabpanel");
    const draft = within(panel).getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    fireEvent.change(draft, { target: { value: "draft.exe" } });
    panel.scrollTop = 42;
    fireEvent.scroll(list);
    const next = ui.getByRole("button", { name: "Next tabs" });
    expect(next).toHaveAttribute("type", "button");
    expect(tabs[2]).toHaveAttribute("data-clipped");
    await userEvent.click(next);
    expect(next).toHaveFocus();
    expect(tabs[2]).not.toHaveAttribute("data-clipped");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveAttribute("aria-selected", "false");
    expect(ui.getByRole("tabpanel")).toBe(panel);
    expect(panel.scrollTop).toBe(42);
    expect(draft).toHaveValue("draft.exe");
    const previous = ui.getByRole("button", { name: "Previous tabs" });
    previous.focus();
    await userEvent.keyboard("{Enter}");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).not.toHaveAttribute("data-clipped");
    expect(next).toHaveFocus();
    expect(ui.getByRole("tabpanel")).toBe(panel);
  });

  it("caps the column in logical pixels and reserves room for scrolling focus rings", () => {
    const { container } = renderSettings();
    const style = document.createElement("style");
    style.textContent = ["tokens", "Settings"]
      .map((sheet) => readFileSync(`src/styles/${sheet}.css`, "utf8"))
      .join("\n");
    container.append(style);
    const panel = within(container).getByRole("tabpanel");
    expect(getComputedStyle(panel).scrollPaddingBlock).toBe("8px");
    expect(getComputedStyle(panel).overflowX).toBe("hidden");
    expect(getComputedStyle(panel.querySelector(".settings__column")!).maxInlineSize).toBe("640px");
  });

  it("renders tabpanel for content", () => {
    const { container } = renderSettings();
    expect(container.querySelector("[role='tabpanel']")).toBeInTheDocument();
  });

  it("renders theme options on Appearance tab", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const appearanceTab = Array.from(tabs).find((t) => t.textContent?.trim() === "Appearance")!;
    await user.click(appearanceTab);

    const chips = container.querySelectorAll("option");
    const labels = Array.from(chips).map((c) => c.textContent?.trim());
    expect(labels.some((l) => l?.includes("Tokyo Night Storm"))).toBe(true);
    expect(labels.some((l) => l?.includes("Gruvbox Material Hard"))).toBe(true);
    expect(labels.some((l) => l?.includes("GitHub Light Pro"))).toBe(true);
    expect(labels.some((l) => l?.includes("Nord Snow"))).toBe(true);
  });

  it("scrolls options locally without changing the value and reveals keyboard selections", async () => {
    const { container } = renderSettings();
    const panel = within(container).getByRole("tabpanel");
    const group = within(panel).getByRole("radiogroup", { name: "History limit" });
    const radios = within(group).getAllByRole("radio");
    group.getBoundingClientRect = () => new DOMRect(0, 0, 200, 28);
    Object.defineProperties(group, { scrollWidth: { value: 300 }, clientWidth: { value: 200 } });
    radios.forEach((radio, index) => {
      radio.getBoundingClientRect = () => new DOMRect(2 + 60 * index - group.scrollLeft, 2, 56, 24);
    });
    fireEvent.scroll(group);
    const strip = within(group.parentElement!);
    const next = strip.getByRole("button", { name: "Next options" });
    expect(radios[3]).toHaveAttribute("data-clipped");
    await userEvent.click(next);
    expect(radios[3]).not.toHaveAttribute("data-clipped");
    expect(radios[2]).toHaveAttribute("aria-checked", "true");
    await userEvent.click(next);
    expect(radios[4]).not.toHaveAttribute("data-clipped");
    expect(radios[2]).toHaveAttribute("aria-checked", "true");
    expect(next).toHaveAttribute("hidden");
    const previous = strip.getByRole("button", { name: "Previous options" });
    expect(previous).toHaveFocus();
    await userEvent.click(previous);
    expect(radios[1]).not.toHaveAttribute("data-clipped");
    expect(radios[2]).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(radios[2], { key: "End" });
    expect(radios[4]).toHaveFocus();
    expect(radios[4]).toHaveAttribute("aria-checked", "true");
    expect(group.scrollLeft).toBeGreaterThanOrEqual(98);
    expect(previous).not.toHaveAttribute("hidden");
    expect(next).toHaveAttribute("hidden");
    expect(panel.scrollLeft).toBe(0);
    expect(panel.scrollTop).toBe(0);
  });

  it.each(["ltr", "rtl"])("steps past a padded oversized first option and back (%s)", (dir) => {
    const options = [
      { value: 1, label: "Wide" },
      { value: 2, label: "Short" },
    ];
    const { container, rerender } = render(
      <SettingsSegments value={1} options={options} onChange={vi.fn()} />,
    );
    const ui = within(container);
    const group = ui.getByRole("radiogroup");
    const [first, second] = ui.getAllByRole("radio");
    group.style.direction = dir;
    group.style.paddingInlineStart = "2px";
    group.getBoundingClientRect = () => new DOMRect(0, 0, 100, 28);
    Object.defineProperties(group, {
      clientWidth: { value: 100 },
      scrollWidth: { get: () => (group.contains(second) ? 202 : 144) },
    });
    first.getBoundingClientRect = () =>
      new DOMRect((dir === "rtl" ? -42 : 2) - group.scrollLeft, 2, 140, 24);
    second.getBoundingClientRect = () =>
      new DOMRect((dir === "rtl" ? -100 : 144) - group.scrollLeft, 2, 56, 24);
    fireEvent.scroll(group);
    const next = ui.getByRole("button", { name: "Next options" });
    fireEvent.click(next);
    expect(second).not.toHaveAttribute("data-clipped");
    const previous = ui.getByRole("button", { name: "Previous options" });
    fireEvent.click(previous);
    expect(group.scrollLeft).toBe(0);
    expect(previous).toHaveAttribute("hidden");

    rerender(<SettingsSegments value={1} options={options.slice(0, 1)} onChange={vi.fn()} />);
    expect(next).toHaveAttribute("hidden");
    expect(previous).toHaveAttribute("hidden");
  });

  it("offers all the history limits on the General tab", () => {
    const { container } = renderSettings();
    const buttons = container.querySelectorAll(".settings__chip");
    const labels = Array.from(buttons).map((b) => b.textContent?.trim());
    expect(labels).toContain("100");
    expect(labels).toContain("250");
    expect(labels).toContain("1000");
    expect(labels).toContain("Unlimited");
  });

  it("renders hotkey recorder on Shortcuts tab", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const shortcutsTab = Array.from(tabs).find((t) => t.textContent?.trim() === "Shortcuts")!;
    await user.click(shortcutsTab);
    const recorder = container.querySelector(".settings__hotkey-recorder");
    expect(recorder).toBeInTheDocument();
    expect(container.querySelector(".settings__keys")).toHaveTextContent("Ctrl`");
  });

  it("shows recording state when hotkey recorder is clicked", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const shortcutsTab = Array.from(tabs).find((t) => t.textContent?.trim() === "Shortcuts")!;
    await user.click(shortcutsTab);
    const recorder = container.querySelector(".settings__hotkey-recorder")!;
    await user.click(recorder);
    expect(recorder.textContent).toBe("Press a key combination...");
    expect(recorder).toHaveClass("settings__hotkey-recorder--recording");
  });

  it("shows reset button when hotkey differs from default", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings({ hotkey: "Alt+V" });
    const tabs = container.querySelectorAll("[role='tab']");
    const shortcutsTab = Array.from(tabs).find((t) => t.textContent?.trim() === "Shortcuts")!;
    await user.click(shortcutsTab);
    const recorder = container.querySelector(".settings__hotkey-recorder");
    expect(recorder).toHaveTextContent("Change");
    expect(container.querySelector(".settings__keys")).toHaveTextContent("AltV");
    expect(within(container).getByText(/Reset/)).toBeInTheDocument();
  });

  it("does not show reset button when hotkey is default", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings({ hotkey: "Ctrl+Backquote" });
    const tabs = container.querySelectorAll("[role='tab']");
    const shortcutsTab = Array.from(tabs).find((t) => t.textContent?.trim() === "Shortcuts")!;
    await user.click(shortcutsTab);
    // First hotkey row is for global hotkey — check no reset chip
    const hotkeyRows = container.querySelectorAll(".settings__hotkey-row");
    const firstResetChip = hotkeyRows[0]?.querySelector(".settings__chip");
    expect(firstResetChip).toBeNull();
  });

  it("toggles autostart immediately and stays open", async () => {
    const { container, props } = renderSettings();
    const toggle = within(container).getByRole("switch", { name: "Autostart" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(props.onSave).toHaveBeenCalledWith({ ...props.settings, autostart: true });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("has no footer and closes without another write", () => {
    const { container, props } = renderSettings();
    expect(container.querySelector(".settings__footer")).toBeNull();
    const close = within(container).getByRole("button", { name: "Close settings" });
    expect(close).toHaveAttribute("aria-keyshortcuts", "Escape");
    fireEvent.click(close);
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("moves selection with the arrow keys and has one segment tab stop", () => {
    const { container, props } = renderSettings();
    const selected = within(container).getByRole("radio", { name: "500" });
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    const next = within(container).getByRole("radio", { name: "1000" });
    expect(next).toHaveFocus();
    expect(next.tabIndex).toBe(0);
    expect(selected.tabIndex).toBe(-1);
    expect(props.onSave).toHaveBeenCalledWith({ ...props.settings, maxHistorySize: 1000 });
    for (const [key, name] of [
      ["Home", "100"],
      ["ArrowUp", "Unlimited"],
      ["ArrowDown", "100"],
      ["End", "Unlimited"],
    ]) {
      fireEvent.keyDown(document.activeElement!, { key });
      const radio = within(container).getByRole("radio", { name });
      expect(radio).toHaveFocus();
      expect(radio).toHaveAttribute("aria-checked", "true");
    }
  });

  it("has aria-modal on dialog", () => {
    const { container } = renderSettings();
    const dialog = container.querySelector("[role='dialog']");
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("autostart toggle has role switch and aria-checked", () => {
    const { container } = renderSettings();
    const toggle = container.querySelector("[role='switch']");
    expect(toggle).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("renders auto-delete options on General tab", () => {
    const { container } = renderSettings();
    expect(within(container).getByText("Never")).toBeInTheDocument();
    expect(within(container).getByText("7 days")).toBeInTheDocument();
    expect(within(container).getByText("30 days")).toBeInTheDocument();
  });

  it("switches tabs when sidebar items are clicked", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const ui = within(container);
    await user.click(ui.getByRole("tab", { name: "AI" }));
    expect(ui.getByText("AI provider")).toBeInTheDocument();
    expect(ui.queryByRole("combobox", { name: "Language" })).toBeNull();
    await user.click(ui.getByRole("tab", { name: "General" }));
    expect(ui.getByRole("combobox", { name: "Language" })).toHaveValue("en");
  });

  it("renders About section on About tab", async () => {
    const user = userEvent.setup();
    const { container } = renderSettings();
    const tabs = container.querySelectorAll("[role='tab']");
    const aboutTab = Array.from(tabs).find((t) => t.textContent?.trim() === "About")!;
    await user.click(aboutTab);

    expect(within(container).getByText("Beetroot")).toBeInTheDocument();
    expect(within(container).getByText("GitHub")).toBeInTheDocument();
    expect(within(container).getByText("Report issue")).toBeInTheDocument();
    expect(within(container).getByText("Built with Tauri + React")).toBeInTheDocument();
  });

  it("keeps download progress and update actions out of the About live region", () => {
    const props = {
      ...keySettingsProps(),
      settings: defaultSettings,
      onSave: vi.fn(),
      onClose: vi.fn(),
    };
    const actions = { checkForUpdates: vi.fn(), downloadAndInstall: vi.fn(), restartApp: vi.fn() };
    const { container, rerender } = render(
      <Settings
        {...props}
        updater={{
          ...actions,
          status: { state: "available", version: "2.0", update: {} as never },
        }}
      />,
    );
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "About" }));
    const status = ui.getByRole("status");
    expect(status).toHaveTextContent("2.0");
    expect(within(status).queryByRole("button")).toBeNull();
    rerender(
      <Settings
        {...props}
        updater={{ ...actions, status: { state: "downloading", progress: 42 } }}
      />,
    );
    expect(ui.getByRole("status")).toBe(status);
    expect(status.textContent).toBe(en["update.downloading"]);
    expect(ui.getByText("42%")).toHaveAttribute("aria-live", "off");
    rerender(<Settings {...props} updater={{ ...actions, status: { state: "ready" } }} />);
    expect(status.textContent).toBe(en["update.ready"]);
    fireEvent.click(ui.getByRole("button", { name: en["update.restart"] }));
    expect(actions.restartApp).toHaveBeenCalledOnce();
  });

  it("renders Welcome Guide button on About tab when onShowOnboarding provided", async () => {
    const user = userEvent.setup();
    const onShowOnboarding = vi.fn();
    const props = {
      settings: { ...defaultSettings },
      onSave: vi.fn(),
      onClose: vi.fn(),
      onShowOnboarding,
    };
    const { container } = render(<Settings {...keySettingsProps()} {...props} />);
    const tabs = container.querySelectorAll("[role='tab']");
    const aboutTab = Array.from(tabs).find((t) => t.textContent?.trim() === "About")!;
    await user.click(aboutTab);

    const btn = within(container).getByText("Show welcome guide");
    expect(btn).toBeInTheDocument();
    await user.click(btn);
    expect(onShowOnboarding).toHaveBeenCalled();
  });

  it("sidebar has tablist role", () => {
    const { container } = renderSettings();
    const tablist = container.querySelector("[role='tablist']");
    expect(tablist).toBeInTheDocument();
    expect(tablist).toHaveClass("settings__sidebar");
  });

  it("queues changes during an async save and merges parent updates", async () => {
    const { container, props, rerender } = renderSettings();
    const ui = within(container);
    let finish!: () => void;
    props.onSave.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    fireEvent.click(ui.getByRole("radio", { name: "250" }));
    fireEvent.click(ui.getByRole("radio", { name: "7 days" }));
    expect(props.onSave).toHaveBeenCalledOnce();
    const settings = { ...props.settings, windowMode: "pinned" as const };
    rerender(<Settings {...keySettingsProps()} {...props} settings={settings} />);
    await act(async () => finish());
    expect(props.onSave).toHaveBeenCalledTimes(2);
    expect(props.onSave).toHaveBeenLastCalledWith({
      ...settings,
      maxHistorySize: 250,
      autoDeleteDays: 7,
    });
  });

  it("reverts failed writes and retries only the failed row", async () => {
    const { container, props } = renderSettings();
    const ui = within(container);
    props.onSave.mockReturnValueOnce(false);
    fireEvent.click(ui.getByRole("radio", { name: "250" }));
    expect(ui.getByRole("radio", { name: "500" })).toHaveAttribute("aria-checked", "true");
    const alert = ui.getByRole("alert");
    expect(alert).toHaveTextContent(en["settings.reverted"]);
    fireEvent.click(ui.getByRole("radio", { name: "7 days" }));
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(props.onSave).toHaveBeenLastCalledWith({
      ...props.settings,
      autoDeleteDays: 7,
      maxHistorySize: 250,
    });
    expect(ui.queryByRole("alert")).toBeNull();
  });

  it("overlay selects have accessible labels from their rows", () => {
    const { container } = renderSettings({ showCopiedOverlay: true });
    const scoped = within(container);
    expect(
      (scoped.getByLabelText("Position", { selector: "input,select" }) as HTMLElement).tagName,
    ).toBe("SELECT");
    expect(
      (scoped.getByLabelText("Duration", { selector: "input,select" }) as HTMLElement).tagName,
    ).toBe("SELECT");
    expect(
      (scoped.getByLabelText("Animation", { selector: "input,select" }) as HTMLElement).tagName,
    ).toBe("SELECT");
  });
});

describe("Settings instant persistence", () => {
  beforeEach(() => {
    vi.mocked(invoke)
      .mockReset()
      .mockImplementation(async (cmd) => {
        if (cmd === "get_os_build") return 22631;
        if (cmd === "get_key_labels") return {};
      });
  });

  it("saves changed general fields as complete keyless settings", async () => {
    const { container, props } = renderSettings();
    const ui = within(container);
    for (const name of ["250", "Copy only", "Original", "7 days"]) {
      fireEvent.click(ui.getByRole("radio", { name }));
    }
    fireEvent.change(ui.getByRole("combobox", { name: "Window position" }), {
      target: { value: "top-left" },
    });
    const switches = ui.getAllByRole("switch");
    fireEvent.click(switches[1]);
    fireEvent.click(switches[2]);
    fireEvent.change(
      ui.getByLabelText(en["settings.overlayPosition"], { selector: "input,select" }),
      {
        target: { value: "top-center" },
      },
    );
    fireEvent.change(
      ui.getByLabelText(en["settings.overlayDuration"], { selector: "input,select" }),
      {
        target: { value: "visible" },
      },
    );
    fireEvent.change(
      ui.getByLabelText(en["settings.overlayAnimation"], { selector: "input,select" }),
      {
        target: { value: "pop" },
      },
    );
    fireEvent.click(switches[3]);
    expect(props.onSave).toHaveBeenLastCalledWith({
      ...props.settings,
      maxHistorySize: 250,
      pasteMode: "copy",
      pasteFormat: "original",
      autoDeleteDays: 7,
      windowPosition: "top-left",
      autoUpdateEnabled: false,
      rememberTypeFilter: true,
      showCopiedOverlay: false,
      overlayPosition: "top-center",
      overlayDuration: "visible",
      overlayAnimation: "pop",
    });
    expect(props.settings.maxHistorySize).toBe(500);
    expect(props.onSave.mock.calls[0][0]).not.toHaveProperty("openaiKey");
  });

  it("does not save a transient picker value when the final yellow is refused", () => {
    const { container, props } = renderSettings({ theme: "beetroot-light" });
    const ui = within(container);
    const appearance = ui.getByRole("tab", { name: "Appearance" });
    fireEvent.click(appearance);
    const picker = ui.getByLabelText(en["settings.accentColor"], { selector: "input" });
    const preview = document.documentElement.style.getPropertyValue("--accent");
    // Editing #b22d6e a channel at a time passes through a valid gold.
    fireEvent.input(picker, { target: { value: "#ffd76e" } });
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(preview);
    fireEvent.input(picker, { target: { value: "#ffd700" } });
    fireEvent.change(picker, { target: { value: "#ffd700" } });
    expect(picker).toHaveValue("#b22d6e");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(preview);
    fireEvent.click(ui.getByRole("tab", { name: "General" }));
    fireEvent.click(appearance);
    expect(ui.getByRole("alert")).toHaveTextContent(en["settings.accentRefused"]);
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.change(ui.getByRole("combobox", { name: "Theme" }), {
      target: { value: "beetroot-dark" },
    });
    expect(ui.queryByRole("alert")).toBeNull();
    expect(props.onSave).toHaveBeenCalledExactlyOnceWith({
      ...props.settings,
      theme: "beetroot-dark",
    });
  });

  it("explains refused accents and saves only the last accepted pick", async () => {
    const { container, props } = renderSettings({ theme: "beetroot-light" });
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    const picker = ui.getByLabelText(en["settings.accentColor"], { selector: "input,select" });
    fireEvent.change(picker, { target: { value: "#888888" } });
    expect(ui.getByRole("alert")).toHaveTextContent(en["settings.accentRefused"]);
    expect(ui.queryByRole("button", { name: en["settings.resetAccent"] })).toBeNull();

    fireEvent.change(picker, { target: { value: "#ff0000" } });
    expect(ui.queryByRole("alert")).toBeNull();
    const preview = document.documentElement.style.getPropertyValue("--accent");
    fireEvent.change(picker, { target: { value: "#ffd700" } });
    expect(ui.getByRole("alert")).toHaveTextContent(en["settings.accentRefused"]);
    expect(picker).toHaveValue("#ff0000");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(preview);
    expect(props.onSave).toHaveBeenCalledExactlyOnceWith({
      ...props.settings,
      accentColor: "#ff0000",
    });
    fireEvent.change(ui.getByRole("combobox", { name: "Theme" }), {
      target: { value: "beetroot-dark" },
    });
    expect(ui.queryByRole("alert")).toBeNull();
    expect(picker).toHaveValue("#ff0000");
    expect(props.onSave).toHaveBeenCalledTimes(2);
  });

  it("restores the saved swatch on a failed final pick and retries only that pick", () => {
    const { container, props } = renderSettings({
      theme: "beetroot-light",
      accentColor: "#ff0000",
    });
    props.onSave.mockReturnValueOnce(false);
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    const picker = ui.getByLabelText(en["settings.accentColor"], { selector: "input" });
    fireEvent.input(picker, { target: { value: "#ffd76e" } });
    fireEvent.input(picker, { target: { value: "#123456" } });
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.change(picker, { target: { value: "#123456" } });
    expect(props.onSave).toHaveBeenCalledExactlyOnceWith({
      ...props.settings,
      accentColor: "#123456",
    });
    expect(picker).toHaveValue("#ff0000");
    fireEvent.click(ui.getByRole("button", { name: en["error.retry"] }));
    expect(picker).toHaveValue("#123456");
    expect(ui.queryByRole("alert")).toBeNull();
  });

  it("clears a saved accent that the newly selected theme cannot use", async () => {
    const { container, props } = renderSettings({ accentColor: "#ffd700" });
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    fireEvent.change(ui.getByRole("combobox", { name: "Theme" }), {
      target: { value: "beetroot-light" },
    });
    expect(ui.getByRole("alert")).toHaveTextContent(en["settings.accentRefused"]);
    expect(ui.getByLabelText(en["settings.accentColor"], { selector: "input,select" })).toHaveValue(
      "#b22d6e",
    );
    expect(props.onSave).toHaveBeenCalledWith({
      ...props.settings,
      theme: "beetroot-light",
      accentColor: "",
    });
  });

  it("persists appearance choices and language without resetting other fields", async () => {
    const { container, props } = renderSettings({ maxHistorySize: 250 });
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    await act(async () => {});
    fireEvent.change(ui.getByRole("combobox", { name: "Theme" }), {
      target: { value: "github-light" },
    });
    fireEvent.change(ui.getByLabelText(en["settings.accentColor"], { selector: "input,select" }), {
      target: { value: "#123456" },
    });
    fireEvent.click(ui.getByRole("button", { name: en["settings.resetAccent"] }));
    for (const [name, value] of [
      ["Font size", "large"],
      ["UI font", "inter"],
      ["Code font", "jetbrains"],
    ]) {
      fireEvent.change(ui.getByRole("combobox", { name }), { target: { value } });
    }
    fireEvent.click(ui.getByRole("radio", { name: en["settings.effectSolid"] }));
    fireEvent.click(ui.getByRole("tab", { name: "General" }));
    fireEvent.change(ui.getByRole("combobox", { name: "Language" }), { target: { value: "de" } });
    expect(props.onSave).toHaveBeenLastCalledWith({
      ...props.settings,
      theme: "github-light",
      accentColor: "",
      fontSize: "large",
      uiFont: "inter",
      codeFont: "jetbrains",
      windowEffect: "solid",
      language: "de",
    });
  });

  it("keeps provider models and custom prompts across AI provider switches", async () => {
    const { container, props } = renderSettings();
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "AI" }));
    for (const [provider, model] of [
      ["OpenAI", "gpt-6.1-terra"],
      ["Google Gemini", "gemini-3.8-flash"],
      ["Anthropic", "claude-sonnet-5-5"],
      ["DeepSeek", "deepseek-flash-thinking"],
    ]) {
      fireEvent.click(ui.getByRole("radio", { name: provider }));
      fireEvent.click(ui.getByRole("radio", { name: model }));
    }
    fireEvent.click(ui.getByRole("button", { name: en["settings.aiAddPrompt"] }));
    fireEvent.change(ui.getByLabelText(en["settings.aiPromptName"]), {
      target: { value: "Summary" },
    });
    fireEvent.blur(ui.getByLabelText(en["settings.aiPromptName"]));
    fireEvent.change(ui.getByLabelText(en["settings.aiPromptText"]), {
      target: { value: "Summarize this" },
    });
    fireEvent.blur(ui.getByLabelText(en["settings.aiPromptText"]));
    fireEvent.click(ui.getByRole("radio", { name: "Local LLM" }));
    fireEvent.click(ui.getByRole("radio", { name: en["settings.localCustom"] }));
    fireEvent.change(
      ui.getByLabelText(en["settings.localEndpoint"], { selector: "input,select" }),
      {
        target: { value: "http://127.0.0.1:4321" },
      },
    );
    fireEvent.blur(ui.getByLabelText(en["settings.localEndpoint"], { selector: "input,select" }));
    fireEvent.change(ui.getByLabelText(en["settings.localModel"], { selector: "input,select" }), {
      target: { value: "fixture-model" },
    });
    fireEvent.blur(ui.getByLabelText(en["settings.localModel"], { selector: "input,select" }));
    expect(props.onSave).toHaveBeenLastCalledWith({
      ...props.settings,
      aiProvider: "local",
      openaiModel: "gpt-6.1-terra",
      geminiModel: "gemini-3.8-flash",
      anthropicModel: "claude-sonnet-5-5",
      deepseekModel: "deepseek-flash-thinking",
      localEndpoint: "http://127.0.0.1:4321",
      localModel: "fixture-model",
      customAIPrompts: [{ id: expect.any(String), name: "Summary", prompt: "Summarize this" }],
    });
    expect(props.settings.customAIPrompts).toEqual([]);
  });

  it("restores text on Escape and saves on Enter", () => {
    const { container, props } = renderSettings({ aiProvider: "local" });
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "AI" }));
    const input = ui.getByLabelText(en["settings.localEndpoint"], { selector: "input,select" });
    fireEvent.change(input, { target: { value: "localhost:4444" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(input).toHaveValue("localhost:4444");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue(props.settings.localEndpoint);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "localhost:4321" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("http://localhost:4321");
    expect(ui.getByText("Saved")).toHaveAttribute("role", "status");
    fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("removes Saved after two seconds", () => {
    vi.useFakeTimers();
    try {
      const { container } = renderSettings({ aiProvider: "local" });
      const ui = within(container);
      fireEvent.click(ui.getByRole("tab", { name: "AI" }));
      const input = ui.getByRole("textbox", { name: en["settings.localEndpoint"] });
      fireEvent.change(input, { target: { value: "localhost:4567" } });
      fireEvent.keyDown(input, { key: "Enter" });
      act(() => {
        vi.advanceTimersByTime(1999);
      });
      expect(ui.getByText("Saved")).toHaveAttribute("role", "status");
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(ui.queryByText("Saved")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports sidebar arrow, home and end navigation", () => {
    const { container } = renderSettings();
    const ui = within(container);
    const tabs = ui.getByRole("tablist");
    for (const [key, name] of [
      ["ArrowLeft", "About"],
      ["ArrowRight", "General"],
      ["End", "About"],
      ["Home", "General"],
      ["ArrowUp", "About"],
      ["ArrowDown", "General"],
      ["ArrowDown", "Shortcuts"],
      ["ArrowDown", "Appearance"],
    ]) {
      fireEvent.keyDown(tabs, { key });
      expect(ui.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
      expect(ui.getByRole("tab", { name })).toHaveFocus();
    }
  });

  it.each([
    [0, "Alt", "KeyS"],
    [1, "Alt", "KeyG"],
    [2, "Alt", "KeyG"],
    [0, "Control", "KeyZ"],
    [1, "Control", "Space"],
    [2, "Control", "Digit1"],
    [3, "Control", "Digit9"],
  ] as const)("rejects reserved keys in recorder %i (%s+%s)", (index, key, code) => {
    const { container, props } = renderSettings();
    fireEvent.click(within(container).getByRole("tab", { name: "Shortcuts" }));
    const button = container.querySelectorAll(".settings__hotkey-recorder")[index];
    fireEvent.click(button);
    fireEvent.keyDown(button, { key, code: key + "Left" });
    fireEvent.keyDown(button, { key: code, code });
    expect(within(container).getByRole("alert")).toHaveTextContent(en["settings.shortcutConflict"]);
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("preserves legacy Ctrl+G on unrelated writes", () => {
    const { container, props } = renderSettings({ shortcutFollowCursor: "Ctrl+KeyG" });
    fireEvent.click(within(container).getByRole("radio", { name: "250" }));
    expect(props.onSave).toHaveBeenCalledWith({ ...props.settings, maxHistorySize: 250 });
  });

  it("rejects Ctrl+G as a newly recorded shortcut", async () => {
    const user = userEvent.setup();
    const { container, props } = renderSettings();
    const ui = within(container);
    await user.click(ui.getByRole("tab", { name: "Shortcuts" }));
    const recorder = ui.getByRole("button", { name: "Change Follow cursor" });
    await user.click(recorder);
    fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft", ctrlKey: true });
    fireEvent.keyDown(recorder, { key: "g", code: "KeyG", ctrlKey: true });
    await waitFor(() =>
      expect(container.querySelector('[role="alert"]')).toHaveTextContent(
        en["settings.shortcutConflict"],
      ),
    );
    expect(props.onSave).not.toHaveBeenCalled();
  });
});

describe("Settings: show a tag's clips", () => {
  async function openTagsTab(overrides: Partial<AppSettings> = {}) {
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === "db_list_tags" ? [{ name: "work", count: 3 }] : undefined,
    );
    const onOpenTag = vi.fn();
    const props = {
      settings: { ...defaultSettings, ...overrides },
      onSave: vi.fn().mockResolvedValue(true),
      onClose: vi.fn(),
      onOpenTag,
    };
    const { container } = render(<Settings {...keySettingsProps()} {...props} />);
    const ui = within(container);
    return { ui, props, onOpenTag };
  }

  async function showClips(ui: ReturnType<typeof within>) {
    fireEvent.click(ui.getByRole("tab", { name: "Tags" }));
    fireEvent.click(await ui.findByRole("button", { name: "Show clips tagged “work”" }));
  }

  it("opens the clips at once when nothing is unsaved", async () => {
    const { ui, onOpenTag } = await openTagsTab();
    await showClips(ui);
    expect(onOpenTag).toHaveBeenCalledWith("work");
    expect(ui.queryByRole("alertdialog")).toBeNull();
  });

  it("opens directly after an immediate change", async () => {
    const { ui, props, onOpenTag } = await openTagsTab();
    await userEvent.click(ui.getByRole("radio", { name: "1000" }));
    await showClips(ui);
    expect(onOpenTag).toHaveBeenCalledWith("work");
    expect(props.onSave).toHaveBeenCalledWith({ ...props.settings, maxHistorySize: 1000 });
    expect(ui.queryByRole("alertdialog")).toBeNull();
  });
});

describe("Settings and Escape", () => {
  beforeEach(() => cleanup());
  it("closes only Settings on Escape: the key does not reach the list, which would hide", () => {
    const { container, props } = renderSettings();
    const reachedWindow = vi.fn();
    window.addEventListener("keydown", reachedWindow);
    fireEvent.keyDown(container.querySelector(".settings")!, { key: "Escape" });
    window.removeEventListener("keydown", reachedWindow);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(reachedWindow).not.toHaveBeenCalled();
  });

  it("closes on Escape when focus is on the page, not inside Settings", () => {
    const { props } = renderSettings();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("closes through the app's Escape entry point in no-focus mode", async () => {
    const { closeTopEscapeLayer } = await import("../../lib/escape-layers");
    const { props, unmount } = renderSettings();
    expect(closeTopEscapeLayer()).toBe(true);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onSave).not.toHaveBeenCalled();
    unmount();
    expect(closeTopEscapeLayer()).toBe(false);
  });
});
