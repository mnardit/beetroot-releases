import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import { TagEditor } from "../TagEditor";
import { dbListTags, dbSetClipTags } from "../../lib/tauri";
import { makeEntry } from "../../test/fixtures";

vi.mock("../../lib/tauri", () => ({
  dbListTags: vi.fn(),
  dbSetClipTags: vi.fn(),
}));

function setup(items = [makeEntry(1, { tags: ["work"] })]) {
  const onChanged = vi.fn();
  const onError = vi.fn();
  const onClose = vi.fn();
  const { unmount } = render(
    <TagEditor items={items} onClose={onClose} onChanged={onChanged} onError={onError} />,
  );
  return { onChanged, onError, onClose, unmount };
}

describe("TagEditor", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(dbListTags).mockResolvedValue([
      { name: "work", count: 3 },
      { name: "Snippets", count: 1 },
    ]);
    vi.mocked(dbSetClipTags).mockResolvedValue(undefined);
  });

  it("checks the clip's tags and lists the others", async () => {
    setup();
    expect(await screen.findByRole("checkbox", { name: "Snippets" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "work" })).toBeChecked();
  });

  it("shows a tag tooltip on checkbox focus only when the name is cut off", async () => {
    setup();
    const box = await screen.findByRole("checkbox", { name: "Snippets" });
    act(() => box.focus());
    expect(screen.queryByRole("tooltip")).toBeNull();
    Object.defineProperty(screen.getByText("work"), "scrollWidth", { value: 160 });
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("tooltip")).toHaveTextContent("work");
  });

  it("removes a tag when it is unchecked", async () => {
    const { onChanged } = setup();
    await userEvent.click(await screen.findByRole("checkbox", { name: "work" }));
    expect(dbSetClipTags).toHaveBeenCalledWith([1], [], ["work"]);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.getByRole("checkbox", { name: "work" })).not.toBeChecked();
  });

  it("creates and adds a new tag on Enter", async () => {
    setup();
    await screen.findByRole("checkbox", { name: "Snippets" });
    await userEvent.type(screen.getByRole("textbox"), "  todo  {Enter}");
    expect(dbSetClipTags).toHaveBeenCalledWith([1], ["todo"], []);
    expect(await screen.findByRole("checkbox", { name: "todo" })).toBeChecked();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("reuses an existing tag typed in another case", async () => {
    setup();
    await screen.findByRole("checkbox", { name: "Snippets" });
    await userEvent.type(screen.getByRole("textbox"), "snippets{Enter}");
    expect(dbSetClipTags).toHaveBeenCalledWith([1], ["Snippets"], []);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });

  it.each([
    ["#bad", "Remove # from the tag name."],
    ["   ", "Enter a tag name."],
    ["a\u2028b", "Remove line breaks and control characters from the tag name."],
    ["a".repeat(33), "Shorten the tag name to 32 characters or fewer."],
  ])("hides Create and explains an invalid name (%s) until edited", async (draft, reason) => {
    setup();
    await screen.findByRole("checkbox", { name: "Snippets" });
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: draft } });
    expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(reason);
    expect(screen.getByRole("alert")).toHaveTextContent(reason);
    expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
    expect(dbSetClipTags).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "good" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: /Create.*good/ })).toBeInTheDocument();
  });

  it("keeps the focused field's outline outside the invalid border", async () => {
    render(
      <style>
        {["tokens", "TagEditor", "focus"]
          .map((sheet) => readFileSync(`src/styles/${sheet}.css`, "utf8"))
          .join("\n")}
      </style>,
    );
    setup();
    const field = screen.getByRole("textbox");
    await userEvent.type(field, "#");
    expect(field).toHaveFocus();
    expect(getComputedStyle(field).outlineOffset).toBe("2px");
  });

  it("counts supplementary ideographs once when assigning a new tag", async () => {
    setup();
    const name = "𠮷".repeat(32);
    const input = screen.getByRole("textbox");
    await userEvent.type(input, name + "語{Enter}");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(dbSetClipTags).not.toHaveBeenCalled();
    await userEvent.keyboard("{Backspace}{Enter}");
    expect(dbSetClipTags).toHaveBeenCalledWith([1], [name], []);
  });

  it("shows a mixed state for a tag that only some clips have, then adds it to all", async () => {
    let finish!: () => void;
    vi.mocked(dbSetClipTags).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    setup([makeEntry(1, { tags: ["work"] }), makeEntry(2, { tags: [] })]);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Tags for 2 clips");
    const box = await screen.findByRole("checkbox", { name: "work" });
    expect((box as HTMLInputElement).indeterminate).toBe(true);
    expect(box).toHaveAttribute("aria-checked", "mixed");
    await userEvent.click(box);
    expect(dbSetClipTags).toHaveBeenCalledWith([1, 2], ["work"], []);
    expect((box as HTMLInputElement).indeterminate).toBe(true);
    finish();
    await waitFor(() => expect(box).toBeChecked());
    expect((box as HTMLInputElement).indeterminate).toBe(false);
  });

  it("keeps a failed change mixed and retries it from the editor", async () => {
    vi.mocked(dbSetClipTags).mockRejectedValueOnce(new Error("db"));
    const { onChanged } = setup([makeEntry(1, { tags: ["work"] }), makeEntry(2, { tags: [] })]);
    const box = await screen.findByRole("checkbox", { name: "work" });
    await userEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save tags");
    expect(box).toBePartiallyChecked();
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(dbSetClipTags).toHaveBeenLastCalledWith([1, 2], ["work"], []);
    await waitFor(() => expect(box).toBeChecked());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("closes on Escape", async () => {
    const { onClose } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("clears the draft before closing when Escape comes from the keyboard hook", async () => {
    const { onClose } = setup();
    const field = screen.getByRole("textbox");
    await userEvent.type(field, "abc");
    act(() => {
      closeTopEscapeLayer();
    });
    expect(field).toHaveValue("");
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      closeTopEscapeLayer();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the typed name on failure and adds the new tag on retry", async () => {
    vi.mocked(dbSetClipTags).mockRejectedValueOnce(new Error("db"));
    setup();
    await screen.findByRole("checkbox", { name: "Snippets" });
    await userEvent.type(screen.getByRole("textbox"), "todo{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save tags");
    expect(screen.getByRole("textbox")).toHaveValue("todo");
    expect(screen.queryByRole("checkbox", { name: "todo" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(dbSetClipTags).toHaveBeenLastCalledWith([1], ["todo"], []);
    expect(await screen.findByRole("checkbox", { name: "todo" })).toBeChecked();
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reports a failed write after the editor has closed", async () => {
    let fail!: (error: Error) => void;
    vi.mocked(dbSetClipTags).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const { unmount, onError, onChanged } = setup();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Snippets" }));
    unmount();
    fail(new Error("db"));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Could not save tags"));
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("treats a Unicode case pair as the same tag", async () => {
    vi.mocked(dbListTags).mockResolvedValue([{ name: "Код", count: 1 }]);
    setup([makeEntry(1, { tags: [] })]);
    await screen.findByRole("checkbox", { name: "Код" });
    await userEvent.type(screen.getByRole("textbox"), "код{Enter}");
    expect(dbSetClipTags).toHaveBeenCalledWith([1], ["Код"], []);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("ignores Enter and Escape while an IME composition is open", async () => {
    const { onClose } = setup();
    const input = screen.getByRole("textbox");
    await userEvent.type(input, "にほん");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(dbSetClipTags).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue("にほん");
  });

  describe("find and add", () => {
    beforeEach(() => {
      vi.mocked(dbListTags).mockResolvedValue([
        { name: "invoice", count: 1 },
        { name: "archive", count: 1 },
        { name: "in", count: 1 },
        { name: "print", count: 1 },
        { name: "work", count: 3 },
      ]);
    });

    function rowNames() {
      return [...document.querySelectorAll(".tag-editor__row .tag-editor__name")].map(
        (n) => n.textContent,
      );
    }

    it("filters as you type: exact first, then prefix, then substring", async () => {
      setup([makeEntry(1, { tags: [] })]);
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), "in");
      expect(rowNames()).toEqual(["in", "invoice", "print"]);
      // An exact match means there is nothing to create.
      expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
    });

    it("offers a Create row only when no tag has the exact name", async () => {
      setup([makeEntry(1, { tags: [] })]);
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), "inv");
      expect(rowNames()).toEqual(["invoice"]);
      await userEvent.click(screen.getByRole("button", { name: "Create “inv”" }));
      expect(dbSetClipTags).toHaveBeenCalledWith([1], ["inv"], []);
      expect(await screen.findByRole("checkbox", { name: "inv" })).toBeChecked();
    });

    it("keeps focus in the editor after Create is pressed from the keyboard", async () => {
      setup([makeEntry(1, { tags: [] })]);
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), "brandnew");
      await userEvent.keyboard("{ArrowDown}");
      expect(screen.getByRole("button", { name: "Create “brandnew”" })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await screen.findByRole("checkbox", { name: "brandnew" });
      expect(screen.getByRole("textbox")).toHaveFocus();
    });

    it("moves from Remove from all to the next row, and keeps focus on its row", async () => {
      setup([makeEntry(1, { tags: ["work"] }), makeEntry(2, { tags: [] })]);
      const box = await screen.findByRole("checkbox", { name: "work" });
      const options = [...document.querySelectorAll<HTMLElement>(".tag-editor__option")];
      const remove = screen.getByRole("button", { name: "Remove from all selected clips" });
      remove.focus();
      await userEvent.keyboard("{ArrowUp}");
      expect(options[options.indexOf(box) - 1]).toHaveFocus();
      remove.focus();
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(box).not.toBeChecked());
      expect(box).toHaveFocus();
    });

    it("Enter adds the highlighted first match when there is no exact match", async () => {
      setup([makeEntry(1, { tags: [] })]);
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), "voi");
      expect(
        screen.getByRole("checkbox", { name: "invoice" }).closest(".tag-editor__row"),
      ).toHaveClass("tag-editor__row--target");
      await userEvent.keyboard("{Enter}");
      expect(dbSetClipTags).toHaveBeenCalledWith([1], ["invoice"], []);
      await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(""));
      expect(screen.getByRole("textbox")).toHaveFocus();
    });

    it.each(["wor", "work"])("Enter keeps a checked match for %s in the field", async (query) => {
      setup([makeEntry(1, { tags: ["work"] })]);
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), query);
      if (query === "wor")
        expect(screen.getByRole("button", { name: /Create/ })).not.toHaveTextContent("Enter");
      await userEvent.keyboard("{Enter}");
      expect(dbSetClipTags).toHaveBeenCalledWith([1], ["work"], []);
      expect(screen.getByRole("checkbox", { name: "work" })).toBeChecked();
    });

    it("toggles the focused row with Enter and leaves Space available in the field", async () => {
      setup();
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.keyboard("{ArrowUp}");
      const box = screen.getByRole("checkbox", { name: "work" });
      expect(box).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(box).not.toBeChecked();
      expect(box).toHaveFocus();
      await userEvent.type(screen.getByRole("textbox"), "two words");
      expect(screen.getByRole("button", { name: "Create “two words”" })).toBeInTheDocument();
    });

    it("moves between the field and the list with Down and Up, Space toggles", async () => {
      setup([makeEntry(1, { tags: [] })]);
      await screen.findByRole("checkbox", { name: "print" });
      const input = screen.getByRole("textbox");
      await userEvent.type(input, "in");
      await userEvent.keyboard("{ArrowDown}");
      expect(screen.getByRole("checkbox", { name: "in" })).toHaveFocus();
      await userEvent.keyboard("{ArrowDown}");
      expect(screen.getByRole("checkbox", { name: "invoice" })).toHaveFocus();
      await userEvent.keyboard(" ");
      expect(dbSetClipTags).toHaveBeenCalledWith([1], ["invoice"], []);
      await userEvent.keyboard("{ArrowUp}{ArrowUp}");
      expect(input).toHaveFocus();
    });

    it("Escape clears the field first, then closes", async () => {
      const { onClose } = setup();
      await screen.findByRole("checkbox", { name: "print" });
      await userEvent.type(screen.getByRole("textbox"), "inv");
      await userEvent.keyboard("{Escape}");
      expect(screen.getByRole("textbox")).toHaveValue("");
      expect(onClose).not.toHaveBeenCalled();
      expect(rowNames()).toHaveLength(5);
      await userEvent.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalled();
    });

    it("says that changes are saved automatically", () => {
      setup();
      expect(screen.getByText("Saved as you go")).toBeInTheDocument();
      expect(screen.getByText("Esc")).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Find or create a tag" })).toHaveAttribute(
        "placeholder",
        "Find or create a tag…",
      );
    });

    it("shows how many selected clips have a mixed tag and removes it from all", async () => {
      setup([
        makeEntry(1, { tags: ["work"] }),
        makeEntry(2, { tags: ["work"] }),
        makeEntry(3, { tags: [] }),
      ]);
      const box = await screen.findByRole("checkbox", { name: "work" });
      const row = box.closest(".tag-editor__row") as HTMLElement;
      expect(row).toHaveTextContent("2/3");
      expect(box).toHaveAccessibleDescription("Applied to 2 of 3 selected clips");
      // Tags no clip has show no count and no remove action.
      expect(
        screen.getByRole("checkbox", { name: "print" }).closest(".tag-editor__row"),
      ).not.toHaveTextContent("/");
      expect(
        screen.getAllByRole("button", { name: "Remove from all selected clips" }),
      ).toHaveLength(1);
      await userEvent.click(screen.getByRole("button", { name: "Remove from all selected clips" }));
      expect(dbSetClipTags).toHaveBeenCalledWith([1, 2, 3], [], ["work"]);
      await waitFor(() => expect(box).not.toBeChecked());
      expect((box as HTMLInputElement).indeterminate).toBe(false);
      expect(screen.queryByRole("button", { name: "Remove from all selected clips" })).toBeNull();
    });

    it("keeps keys inside the editor so the window below does not act on them", async () => {
      const below = vi.fn();
      window.addEventListener("keydown", below);
      setup();
      const box = await screen.findByRole("checkbox", { name: "print" });
      box.focus();
      fireEvent.keyDown(box, { key: " " });
      fireEvent.keyDown(box, { key: "c", ctrlKey: true });
      window.removeEventListener("keydown", below);
      expect(below).not.toHaveBeenCalled();
    });
  });

  it("shows an 8 px dot for a tag with a colour", async () => {
    vi.mocked(dbListTags).mockResolvedValue([
      { name: "work", count: 3, color: 4 },
      { name: "Snippets", count: 1, color: null },
    ]);
    setup();
    const work = await screen.findByRole("checkbox", { name: "work" });
    const row = (box: HTMLElement) => box.closest(".tag-editor__row")!;
    expect((row(work).querySelector(".tag-dot--8") as HTMLElement | null)?.style.background).toBe(
      "var(--tag-4)",
    );
    expect(
      row(screen.getByRole("checkbox", { name: "Snippets" })).querySelector(
        ".tag-dot:not(.tag-dot--blank)",
      ),
    ).toBeNull();
  });
});
