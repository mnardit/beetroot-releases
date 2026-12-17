import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { useClipPositions } from "../useClipPositions";

const ctrl = { key: "Control", ctrlKey: true };
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("useClipPositions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("honors forwarded Ctrl state, cancels on overlays and ignores DOM keys in no-focus mode", () => {
    const { result, rerender, unmount } = renderHook(
      (blocked: boolean) => useClipPositions(true, blocked),
      { initialProps: false },
    );
    fireEvent.keyDown(window, ctrl);
    advance(150);
    expect(result.current).toBe(false);
    act(() => window.__beetrootCtrlHeld?.(true));
    advance(149);
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);
    act(() => window.__beetrootCtrlHeld?.(false));
    expect(result.current).toBe(false);
    act(() => window.__beetrootCtrlHeld?.(true));
    rerender(true);
    advance(150);
    rerender(false);
    expect(result.current).toBe(false);
    unmount();
    expect(window.__beetrootCtrlHeld).toBeUndefined();
  });

  it("shows Ctrl numbers in focused search but keeps them off in menus", () => {
    const { result } = renderHook(useClipPositions);
    const input = document.createElement("input");
    input.className = "search-input";
    document.body.append(input);
    try {
      input.focus();
      fireEvent.keyDown(input, ctrl);
      advance(150);
      expect(result.current).toBe(true);
      fireEvent.keyUp(input, ctrl);
      input.setAttribute("role", "menu");
      fireEvent.keyDown(window, ctrl);
      advance(150);
      expect(result.current).toBe(false);
    } finally {
      input.remove();
    }
  });

  it("shows after 150 ms alone and hides on release", () => {
    const { result } = renderHook(useClipPositions);
    fireEvent.keyDown(window, ctrl);
    advance(149);
    expect(result.current).toBe(false);
    advance(1);
    expect(result.current).toBe(true);
    fireEvent.keyUp(window, { key: "Control" });
    expect(result.current).toBe(false);
  });

  it.each([50, 150])("cancels on a second key after %i ms without resuming", (ms) => {
    const { result } = renderHook(useClipPositions);
    fireEvent.keyDown(window, ctrl);
    advance(ms);
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    expect(result.current).toBe(false);
    fireEvent.keyUp(window, { key: "c", ctrlKey: true });
    fireEvent.keyDown(window, { ...ctrl, repeat: true });
    advance(200);
    expect(result.current).toBe(false);
  });

  it("ignores modified Ctrl and cancels pending hints on click, blur or release", () => {
    const { result } = renderHook(useClipPositions);
    fireEvent.keyDown(window, { ...ctrl, shiftKey: true });
    advance(200);
    expect(result.current).toBe(false);
    fireEvent.keyUp(window, ctrl);
    fireEvent.keyDown(window, ctrl);
    fireEvent.pointerDown(window);
    advance(200);
    expect(result.current).toBe(false);
    fireEvent.keyUp(window, ctrl);
    fireEvent.keyDown(window, ctrl);
    fireEvent.blur(window);
    advance(200);
    expect(result.current).toBe(false);
    fireEvent.keyDown(window, ctrl);
    fireEvent.keyUp(window, ctrl);
    advance(200);
    expect(result.current).toBe(false);
  });
});
