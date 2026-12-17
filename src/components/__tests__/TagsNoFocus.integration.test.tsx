/**
 * The real App and hooks with the Tauri bridge faked: opening the tag editor from no-focus mode activates the window, and the focus event
 * that activation causes must not reset the view and close the dialog.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { writeImageBase64, writeText } from "tauri-plugin-clipboard-api";
import App from "../../App";
import { SETTINGS_KEY } from "../../lib/settings";
import { ToastProvider } from "../Toast";
import { makeEntry } from "../../test/fixtures";
import type { ClipboardEntry } from "../../types/clipboard";

const events = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>());
const windowEvents = vi.hoisted(() => new Map<string, () => void>());

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    events.set(name, handler);
    return () => events.delete(name);
  }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    onFocusChanged: vi.fn().mockResolvedValue(() => {}),
    listen: vi.fn(async (name: string, handler: () => void) => {
      windowEvents.set(name, handler);
      return () => windowEvents.delete(name);
    }),
    hide: vi.fn(),
    show: vi.fn(),
    setFocus: vi.fn(),
  }),
}));

// Development builds always show the welcome guide, which would cover the list.
vi.mock("../../hooks/useOnboarding", () => ({
  useOnboarding: () => ({ shouldShow: false, markDone: vi.fn() }),
  resetOnboarding: vi.fn(),
}));

let clip: ClipboardEntry;

function searchResponse(items: ClipboardEntry[]) {
  return {
    items: items.map((item) => ({ ...item, matches: [] })),
    total_unfiltered: items.length,
    filter_counts: { all: items.length, starred: 0, text: items.length, image: 0, notes: 0 },
    app_counts: {},
    app_last_used: {},
    tag_counts: {},
    regex_error: false,
  };
}

function emit(name: string, payload: unknown) {
  act(() => events.get(name)?.({ payload }));
}

/** What Windows does after activate_window: no-focus ends, then the window gets focus. */
function activationArrives() {
  emit("no-focus-changed", false);
  act(() => windowEvents.get("tauri://focus")?.());
}

async function openApp(expectedText = "hello") {
  render(
    <ToastProvider>
      <App />
    </ToastProvider>,
  );
  await screen.findByText(expectedText);
  await waitFor(() => expect(events.has("no-focus-changed")).toBe(true));
  await waitFor(() => expect(windowEvents.has("tauri://focus")).toBe(true));
}

async function openInNoFocusMode() {
  await openApp();
  emit("no-focus-changed", true);
}

