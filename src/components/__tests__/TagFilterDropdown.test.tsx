import { TagColorsContext } from "../../lib/tagColors";
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import userEvent from "@testing-library/user-event";
import { TagFilterDropdown } from "../TagFilterDropdown";
import { activateWindow } from "../../lib/tauri";

vi.mock("../../lib/tauri", () => ({
  activateWindow: vi.fn().mockResolvedValue(undefined),
}));

describe("TagFilterDropdown", () => {
  afterEach(cleanup);
  it("renders nothing when there are no tags", () => {
    const { container } = render(
      <TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps showing the active tag when the current tab has no clips with it", async () => {
    const setTagFilter = vi.fn();
    render(<TagFilterDropdown tagFilter="work" setTagFilter={setTagFilter} tagCounts={{}} />);
    await userEvent.click(screen.getByRole("button", { name: "Change tag filter, work" }));
    expect(screen.getByRole("option", { name: /work/ })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("option", { name: "All tags" }));
    expect(setTagFilter).toHaveBeenCalledWith(null);
  });

  it("clears the active tag with its own button, without opening the list", async () => {
    const setTagFilter = vi.fn();
    render(
      <TagFilterDropdown tagFilter="work" setTagFilter={setTagFilter} tagCounts={{ work: 2 }} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Clear tag filter “work”" }));
    expect(setTagFilter).toHaveBeenCalledWith(null);
    expect(screen.queryByRole("listbox")).toBeNull();
    // The rest of the pill still opens the list.
    await userEvent.click(screen.getByRole("button", { name: "Change tag filter, work" }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("closes on Escape from the keyboard hook instead of the window hiding", () => {
    const props = { tagFilter: null, setTagFilter: vi.fn(), tagCounts: { work: 2 } };
    const { rerender } = render(<TagFilterDropdown {...props} openSignal={0} />);
    rerender(<TagFilterDropdown {...props} openSignal={1} />);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    let closed = false;
    act(() => {
      closed = closeTopEscapeLayer();
    });
    expect(closed).toBe(true);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("opens with focus in its search when asked to (Ctrl+G)", async () => {
    const { rerender } = render(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={vi.fn()}
        tagCounts={{ work: 2 }}
        openSignal={0}
      />,
    );
    expect(screen.queryByRole("listbox")).toBeNull();
    rerender(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={vi.fn()}
        tagCounts={{ work: 2 }}
        openSignal={1}
      />,
    );
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Search tags" })).toHaveFocus();
    expect(activateWindow).toHaveBeenCalled();
  });

  it("does not open later when Ctrl+G came while no tag existed", () => {
    vi.mocked(activateWindow).mockClear();
    const { rerender } = render(
      <TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{}} openSignal={0} />,
    );
    rerender(
      <TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{}} openSignal={1} />,
    );
    rerender(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={vi.fn()}
        tagCounts={{ work: 1 }}
        openSignal={1}
      />,
    );
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(activateWindow).not.toHaveBeenCalled();
  });

  it("has no clear button while no tag is active", () => {
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ work: 2 }} />);
    expect(screen.queryByRole("button", { name: /Clear tag filter/ })).toBeNull();
  });

  it("closes when the window loses focus", async () => {
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    expect(screen.getByRole("option", { name: /a/ })).toBeInTheDocument();
    // Later than the blur that opening's own window activation causes.
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 1000);
    window.dispatchEvent(new Event("blur"));
    clock.mockRestore();
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  });

  it("stays open through the blur of its own window activation", async () => {
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    window.dispatchEvent(new Event("blur"));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("option", { name: /a/ })).toBeInTheDocument();
  });

  it("lets Tab reach the app so it knows focus moved by keyboard", async () => {
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    await userEvent.keyboard("{Tab}");
    window.removeEventListener("keydown", seen);
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({ key: "Tab" }));
  });

  it("lists tags with counts and selects one", async () => {
    const setTagFilter = vi.fn();
    render(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={setTagFilter}
        tagCounts={{ work: 3, archive: 1 }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    const items = screen.getAllByRole("option");
    expect(items.map((i) => i.textContent)).toEqual(["archive1", "work3"]);
    await userEvent.click(items[1]);
    expect(setTagFilter).toHaveBeenCalledWith("work");
  });

  it("shows the active tag and can clear it", async () => {
    const setTagFilter = vi.fn();
    render(
      <TagFilterDropdown tagFilter="work" setTagFilter={setTagFilter} tagCounts={{ work: 3 }} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Change tag filter, work" }));
    await userEvent.click(screen.getByRole("option", { name: "All tags" }));
    expect(setTagFilter).toHaveBeenCalledWith(null);
  });

  it("puts the active tag name in its own element so a long name can be cut", () => {
    const long = "client-acme-onboarding-checklist";
    const { container } = render(
      <TagFilterDropdown tagFilter={long} setTagFilter={vi.fn()} tagCounts={{ [long]: 1 }} />,
    );
    const label = container.querySelector(".app-filter__label");
    expect(label).toHaveTextContent(long);
    expect(label).not.toHaveAttribute("title");
    const trigger = screen.getByRole("button", { name: /Change tag filter/ });
    act(() => trigger.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent(trigger.getAttribute("aria-label")!);
  });

  it("filters the list by the search field", async () => {
    render(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={vi.fn()}
        tagCounts={{ work: 3, archive: 1 }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    await userEvent.type(screen.getByPlaceholderText("Search tags…"), "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(status).toHaveTextContent("No tags found");
    expect(status.closest('[role="listbox"]')).toBeNull();
  });

  it("names its search field and the button that clears it", async () => {
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Search tags" }), "x");
    await userEvent.click(screen.getByRole("button", { name: "Clear tag search" }));
    expect(screen.getByRole("textbox", { name: "Search tags" })).toHaveValue("");
  });

  it("takes keyboard focus when opened from no-focus mode", async () => {
    vi.mocked(activateWindow).mockClear();
    render(<TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    expect(activateWindow).toHaveBeenCalledTimes(1);
  });

  it("keeps navigation keys inside the open list and selects with Enter", async () => {
    const setTagFilter = vi.fn();
    const outside = vi.fn();
    const parent = vi.fn();
    window.addEventListener("keydown", outside);
    render(
      <div onKeyDown={parent}>
        <TagFilterDropdown
          tagFilter={null}
          setTagFilter={setTagFilter}
          tagCounts={{ archive: 1, work: 3 }}
        />
      </div>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    outside.mockClear();
    parent.mockClear();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[0]).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getAllByRole("option")[1]).toHaveFocus();
    await userEvent.keyboard("{Home}{ArrowLeft}{ArrowRight}");
    expect(screen.getAllByRole("option")[0]).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    window.removeEventListener("keydown", outside);
    expect(setTagFilter).toHaveBeenCalledWith("work");
    expect(outside).not.toHaveBeenCalled();
    expect(parent).not.toHaveBeenCalled();
  });

  it("Enter in the search field picks the first match", async () => {
    const setTagFilter = vi.fn();
    render(
      <TagFilterDropdown
        tagFilter={null}
        setTagFilter={setTagFilter}
        tagCounts={{ Код: 2, work: 3 }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    await userEvent.type(screen.getByPlaceholderText("Search tags…"), "КОД{Enter}");
    expect(setTagFilter).toHaveBeenCalledWith("Код");
  });

  it("puts focus back in the search on Ctrl+G from a tag in the open list", async () => {
    render(
      <TagFilterDropdown tagFilter={null} setTagFilter={vi.fn()} tagCounts={{ a: 1, b: 2 }} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: /a/ })).toHaveFocus();
    await userEvent.keyboard("{Control>}g{/Control}");
    expect(screen.getByRole("textbox", { name: "Search tags" })).toHaveFocus();
  });

  it("moves focus to the Tags button when the active tag is cleared", async () => {
    function Wrapper() {
      const [tag, setTag] = React.useState<string | null>("work");
      return <TagFilterDropdown tagFilter={tag} setTagFilter={setTag} tagCounts={{ work: 1 }} />;
    }
    render(<Wrapper />);
    await userEvent.click(screen.getByRole("button", { name: "Clear tag filter “work”" }));
    expect(screen.getByRole("button", { name: "Filter by tag" })).toHaveFocus();
  });

  it("shows 8 px dots in the list and in the active pill", async () => {
    render(
      <TagColorsContext.Provider value={new Map([["work", 6]])}>
        <TagFilterDropdown
          tagFilter="work"
          setTagFilter={vi.fn()}
          tagCounts={{ work: 1, misc: 2 }}
        />
      </TagColorsContext.Provider>,
    );
    const pill = screen.getByRole("button", { name: "Change tag filter, work" });
    expect((pill.querySelector(".tag-dot--8") as HTMLElement | null)?.style.background).toBe(
      "var(--tag-6)",
    );
    await userEvent.click(pill);
    expect(
      screen.getByRole("option", { name: /work/ }).querySelector(".tag-dot--8"),
    ).not.toBeNull();
    expect(
      screen.getByRole("option", { name: /misc/ }).querySelector(".tag-dot:not(.tag-dot--blank)"),
    ).toBeNull();
    // A tag without a colour keeps the dot's space, so the names line up.
    expect(
      screen.getByRole("option", { name: /misc/ }).querySelector(".tag-dot--blank"),
    ).not.toBeNull();
  });
});
