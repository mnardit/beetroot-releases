import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "../Tooltip";
import { closeTopEscapeLayer } from "../../lib/escape-layers";

describe("Tooltip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("waits for hover, persists over the tooltip and dismisses on Escape before the menu", () => {
    const close = vi.fn();
    const { getByRole, queryByRole } = render(
      <div onKeyDown={close}>
        <Tooltip text="Full label" describe shortcut="Alt+T">
          <button>Label</button>
        </Tooltip>
      </div>,
    );
    const button = getByRole("button");
    fireEvent.mouseEnter(button);
    act(() => vi.advanceTimersByTime(499));
    expect(queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    const tip = getByRole("tooltip");
    expect(button).toHaveAttribute("aria-describedby", tip.id);
    expect(button).toHaveAttribute("aria-keyshortcuts", "Alt+T");
    expect(tip.querySelector("kbd")).toHaveTextContent("Alt+T");
    fireEvent.mouseLeave(button);
    act(() => vi.advanceTimersByTime(80));
    fireEvent.mouseEnter(tip);
    act(() => vi.advanceTimersByTime(5000));
    expect(tip).toBeInTheDocument();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(queryByRole("tooltip")).toBeNull();
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
    act(() => button.focus());
    expect(getByRole("tooltip")).toBeInTheDocument();
    act(() => button.blur());
    expect(queryByRole("tooltip")).toBeNull();
  });

  it("shows only a truncated active label and hides it when the target changes", () => {
    const option = (active: boolean) => (
      <Tooltip text="Full name" overflowOnly active={active}>
        <span data-tooltip-label>Name</span>
      </Tooltip>
    );
    const { getByText, rerender, queryByRole } = render(option(true));
    act(() => vi.advanceTimersToNextFrame());
    expect(queryByRole("tooltip")).toBeNull();
    rerender(option(false));
    Object.defineProperty(getByText("Name"), "scrollWidth", { value: 100 });
    rerender(option(true));
    act(() => vi.advanceTimersToNextFrame());
    expect(queryByRole("tooltip")).toHaveTextContent("Full name");
    rerender(option(false));
    act(() => vi.advanceTimersByTime(100));
    expect(queryByRole("tooltip")).toBeNull();
  });

  it("reshows immediately only within 300ms of dismissing the top layer", () => {
    const { getByText, queryByRole } = render(
      <>
        <Tooltip text="First">
          <button>A</button>
        </Tooltip>
        <Tooltip text="Second">
          <button>B</button>
        </Tooltip>
      </>,
    );
    act(() => getByText("A").focus());
    act(() => {
      expect(closeTopEscapeLayer()).toBe(true);
    });
    expect(queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(299));
    fireEvent.mouseEnter(getByText("B"));
    expect(queryByRole("tooltip")).toHaveTextContent("Second");
    fireEvent.mouseLeave(getByText("B"));
    act(() => vi.advanceTimersByTime(100));
    expect(queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(300));
    fireEvent.mouseEnter(getByText("B"));
    expect(queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(500));
    expect(queryByRole("tooltip")).toHaveTextContent("Second");
  });

  it("flips below a trigger at the top right and respects the edge inset", () => {
    const { getByRole } = render(
      <Tooltip text="Settings">
        <button>Settings</button>
      </Tooltip>,
    );
    const button = getByRole("button");
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 24, 0, 24, 24),
    );
    act(() => button.focus());
    const tip = getByRole("tooltip");
    Object.defineProperties(tip, { offsetWidth: { value: 120 }, offsetHeight: { value: 24 } });
    fireEvent.resize(window);
    expect(tip.style.top).toBe("30px");
    expect(tip.style.left).toBe(window.innerWidth - 124 + "px");
  });

  it("shows immediately on keyboard focus and waits for both focus and hover to leave", () => {
    const { getByRole, queryByRole } = render(
      <Tooltip text="Settings">
        <button aria-label="Settings" />
      </Tooltip>,
    );
    const button = getByRole("button");
    act(() => vi.advanceTimersByTime(500));
    act(() => button.focus());
    expect(getByRole("tooltip")).toHaveTextContent("Settings");
    expect(button).not.toHaveAttribute("aria-describedby");
    fireEvent.mouseEnter(button);
    act(() => button.blur());
    act(() => vi.advanceTimersByTime(2000));
    expect(getByRole("tooltip")).toBeInTheDocument();
    fireEvent.mouseLeave(button);
    act(() => vi.advanceTimersByTime(100));
    expect(queryByRole("tooltip")).toBeNull();
  });
});