describe("dialogs opened from no-focus mode", () => {
  beforeEach(() => {
    events.clear();
    windowEvents.clear();
    clip = makeEntry(1, { content: "hello", tags: [] });
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      switch (command) {
        case "write_paste_clipboard":
          return 42;
        case "search_items":
          return searchResponse([clip]);
        case "db_get_item":
          return clip;
        case "db_list_tags":
          return [];
        case "get_all_app_icons":
          return [];
        default:
          return undefined;
      }
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem("beetroot_last_type_filter");
    delete window.__beetrootPopup;
    vi.mocked(invoke).mockReset().mockResolvedValue("");
  });

  it.each([
    ["starred", "starred"],
    ["invalid", "all"],
  ])("validates and restores %s before the first search", async (saved, expected) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ rememberTypeFilter: true }));
    localStorage.setItem("beetroot_last_type_filter", saved);
    vi.mocked(invoke).mockClear();
    await openInNoFocusMode();
    const first = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === "search_items");
    expect(first?.[1]).toMatchObject({ request: { type_filter: expected } });
    expect(localStorage.getItem("beetroot_last_type_filter")).toBe(expected);
  });

  it("removes stale rows, menu and batch actions on search failure and offers retry", async () => {
    await openApp();
    fireEvent.click(screen.getByText("hello"), { ctrlKey: true });
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByText("hello"), { button: 2 });
    expect(screen.getByRole("menu")).toBeInTheDocument();
    const original = vi.mocked(invoke).getMockImplementation()!;
    let fail = true;
    vi.mocked(invoke).mockImplementation(async (cmd, args, options) => {
      if (cmd === "search_items" && fail) throw new Error("Database is busy");
      return original(cmd, args, options);
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByRole("button", { name: /^Text,/ }));
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.queryByText("hello")).toBeNull();
      expect(screen.queryByText("1 selected")).toBeNull();
      expect(await screen.findByRole("alert")).toHaveTextContent("Database is busy");
      fail = false;
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await screen.findByText("hello");
      expect(screen.getByText("1 selected")).toBeInTheDocument();
    } finally {
      error.mockRestore();
    }
  });

  it("waits for the main shortcut to release Ctrl+Backquote before registering plain-text paste", async () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ hotkey: "Alt+KeyV", plainTextHotkey: "Ctrl+Backquote" }),
    );
    const original = vi.mocked(invoke).getMockImplementation()!;
    let finish!: () => void;
    const changing = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.mocked(invoke)
      .mockClear()
      .mockImplementation((cmd, args, options) =>
        cmd === "change_hotkey" ? changing : original(cmd, args, options),
      );
    await openApp();
    expect(invoke).toHaveBeenCalledWith("change_hotkey", { shortcutStr: "Alt+KeyV" });
    expect(invoke).not.toHaveBeenCalledWith("register_plain_text_hotkey", expect.anything());
    await act(async () => finish());
    expect(invoke).toHaveBeenCalledWith("register_plain_text_hotkey", {
      shortcutStr: "Ctrl+Backquote",
    });
  });

  it("confirms only the current live no-focus popup and stops on activation", async () => {
    await openApp();
    vi.useFakeTimers();
    window.__beetrootPopup = 7;
    emit("no-focus-changed", true);
    const confirmations = () =>
      vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "confirm_no_focus");
    expect(confirmations()).toEqual([["confirm_no_focus", { generation: 7, autoPaste: true }]]);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(confirmations()).toHaveLength(2);
    window.__beetrootPopup = 9;
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(confirmations()).toHaveLength(2);
    emit("no-focus-changed", true);
    expect(confirmations()[2]).toEqual(["confirm_no_focus", { generation: 9, autoPaste: true }]);
    emit("no-focus-changed", false);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(confirmations()).toHaveLength(3);
  });

  it("disables Enter buffering before the first Copy-only interception", async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ pasteMode: "copy" }));
    window.__beetrootPopup = 7;
    await openInNoFocusMode();
    expect(invoke).toHaveBeenCalledWith("confirm_no_focus", { generation: 7, autoPaste: false });
  });

  it("blocks native dead keys while a preview owns Space and restores search on close", async () => {
    window.__beetrootPopup = 7;
    await openInNoFocusMode();
    await act(async () => window.__beetrootAction?.("space"));
    await screen.findByRole("dialog", { name: "Clip preview" });
    expect(invoke).toHaveBeenCalledWith("set_no_focus_view", {
      view: "block-search",
      generation: 7,
    });
    act(() => window.__beetrootAction?.("search:ê"));
    expect(screen.getByLabelText("Search clips")).toHaveValue("");
    await act(async () => window.__beetrootAction?.("space"));
    expect(invoke).toHaveBeenCalledWith("set_no_focus_view", {
      view: "allow-search",
      generation: 7,
    });
    act(() => window.__beetrootAction?.("search:e"));
    expect(screen.getByLabelText("Search clips")).toHaveValue("e");
  });

  it("blocks native dead keys for a menu outside the overlay state", async () => {
    await openInNoFocusMode();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    try {
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "block-search" }),
      );
    } finally {
      menu.remove();
    }
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "allow-search" }),
    );
  });

  it.each(["down", "search", "quick-select", "search then quick-select"])(
    "uses the intended clip when the hook delivers %s in one turn",
    async (gesture) => {
      const other = makeEntry(2, { content: "a 2nd clip" });
      const original = vi.mocked(invoke).getMockImplementation()!;
      vi.mocked(invoke).mockImplementation(async (cmd, args, options) => {
        if (cmd === "search_items") {
          const { request } = args as { request: { query: string } };
          return searchResponse(request.query === "a 2" ? [other] : [clip, other]);
        }
        if (cmd === "db_get_item" && (args as { id: number }).id === 2) return other;
        return original(cmd, args, options);
      });
      await openInNoFocusMode();
      vi.mocked(invoke).mockClear();
      act(() => {
        if (gesture === "quick-select") {
          window.__beetrootAction?.("quick-select-1");
          return;
        }
        if (gesture === "down") window.__beetrootNav?.("down");
        else {
          window.__beetrootAction?.("search:a");
          window.__beetrootAction?.("space");
          window.__beetrootAction?.("search:2");
          if (gesture === "search then quick-select") {
            window.__beetrootAction?.("quick-select-0");
            return;
          }
        }
        window.__beetrootAction?.("enter");
      });
      if (gesture === "search") expect(screen.getByLabelText("Search clips")).toHaveValue("a 2");
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("write_paste_clipboard", {
          generation: 0,
          text: other.content,
        }),
      );
      expect(invoke).not.toHaveBeenCalledWith("db_get_item", { id: 1 });
      expect(invoke).not.toHaveBeenCalledWith("activate_window");
    },
  );

  it("masks a password ending one character beyond the list cutoff, including the tooltip", async () => {
    const content = " ".repeat(180) + 'password="abc1234567"' + "x".repeat(500);
    const row = { ...clip, content: content.slice(0, 200), mask_context: content.slice(200, 501) };
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "search_items") return searchResponse([row]);
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
    });
    const { container } = render(
      <ToastProvider>
        <App />
      </ToastProvider>,
    );
    const masked = await screen.findByText("Sensitive content");
    expect(container.innerHTML).not.toContain("abc1234567");
    fireEvent.mouseEnter(masked);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  async function openLongHistory() {
    const items = [clip, ...Array.from({ length: 499 }, (_, i) => makeEntry(i + 2))];
    const original = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation(async (cmd, args, options) =>
      cmd === "search_items" ? searchResponse(items) : original(cmd, args, options),
    );
    await openApp();
  }

  it("keeps keyboard selection when the list scrolls under a stationary pointer", async () => {
    await openLongHistory();
    const list = screen.getByRole("listbox");
    const pointer = { clientX: 80, clientY: 120 };
    fireEvent.pointerMove(screen.getByText("hello"), pointer);
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.wheel(list, { ...pointer, deltaY: 8000 });
    list.scrollTop = 8000;
    fireEvent.scroll(list);
    const row = screen.getByText("Item 201");
    fireEvent.mouseEnter(row, pointer);
    fireEvent.pointerMove(row, pointer);
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-2");
    expect(list.scrollTop).toBe(8000);

    fireEvent.pointerMove(row, { ...pointer, clientX: 81 });
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-201");
    expect(list.scrollTop).toBe(8000);
    fireEvent.keyDown(window, { key: "Home" });
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-1");
    expect(list.scrollTop).toBe(0);
  });

  it("shows the top hit after typing or refining a query while scrolled down", async () => {
    await openLongHistory();
    for (const query of ["h", "he"]) {
      const list = screen.getByRole("listbox");
      fireEvent.keyDown(window, { key: "ArrowDown" });
      list.scrollTop = 8000;
      fireEvent.scroll(list);
      expect(list.querySelector("#clip-item-1")).toBeNull();
      fireEvent.change(screen.getByLabelText("Search clips"), { target: { value: query } });
      const results = await screen.findByRole("listbox");
      expect(results).toHaveAttribute("aria-activedescendant", "clip-item-1");
      expect(results.scrollTop).toBe(0);
    }
  });

  it("keeps the scrolled history in place when starring and deleting visible rows", async () => {
    let items = [clip, ...Array.from({ length: 499 }, (_, i) => makeEntry(i + 2))];
    const original = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation(async (cmd, args, options) => {
      if (cmd === "search_items") return searchResponse(items);
      if (cmd === "db_toggle_star") items[200] = { ...items[200], starred: true };
      if (cmd === "db_stage_delete") items = items.filter((item) => item.id !== 202);
      return original(cmd, args, options);
    });
    await openApp();
    const list = screen.getByRole("listbox");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-2");
    list.scrollTop = 8000;
    fireEvent.scroll(list);
    const row = (id: number) => within(document.getElementById("clip-item-" + id)!);
    fireEvent.click(row(201).getByLabelText("Star"));
    await row(201).findByLabelText("Unstar");
    expect(list.scrollTop).toBe(8000);
    fireEvent.click(row(202).getByLabelText("Delete"));
    await screen.findByRole("button", { name: "Undo" });
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-1");
    expect(list.scrollTop).toBe(8000);
    fireEvent.keyDown(window, { key: "Home" });
    expect(list.scrollTop).toBeLessThan(100);
  });

  it("opens the clip menu on a row right-click", async () => {
    await openApp();
    expect(fireEvent.contextMenu(screen.getByText("hello"), { button: 2 })).toBe(false);
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("keeps the tag editor open through its own activation and takes typing", async () => {
    await openInNoFocusMode();
    act(() => window.__beetrootAction?.("tags"));
    expect(invoke).toHaveBeenCalledWith("activate_window");
    activationArrives();
    // One activation can raise a second focus event on Windows.
    act(() => windowEvents.get("tauri://focus")?.());

    const dialog = screen.getByRole("dialog", { name: "Tags" });
    const input = screen.getByRole("textbox", { name: "Find or create a tag" });
    expect(dialog).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "work" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("db_set_clip_tags", {
        ids: [1],
        add: ["work"],
        remove: [],
      }),
    );

    // Only a focus after a hide is a real reopen.
    emit("window-hidden", null);
    act(() => windowEvents.get("tauri://focus")?.());
    expect(screen.queryByRole("dialog", { name: "Tags" })).toBeNull();
  });

  it("keeps a second tag editor open in the same popup session", async () => {
    await openInNoFocusMode();
    act(() => window.__beetrootAction?.("tags"));
    activationArrives();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Tags" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Tags" })).toBeNull();

    // The app still thinks the window is focused, but Windows took it back to no-focus mode.
    const later = Date.now() + 1000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    act(() => window.__beetrootAction?.("tags"));
    act(() => windowEvents.get("tauri://focus")?.());
    now.mockRestore();
    expect(screen.getByRole("dialog", { name: "Tags" })).toBeInTheDocument();
  });

  it.each(["list", "preview"])(
    "queues immediate hook undo behind the first %s delete",
    async (view) => {
      let staged!: () => void;
      const pending = new Promise<void>((resolve) => {
        staged = resolve;
      });
      const original = vi.mocked(invoke).getMockImplementation()!;
      vi.mocked(invoke).mockImplementation(async (command, args) => {
        if (command === "db_stage_delete") return pending;
        if (command === "db_undo_delete") return 1;
        return original(command, args);
      });
      await openInNoFocusMode();
      if (view === "preview") await act(async () => window.__beetrootAction?.("space"));
      let deletion: ReturnType<NonNullable<typeof window.__beetrootAction>>;
      await act(async () => {
        deletion = window.__beetrootAction?.("delete");
        expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "undo" });
        window.__beetrootAction?.("undo");
      });
      const stage = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === "db_stage_delete");
      expect(stage).toBeDefined();
      expect(invoke).not.toHaveBeenCalledWith("db_undo_delete", expect.anything());
      await act(async () => {
        staged();
        expect(await deletion).toBe(true);
      });
      const { token } = stage![1] as { token: string };
      expect(vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "db_undo_delete")).toEqual([
        ["db_undo_delete", { token }],
      ]);
      expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "no-undo" });
    },
  );

  it.each(["cancel", "undo", "button"])(
    "reports the outcome of tagged deletion from the hook (%s)",
    async (mode) => {
      clip = { ...clip, tags: ["work"], starred: true };
      let deleted = false;
      vi.mocked(invoke).mockImplementation(async (command) => {
        if (command === "search_items") return searchResponse(deleted ? [] : [clip]);
        if (command === "db_stage_delete") deleted = true;
        if (command === "db_undo_delete") {
          deleted = false;
          return 1;
        }
        if (command === "db_list_tags" || command === "get_all_app_icons") return [];
      });
      await openInNoFocusMode();
      let deletion!: ReturnType<NonNullable<typeof window.__beetrootAction>>;
      act(() => {
        deletion = window.__beetrootAction?.("delete");
      });
      expect(invoke).toHaveBeenCalledWith("activate_window");
      activationArrives();
      const dialog = screen.getByRole("alertdialog", { name: "Delete this clip?" });
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(deleted).toBe(false);
      if (mode === "cancel") {
        await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
        expect(await deletion).toBe(false);
        expect(invoke).not.toHaveBeenCalledWith("db_stage_delete", expect.anything());
        expect(screen.getByText("hello")).toBeInTheDocument();
        return;
      }
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete clip" }));
      expect(await deletion).toBe(true);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByText("hello")).toBeNull();
      const button = screen.getByRole("button", { name: "Undo" });
      expect(button).toHaveTextContent("Ctrl+Z");
      expect(button).toHaveAttribute("aria-keyshortcuts", "Control+Z");
      expect(button.closest('[role="status"]')).toHaveTextContent(/Deleted 1 clip.*Undo/);
      if (mode === "button") fireEvent.click(button);
      else await act(async () => window.__beetrootAction?.("undo"));
      expect(
        (await screen.findByText("Restored 1 clip")).closest('[role="status"]'),
      ).not.toBeNull();
      expect(await screen.findByText("hello")).toBeInTheDocument();
    },
  );

  it("only advertises clip undo while the search field does not own Ctrl+Z", async () => {
    await openApp();
    const input = screen.getByRole("combobox");
    input.focus();
    fireEvent.input(input, { target: { value: "hel" } });
    await screen.findByRole("option");
    fireEvent.keyDown(input, { key: "Delete", altKey: true });
    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(undo).not.toHaveTextContent("Ctrl+Z");
    expect(undo).not.toHaveAttribute("aria-keyshortcuts");
    expect(fireEvent.keyDown(input, { key: "z", ctrlKey: true })).toBe(true);
    act(() => input.blur());
    expect(undo).toHaveAttribute("aria-keyshortcuts", "Control+Z");
    act(() => input.focus());
    expect(undo).not.toHaveTextContent("Ctrl+Z");
    fireEvent.click(undo);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("db_undo_delete", expect.anything()));
  });

  it("hides the tag filter when there are no tags", async () => {
    await openApp();
    expect(screen.queryByRole("button", { name: "Filter by tag" })).toBeNull();
  });

  it("offers unused tags with a zero count even when history is empty", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "search_items") return searchResponse([]);
      if (command === "db_list_tags") return [{ name: "Work", count: 0 }];
      if (command === "get_all_app_icons") return [];
    });
    await openApp("Clipboard history is empty");
    fireEvent.click(await screen.findByRole("button", { name: "Filter by tag" }));
    fireEvent.click(screen.getByRole("option", { name: "Work 0" }));
    expect(await screen.findByText("Try another tag or clear the filter.")).toBeInTheDocument();
  });

  it("keeps the preview's note field open through the activation it causes", async () => {
    clip = makeEntry(1, { content: "hello", tags: ["work"] });
    const other = makeEntry(2, { content: "second", tags: ["work"] });
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === "search_items")
        return { ...searchResponse([clip, other]), tag_counts: { work: 2 } };
      if (command === "db_get_item") return other;
      if (command === "db_list_tags") return [{ name: "work", count: 2 }];
      if (command === "get_all_app_icons") return [];
      return undefined;
    });
    await openInNoFocusMode();
    // A tag filter and a second clip selected: a view reset would clear both.
    fireEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    fireEvent.click(
      within(await screen.findByRole("listbox", { name: "Tags" })).getByRole("option", {
        name: /work/,
      }),
    );
    await screen.findByRole("button", { name: "Change tag filter, work" });
    act(() => window.__beetrootNav?.("down"));
    expect(document.getElementById("clip-item-2")).toHaveAttribute("aria-selected", "true");
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    // Seconds later, so the activation from opening the preview no longer covers this one.
    const later = Date.now() + 1000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    fireEvent.click(within(preview).getByRole("button", { name: /Add note/ }));
    const note = within(preview).getByRole("textbox", { name: "Note" });
    fireEvent.focus(note);
    expect(invoke).toHaveBeenCalledWith("activate_window");
    activationArrives();
    now.mockRestore();
    expect(within(preview).getByRole("textbox", { name: "Note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change tag filter, work" })).toBeInTheDocument();
    expect(document.getElementById("clip-item-2")).toHaveAttribute("aria-selected", "true");
  });

  it("keeps the note field open when activation briefly takes focus from the page", async () => {
    await openInNoFocusMode();
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    fireEvent.click(within(preview).getByRole("button", { name: /Add note/ }));
    const note = within(preview).getByRole("textbox", { name: "Note" });
    // Windows moves focus to the window frame and back while it activates the window: the
    // field gets a blur while the page has no focus, then its focus back.
    fireEvent.change(note, { target: { value: "draft" } });
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    fireEvent.blur(note);
    hasFocus.mockRestore();
    expect(within(preview).getByRole("textbox", { name: "Note" })).toHaveValue("draft");
    expect(invoke).not.toHaveBeenCalledWith("db_update_note", expect.anything());
    vi.mocked(invoke).mockRejectedValueOnce(new Error("write failed"));
    fireEvent.click(within(preview).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(note).toHaveAttribute("aria-invalid", "true"));
    expect(invoke).toHaveBeenCalledWith("db_update_note", { id: 1, note: "draft" });
    expect(note).toHaveValue("draft");
    act(() => window.__beetrootAction?.("escape"));
    expect(within(preview).getByRole("button", { name: "Add note" })).toBeInTheDocument();
  });

  it.each([false, true])(
    "opens the preview by ID and respects a saved Alt+O (taken=%s)",
    async (taken) => {
      if (taken) localStorage.setItem(SETTINGS_KEY, JSON.stringify({ hotkey: "Alt+KeyO" }));
      await openTwoClips(openInNoFocusMode);
      act(() => window.__beetrootNav?.("down"));
      fireEvent.pointerMove(screen.getByText("hello"), { clientX: 40, clientY: 60 });
      clip = { ...clip, content_type: "image", image_path: "/viewer.png" };
      await act(async () => window.__beetrootAction?.("space"));
      const preview = await screen.findByRole("dialog", { name: "Clip preview" });
      const button = within(preview).getByRole("button", { name: "Open in viewer" });
      const img = preview.querySelector("img")!;
      Object.defineProperties(img, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
      fireEvent.load(img);
      expect(invoke).toHaveBeenCalledWith("set_no_focus_view", {
        view: taken ? "image" : "image-viewer",
      });

      const opens = () =>
        vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "open_image_external");
      if (!taken) await act(async () => window.__beetrootAction?.("open-viewer"));
      emit("no-focus-changed", false);
      const key = { key: "o", code: "KeyO", altKey: true };
      fireEvent.keyDown(preview, { ...key, ctrlKey: true });
      fireEvent.keyDown(preview, { ...key, repeat: true });
      fireEvent.keyDown(preview, key);
      expect(opens()).toEqual(taken ? [] : Array(2).fill(["open_image_external", { id: clip.id }]));
      vi.mocked(invoke).mockRejectedValueOnce(new Error("Shell failure"));
      fireEvent.click(button);
      expect(await screen.findByText("Failed to open image in viewer")).toBeInTheDocument();
      expect(preview).toBeInTheDocument();
    },
  );

  it.each([false, true])("guards Alt+T during OCR (sensitive=%s)", async (sensitive) => {
    await openInNoFocusMode();
    clip = { ...clip, content_type: "image", image_path: "/clip.png" };
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    let finish!: (text: string) => void;
    vi.mocked(invoke).mockImplementationOnce(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    fireEvent.click(within(preview).getByRole("button", { name: "OCR" }));
    expect(invoke).toHaveBeenCalledWith("ocr_image", { path: "/clip.png" });
    vi.mocked(invoke).mockClear();
    act(() => window.__beetrootAction?.("transform"));
    emit("no-focus-changed", false);
    fireEvent.keyDown(preview, { code: "KeyT", altKey: true });
    expect(invoke).not.toHaveBeenCalledWith("db_get_item", { id: 1 });
    await act(async () =>
      finish(sensitive ? "password=" + "aZ3kQ9xW".repeat(2) : "extracted text"),
    );
    if (sensitive) {
      expect(within(preview).getByRole("button", { name: "AI" })).toBeDisabled();
      fireEvent.keyDown(preview, { code: "KeyT", altKey: true });
      expect(invoke).not.toHaveBeenCalledWith("db_get_item", { id: 1 });
      fireEvent.click(within(preview).getAllByRole("button", { name: "Reveal" })[0]);
    }
    fireEvent.keyDown(preview, { code: "KeyT", altKey: true });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("db_get_item", { id: 1 }));
  });

  async function openTwoClips(open: typeof openApp) {
    const other = makeEntry(2, { content: "second", tags: [] });
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "get_search_keys") return { dead: { Quote: "´" }, pairs: {} };
      if (command === "search_items") return searchResponse([clip, other]);
      if (command === "write_paste_clipboard") return 42;
      if (command === "db_get_item") return (args as { id: number }).id === 1 ? clip : other;
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
      return undefined;
    });
    await open();
    await screen.findByText("second");
  }

  async function selectTwoClips(open = openInNoFocusMode) {
    await openTwoClips(open);
    fireEvent.click(screen.getByText("hello"), { ctrlKey: true });
    fireEvent.click(screen.getByText("second"), { ctrlKey: true });
  }

  it("previews on Space after an arrow cancels a dead key in focused search", async () => {
    await openTwoClips(openApp);
    const input = screen.getByLabelText("Search clips");
    input.focus();
    fireEvent.keyDown(input, { key: "Dead", code: "Quote" });
    fireEvent.keyDown(input, { key: "ArrowDown", code: "ArrowDown" });
    expect(fireEvent.keyDown(input, { key: "´", code: "Space" })).toBe(false);
    expect(await screen.findByRole("dialog", { name: "Clip preview" })).toHaveTextContent("second");
    expect(input).toHaveValue("");
  });

  it("keeps dead key then Space available for native accent input", async () => {
    await openTwoClips(openApp);
    const input = screen.getByLabelText("Search clips");
    input.focus();
    fireEvent.keyDown(input, { key: "Dead", code: "Quote" });
    expect(fireEvent.keyDown(input, { key: "´", code: "Space" })).toBe(true);
    expect(screen.queryByRole("dialog", { name: "Clip preview" })).toBeNull();
  });

  it.each(["hook", "focused"])(
    "selects without scrolling and previews the pointed clip on Space (%s)",
    async (mode) => {
      await openTwoClips(mode === "hook" ? openInNoFocusMode : openApp);
      const list = screen.getByRole("listbox");
      const scroll = vi.spyOn(list, "scrollTo");
      act(() => {
        fireEvent.pointerMove(screen.getByText("second"), { clientX: 40, clientY: 100 });
        if (mode === "hook") window.__beetrootAction?.("space");
        else fireEvent.keyDown(window, { key: " ", code: "Space" });
      });
      expect(list).toHaveAttribute("aria-activedescendant", "clip-item-2");
      expect(scroll).not.toHaveBeenCalled();
      expect(await screen.findByRole("dialog", { name: "Clip preview" })).toHaveTextContent(
        "second",
      );
    },
  );

  it.each(["row", "menu", "preview", "batch"])(
    "Escape cancels tagged deletion from the %s without losing the selection",
    async (source) => {
      clip = { ...clip, tags: ["work"] };
      if (source === "batch") {
        await selectTwoClips(openApp);
        const toolbar = screen.getByRole("toolbar", { name: "Selection actions" });
        fireEvent.click(within(toolbar).getByRole("button", { name: "Delete" }));
      } else {
        await openApp();
        if (source === "row") {
          fireEvent.click(within(screen.getByRole("option")).getByLabelText("Delete"));
        } else if (source === "menu") {
          fireEvent.contextMenu(screen.getByText("hello"), { button: 2 });
          fireEvent.click(screen.getByRole("menuitem", { name: /Delete/ }));
        } else {
          fireEvent.keyDown(window, { key: " " });
          const preview = await screen.findByRole("dialog", { name: "Clip preview" });
          fireEvent.keyDown(preview, { key: "Delete", altKey: true });
        }
      }
      const dialog = screen.getByRole("alertdialog");
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(invoke).not.toHaveBeenCalledWith("db_stage_delete", expect.anything());
      if (source === "batch") expect(screen.getByText("2 selected")).toBeInTheDocument();
      if (source === "preview")
        expect(screen.getByRole("dialog", { name: "Clip preview" })).toBeInTheDocument();
      expect(document.getElementById("clip-item-1")).toBeInTheDocument();
    },
  );

  it("cancels Enter when broadening a search brings back a hidden selection", async () => {
    const other = makeEntry(2, { content: "second", tags: [] });
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "search_items") {
        const { request } = args as { request: { query: string } };
        return searchResponse(request.query ? [clip] : [clip, other]);
      }
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
    });
    await openApp();
    fireEvent.click(screen.getByText("second"), { ctrlKey: true });
    const search = screen.getByLabelText("Search clips");
    fireEvent.change(search, { target: { value: "hello" } });
    await screen.findByText("hello");
    await waitFor(() => expect(screen.queryByText("second")).toBeNull());
    expect(screen.queryByText("1 selected")).toBeNull();
    vi.mocked(invoke).mockClear();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await screen.findByText("1 selected");
    expect(invoke).not.toHaveBeenCalledWith("db_get_item", expect.anything());
    expect(invoke).not.toHaveBeenCalledWith("paste_selected_item", expect.anything());
  });

  it.each(["hook", "focused"])("Enter pastes the batch with newlines (%s)", async (mode) => {
    await selectTwoClips(mode === "hook" ? openInNoFocusMode : openApp);
    vi.mocked(writeText).mockClear();
    if (mode === "hook") await act(async () => window.__beetrootAction?.("enter"));
    else fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
    expect(invoke).toHaveBeenCalledWith("write_paste_clipboard", {
      generation: 0,
      text: "hello\nsecond",
    });
    expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
  });

  it.each(["pinned", "copy"])(
    "Enter reuses the footer separator and only copies in %s mode",
    async (mode) => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(mode === "pinned" ? { windowMode: mode } : { pasteMode: mode }),
      );
      await selectTwoClips(openApp);
      fireEvent.click(screen.getByRole("button", { name: /separated by/ }));
      fireEvent.click(screen.getByRole("menuitemradio", { name: "Comma" }));
      await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
      if (mode === "copy") emit("no-focus-changed", true);
      fireEvent.click(screen.getByText("second"), { ctrlKey: true });
      fireEvent.click(screen.getByText("hello"), { ctrlKey: true });
      vi.mocked(writeText).mockClear();
      if (mode === "copy") await act(async () => window.__beetrootAction?.("enter"));
      else fireEvent.keyDown(window, { key: "Enter" });
      await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
      expect(writeText).toHaveBeenCalledExactlyOnceWith("hello, second");
      expect(invoke).not.toHaveBeenCalledWith("paste_selected_item", expect.anything());
      expect(invoke).not.toHaveBeenCalledWith("hide_window");
    },
  );

  it("hook Enter keeps the keyboard target after clearing the batch and hovering another clip", async () => {
    await selectTwoClips();
    act(() => window.__beetrootAction?.("escape"));
    act(() => window.__beetrootNav?.("down"));
    fireEvent.mouseMove(window);
    fireEvent.mouseEnter(screen.getByText("hello"));
    expect(screen.getByRole("listbox")).toHaveAttribute("aria-activedescendant", "clip-item-2");
    vi.mocked(writeText).mockClear();
    await act(async () => window.__beetrootAction?.("enter"));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("write_paste_clipboard", {
        generation: 0,
        text: "second",
      }),
    );
    expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
  });

  it.each(["auto", "pinned", "multiple"])("handles image-only Enter (%s)", async (mode) => {
    const images = [2, 3].map((id) =>
      makeEntry(id, { content_type: "image", image_path: "/" + id + ".png" }),
    );
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "search_items") return searchResponse([clip, ...images]);
      if (command === "write_paste_clipboard") return 42;
      if (command === "read_image_base64") return (args as { path: string }).path;
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
    });
    if (mode === "pinned") {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ windowMode: mode }));
      await openApp();
    } else await openInNoFocusMode();
    const rows = screen.getAllByRole("option");
    fireEvent.click(rows[2], { ctrlKey: true });
    if (mode === "multiple") fireEvent.click(rows[1], { ctrlKey: true });
    vi.mocked(writeText).mockClear();
    vi.mocked(writeImageBase64).mockClear();
    if (mode === "pinned") fireEvent.keyDown(window, { key: "Enter" });
    else await act(async () => window.__beetrootAction?.("enter"));
    if (mode === "multiple") {
      expect(await screen.findByText("Select one image at a time.")).toBeInTheDocument();
      expect(screen.getByText("2 selected")).toBeInTheDocument();
      expect(writeImageBase64).not.toHaveBeenCalled();
    } else {
      if (mode === "auto")
        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith("write_paste_clipboard", {
            generation: 0,
            image: "/3.png",
          }),
        );
      else await waitFor(() => expect(writeImageBase64).toHaveBeenCalledExactlyOnceWith("/3.png"));
      expect(screen.queryByText("1 selected")).toBeNull();
    }
    expect(writeText).not.toHaveBeenCalled();
    if (mode === "auto")
      expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
    else expect(invoke).not.toHaveBeenCalledWith("paste_selected_item", expect.anything());
  });

  it.each(["text", "image"] as const)("keeps no-focus Undo across a %s preview", async (type) => {
    const next = makeEntry(2, {
      content: "next",
      content_type: type,
      image_path: type === "image" ? "/two.png" : null,
    });
    let deleted = false;
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "search_items") return searchResponse(deleted ? [next] : [clip, next]);
      if (command === "db_get_item") return next;
      if (command === "db_stage_delete") deleted = true;
      if (command === "db_undo_delete") {
        deleted = false;
        return 1;
      }
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
    });
    await openInNoFocusMode();
    await act(async () => window.__beetrootAction?.("delete"));
    await screen.findByText("Deleted 1 clip");
    expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "undo" });
    vi.mocked(invoke).mockClear();
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    expect(invoke).not.toHaveBeenCalledWith("set_no_focus_view", { view: "no-undo" });
    await act(async () => window.__beetrootAction?.("undo"));
    expect(await screen.findByText("Restored 1 clip")).toBeInTheDocument();
    expect(preview).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("set_no_focus_view", { view: "no-undo" });
  });

  it.each(["hook", "focused"])("one Undo restores the Alt+Delete batch (%s)", async (mode) => {
    const selected = [2, 3, 4].map((id) => makeEntry(id, { content: `clip ${id}` }));
    let deleted = false;
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "search_items") return searchResponse(deleted ? [clip] : [clip, ...selected]);
      if (command === "db_stage_delete") deleted = true;
      if (command === "db_undo_delete") {
        deleted = false;
        return selected.length;
      }
      if (command === "db_list_tags" || command === "get_all_app_icons") return [];
    });
    await openInNoFocusMode();
    if (mode === "focused") emit("no-focus-changed", false);
    for (const item of selected) fireEvent.click(screen.getByText(item.content), { ctrlKey: true });
    expect(screen.getByRole("listbox")).toHaveAttribute("aria-activedescendant", "clip-item-1");
    if (mode === "hook")
      await act(async () => {
        expect(await window.__beetrootAction?.("delete")).toBe(true);
      });
    else fireEvent.keyDown(window, { key: "Delete", altKey: true });
    await screen.findByText("Deleted 3 clips");
    const stages = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "db_stage_delete");
    expect(stages).toEqual([["db_stage_delete", { ids: [2, 3, 4], token: expect.any(String) }]]);
    expect(screen.getByText("hello")).toBeInTheDocument();
    for (const item of selected) expect(screen.queryByText(item.content)).toBeNull();
    if (mode === "hook") act(() => window.__beetrootAction?.("undo"));
    else fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await screen.findByText("Restored 3 clips");
    const { token } = stages[0][1] as { token: string };
    expect(invoke).toHaveBeenCalledWith("db_undo_delete", { token });
    for (const item of selected) expect(await screen.findByText(item.content)).toBeInTheDocument();
    expect(screen.queryByText("3 selected")).toBeNull();
  });

  it("hides on the first hook Escape after clicking a type filter", async () => {
    await openInNoFocusMode();
    const chip = screen.getByRole("button", { name: /^Text,/ });
    await userEvent.click(chip);
    expect(chip).toHaveFocus();
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(invoke).not.toHaveBeenCalledWith("activate_window");
    expect(invoke).not.toHaveBeenCalledWith("hide_window");
    act(() => window.__beetrootAction?.("escape"));
    expect(invoke).toHaveBeenCalledWith("hide_window");
  });

  it.each(["hook", "activated", "focused"])("keeps selection on resize (%s)", async (mode) => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(mode === "focused");
    try {
      await selectTwoClips(mode === "focused" ? openApp : openInNoFocusMode);
    } finally {
      hasFocus.mockRestore();
    }
    if (mode === "activated") activationArrives();
    if (mode === "hook") act(() => window.__beetrootNav?.("down"));
    else fireEvent.keyDown(window, { key: "ArrowDown" });
    const list = screen.getByRole("listbox");
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-2");
    fireEvent.resize(window);
    act(() => windowEvents.get("tauri://focus")?.());
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-2");
    emit("window-hidden", null);
    activationArrives();
    expect(screen.queryByText("2 selected")).toBeNull();
    expect(list).toHaveAttribute("aria-activedescendant", "clip-item-1");
  });

  it("takes Tab into search and Shift+Tab into the footer without pasting on Enter", async () => {
    await openInNoFocusMode();
    act(() => window.__beetrootAction?.("tab"));
    expect(invoke).toHaveBeenCalledWith("activate_window");
    expect(screen.getByLabelText("Search clips")).toHaveFocus();
    act(() => window.__beetrootAction?.("shift-tab"));
    fireEvent.blur(window);
    activationArrives();
    const settings = screen.getByRole("button", { name: "Settings" });
    expect(settings).toHaveFocus();
    expect(fireEvent.keyDown(settings, { key: "Enter" })).toBe(true);
    expect(vi.mocked(invoke).mock.calls.some(([cmd]) => cmd === "paste_selected_item")).toBe(false);
  });

  it.each(["hook", "focused"])(
    "Escape via %s closes Paste, clears the batch, then hides",
    async (mode) => {
      await selectTwoClips();
      if (mode === "focused") emit("no-focus-changed", false);
      function escape() {
        if (mode === "hook") act(() => window.__beetrootAction?.("escape"));
        else {
          fireEvent.keyDown(document.activeElement!, { key: "Escape" });
          fireEvent.keyUp(document.activeElement!, { key: "Escape" });
        }
      }
      fireEvent.click(screen.getByRole("button", { name: /Paste/ }));
      expect(screen.getByRole("menu")).toBeInTheDocument();
      escape();
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.getByText("2 selected")).toBeInTheDocument();
      escape();
      expect(screen.queryByText("2 selected")).toBeNull();
      expect(invoke).not.toHaveBeenCalledWith("hide_window");
      escape();
      expect(invoke).toHaveBeenCalledWith("hide_window");
    },
  );

  it("lets Enter activate Tags after tabbing out of the separator menu and tapping Ctrl", async () => {
    await selectTwoClips(openApp);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /separated by/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    // WebView2 moves focus after the menu unmounts and before Tab keyup.
    const tags = screen.getByRole("button", { name: "Edit tags for 2 selected clips" });
    tags.focus();
    fireEvent.keyUp(tags, { key: "Tab" });
    vi.mocked(invoke).mockClear();
    await user.keyboard("{Control}{Enter}");
    expect(screen.getByRole("dialog", { name: "Tags for 2 clips" })).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith("write_paste_clipboard", expect.anything());
    expect(invoke).not.toHaveBeenCalledWith("paste_selected_item", expect.anything());
  });

  it("opens the tag editor for the selected clips from the batch footer", async () => {
    await selectTwoClips();
    fireEvent.click(await screen.findByRole("button", { name: "Edit tags for 2 selected clips" }));
    expect(screen.getByRole("dialog", { name: "Tags for 2 clips" })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("activate_window");
  });

  it.each(["Edit tags…", "Delete"])("returns to More after cancelling %s", async (action) => {
    clip = { ...clip, tags: ["work"] };
    await openApp();
    fireEvent.keyDown(window, { key: " " });
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    const more = within(preview).getByRole("button", { name: "More actions" });
    fireEvent.click(more);
    const item = within(preview).getByRole("menuitem", { name: action });
    act(() => item.focus());
    fireEvent.click(item);
    const dialog =
      action === "Delete"
        ? screen.getByRole("alertdialog")
        : screen.getByRole("dialog", { name: "Tags" });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(dialog).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });

  it("opens the tag editor for the previewed clip on Alt+G and returns to the preview", async () => {
    await openInNoFocusMode();
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    // The registered Alt+G hotkey arrives as the "tags" action while the preview is open.
    act(() => window.__beetrootAction?.("tags"));
    activationArrives();
    const editor = screen.getByRole("dialog", { name: "Tags" });
    const input = within(editor).getByRole("textbox");
    vi.mocked(invoke).mockClear();
    clip = { ...clip, tags: ["work"] };
    fireEvent.change(input, { target: { value: "work" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(invoke).toHaveBeenCalledWith("db_set_clip_tags", {
      ids: [1],
      add: ["work"],
      remove: [],
    });
    expect(input).toHaveValue("");
    expect(within(preview).getByText("work")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Tags" })).toBeNull();
    expect(preview).toHaveFocus();
    // Enter now arrives as a focused key. Run the paste feedback delay without a wall-clock wait.
    vi.mocked(invoke).mockClear();
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(screen.getByRole("dialog", { name: "Clip preview" }), { key: "Enter" });
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
      expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 0, sequence: 42 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the clips with a tag when a tag in the preview is clicked", async () => {
    clip = makeEntry(1, { content: "hello", tags: ["work"] });
    await openInNoFocusMode();
    await act(async () => window.__beetrootAction?.("space"));
    const preview = await screen.findByRole("dialog", { name: "Clip preview" });
    fireEvent.click(within(preview).getByRole("button", { name: "Show clips tagged “work”" }));
    expect(screen.queryByRole("dialog", { name: "Clip preview" })).toBeNull();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "search_items",
        expect.objectContaining({ request: expect.objectContaining({ tag_filter: "work" }) }),
      ),
    );
  });

  it("tracks hook and focused navigation from search without moving focus or leaking chip keys", async () => {
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === "search_items")
        return searchResponse([clip, makeEntry(2, { content: "second" })]);
      if (command === "db_list_tags") return [{ name: "work", count: 1 }];
      if (command === "get_all_app_icons") return [];
    });
    await openInNoFocusMode();
    const input = screen.getByRole("combobox");
    expect(screen.getByRole("listbox")).toHaveAttribute("id", input.getAttribute("aria-controls"));
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-1");
    act(() => window.__beetrootNav?.("down"));
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-2");
    act(() => window.__beetrootNav?.("home"));
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-1");
    act(() => window.__beetrootNav?.("end"));
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-2");
    emit("no-focus-changed", false);
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-1");
    expect(input).toHaveFocus();
    const chips = within(screen.getByRole("group", { name: "Clip type" })).getAllByRole("button");
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    fireEvent.keyDown(chips[0], { key: "End" });
    window.removeEventListener("keydown", seen);
    expect(seen).not.toHaveBeenCalled();
    expect(chips[chips.length - 1]).toHaveFocus();
    await waitFor(() => expect(input).toHaveAttribute("aria-activedescendant", "clip-item-1"));
    fireEvent.change(input, { target: { value: "#work" } });
    expect(document.querySelector(".search-bar__tokens mark")).toHaveTextContent("#work");
  });

  it("keeps the tag filter and the selection when the search field is clicked", async () => {
    clip = makeEntry(1, { content: "hello", tags: ["work"] });
    const other = makeEntry(2, { content: "second", tags: ["work"] });
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === "search_items")
        return { ...searchResponse([clip, other]), tag_counts: { work: 2 } };
      if (command === "db_list_tags") return [{ name: "work", count: 2 }];
      if (command === "get_all_app_icons") return [];
      return undefined;
    });
    await openInNoFocusMode();
    fireEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    fireEvent.click(
      within(await screen.findByRole("listbox", { name: "Tags" })).getByRole("option", {
        name: /work/,
      }),
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "search_items",
        expect.objectContaining({ request: expect.objectContaining({ tag_filter: "work" }) }),
      ),
    );
    await screen.findByRole("button", { name: "Change tag filter, work" });
    act(() => window.__beetrootNav?.("down"));
    expect(document.getElementById("clip-item-2")).toHaveAttribute("aria-selected", "true");

    const later = Date.now() + 1000;
    const now = vi.spyOn(Date, "now").mockReturnValue(later);
    fireEvent.mouseDown(screen.getByRole("combobox", { name: /Search/ }));
    act(() => windowEvents.get("tauri://focus")?.());
    now.mockRestore();
    expect(screen.getByRole("button", { name: "Change tag filter, work" })).toBeInTheDocument();
    expect(document.getElementById("clip-item-2")).toHaveAttribute("aria-selected", "true");
  });
});
