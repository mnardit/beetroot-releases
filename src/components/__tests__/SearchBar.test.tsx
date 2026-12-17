import { useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { afterEach, describe, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getSearchKeys } from "../../lib/tauri";
import { SearchBar } from "../SearchBar";

vi.mock("../../lib/tauri", () => ({
  getSearchKeys: vi.fn(async () => ({
    dead: {
      Backquote: "^",
      Equal: "´",
      "Shift+Equal": "`",
      BracketLeft: "^",
      "Shift+BracketLeft": "¨",
      "AltGr+Digit7": "`",
    },
    pairs: { "^": { e: "ê", E: "Ê" }, "´": { e: "é" }, "`": { a: "à" }, "¨": { e: "ë" } },
  })),
}));

describe("SearchBar", () => {
  afterEach(cleanup);
  it.each([
    ["Backquote", false, "e", "ê"],
    ["Equal", false, "e", "é"],
    ["Equal", true, "a", "à"],
    ["BracketLeft", true, "e", "ë"],
    ["Digit7", false, "a", "à"],
    ["BracketLeft", false, " ", "^"],
  ] as const)("recovers a lost dead key on %s before %s", async (code, shiftKey, key, expected) => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="ab" onChange={onChange} />);
    const input = getByRole("combobox") as HTMLInputElement;
    await act(async () => input.focus());
    input.setSelectionRange(1, 2);
    const altGr = code === "Digit7";
    fireEvent.keyDown(input, { key: "Dead", code, shiftKey, ctrlKey: altGr, altKey: altGr });
    expect(fireEvent.keyDown(input, { key })).toBe(false);
    expect(onChange).toHaveBeenCalledWith("a" + expected);
    expect(fireEvent.keyDown(input, { key })).toBe(true);
  });

  it("recovers the French AltGr grave immediately on refocus even if WebView omits AltGr", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
    const input = getByRole("combobox");
    await act(async () => input.blur());
    input.focus();
    fireEvent.keyDown(input, { key: "Dead", code: "Digit7" });
    fireEvent.keyDown(input, { key: "a" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("à");
  });

  it("discards an accent when an overlay opens without a blur", async () => {
    const props = { value: "", onChange: vi.fn() };
    const { getByRole, rerender } = render(<SearchBar {...props} />);
    const input = getByRole("combobox");
    await act(async () => input.focus());
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    rerender(<SearchBar {...props} blocked />);
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    rerender(<SearchBar {...props} />);
    expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["Spanish", "¨", "u", "ü"],
    ["Czech", "ˇ", "e", "ě"],
  ])("refreshes the shifted dead key for %s while focused", async (_, dead, key, result) => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
    const input = getByRole("combobox");
    await act(async () => input.focus());
    vi.mocked(getSearchKeys).mockResolvedValueOnce({
      dead: { Equal: "´", "Shift+Equal": dead },
      pairs: { [dead]: { [key]: result } },
    });
    const calls = vi.mocked(listen).mock.calls;
    const listener = calls[calls.length - 1][1];
    await act(async () => listener({ event: "keyboard-layout-changed", id: 1, payload: {} }));
    fireEvent.keyDown(input, { key: "Dead", code: "Equal", shiftKey: true });
    fireEvent.keyDown(input, { key });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(result);
  });

  it("reports the next edit back to the original value after recovery", async () => {
    function Controlled() {
      const [value, setValue] = useState("");
      return (
        <>
          <SearchBar value={value} onChange={setValue} />
          <output>{value}</output>
        </>
      );
    }
    const { getByRole, container } = render(<Controlled />);
    const input = getByRole("combobox") as HTMLInputElement;
    await act(async () => input.focus());
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    fireEvent.keyDown(input, { key: "Shift", shiftKey: true });
    fireEvent.keyDown(input, { key: "E", shiftKey: true });
    expect(container.querySelector("output")).toHaveTextContent("Ê");
    expect(input.selectionStart).toBe(1);
    await userEvent.keyboard("{Backspace}");
    expect(input.value).toBe("");
    expect(container.querySelector("output")).toBeEmptyDOMElement();
  });

  it.each(["ArrowLeft", "Escape", "Tab", "Delete", "Enter"])(
    "cancels recovery on %s",
    async (key) => {
      const onChange = vi.fn();
      const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
      const input = getByRole("combobox");
      await act(async () => input.focus());
      fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
      fireEvent.keyDown(input, { key });
      expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("leaves unsupported pairs and unmapped modifier variants to native input", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
    const input = getByRole("combobox");
    await act(async () => input.focus());
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    expect(fireEvent.keyDown(input, { key: "s" })).toBe(true);
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote", shiftKey: true });
    expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves IME keystrokes out of dead-key recovery", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
    const input = getByRole("combobox");
    await act(async () => input.focus());
    for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
      fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
      expect(fireEvent.keyDown(input, { key: " ", code: "Space", ...ime })).toBe(true);
      expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
      fireEvent.keyDown(input, { key: "Dead", code: "Backquote", ...ime });
      expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves native composition intact and clears a pending accent on blur", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(<SearchBar value="" onChange={onChange} />);
    const input = getByRole("combobox");
    await act(async () => input.focus());
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    expect(fireEvent.keyDown(input, { key: "ê" })).toBe(true);
    fireEvent.keyDown(input, { key: "Dead", code: "Backquote" });
    input.blur();
    expect(fireEvent.keyDown(input, { key: "e" })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports the active option and result count, toggles regex and returns focus on clear", () => {
    const props = { listId: "clip-list", value: "text", onChange: vi.fn(), onToggleMode: vi.fn() };
    const { getByRole, rerender } = render(
      <SearchBar {...props} activeDescendant="clip-item-2" resultCount={2} />,
    );
    const input = getByRole("combobox", { expanded: true });
    expect(input).not.toHaveAttribute("dir");
    expect(input).toHaveAttribute("aria-controls", "clip-list");
    expect(input).toHaveAttribute("aria-autocomplete", "list");
    expect(input).toHaveAttribute("aria-activedescendant", "clip-item-2");
    expect(getByRole("status")).toHaveTextContent("2 found");
    const mode = getByRole("button", { pressed: false });
    fireEvent.click(mode);
    expect(props.onToggleMode).toHaveBeenCalledOnce();
    rerender(<SearchBar {...props} searchMode="regex" />);
    expect(input).toHaveAttribute("dir", "ltr");
    expect(mode).toHaveAttribute("aria-pressed", "true");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    const clear = getByRole("button", { name: "Clear search" });
    clear.focus();
    fireEvent.click(clear);
    expect(props.onChange).toHaveBeenCalledWith("");
    expect(input).toHaveFocus();
  });

  it("updates one live count when the last result disappears", () => {
    const props = { value: "", onChange: vi.fn() };
    const { getByRole, rerender } = render(
      <SearchBar {...props} listId="clip-list" resultCount={1} showCount={false} />,
    );
    const count = getByRole("status");
    expect(count).toHaveTextContent("1 clip");
    rerender(<SearchBar {...props} value="none" resultCount={0} />);
    expect(getByRole("status")).toBe(count);
    expect(count).toHaveTextContent("0 found");
    expect(getByRole("combobox", { expanded: false })).not.toHaveAttribute("aria-controls");
  });

  it("aligns newly mounted tag highlights with scrolling and caret movement", () => {
    const props = { listId: "clip-list", tags: new Set(["work"]), onChange: vi.fn() };
    const { getByRole, container, rerender } = render(<SearchBar {...props} value="text" />);
    const input = getByRole("combobox");
    input.scrollLeft = 10;
    rerender(<SearchBar {...props} value="text #work" />);
    const tokens = container.querySelector(".search-bar__tokens")!;
    expect(tokens.scrollLeft).toBe(10);
    input.scrollLeft = 20;
    fireEvent.scroll(input);
    expect(tokens.scrollLeft).toBe(20);
    input.scrollLeft = 0;
    fireEvent.keyUp(input, { key: "Home" });
    expect(tokens.scrollLeft).toBe(0);
  });

  it("renders with placeholder", () => {
    const { container } = render(<SearchBar listId="clip-list" value="" onChange={() => {}} />);
    const input = container.querySelector("input")!;
    expect(input.getAttribute("placeholder")).toBe("Search clips or type #tag…");
  });

  it("displays the current value", () => {
    const { container } = render(
      <SearchBar listId="clip-list" value="hello" onChange={() => {}} />,
    );
    const input = container.querySelector("input")!;
    expect(input.value).toBe("hello");
  });

  it("calls onChange when typing", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { container } = render(<SearchBar listId="clip-list" value="" onChange={onChange} />);
    const input = container.querySelector("input")!;
    await user.type(input, "a");
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("marks only known whole tag tokens outside regex mode", () => {
    const props = {
      value: "hello #Work #include a#work",
      tags: new Set(["work"]),
      onChange: vi.fn(),
    };
    const { container, rerender } = render(<SearchBar listId="clip-list" {...props} />);
    expect(container.querySelectorAll("mark")).toHaveLength(1);
    expect(container.querySelector("mark")).toHaveTextContent("#Work");
    expect(container.querySelector("input")).toHaveValue(props.value);
    rerender(<SearchBar listId="clip-list" {...props} searchMode="regex" />);
    expect(container.querySelector("mark")).toBeNull();
  });

  it("associates the regex alert with the input in place of the count", async () => {
    const { container, rerender } = render(
      <SearchBar
        listId="clip-list"
        value="("
        searchMode="regex"
        regexError="Unclosed group"
        resultCount={0}
        onChange={vi.fn()}
      />,
    );
    const { getByRole, queryByRole } = within(container);
    expect(getByRole("combobox")).toHaveAccessibleDescription(
      "Unclosed group Check the pattern or turn off regular expression search.",
    );
    const alert = getByRole("alert");
    expect(alert).not.toHaveAttribute("title");
    fireEvent.mouseEnter(alert);
    expect(within(document.body).queryByRole("tooltip")).toBeNull();
    fireEvent.mouseLeave(alert);
    Object.defineProperty(within(alert).getByText("Unclosed group"), "scrollWidth", { value: 150 });
    fireEvent.mouseEnter(alert);
    const tooltip = await within(document.body).findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Unclosed group");
    expect(alert).toHaveAttribute("aria-describedby", tooltip.id);
    const status = getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(<SearchBar value="(a)" searchMode="regex" resultCount={2} onChange={vi.fn()} />);
    expect(queryByRole("alert")).toBeNull();
    expect(getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("2 found");
  });

  it("renders as text input", () => {
    const { container } = render(<SearchBar listId="clip-list" value="" onChange={() => {}} />);
    const input = container.querySelector("input")!;
    expect(input.getAttribute("type")).toBe("text");
  });
});
