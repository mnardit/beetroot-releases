import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup, act, render, fireEvent } from "@testing-library/react";
import { useKeyboardNav } from "../useKeyboardNav";
import { PreviewPanel } from "../../components/PreviewPanel";
import { activateWindow, hideWindow } from "../../lib/tauri";
import { makeEntry } from "../../test/fixtures";

vi.mock("../../lib/tauri", () => ({
  hideWindow: vi.fn().mockResolvedValue(undefined),
  activateWindow: vi.fn().mockResolvedValue(undefined),
  readImageBase64: vi.fn(),
}));
vi.mock("../../hooks/useImageThumb", () => ({
  useImageThumb: vi.fn(() => null),
  THUMB_ERROR: "__error__",
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete window.__beetrootAction;
  delete window.__beetrootNav;
  document.body.innerHTML = "";
});

function nav(overrides: Partial<Parameters<typeof useKeyboardNav>[0]> = {}) {
  const props = {
    items: [makeEntry(1), makeEntry(2)],
    selectedIndex: 0,
    setSelectedIndex: vi.fn(),
    onSelect: vi.fn(),
    onDelete: vi.fn(),
    onStar: vi.fn(),
    onPreviewAction: vi.fn(),
    hasActiveOverlayRef: { current: true },
    isPreviewOpenRef: { current: true },
    ...overrides,
  };
  renderHook(() => useKeyboardNav(props));
  return props;
}

function previewBody(scrollTop = 0) {
  const body = document.createElement("div");
  body.className = "preview-panel__body";
  Object.defineProperty(body, "clientHeight", { value: 200 });
  Object.defineProperty(body, "scrollHeight", { value: 2000 });
  body.scrollTop = scrollTop;
  document.body.appendChild(body);
  return body;
}

describe("Escape layers", () => {
  it("no-focus Escape closes a layer and hides only when nothing was open", () => {
    const onEscape = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    nav({ onEscape });
    act(() => window.__beetrootAction?.("escape"));
    expect(hideWindow).not.toHaveBeenCalled();
    act(() => window.__beetrootAction?.("escape"));
    expect(onEscape).toHaveBeenCalledTimes(2);
    expect(hideWindow).toHaveBeenCalledTimes(1);
  });

  it("focused Escape that a layer already handled does not hide the window", () => {
    nav({ hasActiveOverlayRef: { current: false }, isPreviewOpenRef: { current: false } });
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" }));
    expect(hideWindow).not.toHaveBeenCalled();
  });
});

describe("preview keys in focused mode", () => {
  it("keeps preview shortcuts active if search takes focus", () => {
    const props = nav();
    const close = vi.fn();
    const { getByRole } = render(
      <>
        <input className="search-input" />
        <PreviewPanel item={makeEntry(1)} onClose={close} />
      </>,
    );
    const search = getByRole("textbox");
    search.focus();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(props.onPreviewAction).toHaveBeenCalledWith("enter");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });

  it("traps Tab from the panel and outside, skipping inactive and inert controls", () => {
    const { getByRole } = render(<PreviewPanel item={makeEntry(1)} onClose={vi.fn()} />);
    const panel = getByRole("dialog");
    expect(panel).toHaveFocus();
    const last = panel.querySelector(".preview-panel__body");
    panel.insertAdjacentHTML(
      "beforeend",
      '<button tabindex="-1"></button><div inert><button></button></div>',
    );
    fireEvent.keyDown(panel, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    const first = getByRole("button", { name: "Close" });
    fireEvent.keyDown(last!, { key: "Tab" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(first).toHaveFocus();
  });

  it("Enter runs the primary action, except on a button reached by Tab", () => {
    const props = nav();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onPreviewAction).toHaveBeenCalledWith("enter");
    const button = document.createElement("button");
    document.body.appendChild(button);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(props.onPreviewAction).toHaveBeenCalledTimes(1);
  });

  it("Alt+S, Alt+T and Alt+Delete act on the previewed clip", () => {
    const props = nav();
    fireEvent.keyDown(window, { key: "s", code: "KeyS", altKey: true });
    fireEvent.keyDown(window, { key: "t", code: "KeyT", altKey: true });
    fireEvent.keyDown(window, { key: "Delete", code: "Delete", altKey: true });
    expect(vi.mocked(props.onPreviewAction!).mock.calls).toEqual([
      ["star"],
      ["transform"],
      ["delete"],
    ]);
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it("changes clips only when the viewport has not consumed the arrow", () => {
    const { setSelectedIndex } = nav();
    const event = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true });
    event.preventDefault();
    window.dispatchEvent(event);
    expect(setSelectedIndex).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(setSelectedIndex).toHaveBeenCalledWith(1);
  });

  it("Page Down, End and Home scroll the content instead of the list", () => {
    const props = nav();
    const body = previewBody();
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(body.scrollTop).toBe(180);
    fireEvent.keyDown(window, { key: "End" });
    expect(body.scrollTop).toBe(2000);
    fireEvent.keyDown(window, { key: "Home" });
    expect(body.scrollTop).toBe(0);
    expect(props.setSelectedIndex).not.toHaveBeenCalled();
  });

  it("keys do nothing to the preview while another layer is on top of it", () => {
    const props = nav({ isPreviewOpenRef: { current: false } });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.setSelectedIndex).not.toHaveBeenCalled();
    expect(props.onPreviewAction).not.toHaveBeenCalled();
  });
});

describe("preview keys in no-focus mode", () => {
  it("Page Up / Page Down from the hook scroll the content", () => {
    const props = nav({ isNoFocusRef: { current: true } });
    const body = previewBody(500);
    act(() => window.__beetrootNav?.("pageup"));
    expect(body.scrollTop).toBe(320);
    act(() => window.__beetrootNav?.("pagedown"));
    expect(body.scrollTop).toBe(500);
    expect(props.setSelectedIndex).not.toHaveBeenCalled();
  });

  it("Tab activates the window and moves focus to the first control, Shift+Tab to the last", () => {
    nav({ isNoFocusRef: { current: true } });
    const { container } = render(<PreviewPanel item={makeEntry(1)} onClose={vi.fn()} />);
    const buttons = container.querySelectorAll("button");
    act(() => window.__beetrootAction?.("tab"));
    expect(activateWindow).toHaveBeenCalled();
    expect(document.activeElement).toBe(buttons[0]);
    expect(container.querySelector(".preview-panel--keyboard")).not.toBeNull();
    act(() => window.__beetrootAction?.("shift-tab"));
    expect(document.activeElement).toBe(container.querySelector(".preview-panel__body"));
  });
});

describe("keys under other layers act on what is on screen", () => {
  it("no-focus Space closes the preview even when the list now shows other clips", () => {
    const props = nav({ items: [] });
    act(() => window.__beetrootAction?.("space"));
    expect(props.onPreviewAction).toHaveBeenCalledWith("close");
  });

  it("no-focus Space under another layer opens nothing", () => {
    const onPreview = vi.fn();
    nav({ onPreview, isPreviewOpenRef: { current: false } });
    act(() => window.__beetrootAction?.("space"));
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("Alt+T closes an open Transform menu, never opens one for the list selection", () => {
    const onTransform = vi.fn();
    const onCloseTransform = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    nav({ onTransform, onCloseTransform, isPreviewOpenRef: { current: false } });
    act(() => window.__beetrootAction?.("transform"));
    fireEvent.keyDown(window, { key: "t", code: "KeyT", altKey: true });
    expect(onCloseTransform).toHaveBeenCalledTimes(2);
    expect(onTransform).not.toHaveBeenCalled();
  });
});

it("ignores held or modified Alt+Delete in the preview", () => {
  const props = nav();
  for (const extra of [
    { repeat: true },
    { ctrlKey: true },
    { shiftKey: true },
    { metaKey: true },
  ]) {
    fireEvent.keyDown(window, { key: "Delete", altKey: true, ...extra });
  }
  expect(props.onPreviewAction).not.toHaveBeenCalled();
});

it("isolates the More menu before native activation completes", () => {
  const props = nav({ isNoFocusRef: { current: true } });
  const { container, getByRole } = render(
    <PreviewPanel item={makeEntry(1)} onClose={vi.fn()} onDelete={vi.fn()} />,
  );
  fireEvent.click(container.querySelector('[aria-haspopup="menu"]')!);
  expect(activateWindow).toHaveBeenCalled();
  expect(getByRole("menu")).toBeInTheDocument();
  window.__beetrootNav?.("down");
  window.__beetrootAction?.("enter");
  window.__beetrootAction?.("delete");
  props.isNoFocusRef!.current = false;
  fireEvent.keyDown(window, { key: "Delete", altKey: true });
  expect(props.onPreviewAction).not.toHaveBeenCalled();
  expect(props.setSelectedIndex).not.toHaveBeenCalled();
});
