import { readFileSync } from "node:fs";
import { invoke } from "@tauri-apps/api/core";
import { TagColorsContext } from "../../lib/tagColors";
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClipboardItem } from "../ClipboardItem";
import { makeEntry as makeFixture } from "../../test/fixtures";

function makeEntry(overrides: Partial<Parameters<typeof makeFixture>[1] & { id?: number }> = {}) {
  const { id, ...rest } = { id: 1, content: "test content", ...overrides };
  return makeFixture(id, rest);
}

describe("ClipboardItem", () => {
  afterEach(cleanup);

  const defaultProps = {
    index: 0,
    isSelected: false,
    onSelect: vi.fn(),
    onStar: vi.fn(),
    onDelete: vi.fn(),
  };

  it.each([false, true])(
    "keeps Star at the row end and Delete left of it (starred: %s)",
    (starred) => {
      // A click on the star must not land on Delete after the row re-renders.
      const { container } = render(
        <ClipboardItem item={makeEntry({ starred })} {...defaultProps} />,
      );
      const star = container.querySelector(".clip-item__star")!;
      const del = container.querySelector(".clip-item__delete")!;
      expect(container.querySelector(".clip-item")!.lastElementChild).toBe(star.parentElement);
      expect(container.querySelector(".clip-item__slot")).toContainElement(del as HTMLElement);
      expect(del.compareDocumentPosition(star) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it("renders text content", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ content: "hello world" })} {...defaultProps} />,
    );
    expect(within(container).getByText("hello world")).toBeInTheDocument();
  });

  it.each(["ltr", "rtl"])(
    "isolates paths and email and exposes Starred without focusing row actions (%s)",
    (dir) => {
      const item = makeEntry({ content: "C:\\docs\\ملف.txt", starred: true });
      const onStar = vi.fn();
      const onDelete = vi.fn();
      const props = { ...defaultProps, onStar, onDelete };
      try {
        document.documentElement.dir = dir;
        const { container, rerender } = render(<ClipboardItem {...props} item={item} />);
        expect(container.querySelector(".clip-item__text")).toHaveAttribute("dir", "ltr");
        expect(within(container).getByText("Starred")).toHaveClass("sr-only");
        for (const action of ["star", "delete"]) {
          const button = container.querySelector(`.clip-item__${action}`)!;
          expect(button).toHaveAttribute("aria-hidden", "true");
          expect(fireEvent.mouseDown(button)).toBe(false);
          fireEvent.click(button);
        }
        expect(onStar).toHaveBeenCalledWith(item.id, false);
        expect(onDelete).toHaveBeenCalledWith(item);
        rerender(<ClipboardItem {...props} item={makeEntry({ content: "someone@example.org" })} />);
        expect(container.querySelector(".clip-item__text")).toHaveAttribute("dir", "ltr");
        expect(within(container).queryByText("Starred")).toBeNull();
      } finally {
        document.documentElement.dir = "ltr";
      }
    },
  );

  it.each([
    ["\u{1f600} cafe\u0301 next", [8, 11], "next"],
    ["  \u{1f600}\n\uac00\ub098 ab", [7, 8], "ab"],
    ["\u{1f600} text", [0, 0], "\u{1f600}"],
    ["cafe\u0301 next", [0, 4], "cafe\u0301"],
  ] as const)(
    "highlights original Unicode character indices in %s",
    (content, indices, expected) => {
      const { container } = render(
        <ClipboardItem
          item={makeEntry({ content })}
          {...defaultProps}
          matchIndices={[[...indices]]}
        />,
      );
      expect(container.querySelector("mark")?.textContent).toBe(expected);
    },
  );

  it("highlights collapsed and overlapping ranges only once, skipping trimmed space", () => {
    const { container } = render(
      <ClipboardItem
        item={makeEntry({ content: "  a\r\nbcd  " })}
        {...defaultProps}
        matchIndices={[
          [0, 0],
          [1, 1],
          [3, 3],
          [4, 4],
          [5, 6],
          [6, 7],
          [8, 9],
        ]}
      />,
    );
    expect(container.querySelector(".clip-item__text")?.textContent).toBe("a bcd");
    expect([...container.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([
      " ",
      "bc",
      "d",
    ]);
  });

  it("browses text and code without probing the DOM or observing individual rows", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 100, 20));
    const resize = vi.spyOn(ResizeObserver.prototype, "observe");
    const mutation = vi.spyOn(MutationObserver.prototype, "observe");
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    try {
      const content = "word ".repeat(100).trim();
      const { container, rerender } = render(
        <ClipboardItem item={makeEntry({ content })} {...defaultProps} />,
      );
      expect(container.querySelector(".clip-item__text")?.textContent).toBe(content);
      const code = "  const  foo = 1;";
      rerender(
        <ClipboardItem item={makeEntry({ content: code })} {...defaultProps} matchIndices={[]} />,
      );
      expect(container.querySelector(".text-code")?.textContent).toBe(code);
      expect(rect).not.toHaveBeenCalled();
      expect(resize).not.toHaveBeenCalled();
      expect(mutation).not.toHaveBeenCalled();
      expect(canvas).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("fits highlights at nonzero widths and marks omitted text exactly once", () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    const measureText = vi.fn((text: string) => ({ width: text.length * 7 }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      measureText,
    } as unknown as CanvasRenderingContext2D);
    const range = vi.spyOn(document, "createRange");
    try {
      const content = "a".repeat(40) + "hit" + "b".repeat(40);
      const props = { ...defaultProps, matchIndices: [[40, 42] as [number, number]] };
      rect.mockReturnValue(new DOMRect(0, 0, 700, 20));
      const { container, rerender } = render(
        <ClipboardItem item={makeEntry({ content })} {...props} />,
      );
      const line = () => container.querySelector(".clip-item__text")!;
      expect(line().textContent).toBe(content);
      expect(measureText).toHaveBeenCalled();
      rect.mockReturnValue(new DOMRect(0, 0, 70, 20));
      rerender(<ClipboardItem item={makeEntry({ content: content + "!" })} {...props} />);
      // Nine visible characters plus the first overflow for CSS.
      expect(line().textContent).toBe("…aaahitbbbb");
      expect(line().querySelector("mark")?.textContent).toBe("hit");
      rerender(<ClipboardItem item={makeEntry({ matchExcerpt: content })} {...props} />);
      expect(line().textContent).toBe("…aaahitbbbb");
      rerender(
        <ClipboardItem
          item={makeEntry({ matchExcerpt: "hit at start" })}
          {...defaultProps}
          matchIndices={[[0, 2]]}
        />,
      );
      expect(line().textContent).toBe("…hit at sta");
      expect(line().querySelector("mark")?.textContent).toBe("hit");
      expect(range).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("does not show index number", () => {
    const { container } = render(<ClipboardItem item={makeEntry()} {...defaultProps} index={0} />);
    const indexSpan = container.querySelector(".clip-item__index");
    expect(indexSpan).toBeNull();
  });

  it("swaps only the first nine app icons and keeps the checkbox", () => {
    const props = { ...defaultProps, item: makeEntry(), multiSelect: true, showPosition: true };
    const { container, rerender } = render(<ClipboardItem {...props} index={8} />);
    const digit = container.querySelector(".clip-item__index");
    expect(digit).toHaveTextContent("9");
    expect(digit).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".clip-item__check")).toBeInTheDocument();
    expect(container.querySelector(".clip-item__app-icon")).toBeNull();
    rerender(<ClipboardItem {...props} index={9} />);
    expect(container.querySelector(".clip-item__index")).toBeNull();
    expect(container.querySelector(".clip-item__app-icon")).toBeInTheDocument();
  });

  it("toggles the checkbox without pasting", async () => {
    const onSelect = vi.fn();
    const toggle = vi.fn();
    const { container } = render(
      <ClipboardItem
        {...defaultProps}
        item={makeEntry()}
        multiSelect
        isMultiSelected
        onToggleMultiSelect={toggle}
        onSelect={onSelect}
      />,
    );
    await userEvent.setup().click(container.querySelector(".clip-item__check svg")!);
    expect(toggle).toHaveBeenCalledWith(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("reserves the loaded thumbnail's dimensions while a portrait image loads", async () => {
    vi.mocked(invoke).mockResolvedValueOnce({
      src: "data:image/png;base64,aGVsbG8=",
      width: 1280,
      height: 6000,
    });
    const { container } = render(
      <>
        <style>{readFileSync("src/styles/ClipboardItem.css", "utf8")}</style>
        <div style={{ "--thumb-comfortable": "32px", "--thumb-w": "48px" } as React.CSSProperties}>
          <ClipboardItem
            item={makeEntry({ content_type: "image", image_path: "/portrait.png" })}
            {...defaultProps}
          />
        </div>
      </>,
    );
    const dimensions = () => {
      const style = getComputedStyle(container.querySelector(".clip-item__thumbnail")!);
      return [style.inlineSize, style.blockSize];
    };
    const loading = dimensions();
    expect(loading[0]).toBe("48px");
    expect(loading[1]).toBe("32px");
    await within(container).findByText("1280 × 6000 · PNG");
    expect(dimensions()).toEqual(loading);
  });

  it("keeps image notes and matched titles even on a failed thumbnail", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("missing"));
    const item = makeEntry({
      content_type: "image",
      image_path: "/missing.png",
      note: "my note",
      source_title: "title",
    });
    const { container } = render(
      <ClipboardItem
        {...defaultProps}
        item={item}
        noteMatchIndices={[[3, 6]]}
        titleMatchIndices={[[0, 4]]}
      />,
    );
    expect(await within(container).findByText("Error")).toBeInTheDocument();
    expect(container.querySelector(".clip-item__thumbnail")).toBeNull();
    expect(container.querySelector(".clip-item__subtitle mark")).toHaveTextContent("note");
    expect(container.querySelector(".clip-item__source-title mark")).toHaveTextContent("title");
  });

  it.each(["// TODO: fix parser/lexer", "/help a/b"])("does not treat %s as a path", (content) => {
    const { container } = render(<ClipboardItem {...defaultProps} item={makeEntry({ content })} />);
    expect(container.querySelector(".clip-item__middle, .text-code")).toBeNull();
  });

  it("trims paths and shows oversized links in full only in the tooltip", async () => {
    const { container, rerender } = render(
      <ClipboardItem {...defaultProps} item={makeEntry({ content: " C:\\Users\\a\\b.txt\n" })} />,
    );
    expect(container.querySelector(".clip-item__tail")).toHaveTextContent("b.txt");
    const content = "https://a.co/" + "a".repeat(3000) + "/end?" + "b".repeat(3000);
    rerender(<ClipboardItem {...defaultProps} item={makeEntry({ content })} />);
    const text = container.querySelector<HTMLElement>(".clip-item__text")!;
    expect(text.textContent!.length).toBeLessThanOrEqual(202);
    expect(text).not.toHaveAttribute("title");
    fireEvent.mouseEnter(text.querySelector(".clip-item__head")!);
    const tooltip = await within(document.body).findByRole("tooltip");
    expect(tooltip.textContent).toBe(content);
    fireEvent.keyDown(text, { key: "Escape" });
  });

  it("applies selected class", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry()} {...defaultProps} isSelected={true} />,
    );
    expect(container.firstChild).toHaveClass("clip-item--selected");
  });

  it("applies starred class", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ starred: true })} {...defaultProps} />,
    );
    expect(container.firstChild).toHaveClass("clip-item--starred");
  });

  it("names the star button for starred items", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ starred: true })} {...defaultProps} />,
    );
    const pinBtn = container.querySelector(".clip-item__star");
    expect(pinBtn?.getAttribute("aria-label")).toBe("Unstar");
  });

  it("names the star button for unstarred items", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ starred: false })} {...defaultProps} />,
    );
    const pinBtn = container.querySelector(".clip-item__star");
    expect(pinBtn?.getAttribute("aria-label")).toBe("Star");
  });

  it("calls onSelect when clicked", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    const entry = makeEntry();
    const { container } = render(
      <ClipboardItem item={entry} {...defaultProps} onSelect={onSelect} />,
    );
    await user.click(container.querySelector(".clip-item__content")!);
    expect(onSelect).toHaveBeenCalledWith(entry);
  });

  it("calls onDelete when delete button clicked", async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    const { container } = render(
      <ClipboardItem item={makeEntry({ id: 42 })} {...defaultProps} onDelete={onDelete} />,
    );
    await user.click(container.querySelector(".clip-item__delete")!);
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 42 }));
  });

  it("calls onStar when star button clicked", async () => {
    const onStar = vi.fn();
    const user = userEvent.setup();
    const { container } = render(
      <ClipboardItem
        item={makeEntry({ id: 7, starred: false })}
        {...defaultProps}
        onStar={onStar}
      />,
    );
    await user.click(container.querySelector(".clip-item__star")!);
    expect(onStar).toHaveBeenCalledWith(7, true);
  });

  it("shows the full time on the short time only", async () => {
    const now = new Date().toISOString().replace("Z", "");
    const { container } = render(
      <ClipboardItem item={makeEntry({ created_at: now, last_used: now })} {...defaultProps} />,
    );
    const timeSpan = container.querySelector(".clip-item__time");
    expect(timeSpan?.textContent).toBe("<1m");
    fireEvent.mouseEnter(timeSpan!);
    const tooltip = await within(document.body).findByRole("tooltip");
    expect(tooltip).toHaveTextContent("now");
    expect(container.querySelector(".clip-item__slot .sr-only")?.textContent).toBe(
      tooltip.textContent,
    );
    fireEvent.keyDown(timeSpan!, { key: "Escape" });
    expect(container.querySelector(".clip-item__delete")).toHaveAttribute(
      "aria-keyshortcuts",
      "Alt+Delete",
    );
  });

  it.each([
    ["png", "PNG"],
    ["jpg", "JPEG"],
  ])("shows the original dimensions and format of a %s thumbnail", async (ext, format) => {
    vi.mocked(invoke).mockResolvedValueOnce({
      src: "data:image/png;base64,aGVsbG8=",
      width: 3840,
      height: 2160,
    });
    const { container } = render(
      <ClipboardItem
        item={makeEntry({ content_type: "image", image_path: "/fake/path." + ext })}
        {...defaultProps}
      />,
    );
    expect(container.querySelector(".clip-item__thumbnail--loading")).toBeInTheDocument();
    expect(await within(container).findByText("3840 × 2160 · " + format)).toBeInTheDocument();
  });

  it("renders the tag chips for each width: two names, one name, or a count", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ tags: ["a", "b", "c", "d"] })} {...defaultProps} />,
    );
    const texts = (selector: string) =>
      [...container.querySelectorAll(selector)].map((c) => c.textContent);
    // Wide rows: two names and the rest as +N.
    expect(texts(".clip-item__tag--name")).toEqual(["a", "b"]);
    expect(texts(".clip-item__tag--more-wide")).toEqual(["+2"]);
    // Medium rows show only the first name, so +N counts one more tag.
    expect(texts(".clip-item__tag--more-mid")).toEqual(["+3"]);
    // Narrow rows: a tag icon and the total.
    expect(texts(".clip-item__tag--compact")).toEqual(["4"]);
    const group = container.querySelector(".clip-item__tags");
    expect(group).toHaveAttribute("aria-label", "Tags: a, b, c, d");
    expect(group).toHaveAttribute("role", "group");
  });

  it("adds no +N chip where every name is shown", () => {
    const { container } = render(
      <ClipboardItem item={makeEntry({ tags: ["a", "b"] })} {...defaultProps} />,
    );
    expect(container.querySelector(".clip-item__tag--more-wide")).toBeNull();
    expect(container.querySelector(".clip-item__tag--more-mid")).toHaveTextContent("+1");
  });

  it.each(["https://example.org/project/roadmap#q1", "C:\\Users\\person\\file.txt"])(
    "retains both ends of %s",
    (content) => {
      const { container } = render(
        <ClipboardItem item={makeEntry({ content })} {...defaultProps} />,
      );
      expect(container.querySelector(".clip-item__middle")?.textContent).toBe(content);
      expect(container.querySelector(".clip-item__tail")?.textContent).toMatch(
        /roadmap#q1|file.txt/,
      );
    },
  );

  it("preserves code spacing and highlights", () => {
    const content = "  const  foo = 1;";
    const { container } = render(
      <ClipboardItem item={makeEntry({ content })} {...defaultProps} matchIndices={[[9, 11]]} />,
    );
    expect(container.querySelector(".text-code")?.textContent).toBe(content);
    expect(container.querySelector("mark")?.textContent).toBe("foo");
  });

  it("shows no tag chips for an untagged clip", () => {
    const { container } = render(<ClipboardItem item={makeEntry()} {...defaultProps} />);
    expect(container.querySelector(".clip-item__tags")).toBeNull();
  });

  describe("tag colours", () => {
    function renderWith(tags: string[]) {
      return render(
        <TagColorsContext.Provider
          value={
            new Map([
              ["work", 5],
              ["snippets", 2],
            ])
          }
        >
          <ClipboardItem item={makeEntry({ tags })} {...defaultProps} />
        </TagColorsContext.Provider>,
      );
    }
    const dotIn = (el: Element | null) => el?.querySelector<HTMLElement>(".tag-dot");

    it("puts a 6 px dot in the chip of a tag with a colour, and none without", () => {
      const { container } = renderWith(["misc", "work"]);
      const [misc, work] = container.querySelectorAll(".clip-item__tag--name");
      expect(dotIn(misc)).toBeNull();
      expect(dotIn(work)).toHaveClass("tag-dot--6");
      expect(dotIn(work)!.style.background).toBe("var(--tag-5)");
      expect(dotIn(work)).toHaveAttribute("aria-hidden", "true");
      expect(work).toHaveTextContent("work");
    });

    it("uses only the tag glyph and count on narrow rows", () => {
      const { container } = renderWith(["misc", "snippets", "work"]);
      const chip = container.querySelector(".clip-item__tag--compact");
      expect(dotIn(chip)).toBeNull();
      expect(chip).toHaveTextContent("3");
    });
  });
});

describe("ClipboardItem sensitive clips", () => {
  it("does not show a likely credential in the row", () => {
    const secret = "password=" + "aZ3kQ9xW".repeat(2);
    const { container } = render(
      <ClipboardItem
        item={makeFixture(1, { content: secret })}
        index={0}
        isSelected={false}
        onSelect={vi.fn()}
        onStar={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(container.innerHTML).not.toContain("aZ3kQ9xW");
    expect(container.textContent).toContain("Sensitive content");
  });
});
