import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, fireEvent } from "@testing-library/react";
import { en } from "../../lib/i18n";
import { ShortcutsHelp } from "../ShortcutsHelp";

const defaultProps = {
  onClose: vi.fn(),
  shortcutPinWindow: "Alt+KeyP",
  shortcutFollowCursor: "Alt+KeyF",
};

describe("ShortcutsHelp", () => {
  afterEach(cleanup);

  it("renders all shortcut entries", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    const rows = container.querySelectorAll(".shortcuts__row");
    expect(rows.length).toBe(22);
    expect(container.querySelector("dl")).toHaveFocus();
    expect(container.querySelector('[role="dialog"]')).toHaveAccessibleName("Keyboard shortcuts");
  });

  it("lists Alt+O for the image viewer", () => {
    const { getByText } = render(<ShortcutsHelp {...defaultProps} />);
    const key = getByText("Alt+O", { selector: "kbd" });
    expect(key.closest("dt")?.nextElementSibling).toHaveTextContent("Open in viewer");
  });

  it("lists Ctrl+C and keeps the key event inside help", () => {
    const { getByText, container } = render(<ShortcutsHelp {...defaultProps} />);
    const key = getByText("Ctrl+C", { selector: "kbd" });
    expect(key.closest("dt")?.nextElementSibling).toHaveTextContent(en["shortcuts.copy"]);
    const onKey = vi.fn();
    window.addEventListener("keydown", onKey);
    try {
      fireEvent.keyDown(container.querySelector("dl")!, { key: "c", ctrlKey: true });
      expect(onKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("lists #tag in the search field", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    const row = [...container.querySelectorAll(".shortcuts__row")].find(
      (r) => r.querySelector(".shortcuts__key")?.textContent === "#tag",
    );
    expect(row).toHaveTextContent("Find clips with a tag");
  });

  it("lists Ctrl+G for the tag filter", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    const row = [...container.querySelectorAll(".shortcuts__row")].find(
      (r) => r.querySelector(".shortcuts__key")?.textContent === "Ctrl+G",
    );
    expect(row).toHaveTextContent("Filter by tag");
  });

  it("displays shortcut keys and actions", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    const keys = container.querySelectorAll(".shortcuts__key");
    const keyTexts = Array.from(keys).map((k) => k.textContent);
    expect(keyTexts).toContain("Enter");
    expect(keyTexts).toContain("Space");
    expect(keyTexts).toContain("Esc");
    expect(keyTexts).toEqual(expect.arrayContaining(["Ctrl+Z", "Shift+F10", "Home / End"]));
  });

  it("keeps zoom in the viewer and puts the Menu alternative in a tooltip", async () => {
    const { getByText, findByRole, queryByText } = render(<ShortcutsHelp {...defaultProps} />);
    expect(queryByText("+ / − / 0")).toBeNull();
    fireEvent.mouseEnter(getByText("Shift+F10"));
    expect(await findByRole("tooltip")).toHaveTextContent("Menu");
  });

  it.each([
    ["normal", "auto", "shortcuts.paste", "shortcuts.quickPaste"],
    ["normal", "copy", "shortcuts.copy", "shortcuts.quickCopy"],
    ["pinned", "auto", "shortcuts.copy", "shortcuts.quickCopy"],
  ] as const)(
    "matches Enter and position shortcuts in %s/%s mode",
    (windowMode, pasteMode, enter, quick) => {
      const { getByText } = render(
        <ShortcutsHelp {...defaultProps} windowMode={windowMode} pasteMode={pasteMode} />,
      );
      expect(getByText("Enter").closest("dt")?.nextElementSibling).toHaveTextContent(en[enter]);
      expect(getByText("Ctrl+1–9").closest("dt")?.nextElementSibling).toHaveTextContent(en[quick]);
    },
  );

  it("shows configured shortcut keys", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    const keys = container.querySelectorAll(".shortcuts__key");
    const keyTexts = Array.from(keys).map((k) => k.textContent);
    expect(keyTexts).toContain("Alt+P");
    expect(keyTexts).toContain("Alt+F");
  });

  it("hides disabled shortcuts", () => {
    const { container } = render(
      <ShortcutsHelp onClose={vi.fn()} shortcutPinWindow="" shortcutFollowCursor="" />,
    );
    const rows = container.querySelectorAll(".shortcuts__row");
    expect(rows.length).toBe(20);
  });

  it("shows custom shortcut keys", () => {
    const { container } = render(
      <ShortcutsHelp
        onClose={vi.fn()}
        shortcutPinWindow="Ctrl+KeyX"
        shortcutFollowCursor="Shift+KeyG"
      />,
    );
    const keys = container.querySelectorAll(".shortcuts__key");
    const keyTexts = Array.from(keys).map((k) => k.textContent);
    expect(keyTexts).toContain("Ctrl+X");
    expect(keyTexts).toContain("Shift+G");
  });

  it("shows title", () => {
    const { container } = render(<ShortcutsHelp {...defaultProps} />);
    expect(container.querySelector(".shortcuts__title")?.textContent).toBe("Keyboard shortcuts");
  });

  it("closes on Escape key", () => {
    const onClose = vi.fn();
    render(<ShortcutsHelp {...defaultProps} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on ? key", () => {
    const onClose = vi.fn();
    render(<ShortcutsHelp {...defaultProps} onClose={onClose} />);
    fireEvent.keyDown(document, { key: "?" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on overlay click", () => {
    const onClose = vi.fn();
    const { container } = render(<ShortcutsHelp {...defaultProps} onClose={onClose} />);
    fireEvent.click(container.querySelector(".shortcuts-overlay")!);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not close when clicking the panel", () => {
    const onClose = vi.fn();
    const { container } = render(<ShortcutsHelp {...defaultProps} onClose={onClose} />);
    fireEvent.click(container.querySelector(".shortcuts")!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("renders close button", () => {
    const onClose = vi.fn();
    const { container } = render(<ShortcutsHelp {...defaultProps} onClose={onClose} />);
    const closeBtn = container.querySelector(".shortcuts__close")!;
    expect(closeBtn).toHaveAttribute("aria-keyshortcuts", "Escape");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });

  it("leaves out the tag filter's Ctrl+G when the user's own shortcut has it", () => {
    const { container, rerender } = render(
      <ShortcutsHelp onClose={vi.fn()} shortcutPinWindow="Ctrl+KeyG" shortcutFollowCursor="" />,
    );
    expect(container).not.toHaveTextContent("Filter by tag");
    rerender(
      <ShortcutsHelp onClose={vi.fn()} shortcutPinWindow="Alt+KeyP" shortcutFollowCursor="" />,
    );
    expect(container).toHaveTextContent("Filter by tag");
  });
});
