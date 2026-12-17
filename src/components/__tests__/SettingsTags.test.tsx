import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { closeTopEscapeLayer, pushEscapeLayer } from "../../lib/escape-layers";
import userEvent from "@testing-library/user-event";
import { SettingsTags } from "../SettingsTags";
import {
  dbListTags,
  dbRenameTag,
  dbDeleteTag,
  dbCreateTag,
  dbMergeTags,
  dbSetTagColor,
} from "../../lib/tauri";

vi.mock("../../lib/tauri", () => ({
  dbListTags: vi.fn().mockResolvedValue([]),
  dbCreateTag: vi.fn(),
  dbMergeTags: vi.fn(),
  dbRenameTag: vi.fn(),
  dbDeleteTag: vi.fn(),
  dbSetTagColor: vi.fn(),
}));

describe("SettingsTags", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  async function renderTags(
    tags = [
      { name: "archive", count: 1 },
      { name: "work", count: 3 },
    ],
  ) {
    vi.mocked(dbListTags).mockResolvedValue(tags);
    vi.mocked(dbRenameTag).mockResolvedValue(undefined);
    vi.mocked(dbDeleteTag).mockResolvedValue(null);
    const onError = vi.fn();
    const onDataChanged = vi.fn();
    const onTagRenamed = vi.fn();
    const onTagDeleted = vi.fn();
    const { container } = render(
      <SettingsTags
        onError={onError}
        onDataChanged={onDataChanged}
        onTagRenamed={onTagRenamed}
        onTagDeleted={onTagDeleted}
      />,
    );
    const ui = within(container);
    await ui.findByText("work");
    return { ui, onError, onDataChanged, onTagRenamed, onTagDeleted };
  }

  async function startRename(ui: ReturnType<typeof within>, name: string) {
    await userEvent.click(ui.getByRole("button", { name: `Rename tag ${name}` }));
    const input = ui.getByRole("textbox", { name: `Rename tag ${name}` });
    await userEvent.clear(input);
    return input;
  }

  it("lists tags with their clip counts", async () => {
    const { ui } = await renderTags();
    expect(ui.getByRole("heading", { level: 3, name: "Tags" })).toBeVisible();
    const table = ui.getByRole("table", { name: "Tags" });
    expect(table).toHaveAttribute("aria-colcount", "5");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(
      within(rows[1]).getByRole("button", { name: "Show clips tagged “archive”" }),
    ).toHaveAccessibleDescription("1 clip");
    expect(within(rows[2]).getAllByRole("cell")[2]).toHaveTextContent("3");
  });

  it("renames a tag and refreshes the list", async () => {
    const { ui, onDataChanged, onTagRenamed } = await renderTags();
    const input = await startRename(ui, "work");
    await userEvent.type(input, "office{Enter}");
    expect(dbRenameTag).toHaveBeenCalledWith("work", "office");
    await vi.waitFor(() => expect(onDataChanged).toHaveBeenCalled());
    // The list's tag filter follows the new name.
    expect(onTagRenamed).toHaveBeenCalledWith("work", "office");
    expect(dbListTags).toHaveBeenCalledTimes(2);
  });

  it("allows a change of letter case only", async () => {
    const { ui, onError } = await renderTags();
    const input = await startRename(ui, "work");
    await userEvent.type(input, "Work{Enter}");
    expect(dbRenameTag).toHaveBeenCalledWith("work", "Work");
    expect(onError).toHaveBeenCalledExactlyOnceWith("");
  });

  it("offers to merge when the new name is another tag's, in any case", async () => {
    const { ui, onTagRenamed, onDataChanged } = await renderTags();
    vi.mocked(dbMergeTags).mockResolvedValue(undefined);
    const input = await startRename(ui, "work");
    await userEvent.type(input, "ARCHIVE{Enter}");
    expect(dbRenameTag).not.toHaveBeenCalled();
    const dialog = ui.getByRole("alertdialog", { name: "Merge “work” into “archive”?" });
    expect(dialog).toHaveTextContent(
      "Clips tagged “work” will get “archive”. The “work” tag will be deleted. Clips that already have both tags will keep one copy of “archive”.",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Merge tags" }));
    // The existing tag keeps its own spelling.
    expect(dbMergeTags).toHaveBeenCalledWith("work", "archive");
    await vi.waitFor(() => expect(onTagRenamed).toHaveBeenCalledWith("work", "archive"));
    expect(onDataChanged).toHaveBeenCalled();
  });

  it("goes back to the typed name when the merge is cancelled", async () => {
    const { ui } = await renderTags();
    const input = await startRename(ui, "work");
    await userEvent.type(input, "archive{Enter}");
    await userEvent.click(ui.getByRole("button", { name: "Cancel" }));
    expect(dbMergeTags).not.toHaveBeenCalled();
    expect(ui.getByRole("textbox", { name: "Rename tag work" })).toHaveValue("archive");
  });

  it("keeps an invalid name in the field and explains the rules", async () => {
    const { ui, onError } = await renderTags();
    const input = await startRename(ui, "work");
    await userEvent.type(input, "#x{Enter}");
    expect(dbRenameTag).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(input).toHaveValue("#x");
    expect(input).toHaveAccessibleDescription(
      "A tag name has 1–32 characters, without # or line breaks.",
    );
  });

  it("keeps the typed name when the rename fails", async () => {
    const { ui, onError } = await renderTags();
    vi.mocked(dbRenameTag).mockRejectedValueOnce("database is locked");
    const input = await startRename(ui, "work");
    await userEvent.type(input, "office{Enter}");
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("database is locked"));
    expect(ui.getByRole("textbox", { name: "Rename tag work" })).toHaveValue("office");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith(""));
  });

  it("selects the name for a rename and saves with the check button", async () => {
    const { ui } = await renderTags();
    await userEvent.click(ui.getByRole("button", { name: "Rename tag work" }));
    const input = ui.getByRole("textbox", { name: "Rename tag work" }) as HTMLInputElement;
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
    await userEvent.keyboard("office");
    await userEvent.click(ui.getByRole("button", { name: "Save name" }));
    expect(dbRenameTag).toHaveBeenCalledWith("work", "office");
  });

  it("cancels a rename with its cancel button", async () => {
    const { ui } = await renderTags();
    await startRename(ui, "work");
    await userEvent.click(ui.getByRole("button", { name: "Cancel rename" }));
    expect(ui.queryByRole("textbox", { name: "Rename tag work" })).toBeNull();
    expect(dbRenameTag).not.toHaveBeenCalled();
  });

  it("counts supplementary ideographs once when renaming a tag", async () => {
    const { ui } = await renderTags();
    const input = await startRename(ui, "work");
    const name = "語".repeat(31) + "𠮷";
    await userEvent.type(input, name + "語{Enter}");
    expect(dbRenameTag).not.toHaveBeenCalled();
    await userEvent.keyboard("{Backspace}{Enter}");
    expect(dbRenameTag).toHaveBeenCalledWith("work", name);
  });

  it("cancels a rename with Escape", async () => {
    const { ui } = await renderTags();
    const input = await startRename(ui, "work");
    expect(input.closest('[role="cell"]')).toHaveAttribute("aria-colindex", "1");
    await userEvent.type(input, "other");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(ui.queryByRole("textbox", { name: "Rename tag work" })).toBeNull();
    expect(dbRenameTag).not.toHaveBeenCalled();
  });

  it("asks before deleting a tag that has clips, with Cancel focused", async () => {
    const { ui, onTagDeleted } = await renderTags();
    await userEvent.click(ui.getByRole("button", { name: "Delete tag work" }));
    const dialog = ui.getByRole("alertdialog", { name: "Delete the tag \u201cwork\u201d?" });
    expect(dialog).toHaveTextContent(
      "This removes the tag from 3 clips. The clips will stay in your history. Clips with no other tags or star can be removed during cleanup.",
    );
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(ui.queryByRole("alertdialog")).toBeNull();
    expect(dbDeleteTag).not.toHaveBeenCalled();
    expect(onTagDeleted).not.toHaveBeenCalled();
  });

  it("returns focus to Delete on Escape even if the click did not focus it", async () => {
    const { ui } = await renderTags();
    const trigger = ui.getByRole("button", { name: "Delete tag work" });
    fireEvent.click(trigger);
    expect(ui.getByRole("alertdialog")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    await userEvent.keyboard("{Escape}");
    expect(ui.queryByRole("alertdialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(dbDeleteTag).not.toHaveBeenCalled();
  });

  it("uses the one-clip wording for a tag on one clip", async () => {
    const { ui } = await renderTags();
    await userEvent.click(ui.getByRole("button", { name: "Delete tag archive" }));
    expect(ui.getByRole("alertdialog")).toHaveTextContent(
      "The clip will stay in your history. If it has no other tags or star, it can be removed during cleanup.",
    );
  });

  it("deletes a tag without clips at once", async () => {
    const { ui } = await renderTags([
      { name: "unused", count: 0 },
      { name: "work", count: 3 },
    ]);
    await userEvent.click(ui.getByRole("button", { name: "Delete tag unused" }));
    expect(ui.queryByRole("alertdialog")).toBeNull();
    expect(dbDeleteTag).toHaveBeenCalledWith("unused", 0);
  });

  it("keeps focus in the list after a confirmed delete", async () => {
    const { ui } = await renderTags();
    vi.mocked(dbListTags).mockResolvedValue([{ name: "archive", count: 1 }]);
    await userEvent.click(ui.getByRole("button", { name: "Delete tag work" }));
    await userEvent.click(ui.getByRole("button", { name: "Delete tag" }));
    await vi.waitFor(() =>
      // Rename, not Delete: a second Enter must not delete the next tag.
      expect(ui.getByRole("button", { name: "Rename tag archive" })).toHaveFocus(),
    );
  });

  it("deletes a tag and refreshes the list", async () => {
    const { ui, onDataChanged, onTagDeleted } = await renderTags();
    await userEvent.click(ui.getByRole("button", { name: "Delete tag work" }));
    await userEvent.click(ui.getByRole("button", { name: "Delete tag" }));
    expect(dbDeleteTag).toHaveBeenCalledWith("work", 3);
    await vi.waitFor(() => expect(onDataChanged).toHaveBeenCalled());
    // The list drops a filter on the deleted tag.
    expect(onTagDeleted).toHaveBeenCalledWith("work");
    expect(dbListTags).toHaveBeenCalledTimes(2);
  });

  it("reports a failed delete and keeps the list", async () => {
    const { ui, onError, onDataChanged } = await renderTags();
    vi.mocked(dbDeleteTag).mockRejectedValue("database is locked");
    await userEvent.click(ui.getByRole("button", { name: "Delete tag work" }));
    await userEvent.click(ui.getByRole("button", { name: "Delete tag" }));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("database is locked"));
    expect(onDataChanged).not.toHaveBeenCalled();
    expect(ui.getByText("work")).toBeInTheDocument();
  });

  describe("list", () => {
    const many = [
      { name: "archive", count: 1 },
      { name: "invoice", count: 5 },
      { name: "print", count: 0 },
      { name: "work", count: 3 },
    ];

    function names(ui: ReturnType<typeof within>) {
      return within(ui.getByRole("rowgroup"))
        .getAllByRole("row")
        .map((row) => within(row).getAllByRole("cell")[1].textContent);
    }

    it("shows a numeric zero in the count column for unused tags", async () => {
      const { ui } = await renderTags(many);
      const row = ui.getByText("print").closest('[role="row"]') as HTMLElement;
      expect(within(row).getByRole("cell", { name: "0 clips" })).toHaveTextContent("0");
    });

    it("keeps the full name available to all actions when a long name is truncated", async () => {
      const name = "w".repeat(32);
      const { ui } = await renderTags([
        { name, count: 128 },
        { name: "work", count: 1 },
      ]);
      const open = ui.getByRole("button", { name: `Show clips tagged “${name}”` });
      expect(open).toHaveTextContent(name);
      expect(open).toHaveAccessibleDescription("128 clips");
      Object.defineProperty(open, "scrollWidth", { value: 320 });
      act(() => open.focus());
      expect(screen.getByRole("tooltip")).toHaveTextContent(name);
      expect(ui.getByRole("button", { name: `Rename tag ${name}` })).toBeInTheDocument();
      expect(ui.getByRole("button", { name: `Delete tag ${name}` })).toBeInTheDocument();
    });

    it("finds tags by name, those that start with the text first", async () => {
      const { ui } = await renderTags(many);
      await userEvent.type(ui.getByRole("textbox", { name: "Search tags" }), "in");
      expect(names(ui)).toEqual(["invoice", "print"]);
      expect(ui.getByText("2 of 4 tags")).toBeInTheDocument();
    });

    it("says when no tag matches the search", async () => {
      const { ui } = await renderTags(many);
      await userEvent.type(ui.getByRole("textbox", { name: "Search tags" }), "zzz");
      expect(ui.getByText("No tags found")).toBeInTheDocument();
    });

    it("sorts by name, or by clip count with the most used first", async () => {
      const { ui } = await renderTags(many);
      expect(names(ui)).toEqual(["archive", "invoice", "print", "work"]);
      await userEvent.click(ui.getByRole("button", { name: "Sort by clip count" }));
      expect(names(ui)).toEqual(["invoice", "work", "archive", "print"]);
      const [name, count] = ui.getAllByRole("columnheader");
      expect(count).toHaveAttribute("aria-sort", "descending");
      expect(name).toHaveAttribute("aria-sort", "none");
      await userEvent.click(within(count).getByRole("button"));
      expect(count).toHaveAttribute("aria-sort", "ascending");
      expect(names(ui)).toEqual(["print", "archive", "work", "invoice"]);
      await userEvent.click(ui.getByRole("button", { name: "Sort by name" }));
      expect(name).toHaveAttribute("aria-sort", "ascending");
      expect(count).toHaveAttribute("aria-sort", "none");
      expect(names(ui)).toEqual(["archive", "invoice", "print", "work"]);
    });
  });

  describe("create", () => {
    async function openCreate(tags = [{ name: "work", count: 3 }]) {
      const result = await renderTags(tags);
      vi.mocked(dbCreateTag).mockResolvedValue(undefined);
      await userEvent.click(result.ui.getByRole("button", { name: "New tag" }));
      return { ...result, input: result.ui.getByRole("textbox", { name: "Tag name" }) };
    }

    it("creates a tag from an inline field with Enter", async () => {
      const { ui, input, onDataChanged } = await openCreate();
      expect(input).toHaveFocus();
      vi.mocked(dbListTags).mockResolvedValue([
        { name: "todo", count: 0 },
        { name: "work", count: 3 },
      ]);
      await userEvent.type(input, " todo {Enter}");
      expect(dbCreateTag).toHaveBeenCalledWith("todo");
      expect(await ui.findByText("todo")).toBeInTheDocument();
      expect(ui.queryByRole("textbox", { name: "Tag name" })).toBeNull();
      expect(onDataChanged).toHaveBeenCalled();
    });

    it("creates with the check button and cancels with Escape", async () => {
      const { ui, input } = await openCreate();
      await userEvent.type(input, "todo");
      await userEvent.click(ui.getByRole("button", { name: "Create tag" }));
      expect(dbCreateTag).toHaveBeenCalledWith("todo");
      await userEvent.click(ui.getByRole("button", { name: "New tag" }));
      const again = ui.getByRole("textbox", { name: "Tag name" });
      await userEvent.type(again, "x");
      fireEvent.keyDown(again, { key: "Escape" });
      expect(ui.queryByRole("textbox", { name: "Tag name" })).toBeNull();
    });

    it("keeps the name and explains when a tag with it exists", async () => {
      const { ui, input } = await openCreate();
      await userEvent.type(input, "WORK{Enter}");
      expect(dbCreateTag).not.toHaveBeenCalled();
      expect(ui.getByRole("alert")).toHaveTextContent("A tag named “WORK” already exists.");
      expect(input).toHaveValue("WORK");
      expect(input).toHaveAccessibleDescription("A tag named “WORK” already exists.");
    });

    it("keeps an invalid name and explains the rules", async () => {
      const { ui, input } = await openCreate();
      await userEvent.type(input, "#x{Enter}");
      expect(dbCreateTag).not.toHaveBeenCalled();
      expect(ui.getByRole("alert")).toHaveTextContent(
        "A tag name has 1–32 characters, without # or line breaks.",
      );
      expect(input).toHaveValue("#x");
    });

    it("offers New tag when there are no tags yet", async () => {
      vi.mocked(dbListTags).mockResolvedValue([]);
      const { container } = render(<SettingsTags onError={vi.fn()} />);
      const ui = within(container);
      expect(await ui.findByRole("button", { name: "New tag" })).toBeInTheDocument();
      expect(
        ui.getByText("No tags yet. Create one here, or select a clip and press Alt+G."),
      ).toBeInTheDocument();
    });
  });

  it("shows a tag's clips from its row", async () => {
    vi.mocked(dbListTags).mockResolvedValue([{ name: "work", count: 3 }]);
    const onOpenTag = vi.fn();
    const { container } = render(<SettingsTags onError={vi.fn()} onOpenTag={onOpenTag} />);
    const ui = within(container);
    const open = await ui.findByRole("button", { name: "Show clips tagged “work”" });
    expect(open).toHaveTextContent("work");
    expect(open).toHaveAccessibleDescription("3 clips");
    await userEvent.click(open);
    expect(onOpenTag).toHaveBeenCalledWith("work");
  });

  describe("keyboard", () => {
    const list = [
      { name: "archive", count: 1 },
      { name: "print", count: 0 },
      { name: "work", count: 3 },
    ];

    async function setup() {
      vi.mocked(dbListTags).mockResolvedValue(list);
      vi.mocked(dbDeleteTag).mockResolvedValue(null);
      const onOpenTag = vi.fn();
      const { container } = render(<SettingsTags onError={vi.fn()} onOpenTag={onOpenTag} />);
      const ui = within(container);
      const row = (name: string) => ui.getByRole("button", { name: `Show clips tagged “${name}”` });
      await ui.findByText("work");
      return { ui, row, onOpenTag };
    }

    it.each([
      ["New tag", "Create tag"],
      ["New tag", "Cancel"],
      ["Rename tag work", "Save name"],
      ["Rename tag work", "Cancel rename"],
    ])("keeps Escape inside %s on the %s button", async (trigger, action) => {
      const { ui, row } = await setup();
      await userEvent.click(ui.getByRole("button", { name: trigger }));
      await userEvent.tab();
      if (action.startsWith("Cancel")) await userEvent.tab();
      const button = ui.getByRole("button", { name: action });
      expect(button).toHaveFocus();
      expect(screen.getByRole("tooltip")).toHaveTextContent(action);
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(button).toHaveFocus();
      const outside = vi.fn();
      window.addEventListener("keydown", outside);
      fireEvent.keyDown(button, { key: "Escape" });
      window.removeEventListener("keydown", outside);
      expect(outside).not.toHaveBeenCalled();
      expect(button).not.toBeInTheDocument();
      expect(
        trigger === "New tag" ? ui.getByRole("button", { name: trigger }) : row("work"),
      ).toHaveFocus();
    });

    it("hook Escape cancels edits before clearing the search and closing Settings", async () => {
      const { ui, row } = await setup();
      const close = vi.fn();
      const remove = pushEscapeLayer(close);
      const escape = () =>
        act(() => {
          closeTopEscapeLayer();
        });
      try {
        const search = ui.getByRole("textbox", { name: "Search tags" });
        await userEvent.type(search, "wor");
        await userEvent.click(ui.getByRole("button", { name: "New tag" }));
        escape();
        expect(ui.queryByRole("textbox", { name: "Tag name" })).toBeNull();
        expect(ui.getByRole("button", { name: "New tag" })).toHaveFocus();
        fireEvent.keyDown(row("work"), { key: "F2" });
        escape();
        expect(row("work")).toHaveFocus();
        expect(search).toHaveValue("wor");
        escape();
        expect(search).toHaveValue("");
        expect(close).not.toHaveBeenCalled();
        escape();
        expect(close).toHaveBeenCalledOnce();
      } finally {
        remove();
      }
    });

    it("keeps one row in the Tab order and moves with arrows, Home and End", async () => {
      const { row } = await setup();
      expect(row("archive")).toHaveAttribute("tabIndex", "0");
      expect(row("print")).toHaveAttribute("tabIndex", "-1");
      row("archive").focus();
      fireEvent.keyDown(row("archive"), { key: "ArrowDown" });
      expect(row("print")).toHaveFocus();
      expect(row("print")).toHaveAttribute("tabIndex", "0");
      expect(row("archive")).toHaveAttribute("tabIndex", "-1");
      fireEvent.keyDown(row("print"), { key: "End" });
      expect(row("work")).toHaveFocus();
      fireEvent.keyDown(row("work"), { key: "ArrowDown" });
      expect(row("work")).toHaveFocus();
      fireEvent.keyDown(row("work"), { key: "Home" });
      expect(row("archive")).toHaveFocus();
      fireEvent.keyDown(row("archive"), { key: "ArrowUp" });
      expect(row("archive")).toHaveFocus();
    });

    it("renames with F2 and opens with Enter", async () => {
      const { ui, row, onOpenTag } = await setup();
      row("work").focus();
      fireEvent.keyDown(row("work"), { key: "F2" });
      expect(ui.getByRole("textbox", { name: "Rename tag work" })).toHaveFocus();
      fireEvent.keyDown(ui.getByRole("textbox", { name: "Rename tag work" }), { key: "Escape" });
      expect(row("work")).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(onOpenTag).toHaveBeenCalledWith("work");
    });

    it("deletes with the Delete key, asking first for a tag with clips", async () => {
      const { ui, row } = await setup();
      row("work").focus();
      fireEvent.keyDown(row("work"), { key: "Delete" });
      expect(ui.getByRole("alertdialog", { name: "Delete the tag “work”?" })).toBeInTheDocument();
      expect(dbDeleteTag).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
      await userEvent.keyboard("{Escape}");
      expect(ui.getByRole("button", { name: "Delete tag work" })).toHaveFocus();
      row("print").focus();
      fireEvent.keyDown(row("print"), { key: "Delete" });
      await vi.waitFor(() => expect(dbDeleteTag).toHaveBeenCalledWith("print", 0));
    });

    it("renames a change of letter case in place and focuses the renamed row", async () => {
      const { ui, row } = await setup();
      vi.mocked(dbRenameTag).mockImplementation(async () => {
        vi.mocked(dbListTags).mockResolvedValue([
          { name: "archive", count: 1 },
          { name: "print", count: 0 },
          { name: "Work", count: 3 },
        ]);
      });
      row("work").focus();
      fireEvent.keyDown(row("work"), { key: "F2" });
      const input = ui.getByRole("textbox", { name: "Rename tag work" });
      fireEvent.change(input, { target: { value: "Work" } });
      fireEvent.keyDown(input, { key: "Enter" });
      await vi.waitFor(() => expect(row("Work")).toHaveFocus());
      expect(dbRenameTag).toHaveBeenCalledWith("work", "Work");
      expect(dbMergeTags).not.toHaveBeenCalled();
      expect(ui.queryByRole("alertdialog")).toBeNull();
    });

    it("ignores row shortcuts during IME composition", async () => {
      const { row } = await setup();
      fireEvent.keyDown(row("print"), { key: "Delete", keyCode: 229 });
      fireEvent.keyDown(row("print"), { key: "Delete", isComposing: true });
      expect(dbDeleteTag).not.toHaveBeenCalled();
      expect(dbListTags).toHaveBeenCalledTimes(1);
    });

    it("leaves Delete and arrows to the rename field", async () => {
      const { ui, row } = await setup();
      row("print").focus();
      fireEvent.keyDown(row("print"), { key: "F2" });
      const input = ui.getByRole("textbox", { name: "Rename tag print" });
      fireEvent.keyDown(input, { key: "Delete" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(dbDeleteTag).not.toHaveBeenCalled();
      expect(input).toHaveFocus();
    });
  });

  describe("focus and safety", () => {
    async function setupList(list: { name: string; count: number }[]) {
      vi.mocked(dbListTags).mockResolvedValue(list);
      vi.mocked(dbDeleteTag).mockResolvedValue(null);
      const { container } = render(<SettingsTags onError={vi.fn()} onOpenTag={vi.fn()} />);
      const ui = within(container);
      await ui.findByText(list[0].name);
      const row = (name: string) => ui.getByRole("button", { name: `Show clips tagged “${name}”` });
      return { ui, row };
    }

    it("keeps the rename open while Tab moves to its save and cancel buttons", async () => {
      const { ui, row } = await setupList([{ name: "work", count: 1 }]);
      fireEvent.keyDown(row("work"), { key: "F2" });
      const input = ui.getByRole("textbox", { name: "Rename tag work" });
      fireEvent.change(input, { target: { value: "office" } });
      const save = ui.getByRole("button", { name: "Save name" });
      fireEvent.blur(input, { relatedTarget: save });
      expect(ui.getByRole("textbox", { name: "Rename tag work" })).toHaveValue("office");
      // Leaving the row still cancels.
      fireEvent.blur(ui.getByRole("textbox", { name: "Rename tag work" }), {
        relatedTarget: ui.getByRole("textbox", { name: "Search tags" }),
      });
      expect(ui.queryByRole("textbox", { name: "Rename tag work" })).toBeNull();
    });

    it("focuses the search when a renamed tag no longer matches it, and never later", async () => {
      const { ui, row } = await setupList([
        { name: "alpha", count: 1 },
        { name: "beta", count: 1 },
      ]);
      const search = ui.getByRole("textbox", { name: "Search tags" });
      fireEvent.change(search, { target: { value: "alp" } });
      vi.mocked(dbRenameTag).mockImplementation(async () => {
        vi.mocked(dbListTags).mockResolvedValue([
          { name: "beta", count: 1 },
          { name: "gamma", count: 1 },
        ]);
      });
      fireEvent.keyDown(row("alpha"), { key: "F2" });
      const input = ui.getByRole("textbox", { name: "Rename tag alpha" });
      fireEvent.change(input, { target: { value: "gamma" } });
      fireEvent.keyDown(input, { key: "Enter" });
      await vi.waitFor(() => expect(search).toHaveFocus());
      fireEvent.change(search, { target: { value: "" } });
      await ui.findByText("gamma");
      expect(search).toHaveFocus();
    });

    it("moves focus to New tag after deleting the last tag", async () => {
      const { ui, row } = await setupList([{ name: "print", count: 0 }]);
      vi.mocked(dbDeleteTag).mockImplementation(async () => {
        vi.mocked(dbListTags).mockResolvedValue([]);
        return null;
      });
      row("print").focus();
      fireEvent.keyDown(row("print"), { key: "Delete" });
      await vi.waitFor(() => expect(ui.getByRole("button", { name: "New tag" })).toHaveFocus());
    });

    it("ignores a held Delete key", async () => {
      const { row } = await setupList([
        { name: "a", count: 0 },
        { name: "b", count: 0 },
      ]);
      fireEvent.keyDown(row("a"), { key: "Delete", repeat: true });
      expect(dbDeleteTag).not.toHaveBeenCalled();
    });

    it("asks first when a tag listed as unused got clips meanwhile", async () => {
      const { ui, row } = await setupList([{ name: "work", count: 0 }]);
      vi.mocked(dbDeleteTag).mockResolvedValueOnce(1).mockResolvedValueOnce(2);
      fireEvent.keyDown(row("work"), { key: "Delete" });
      expect(await ui.findByRole("alertdialog")).toHaveTextContent("The clip will stay");
      expect(dbDeleteTag).toHaveBeenCalledWith("work", 0);
      await userEvent.click(ui.getByRole("button", { name: "Delete tag" }));
      expect(dbDeleteTag).toHaveBeenCalledWith("work", 1);
      expect(await ui.findByRole("alertdialog")).toHaveTextContent("2 clips");
      await userEvent.click(ui.getByRole("button", { name: "Delete tag" }));
      expect(dbDeleteTag).toHaveBeenCalledWith("work", 2);
      expect(ui.queryByRole("alertdialog")).toBeNull();
    });
  });

  describe("colours", () => {
    async function setupColors() {
      vi.mocked(dbListTags).mockResolvedValue([
        { name: "misc", count: 1, color: null },
        { name: "work", count: 3, color: 5 },
      ]);
      vi.mocked(dbSetTagColor).mockResolvedValue(undefined);
      const onDataChanged = vi.fn();
      const { container } = render(
        <SettingsTags onError={vi.fn()} onDataChanged={onDataChanged} onOpenTag={vi.fn()} />,
      );
      const ui = within(container);
      await ui.findByText("work");
      return { ui, onDataChanged };
    }

    it("shows each tag's colour on a button, and no colour as a ring", async () => {
      const { ui } = await setupColors();
      const work = ui.getByRole("button", { name: "Color of work: Sky" });
      expect(work.querySelector(".tag-dot--8")).not.toBeNull();
      const misc = ui.getByRole("button", { name: "Color of misc: No color" });
      expect(misc.querySelector(".tag-dot--blank")).not.toBeNull();
      expect(misc).toHaveAttribute("aria-haspopup", "true");
    });

    it("Escape from the keyboard hook closes the colour menu, not Settings", async () => {
      const { ui } = await setupColors();
      const settingsLayer = vi.fn();
      const remove = pushEscapeLayer(settingsLayer);
      await userEvent.click(ui.getByRole("button", { name: "Color of misc: No color" }));
      expect(ui.getByRole("radiogroup")).toBeInTheDocument();
      act(() => {
        closeTopEscapeLayer();
      });
      expect(ui.queryByRole("radiogroup")).toBeNull();
      expect(settingsLayer).not.toHaveBeenCalled();
      remove();
    });

    it("picks one of 8 named colours, or none", async () => {
      const { ui, onDataChanged } = await setupColors();
      await userEvent.click(ui.getByRole("button", { name: "Color of misc: No color" }));
      const menu = ui.getByRole("radiogroup", { name: "Colors for tag misc" });
      const items = within(menu).getAllByRole("radio");
      expect(items.map((i) => i.getAttribute("aria-label") ?? i.textContent)).toEqual([
        "Coral",
        "Amber",
        "Ochre",
        "Emerald",
        "Teal",
        "Sky",
        "Violet",
        "Orchid",
        "No color",
      ]);
      expect(within(menu).getByRole("radio", { name: "No color" })).toHaveFocus();
      await userEvent.click(within(menu).getByRole("radio", { name: "Emerald" }));
      expect(dbSetTagColor).toHaveBeenCalledWith("misc", 3);
      await vi.waitFor(() =>
        expect(ui.getByRole("button", { name: "Color of misc: Emerald" })).toHaveFocus(),
      );
      expect(onDataChanged).toHaveBeenCalled();
      expect(ui.queryByRole("radiogroup")).toBeNull();

      await userEvent.click(ui.getByRole("button", { name: "Color of work: Sky" }));
      await userEvent.click(ui.getByRole("radio", { name: "No color" }));
      expect(dbSetTagColor).toHaveBeenLastCalledWith("work", null);
    });

    it("roves a single tab stop without saving until Space or Enter", async () => {
      const { ui } = await setupColors();
      const button = ui.getByRole("button", { name: "Color of work: Sky" });
      await userEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "true");
      await userEvent.keyboard("{End}{ArrowLeft}");
      const orchid = ui.getByRole("radio", { name: "Orchid" });
      expect(orchid).toHaveFocus();
      expect(ui.getAllByRole("radio").filter((r) => r.tabIndex === 0)).toEqual([orchid]);
      expect(ui.getByRole("radio", { checked: true })).toHaveAccessibleName("Sky");
      expect(dbSetTagColor).not.toHaveBeenCalled();
      await userEvent.keyboard(" ");
      expect(dbSetTagColor).toHaveBeenCalledWith("work", 7);
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute("aria-expanded", "false");
      await userEvent.click(button);
      await userEvent.keyboard("{ArrowRight}{Enter}");
      expect(dbSetTagColor).toHaveBeenLastCalledWith("work", null);
    });

    it("dismisses the picker on a second click or Tab without changing the colour", async () => {
      const { ui } = await setupColors();
      const button = ui.getByRole("button", { name: "Color of work: Sky" });
      await userEvent.click(button);
      await userEvent.click(button);
      expect(ui.queryByRole("radiogroup")).toBeNull();
      expect(button).toHaveFocus();
      await userEvent.click(button);
      await userEvent.tab();
      expect(ui.getByRole("button", { name: "Show clips tagged “work”" })).toHaveFocus();
      expect(ui.queryByRole("radiogroup")).toBeNull();
      expect(dbSetTagColor).not.toHaveBeenCalled();
    });

    it("keeps arrows and Escape inside the open colour menu", async () => {
      const { ui } = await setupColors();
      const button = ui.getByRole("button", { name: "Color of work: Sky" });
      await userEvent.click(button);
      expect(ui.getByRole("radio", { name: "Sky" })).toHaveFocus();
      await userEvent.keyboard("{ArrowRight}");
      expect(ui.getByRole("radio", { name: "Violet" })).toHaveFocus();
      expect(screen.getByRole("tooltip")).toHaveTextContent("Violet");
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(ui.getByRole("radio", { name: "Violet" })).toHaveFocus();
      const outside = vi.fn();
      window.addEventListener("keydown", outside);
      await userEvent.keyboard("{Escape}");
      window.removeEventListener("keydown", outside);
      expect(outside).not.toHaveBeenCalled();
      expect(ui.queryByRole("radiogroup")).toBeNull();
      expect(button).toHaveFocus();
      expect(dbSetTagColor).not.toHaveBeenCalled();
    });
  });

  describe("colour menu position", () => {
    afterEach(() => vi.restoreAllMocks());

    async function openMenuWithRoomBelow(roomBelow: number, height = 400) {
      vi.mocked(dbListTags).mockResolvedValue([{ name: "work", count: 3, color: 5 }]);
      // The settings tab scrolls; the button sits `roomBelow` px above its bottom edge.
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        const box = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
        if (this.classList.contains("scroll-area")) return box(0, height);
        if (this.classList.contains("tag-color__button"))
          return box(height - roomBelow - 24, height - roomBelow);
        return box(0, 0);
      });
      const { container } = render(
        <div className="scroll-area" style={{ overflowY: "auto" }}>
          <SettingsTags onError={vi.fn()} />
        </div>,
      );
      const ui = within(container);
      await userEvent.click(await ui.findByRole("button", { name: "Color of work: Sky" }));
      return ui.getByRole("radiogroup");
    }

    it("opens upward when the scroll area has no room below the row", async () => {
      expect(await openMenuWithRoomBelow(40)).toHaveClass("tag-color__menu--up");
    });

    it("opens downward when there is room", async () => {
      expect(await openMenuWithRoomBelow(300)).not.toHaveClass("tag-color__menu--up");
    });

    it("opens downward in a short window when the menu would extend past the top", async () => {
      // More space above (96px) than below, but the 120px menu cannot fit there.
      expect(await openMenuWithRoomBelow(40, 160)).not.toHaveClass("tag-color__menu--up");
    });
  });
});
