import { describe, it, expect, vi, afterEach } from "vitest";
import { render, renderHook, cleanup, act, fireEvent } from "@testing-library/react";
import { setDocumentLanguage } from "../../lib/direction";
import { useKeyboardNav } from "../useKeyboardNav";
import { makeEntry } from "../../test/fixtures";

const mockHide = vi.fn().mockResolvedValue(undefined);
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    onFocusChanged: vi.fn().mockResolvedValue(() => {}),
    listen: vi.fn().mockResolvedValue(() => {}),
    show: vi.fn(),
    setFocus: vi.fn(),
  }),
}));

vi.mock("../../lib/tauri", () => ({
  hideWindow: (...args: unknown[]) => mockHide(...args),
}));

vi.mock("../../lib/activation", () => ({
  activateForOverlay: vi.fn(),
  consumeExpectedFocus: () => false,
}));

function fireKey(key: string, opts: Partial<KeyboardEventInit> = {}) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...opts }));
}

describe("useKeyboardNav", () => {
  afterEach(() => {
    cleanup();
  });

  it.each(["ContextMenu", "F10", "hook"])("opens the selected row's menu with %s", (key) => {
    const items = [makeEntry(1), makeEntry(2)];
    const onItemContextMenu = vi.fn();
    const setSelectedIndex = vi.fn();
    const hasActiveOverlayRef = { current: false };
    const { getByRole } = render(<div id="clip-item-2" role="option" />);
    getByRole("option").getBoundingClientRect = () => new DOMRect(20, 40, 400, 32);
    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 1,
        setSelectedIndex,
        onItemContextMenu,
        hasActiveOverlayRef,
        onStar: vi.fn(),
        onDelete: vi.fn(),
        onSelect: vi.fn(),
      }),
    );
    const open = () =>
      key === "hook"
        ? window.__beetrootNav?.("context-menu")
        : fireEvent.keyDown(window, { key, shiftKey: key === "F10" });
    const input = render(<input className="search-input" defaultValue="typed" />).getByRole(
      "textbox",
    );
    fireEvent.keyDown(input, { key: "F10", shiftKey: true });
    fireEvent.keyDown(input, { key: "ContextMenu" });
    fireEvent.keyDown(window, { key: "F10", shiftKey: true, isComposing: true });
    fireKey("F10");
    fireKey("F10", { shiftKey: true, ctrlKey: true });
    open();
    expect(onItemContextMenu).toHaveBeenCalledExactlyOnceWith(28, 68, items[1]);
    // WebView2 can send a separate contextmenu after the keyboard shortcut.
    expect(fireEvent.contextMenu(document.body)).toBe(false);
    hasActiveOverlayRef.current = true;
    open();
    expect(onItemContextMenu).toHaveBeenCalledOnce();
    expect(setSelectedIndex).not.toHaveBeenCalled();
    hasActiveOverlayRef.current = false;
    getByRole("option").removeAttribute("id");
    render(<div id="clip-list" />);
    open();
    expect(onItemContextMenu).toHaveBeenLastCalledWith(8, 8, items[1]);
  });

  it("keeps edit menus and row handlers, and removes the browser guard on unmount", () => {
    const onRow = vi.fn();
    const { container } = render(
      <div>
        <input className="search-input" />
        <input type="password" />
        <textarea />
        <div contentEditable suppressContentEditableWarning>
          <span>edit</span>
        </div>
        <input type="checkbox" />
        <div role="option" onContextMenu={onRow} />
      </div>,
    );
    const { unmount } = renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onStar: vi.fn(),
        onDelete: vi.fn(),
      }),
    );
    for (const target of container.querySelectorAll("input:not([type=checkbox]), textarea, span")) {
      expect(fireEvent.contextMenu(target, { button: 2 })).toBe(true);
    }
    expect(fireEvent.contextMenu(container.querySelector("[type=checkbox]")!)).toBe(false);
    expect(fireEvent.contextMenu(container.querySelector("[role=option]")!)).toBe(false);
    expect(onRow).toHaveBeenCalledOnce();
    unmount();
    expect(fireEvent.contextMenu(document.body)).toBe(true);
  });

  it.each(["ContextMenu", "F10"])(
    "suppresses only the duplicate %s menu in empty search",
    (key) => {
      const { getByRole } = render(
        <>
          <input className="search-input" />
          <div id="clip-item-1" />
        </>,
      );
      const input = getByRole("textbox");
      const onItemContextMenu = vi.fn();
      renderHook(() =>
        useKeyboardNav({
          items: [makeEntry(1)],
          selectedIndex: 0,
          setSelectedIndex: vi.fn(),
          onSelect: vi.fn(),
          onStar: vi.fn(),
          onDelete: vi.fn(),
          onItemContextMenu,
        }),
      );
      const open = () => fireEvent.keyDown(input, { key, shiftKey: key === "F10" });
      expect(open()).toBe(false);
      expect(fireEvent.contextMenu(input)).toBe(false);
      expect(fireEvent.contextMenu(input)).toBe(true);
      open();
      fireEvent.pointerDown(input, { button: 2 });
      expect(fireEvent.contextMenu(input, { button: 2 })).toBe(true);
      fireEvent.change(input, { target: { value: "typed" } });
      expect(open()).toBe(true);
      expect(fireEvent.contextMenu(input)).toBe(true);
      expect(onItemContextMenu).toHaveBeenCalledTimes(2);
    },
  );

  it("jumps to the last and first filtered clips from the hook", () => {
    const setSelectedIndex = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(3), makeEntry(7)],
        selectedIndex: 0,
        setSelectedIndex,
        onStar: vi.fn(),
        onDelete: vi.fn(),
        onSelect: vi.fn(),
      }),
    );
    window.__beetrootNav?.("end");
    window.__beetrootNav?.("home");
    expect(setSelectedIndex.mock.calls).toEqual([[1], [0]]);
  });

  it("moves selection down on ArrowDown", () => {
    const setSelectedIndex = vi.fn();
    const items = [makeEntry(1), makeEntry(2), makeEntry(3)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("ArrowDown");
    // setSelectedIndex is called with an updater function
    expect(setSelectedIndex).toHaveBeenCalled();
    const updater = setSelectedIndex.mock.calls[0][0];
    expect(updater(0)).toBe(1);
    expect(updater(2)).toBe(2); // capped at length - 1
  });

  it("moves selection up on ArrowUp", () => {
    const setSelectedIndex = vi.fn();
    const items = [makeEntry(1), makeEntry(2)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 1,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("ArrowUp");
    expect(setSelectedIndex).toHaveBeenCalled();
    const updater = setSelectedIndex.mock.calls[0][0];
    expect(updater(1)).toBe(0);
    expect(updater(0)).toBe(0); // capped at 0
  });

  it("calls onSelect on Enter", () => {
    const onSelect = vi.fn();
    const items = [makeEntry(1), makeEntry(2)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 1,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("Enter");
    expect(onSelect).toHaveBeenCalledWith(items[1]);
  });

  it.each(["pin", "follow"])("keeps saved %s on physical KeyZ after a layout change", (binding) => {
    const onUndo = vi.fn(() => true);
    const toggle = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onUndo,
        onTogglePinWindow: toggle,
        onToggleFollowCursor: toggle,
        shortcutPinWindow: binding === "pin" ? "Ctrl+KeyZ" : "",
        shortcutFollowCursor: binding === "follow" ? "Ctrl+KeyZ" : "",
      }),
    );
    for (const key of ["y", "z", "я"]) {
      expect(fireEvent.keyDown(window, { key, code: "KeyZ", ctrlKey: true })).toBe(false);
    }
    expect(toggle).toHaveBeenCalledTimes(3);
    expect(onUndo).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "z", code: "KeyY", ctrlKey: true });
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it("takes only Ctrl+Z for clip undo, including with no results, and leaves editors alone", () => {
    const onUndo = vi.fn(() => true);
    renderHook(() =>
      useKeyboardNav({
        items: [],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onUndo,
      }),
    );
    const key = { key: "z", code: "KeyZ", ctrlKey: true };
    const { container } = render(
      <>
        <input className="search-input" />
        <textarea />
        <div contentEditable>
          <span />
        </div>
      </>,
    );
    const input = container.querySelector("input")!;
    expect(fireEvent.keyDown(input, key)).toBe(false);
    input.value = "work";
    expect(fireEvent.keyDown(input, key)).toBe(true);
    expect(fireEvent.keyDown(container.querySelector("textarea")!, key)).toBe(true);
    expect(fireEvent.keyDown(container.querySelector("span")!, key)).toBe(true);
    for (const modifiers of [
      { altKey: true },
      { shiftKey: true },
      { metaKey: true },
      { ctrlKey: false },
    ]) {
      expect(fireEvent.keyDown(window, { ...key, ...modifiers })).toBe(true);
    }
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(window, key)).toBe(false);
    expect(onUndo).toHaveBeenCalledTimes(2);
    for (const extra of [
      { key: "y" },
      { key: "w" },
      { key: "Process" },
      { keyCode: 229 },
      { isComposing: true },
    ]) {
      fireEvent.keyDown(window, { ...key, ...extra });
    }
    input.value = "";
    const original = document.queryCommandEnabled;
    document.queryCommandEnabled = () => true;
    try {
      expect(fireEvent.keyDown(input, key)).toBe(true);
    } finally {
      document.queryCommandEnabled = original;
    }
    for (const role of ["menu", "dialog"]) {
      const popup = render(<div role={role} />);
      fireEvent.keyDown(window, key);
      window.__beetrootAction?.("undo");
      popup.unmount();
    }
    expect(onUndo).toHaveBeenCalledTimes(2);
    window.__beetrootAction?.("undo");
    fireEvent.keyDown(window, { ...key, code: "KeyY" });
    expect(onUndo).toHaveBeenCalledTimes(4);
  });

  it("calls onDelete on Alt+Delete", () => {
    const onDelete = vi.fn();
    const items = [makeEntry(42)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete,
        onStar: vi.fn(),
      }),
    );

    fireKey("Delete", { altKey: true });
    expect(onDelete).toHaveBeenCalledWith(items[0]);
  });

  it("calls onStar on Alt+S", () => {
    const onStar = vi.fn();
    const items = [makeEntry(7)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar,
      }),
    );

    fireKey("s", { altKey: true, code: "KeyS" });
    expect(onStar).toHaveBeenCalledWith(7, true);
  });

  it("quick-selects from search, leaving Ctrl+C and keys under menus alone", () => {
    const onSelect = vi.fn();
    const onCopy = vi.fn();
    const items = [makeEntry(1), makeEntry(2)];
    const hasActiveOverlayRef = { current: false };
    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onCopy,
        onDelete: vi.fn(),
        onStar: vi.fn(),
        hasActiveOverlayRef,
      }),
    );
    const { getByRole } = render(<input className="search-input" />);
    const search = getByRole("textbox");
    search.focus();
    expect(fireEvent.keyDown(search, { key: "2", ctrlKey: true })).toBe(false);
    expect(onSelect).toHaveBeenCalledWith(items[1]);
    for (const extra of [{ isComposing: true }, { shiftKey: true }, { altKey: true }]) {
      expect(fireEvent.keyDown(search, { key: "2", ctrlKey: true, ...extra })).toBe(true);
    }
    fireEvent.keyDown(search, { key: "c", code: "KeyC", ctrlKey: true });
    expect(onCopy).not.toHaveBeenCalled();
    hasActiveOverlayRef.current = true;
    fireEvent.keyDown(search, { key: "1", ctrlKey: true });
    hasActiveOverlayRef.current = false;
    for (const role of ["menu", "alertdialog"]) {
      const popup = render(<div role={role} />);
      expect(fireEvent.keyDown(search, { key: "1", ctrlKey: true })).toBe(true);
      act(() => window.__beetrootAction?.("quick-select-0"));
      popup.unmount();
    }
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("quick-selects with Ctrl+1-9", () => {
    const onSelect = vi.fn();
    const items = [makeEntry(1), makeEntry(2), makeEntry(3)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("2", { ctrlKey: true });
    expect(onSelect).toHaveBeenCalledWith(items[1]);
  });

  it("quick-selects the unshifted AZERTY number row and leaves shifted chords free", () => {
    const onSelect = vi.fn();
    const items = Array.from({ length: 9 }, (_, i) => makeEntry(i + 1));
    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );
    const search = render(<input className="search-input" />).getByRole("textbox");
    search.focus();
    Array.from(`&é"'(-è_ç`).forEach((key, i) => {
      const code = `Digit${i + 1}`;
      expect(fireEvent.keyDown(search, { key, code, ctrlKey: true })).toBe(false);
      expect(onSelect).toHaveBeenLastCalledWith(items[i]);
    });
    fireEvent.keyDown(search, { key: "1", code: "Digit1", ctrlKey: true, shiftKey: true });
    expect(onSelect).toHaveBeenCalledTimes(9);
  });

  it("does not select out-of-bounds Ctrl+number", () => {
    const onSelect = vi.fn();
    const items = [makeEntry(1)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("5", { ctrlKey: true });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("hides window on Escape", () => {
    mockHide.mockClear();

    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("Escape");
    // Hide is deferred until keyup to prevent Escape leaking to the app behind
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    expect(mockHide).toHaveBeenCalled();
  });

  it("Escape keyup listener filters non-Escape releases (regression)", () => {
    // Regression: previously used { once: true } which fired on ANY keyup,
    // so a non-Escape release (e.g. user holding Shift) would consume the
    // listener without hiding the window. Listener must filter for Escape
    // and remove itself explicitly.
    mockHide.mockClear();

    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    // Press Escape — registers the keyup listener
    fireKey("Escape");
    // Reset between the keydown setup and the keyup phase: the keydown
    // handler may already have called hideWindow once during setup.
    mockHide.mockClear();

    // A non-Escape keyup must NOT trigger hide and must NOT consume the listener
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", bubbles: true }));
    expect(mockHide).not.toHaveBeenCalled();

    // The actual Escape keyup must trigger hide exactly once
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    expect(mockHide).toHaveBeenCalledTimes(1);

    // Listener removed itself — second Escape keyup is a no-op
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    expect(mockHide).toHaveBeenCalledTimes(1);
  });

  it.each(["Home", "End"])("ignores %s handled by a control", (key) => {
    const setSelectedIndex = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1), makeEntry(2)],
        selectedIndex: 0,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    expect(setSelectedIndex).not.toHaveBeenCalled();
  });

  it("jumps to first item on Home", () => {
    const setSelectedIndex = vi.fn();
    const items = [makeEntry(1), makeEntry(2), makeEntry(3)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 2,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("Home");
    expect(setSelectedIndex).toHaveBeenCalledWith(0);
  });

  it("jumps to last item on End", () => {
    const setSelectedIndex = vi.fn();
    const items = [makeEntry(1), makeEntry(2), makeEntry(3)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("End");
    expect(setSelectedIndex).toHaveBeenCalledWith(2);
  });

  it("jumps 10 up on PageUp, clamped to 0", () => {
    const setSelectedIndex = vi.fn();
    const items = Array.from({ length: 20 }, (_, i) => makeEntry(i + 1));

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 5,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("PageUp");
    expect(setSelectedIndex).toHaveBeenCalledWith(0); // max(0, 5 - 10) = 0
  });

  it("jumps 10 down on PageDown, clamped to last", () => {
    const setSelectedIndex = vi.fn();
    const items = Array.from({ length: 20 }, (_, i) => makeEntry(i + 1));

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 15,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    fireKey("PageDown");
    expect(setSelectedIndex).toHaveBeenCalledWith(19); // min(19, 15 + 10) = 19
  });

  it("calls onPreview on Space key", () => {
    const onPreview = vi.fn();
    const items = [makeEntry(1)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onPreview,
      }),
    );

    fireKey(" ");
    expect(onPreview).toHaveBeenCalledWith(items[0]);
  });

  it("calls onTransform on Alt+T", () => {
    const onTransform = vi.fn();
    const items = [makeEntry(1)];

    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onTransform,
      }),
    );

    fireKey("t", { altKey: true, code: "KeyT" });
    expect(onTransform).toHaveBeenCalledWith(items[0]);
  });

  it("closes the Transform overlay only for plain Alt+T", () => {
    const onCloseTransform = vi.fn(() => true);
    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        hasActiveOverlayRef: { current: true },
        onCloseTransform,
      }),
    );
    const key = { altKey: true, code: "KeyT" };
    for (const extra of [{ ctrlKey: true }, { shiftKey: true }, { metaKey: true }]) {
      fireKey("t", { ...key, ...extra });
    }
    expect(onCloseTransform).not.toHaveBeenCalled();
    fireKey("t", key);
    expect(onCloseTransform).toHaveBeenCalledOnce();
  });

  it.each(["preview", "batch"])("returns the %s paste promise to the hook", (mode) => {
    const item = makeEntry(1);
    const pasted = Promise.resolve();
    const onPreviewAction = vi.fn(() => pasted);
    const onEnter = vi.fn(() => pasted);
    const onSelect = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [item],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
        isPreviewOpenRef: { current: mode === "preview" },
        onPreviewAction,
        onEnter,
      }),
    );
    expect(window.__beetrootAction!("enter")).toBe(pasted);
    if (mode === "preview") {
      expect(onPreviewAction).toHaveBeenCalledExactlyOnceWith("enter");
      expect(onEnter).not.toHaveBeenCalled();
    } else {
      expect(onEnter).toHaveBeenCalledExactlyOnceWith(item);
      expect(onPreviewAction).not.toHaveBeenCalled();
    }
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("cleans up event listener on unmount", () => {
    const spy = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderHook(() =>
      useKeyboardNav({
        items: [],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
      }),
    );

    unmount();
    expect(spy).toHaveBeenCalledWith("keydown", expect.any(Function));
    spy.mockRestore();
  });

  describe("Enter while search results are pending", () => {
    function setup() {
      const onSelect = vi.fn();
      const props = {
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onDelete: vi.fn(),
        onStar: vi.fn(),
      };
      const { rerender } = renderHook((state) => useKeyboardNav({ ...props, ...state }), {
        initialProps: { items: [makeEntry(1)], searchPending: true, isNoFocus: false },
      });
      const arrive = (isNoFocus = false) =>
        rerender({ items: [makeEntry(2)], searchPending: false, isNoFocus });
      return { onSelect, arrive };
    }

    it("pastes the result of the typed query, not the old one", () => {
      const { onSelect, arrive } = setup();
      fireKey("Enter");
      expect(onSelect).not.toHaveBeenCalled();
      arrive();
      expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 2 }));
    });

    it.each([
      [[], [2]],
      [[1], []],
      [[1], [2]],
      [[1], [1, 2]],
      [
        [1, 2],
        [2, 1],
      ],
      [
        [1, 2],
        [1, 2],
      ],
    ])(
      "checks the visible batch at keydown %j against the resolved results %j",
      async (before, after) => {
        const onSelect = vi.fn();
        const onBatch = vi.fn();
        const { rerender } = renderHook(
          ({ ids, pending }) =>
            useKeyboardNav({
              items: [makeEntry(1), makeEntry(2)],
              selectedIndex: 0,
              setSelectedIndex: vi.fn(),
              multiSelected: new Set(ids),
              onSelect,
              onEnter: ids.length ? onBatch : undefined,
              onDelete: vi.fn(),
              onStar: vi.fn(),
              searchPending: pending,
            }),
          { initialProps: { ids: before, pending: true } },
        );
        const done = window.__beetrootAction!("enter");
        rerender({ ids: after, pending: false });
        await done;
        expect(onSelect).not.toHaveBeenCalled();
        expect(onBatch).toHaveBeenCalledTimes(Number(before.join() === after.join()));
      },
    );

    it("is cancelled by another key", () => {
      const { onSelect, arrive } = setup();
      fireKey("Enter");
      fireKey("Escape");
      arrive();
      expect(onSelect).not.toHaveBeenCalled();
    });

    it.each(["mousedown", "blur"])("is cancelled by %s", (event) => {
      const { onSelect, arrive } = setup();
      fireKey("Enter");
      window.dispatchEvent(new Event(event));
      arrive();
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("cancels the hook Enter before results arrive on a focus mode change", async () => {
      const { onSelect, arrive } = setup();
      const finished = vi.fn();
      Promise.resolve(window.__beetrootAction!("enter")).then(finished);
      arrive(true);
      await Promise.resolve();
      expect(finished).toHaveBeenCalledOnce();
      expect(onSelect).not.toHaveBeenCalled();
    });

    it.each(["left", "escape", "unmount", "replacement"])(
      "settles a deferred hook Enter immediately on %s and clears its timeout",
      async (cause) => {
        vi.useFakeTimers();
        try {
          const { onSelect, arrive } = setup();
          const finished = vi.fn();
          const timers = vi.getTimerCount();
          Promise.resolve(window.__beetrootAction!("enter")).then(finished);
          expect(vi.getTimerCount()).toBe(timers + 1);
          if (cause === "left") window.__beetrootNav!("left");
          if (cause === "escape") window.__beetrootAction!("escape");
          if (cause === "unmount") cleanup();
          if (cause === "replacement") window.__beetrootAction!("enter");
          await Promise.resolve();
          expect(finished).toHaveBeenCalledOnce();
          expect(vi.getTimerCount()).toBe(timers + Number(cause === "replacement"));
          if (cause !== "unmount") arrive();
          expect(onSelect).toHaveBeenCalledTimes(Number(cause === "replacement"));
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it("keeps hook Enter pending through search and paste", async () => {
      const { onSelect, arrive } = setup();
      let pasted!: () => void;
      onSelect.mockReturnValue(new Promise<void>((resolve) => (pasted = resolve)));
      const finished = vi.fn();
      const done = Promise.resolve(window.__beetrootAction!("enter")).then(finished);
      await Promise.resolve();
      expect(onSelect).not.toHaveBeenCalled();
      expect(finished).not.toHaveBeenCalled();
      arrive();
      await Promise.resolve();
      expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 2 }));
      expect(finished).not.toHaveBeenCalled();
      pasted();
      await done;
      expect(finished).toHaveBeenCalledOnce();
    });

    it("is dropped when the results come too late", () => {
      const { onSelect, arrive } = setup();
      const now = vi.spyOn(Date, "now");
      now.mockReturnValue(10_000);
      fireKey("Enter");
      now.mockReturnValue(12_000);
      arrive();
      now.mockRestore();
      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  describe("keys that belong to Windows or to a focused control", () => {
    function setup() {
      const onSelect = vi.fn();
      const onPreview = vi.fn();
      renderHook(() =>
        useKeyboardNav({
          items: [makeEntry(1)],
          selectedIndex: 0,
          setSelectedIndex: vi.fn(),
          onSelect,
          onPreview,
          onDelete: vi.fn(),
          onStar: vi.fn(),
        }),
      );
      return { onSelect, onPreview };
    }

    it("does not open the preview on Win+Space", () => {
      const { onPreview } = setup();
      fireKey(" ", { metaKey: true });
      expect(onPreview).not.toHaveBeenCalled();
      fireKey(" ");
      expect(onPreview).toHaveBeenCalledOnce();
    });

    it("tabs into the top dialog even when focus is still behind it", () => {
      setup();
      const { getByText } = render(
        <>
          <div role="dialog">
            <button>Behind</button>
          </div>
          <div role="dialog">
            <button>Filter</button>
            <div role="menu">
              <button>Option</button>
            </div>
          </div>
        </>,
      );
      act(() => window.__beetrootAction?.("tab"));
      expect(getByText("Filter")).toHaveFocus();
      getByText("Behind").focus();
      act(() => window.__beetrootAction?.("shift-tab"));
      expect(getByText("Option")).toHaveFocus();
    });

    it.each([
      ["Tab", 0],
      ["ArrowDown", 1],
    ])("after %s on a button, Enter pastes %i clips", (key, pasted) => {
      const { onSelect } = setup();
      const button = document.createElement("button");
      document.body.append(button);
      fireKey(key);
      button.focus();
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      button.remove();
      expect(onSelect).toHaveBeenCalledTimes(pasted);
    });
  });

  it("gives the Ctrl+G hotkey to the user's own shortcut on it", () => {
    const onTogglePinWindow = vi.fn();
    const onOpenTagFilter = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onTogglePinWindow,
        onOpenTagFilter,
        shortcutPinWindow: "Ctrl+KeyG",
      }),
    );
    act(() => window.__beetrootAction?.("tag-filter"));
    expect(onTogglePinWindow).toHaveBeenCalledOnce();
    expect(onOpenTagFilter).not.toHaveBeenCalled();
  });

  describe("Enter after a popup closes", () => {
    function setup() {
      const onSelect = vi.fn();
      const hasActiveOverlayRef = { current: false };
      const isPreviewOpenRef = { current: false };
      renderHook(() =>
        useKeyboardNav({
          items: [makeEntry(1), makeEntry(2)],
          selectedIndex: 1,
          setSelectedIndex: vi.fn(),
          onSelect,
          onDelete: vi.fn(),
          onStar: vi.fn(),
          hasActiveOverlayRef,
          isPreviewOpenRef,
        }),
      );
      const button = document.createElement("button");
      document.body.append(button);
      const press = (target: Element, key: string) =>
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      return { onSelect, hasActiveOverlayRef, isPreviewOpenRef, button, press };
    }

    afterEach(() => {
      document.body.innerHTML = "";
    });

    it("pastes on the button that took focus back from a list that stops its keys", () => {
      const { onSelect, button, press } = setup();
      press(button, "Tab"); // the Tags button, reached with Tab
      // Keys inside the open list never reach the window's bubble listeners.
      const menu = document.createElement("div");
      menu.setAttribute("role", "menu");
      const item = document.createElement("button");
      menu.append(item);
      document.body.append(menu);
      menu.addEventListener("keydown", (e) => e.stopPropagation());
      press(item, "ArrowDown");
      press(item, "Enter");
      menu.remove();
      press(button, "Enter"); // focus is back on the Tags button
      expect(onSelect).toHaveBeenCalledOnce();
      expect(onSelect.mock.calls[0][0].id).toBe(2);
    });

    it("pastes on the button that took focus back from Settings", () => {
      const { onSelect, hasActiveOverlayRef, button, press } = setup();
      hasActiveOverlayRef.current = true;
      const row = document.createElement("button");
      document.body.append(row);
      press(row, "Tab");
      // Enter on a tag row closes Settings while the key is still on its way.
      row.addEventListener("keydown", () => (hasActiveOverlayRef.current = false));
      press(row, "Enter");
      expect(onSelect).not.toHaveBeenCalled();
      press(button, "Enter");
      expect(onSelect).toHaveBeenCalledOnce();
    });

    it("still lets Enter press a button reached with Tab", () => {
      const { onSelect, button, press } = setup();
      press(button, "Tab");
      press(button, "Enter");
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("keeps Enter on the opposite filter arrow when the tabbed arrow hides", () => {
      const { onSelect, button: next, press } = setup();
      const previous = document.createElement("button");
      next.className = previous.className = "choice-strip__arrow";
      next.before(previous);
      press(document.body, "Tab");
      next.focus();
      fireEvent.keyUp(next, { key: "Tab" });
      press(next, "Enter");
      next.hidden = true;
      previous.focus();
      press(previous, "Enter");
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("pastes the previewed clip with Enter in the preview", () => {
      const { onSelect, hasActiveOverlayRef, isPreviewOpenRef, press } = setup();
      hasActiveOverlayRef.current = true;
      isPreviewOpenRef.current = true;
      const panel = document.createElement("div");
      panel.className = "preview-panel";
      panel.setAttribute("role", "dialog");
      const chip = document.createElement("button");
      panel.append(chip);
      document.body.append(panel);
      press(chip, "Enter"); // a button in the preview keeps its own Enter
      expect(onSelect).not.toHaveBeenCalled();
      press(panel, "Enter");
      expect(onSelect).toHaveBeenCalledOnce();
      expect(onSelect.mock.calls[0][0].id).toBe(2);
    });

    it("leaves Enter to a dialog over the preview", () => {
      const { onSelect, hasActiveOverlayRef, isPreviewOpenRef, press } = setup();
      hasActiveOverlayRef.current = true;
      isPreviewOpenRef.current = true;
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      document.body.append(dialog);
      press(dialog, "Enter");
      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  describe("left and right arrows", () => {
    function setup() {
      const onSwitchTab = vi.fn();
      renderHook(() =>
        useKeyboardNav({
          items: [makeEntry(1)],
          selectedIndex: 0,
          setSelectedIndex: vi.fn(),
          onSelect: vi.fn(),
          onDelete: vi.fn(),
          onStar: vi.fn(),
          onSwitchTab,
        }),
      );
      return onSwitchTab;
    }

    it.each(["ar-EG", "he", "fa-IR", "ur"])(
      "mirrors filter keys in %s and resets on a locale switch",
      (locale) => {
        const onSwitchTab = setup();
        try {
          setDocumentLanguage(locale);
          expect(document.documentElement.lang).toBe(locale);
          expect(document.documentElement.dir).toBe("rtl");
          fireKey("ArrowRight");
          fireKey("ArrowLeft", { isComposing: true });
          window.__beetrootNav?.("left");
          setDocumentLanguage("en");
          expect(document.documentElement.dir).toBe("ltr");
          fireKey("ArrowRight");
          window.__beetrootNav?.("left");
          expect(onSwitchTab.mock.calls).toEqual([[-1], [1], [1], [-1]]);
        } finally {
          setDocumentLanguage("en");
        }
      },
    );

    it("switch tabs, but not with a modifier", () => {
      const onSwitchTab = setup();
      fireKey("ArrowRight");
      fireKey("ArrowLeft");
      fireKey("ArrowRight", { altKey: true });
      expect(onSwitchTab.mock.calls).toEqual([[1], [-1]]);
    });

    it.each([
      ["", 1],
      ["typed", 0],
    ])("in the search field with %o switch %i times", (value, times) => {
      const onSwitchTab = setup();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "search-input";
      input.value = value;
      document.body.append(input);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      input.remove();
      expect(onSwitchTab).toHaveBeenCalledTimes(times);
    });
  });

  it("opens tags on Alt+G only, not with Ctrl, Shift or AltGr", () => {
    const onEditTags = vi.fn();
    const items = [makeEntry(1)];
    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onEditTags,
      }),
    );
    fireKey("g", { altKey: true, ctrlKey: true, code: "KeyG" });
    fireKey("G", { altKey: true, shiftKey: true, code: "KeyG" });
    fireKey("g", { altKey: true, metaKey: true, code: "KeyG" });
    expect(onEditTags).not.toHaveBeenCalled();
    fireKey("g", { altKey: true, code: "KeyG" });
    expect(onEditTags).toHaveBeenCalledWith(items[0]);
  });

  it("opens the tag filter on Ctrl+G, also from the search field and with an empty list", () => {
    const onOpenTagFilter = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        onOpenTagFilter,
      }),
    );
    fireKey("g", { ctrlKey: true, altKey: true, code: "KeyG" });
    fireKey("G", { ctrlKey: true, shiftKey: true, code: "KeyG" });
    expect(onOpenTagFilter).not.toHaveBeenCalled();
    const input = document.createElement("input");
    input.type = "text";
    input.className = "search-input";
    document.body.append(input);
    const event = new KeyboardEvent("keydown", {
      key: "g",
      code: "KeyG",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    input.remove();
    expect(onOpenTagFilter).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    // The registered hotkey in no-focus mode.
    act(() => window.__beetrootAction!("tag-filter"));
    expect(onOpenTagFilter).toHaveBeenCalledTimes(2);
  });
});

describe("popup keyboard guards", () => {
  afterEach(() => {
    cleanup();
    delete window.__beetrootPopup;
    mockHide.mockClear();
  });

  function setup() {
    return {
      items: [makeEntry(1), makeEntry(2), makeEntry(3)],
      selectedIndex: 1,
      setSelectedIndex: vi.fn(),
      onDelete: vi.fn(),
      onSelect: vi.fn(),
      onCopy: vi.fn(),
      onStar: vi.fn(),
      onToggleMultiSelect: vi.fn(),
      onPreview: vi.fn(),
      onTransform: vi.fn(),
      onEditTags: vi.fn(),
    };
  }

  it.each(["focused", "hook"])("keeps the surviving neighbour by ID after %s delete", (mode) => {
    const props = setup();
    const { rerender } = renderHook(useKeyboardNav, { initialProps: props });
    if (mode === "hook") window.__beetrootAction?.("delete");
    else fireKey("Delete", { altKey: true });
    rerender({ ...props, selectedIndex: 0, items: [makeEntry(4), props.items[0], props.items[2]] });
    for (const extra of [
      { repeat: true },
      { ctrlKey: true },
      { shiftKey: true },
      { metaKey: true },
    ]) {
      fireKey("Delete", { altKey: true, ...extra });
    }
    expect(props.onDelete).toHaveBeenCalledExactlyOnceWith(props.items[1]);
    expect(props.setSelectedIndex).toHaveBeenCalledWith(2);
  });

  it("does not restore a cancelled delete target after navigating and refreshing", () => {
    const props = setup();
    const { rerender } = renderHook(useKeyboardNav, { initialProps: props });
    fireKey("Delete", { altKey: true });
    expect(props.onDelete).toHaveBeenCalledWith(props.items[1]);
    rerender({ ...props, selectedIndex: 2 });
    rerender({ ...props, selectedIndex: 2, items: [...props.items] });
    expect(props.setSelectedIndex).not.toHaveBeenCalled();
  });

  it("blocks clip actions when focus falls outside an open filter dialog", () => {
    const props = setup();
    const onEscape = vi.fn(() => false);
    renderHook(() => useKeyboardNav({ ...props, onEscape }));
    render(<div role="dialog" />);
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "Delete", altKey: true });
    fireEvent.keyDown(document.body, { key: " " });
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
    expect(props.onPreview).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledOnce();
  });

  it("rejects selection actions from both routes while results lag", () => {
    const props = setup();
    renderHook(() => useKeyboardNav({ ...props, searchPending: true }));
    for (const [key, code] of [
      ["Delete", "Delete"],
      ["s", "KeyS"],
      ["g", "KeyG"],
      ["t", "KeyT"],
    ])
      fireKey(key, { code, altKey: true });
    fireKey("c", { code: "KeyC", ctrlKey: true });
    fireKey("1", { ctrlKey: true });
    fireKey(" ", { ctrlKey: true });
    fireKey(" ");
    fireKey("ArrowDown");
    window.__beetrootNav?.("down");
    for (const action of [
      "quick-select-0",
      "delete",
      "star",
      "tags",
      "transform",
      "copy",
      "multi-select",
      "space",
    ])
      window.__beetrootAction?.(action);
    for (const fn of Object.values(props))
      if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(["query", "generation"])("drops deferred Enter on a changed %s", (change) => {
    const props = setup();
    const { getByRole } = render(<input className="search-input" defaultValue="old" />);
    const { rerender } = renderHook(
      (searchPending: boolean) => useKeyboardNav({ ...props, searchPending }),
      { initialProps: true },
    );
    fireKey("Enter");
    if (change === "generation") window.__beetrootPopup = 12;
    else (getByRole("textbox") as HTMLInputElement).value = "new";
    rerender(false);
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("allows enabled window shortcuts without a selection, and hook multi-select with one", () => {
    const props = setup();
    const onTogglePinWindow = vi.fn();
    const onToggleFollowCursor = vi.fn();
    const { rerender } = renderHook(
      (items: typeof props.items) =>
        useKeyboardNav({
          ...props,
          items,
          onTogglePinWindow,
          onToggleFollowCursor,
          shortcutPinWindow: "Ctrl+KeyK",
          shortcutFollowCursor: "",
        }),
      { initialProps: [] as typeof props.items },
    );
    window.__beetrootAction?.("pin");
    window.__beetrootAction?.("follow");
    expect(onTogglePinWindow).toHaveBeenCalledOnce();
    expect(onToggleFollowCursor).not.toHaveBeenCalled();
    rerender(props.items);
    window.__beetrootAction?.("multi-select");
    expect(props.onToggleMultiSelect).toHaveBeenCalledWith(2);
  });

  it.each(["ł", "@", "€", "{"])("starts search with AltGr %s from a row", (key) => {
    const props = setup();
    const { getByRole } = render(
      <>
        <input className="search-input" />
        <div role="option" />
      </>,
    );
    renderHook(() => useKeyboardNav(props));
    const row = getByRole("option");
    const input = getByRole("textbox");
    const event = new KeyboardEvent("keydown", {
      key,
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    vi.spyOn(event, "getModifierState").mockImplementation((name) => name === "AltGraph");
    fireEvent(row, event);
    expect(input).toHaveFocus();
    expect(input).toHaveValue(key);
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves Pinyin's plain Space alone only for the current IME popup", () => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    vi.stubGlobal("__beetrootPopup", 13);
    vi.stubGlobal("__beetrootImePopup", 13);
    try {
      expect(fireEvent.keyDown(input, { code: "Space", key: " " })).toBe(true);
      expect(props.onPreview).not.toHaveBeenCalled();
      window.__beetrootPopup = 14;
      expect(fireEvent.keyDown(input, { code: "Space", key: " " })).toBe(false);
      expect(props.onPreview).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves IME navigation and commit keys in search during capture and bubbling", () => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
      for (const key of ["Escape", "ArrowDown", "Enter", " "]) {
        expect(fireEvent.keyDown(input, { key, repeat: true, ...ime })).toBe(true);
      }
    }
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.onPreview).not.toHaveBeenCalled();
  });

  it.each(["Enter", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"])(
    "ignores the WebView replay of %s that ends Hangul composition",
    (code) => {
      const props = { ...setup(), onEscape: vi.fn() };
      const input = render(<input className="search-input" />).getByRole("textbox");
      renderHook(() => useKeyboardNav(props));
      input.focus();
      fireEvent.compositionStart(input);
      fireEvent.keyDown(input, { key: "Process", code, isComposing: true, keyCode: 229 });
      fireEvent.compositionEnd(input, { data: "가" });
      expect(fireEvent.keyDown(input, { key: code, code })).toBe(false);
      fireEvent.keyUp(input, { key: code, code });
      expect(props.onSelect).not.toHaveBeenCalled();
      expect(props.setSelectedIndex).not.toHaveBeenCalled();
      expect(props.onEscape).not.toHaveBeenCalled();
      if (code === "Enter") {
        fireEvent.keyDown(input, { key: code, code });
        expect(props.onSelect).toHaveBeenCalledOnce();
      }
    },
  );

  it.each(["Shift", "ArrowDown"])("pastes once before handling %s during the IME guard", (key) => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    vi.useFakeTimers();
    vi.stubGlobal("__beetrootPopup", 7);
    vi.stubGlobal("__beetrootImePopup", 7);
    try {
      fireEvent.keyDown(input, { key: "Enter" });
      vi.advanceTimersByTime(10);
      expect(props.onSelect).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key, shiftKey: key === "Shift" });
      expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(props.items[1]);
      if (key === "ArrowDown")
        expect(props.onSelect).toHaveBeenCalledBefore(props.setSelectedIndex);
      vi.advanceTimersByTime(40);
      expect(props.onSelect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("does not paste when Enter overtakes the first Japanese composition", () => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    vi.useFakeTimers();
    vi.stubGlobal("__beetrootPopup", 7);
    vi.stubGlobal("__beetrootImePopup", 7);
    try {
      fireEvent.keyDown(input, { key: "Enter" });
      vi.advanceTimersByTime(6);
      fireEvent.compositionStart(input);
      vi.advanceTimersByTime(100);
      expect(props.onSelect).not.toHaveBeenCalled();
      fireEvent.compositionEnd(input);
      fireEvent.keyDown(input, { key: "Enter" });
      vi.advanceTimersByTime(100);
      expect(props.onSelect).toHaveBeenCalledOnce();
      fireEvent.keyDown(input, { key: "Shift", shiftKey: true });
      expect(props.onSelect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("leaves IME-handled Space in focused search without opening preview", () => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    for (const event of [
      { key: "Process" },
      { key: "Process", keyCode: 229 },
      { key: " ", keyCode: 229 },
      { key: "\u3000" },
    ]) {
      expect(fireEvent.keyDown(input, { code: "Space", ...event })).toBe(true);
      fireEvent.keyDown(input, { key: "Dead", code: "Quote" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(fireEvent.keyDown(input, { code: "Space", ...event })).toBe(true);
    }
    expect(props.onPreview).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(input, { code: "Space", key: " " })).toBe(false);
    expect(props.onPreview).toHaveBeenCalledOnce();
  });

  it("forgets a cancelled search accent when the popup changes", () => {
    const props = setup();
    const input = render(<input className="search-input" />).getByRole("textbox");
    renderHook(() => useKeyboardNav(props));
    input.focus();
    fireEvent.keyDown(input, { key: "Dead", code: "Quote" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    window.dispatchEvent(new Event("beetroot-popup-changed"));
    expect(fireEvent.keyDown(input, { key: "´", code: "Space" })).toBe(true);
    expect(props.onPreview).not.toHaveBeenCalled();
  });

  it.each(["Dead", "Process"])(
    "focuses search without consuming %s or stealing composition",
    (key) => {
      const props = setup();
      const { getByRole } = render(
        <>
          <input className="search-input" />
          <textarea aria-label="Note" />
        </>,
      );
      renderHook(() => useKeyboardNav(props));
      const note = getByRole("textbox", { name: "Note" });
      note.focus();
      fireEvent.keyDown(note, { key });
      expect(note).toHaveFocus();
      note.blur();
      const input = getByRole("textbox", { name: "" });
      fireEvent.keyDown(document.body, { key, isComposing: true });
      expect(input).not.toHaveFocus();
      expect(fireEvent.keyDown(document.body, { key, keyCode: key === "Process" ? 229 : 0 })).toBe(
        true,
      );
      expect(input).toHaveFocus();
      expect(input).toHaveValue("");
    },
  );

  it("types from the list, preserves caret keys and opens help", () => {
    const props = setup();
    const onHelp = vi.fn();
    const onChange = vi.fn();
    const { getByRole } = render(
      <>
        <input className="search-input" onChange={onChange} />
        <button className="footer__help" onClick={onHelp} />
      </>,
    );
    renderHook(() => useKeyboardNav(props));
    fireEvent.keyDown(document.body, { key: "b" });
    const input = getByRole("textbox");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("b");
    expect(onChange).toHaveBeenCalledOnce();
    for (const key of ["Home", "End"]) expect(fireEvent.keyDown(input, { key })).toBe(true);
    expect(props.setSelectedIndex).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "?" });
    window.__beetrootAction?.("help");
    expect(onHelp).toHaveBeenCalledTimes(2);
  });

  it("keeps the second Escape armed when cleared search results arrive before keyup", () => {
    const props = { ...setup(), searchPending: false };
    const clear = render(<button className="search-clear" />);
    const { rerender } = renderHook(useKeyboardNav, { initialProps: props });
    fireKey("Escape");
    fireEvent.keyUp(window, { key: "Escape" });
    expect(mockHide).not.toHaveBeenCalled();
    clear.unmount();
    rerender({ ...props, items: [], searchPending: true, setSelectedIndex: vi.fn() });
    fireKey("Escape");
    const setSelectedIndex = vi.fn();
    rerender({ ...props, setSelectedIndex });
    fireEvent.keyUp(window, { key: "Escape" });
    expect(mockHide).toHaveBeenCalledOnce();
    fireKey("Home");
    expect(setSelectedIndex).toHaveBeenCalledWith(0);
  });

  it("resolves Escape through the focused toast, selection and query", () => {
    const close = vi.fn();
    const clear = vi.fn();
    const onEscape = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const { getByText } = render(
      <>
        <div className="toast">
          <button>Undo</button>
          <button className="toast__close" onClick={close} />
        </div>
        <button className="search-clear" onClick={clear} />
      </>,
    );
    renderHook(() => useKeyboardNav({ ...setup(), onEscape }));
    const undo = getByText("Undo");
    undo.focus();
    fireEvent.keyDown(undo, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
    expect(onEscape).not.toHaveBeenCalled();
    undo.blur();
    fireKey("Escape");
    expect(clear).not.toHaveBeenCalled();
    window.__beetrootAction?.("escape");
    expect(clear).toHaveBeenCalledOnce();
    fireEvent.keyUp(window, { key: "Escape" });
    expect(mockHide).not.toHaveBeenCalled();
  });

  it.each([
    "focus",
    "blur",
    "beetroot-popup-changed",
    "beetroot-cancel-escape",
    "unmount",
    "generation",
  ])("disarms a lost Escape release on %s", (event) => {
    const { unmount } = renderHook(() => useKeyboardNav(setup()));
    fireKey("Escape");
    if (event === "unmount") unmount();
    else if (event === "generation") window.__beetrootPopup = 9;
    else window.dispatchEvent(new Event(event));
    fireEvent.keyUp(window, { key: "Escape" });
    expect(mockHide).not.toHaveBeenCalled();
  });
});
