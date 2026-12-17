import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmptyState } from "../EmptyState";

describe("EmptyState", () => {
  afterEach(cleanup);

  it("drops the illustration before the hint and always keeps the action and error reason", () => {
    let resize!: () => void;
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class extends ResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          resize = () => callback([], this);
        }
        override observe = observe;
      },
    );
    let available = 190;
    const area = vi
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(() => available);
    const stack = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        const icon = this.querySelector(".empty-state__illustration")!;
        return getComputedStyle(icon).display === "none" ? 116 : 208;
      });
    try {
      const style = <style>{readFileSync("src/styles/EmptyState.css", "utf8")}</style>;
      const { container, rerender } = render(
        <>
          {style}
          <EmptyState hasQuery filter="other" onClearFilters={vi.fn()} />
        </>,
      );
      const body = container.querySelector(".empty-state__inner")!;
      const icon = container.querySelector(".empty-state__illustration")!;
      const hint = screen.getByText("Try a different search term");
      expect(observe).toHaveBeenCalledExactlyOnceWith(body.parentElement);
      expect(body).toHaveAttribute("data-tight");
      expect(body).not.toHaveAttribute("data-short");
      expect(icon).not.toBeVisible();
      expect(hint).toBeVisible();
      available = 100;
      resize();
      expect(body).toHaveAttribute("data-short");
      expect(icon).not.toBeVisible();
      expect(hint).not.toBeVisible();
      expect(screen.getByRole("button", { name: "Clear filters" })).toBeVisible();
      available = 116;
      resize();
      expect(hint).toBeVisible();
      available = 240;
      resize();
      expect(icon).toBeVisible();
      expect(hint).toBeVisible();
      available = 90;
      rerender(
        <>
          {style}
          <EmptyState hasQuery failure={{ reason: "offline", onRetry: vi.fn() }} />
        </>,
      );
      expect(container.querySelector(".empty-state__illustration")).not.toBeVisible();
      expect(screen.getByText("offline")).toBeVisible();
      expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    } finally {
      area.mockRestore();
      stack.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("offers a single retry action for a failed load", async () => {
    const onRetry = vi.fn();
    render(
      <EmptyState
        hasQuery={false}
        filter="tag"
        onClearFilters={vi.fn()}
        failure={{ reason: "offline", onRetry }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("offline");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("shows empty history message when no query", () => {
    render(<EmptyState hasQuery={false} />);
    expect(screen.getByText("Clipboard history is empty")).toBeInTheDocument();
    expect(screen.getByText("Copy something to get started")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows no results message when query present", () => {
    render(<EmptyState hasQuery={true} />);
    expect(screen.getByText("No matching clips")).toBeInTheDocument();
    expect(screen.getByText("Try a different search term")).toBeInTheDocument();
  });

  it("says nothing matches a tag filter, not that history is empty, and clears filters", async () => {
    const onClearFilters = vi.fn();
    render(<EmptyState hasQuery={false} filter="tag" onClearFilters={onClearFilters} />);
    expect(screen.getByText("No matching clips")).toBeInTheDocument();
    expect(screen.getByText("Try another tag or clear the filter.")).toBeInTheDocument();
    expect(screen.queryByText("Clipboard history is empty")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("says nothing matches another filter", () => {
    render(<EmptyState hasQuery={false} filter="other" onClearFilters={vi.fn()} />);
    expect(screen.getByText("No matching clips")).toBeInTheDocument();
    expect(screen.getByText("Try another filter or clear the filters.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
  });
});
