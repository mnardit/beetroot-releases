import { readFileSync } from "node:fs";
import { afterEach, describe, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { ClipboardList } from "../ClipboardList";
import { makeEntry } from "../../test/fixtures";

describe("ClipboardList", () => {
  afterEach(cleanup);

  const defaultProps = {
    selectedIndex: 0,
    onSelect: vi.fn(),
    onStar: vi.fn(),
    onDelete: vi.fn(),
  };

  it("registers menu keys only for a no-focus list with a selection and no overlay", () => {
    const props = { ...defaultProps, items: [makeEntry(1)] };
    vi.mocked(invoke).mockClear();
    const { rerender } = render(<ClipboardList {...props} />);
    rerender(<ClipboardList {...props} isNoFocus selectedIndex={-1} />);
    expect(invoke).not.toHaveBeenCalledWith("set_no_focus_view", expect.anything());
    rerender(<ClipboardList {...props} isNoFocus />);
    expect(invoke).toHaveBeenLastCalledWith("set_no_focus_view", { view: "list" });
    rerender(<ClipboardList {...props} isNoFocus noFocusGeneration={1} />);
    vi.mocked(invoke).mockClear();
    rerender(<ClipboardList {...props} isNoFocus noFocusGeneration={2} />);
    expect(invoke).toHaveBeenLastCalledWith("set_no_focus_view", { view: "list" });
    rerender(<ClipboardList {...props} isNoFocus hasActiveOverlay />);
    expect(invoke).toHaveBeenLastCalledWith("set_no_focus_view", { view: "none" });
  });

  it("renders items via virtual list", () => {
    const items = [
      makeEntry(1, { content: "first" }),
      makeEntry(2, { content: "second" }),
      makeEntry(3, { content: "third" }),
    ];
    const { container } = render(<ClipboardList items={items} {...defaultProps} />);
    // react-window renders items with absolute positioning
    const clipItems = container.querySelectorAll(".clip-item");
    expect(clipItems.length).toBeGreaterThanOrEqual(3);
  });

  it("preserves the viewport on refresh and follows the selection for a new search", () => {
    const items = Array.from({ length: 500 }, (_, i) => makeEntry(i + 1));
    const props = { ...defaultProps, items, selectionVersion: "1|initial" };
    const { getByRole, rerender } = render(<ClipboardList {...props} selectedIndex={60} />);
    const list = getByRole("listbox");
    list.scrollTop = 8000;
    fireEvent.scroll(list);
    expect(list.querySelector("#clip-item-1")).toBeNull();
    rerender(<ClipboardList {...props} items={[makeEntry(501), ...items]} />);
    expect(list.scrollTop).toBe(8000);
    rerender(<ClipboardList {...props} items={items.slice(0, 400)} />);
    expect(list.scrollTop).toBe(8000);
    rerender(<ClipboardList {...props} selectionVersion="1|refined" />);
    expect(list.scrollTop).toBe(0);
  });

  it("recycles a 10,000-clip list without measuring rows until a content hit appears", () => {
    const items = Array.from({ length: 10_000 }, (_, i) => makeEntry(i));
    const { container, rerender } = render(<ClipboardList items={items} {...defaultProps} />);
    const list = within(container).getByRole("listbox");
    expect(list.querySelector("#clip-item-9999")).toBeNull();
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 120, 20));
    const observe = vi.spyOn(ResizeObserver.prototype, "observe");
    const mutation = vi.spyOn(MutationObserver.prototype, "observe");
    try {
      const props = { ...defaultProps, items, selectedIndex: 9999 };
      rerender(<ClipboardList {...props} />);
      fireEvent.scroll(list);
      expect(list.querySelector("#clip-item-9999")).toHaveTextContent("Item 9999");
      expect(list.querySelector("#clip-item-0")).toBeNull();
      expect(rect).not.toHaveBeenCalled();
      expect(observe).not.toHaveBeenCalled();
      expect(mutation).not.toHaveBeenCalled();
      rerender(<ClipboardList {...props} matchMap={new Map([[9999, [[5, 8]]]])} />);
      const hit = list.querySelector("#clip-item-9999 .clip-item__text");
      expect(hit?.querySelector("mark")).toHaveTextContent("9999");
      expect(observe).toHaveBeenCalledExactlyOnceWith(hit);
      expect(rect.mock.contexts).toEqual([hit]);
      expect(mutation).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("shares date widths across recycled rows and falls back to numeric dates only when needed", () => {
    const measureText = vi.fn((text: string) => ({ width: text === "Jan 15" ? 60 : 36 }));
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({ measureText } as unknown as CanvasRenderingContext2D);
    try {
      const old = { last_used: "2024-01-15T12:00:00Z" };
      const items = [makeEntry(1, old), makeEntry(2, old)];
      const { container, rerender } = render(<ClipboardList items={items} {...defaultProps} />);
      const time = () => container.querySelector(".clip-item__time");
      expect(time()).toHaveTextContent("1/15");
      expect(measureText).toHaveBeenCalledOnce();
      rerender(
        <ClipboardList
          {...defaultProps}
          items={[makeEntry(3, { last_used: new Date().toISOString() })]}
        />,
      );
      expect(time()).toHaveTextContent("<1m");
      rerender(
        <ClipboardList
          {...defaultProps}
          items={[makeEntry(4, { last_used: "2024-01-16T12:00:00Z" })]}
        />,
      );
      expect(time()).toHaveTextContent("Jan 16");
    } finally {
      context.mockRestore();
    }
  });

  it.each([0, 32, 48])(
    "requests the first thumbnail before any resize notification (probe %i)",
    async (width) => {
      const size = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
      const observe = vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(() => {});
      const path = `/initial-${width}.png`;
      vi.mocked(invoke).mockResolvedValueOnce({
        src: "data:image/png;base64,aA==",
        width: 30,
        height: 20,
      });
      try {
        const items = [makeEntry(1, { content_type: "image", image_path: path })];
        const { container } = render(<ClipboardList items={items} {...defaultProps} />);
        expect(invoke).toHaveBeenCalledWith("read_image_thumbnail", {
          path,
          maxDim: (width || 48) * 2,
          maxHeight: 64,
        });
        expect(await within(container).findByText("30 × 20 · PNG")).toBeInTheDocument();
      } finally {
        observe.mockRestore();
        size.mockRestore();
      }
    },
  );

  it("numbers filtered positions and restores icons on Ctrl release", () => {
    vi.useFakeTimers();
    try {
      const items = [makeEntry(19), makeEntry(4), makeEntry(12)];
      const { container, rerender } = render(<ClipboardList items={items} {...defaultProps} />);
      fireEvent.keyDown(window, { key: "Control", ctrlKey: true, isComposing: true });
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(container.querySelector(".clip-item__index")).toBeNull();
      fireEvent.keyUp(window, { key: "Control" });
      fireEvent.keyDown(window, { key: "Control", ctrlKey: true });
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(container.querySelector("#clip-item-4 .clip-item__index")).toHaveTextContent("2");
      rerender(<ClipboardList items={items.slice(1)} {...defaultProps} />);
      expect(container.querySelector("#clip-item-4 .clip-item__index")).toHaveTextContent("1");
      fireEvent.keyUp(window, { key: "Control" });
      expect(container.querySelector(".clip-item__index")).toBeNull();
      expect(container.querySelectorAll(".clip-item__app-icon")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a checkbox on every row during multi-selection", () => {
    const { container } = render(
      <ClipboardList
        items={[makeEntry(1), makeEntry(2)]}
        {...defaultProps}
        multiSelected={new Set([2])}
      />,
    );
    expect(container.querySelectorAll(".clip-item__check")).toHaveLength(2);
    expect(container.querySelector("#clip-item-1")).toHaveAttribute("aria-selected", "false");
    expect(container.querySelector("#clip-item-2")).toHaveAttribute("aria-selected", "true");
  });

  it("groups by local calendar day across midnight and labels older dates", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 15, 0, 1) });
    try {
      const dates = [
        new Date(2026, 11, 15),
        new Date(2026, 11, 14, 23, 59),
        new Date(2026, 11, 13, 23),
      ];
      const items = dates.map((date, i) => makeEntry(i, { last_used: date.toISOString() }));
      const { container } = render(<ClipboardList items={items} {...defaultProps} />);
      const labels = Array.from(
        container.querySelectorAll(".clip-list__group-label"),
        (el) => el.textContent,
      );
      expect(labels).toEqual(["Today", "Yesterday", "Dec 13, 2026"]);
      expect(container.querySelector('[role="listbox"]')).toHaveAttribute(
        "aria-activedescendant",
        "clip-item-0",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("reserves the full scroll range before jumping to unmounted date groups", () => {
    const css = document.createElement("style");
    css.textContent = readFileSync("src/styles/ClipboardList.css", "utf8");
    document.head.append(css);
    try {
      const items = Array.from({ length: 36 }, (_, i) =>
        makeEntry(i, { last_used: new Date(2026, 11, i < 34 ? 15 : 48 - i).toISOString() }),
      );
      const { container, rerender } = render(<ClipboardList items={items} {...defaultProps} />);
      const list = container.querySelector<HTMLElement>('[role="listbox"]')!;
      const height = 36 * 40 + 3 * 28;
      const spacer = list.querySelector(':scope > [aria-hidden="true"]')!;
      expect(list.querySelector("#clip-item-35")).toBeNull();
      expect(getComputedStyle(spacer).minBlockSize).toBe(`${height}px`);
      expect(getComputedStyle(spacer).maxBlockSize).toBe(`${height}px`);
      rerender(<ClipboardList items={items} {...defaultProps} selectedIndex={35} />);
      expect(list.scrollTop).toBeGreaterThanOrEqual(height - list.clientHeight);
      fireEvent.scroll(list);
      expect(list).toHaveAttribute("aria-activedescendant", "clip-item-35");
      expect(list.querySelector("#clip-item-35")).toHaveAttribute("aria-selected", "true");
    } finally {
      css.remove();
    }
  });

  it("marks selected item", () => {
    const items = [makeEntry(1, { content: "first" }), makeEntry(2, { content: "second" })];
    const { container } = render(
      <ClipboardList items={items} {...defaultProps} selectedIndex={1} />,
    );
    const clipItems = container.querySelectorAll(".clip-item");
    expect(clipItems[0]).not.toHaveClass("clip-item--selected");
    expect(clipItems[1]).toHaveClass("clip-item--selected");
  });

  it("renders empty for empty items array", () => {
    const { container } = render(<ClipboardList items={[]} {...defaultProps} />);
    expect(container.querySelectorAll(".clip-item").length).toBe(0);
  });
});
