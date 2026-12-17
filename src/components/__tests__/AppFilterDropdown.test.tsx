import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { closeTopEscapeLayer } from "../../lib/escape-layers";
import { activateWindow } from "../../lib/tauri";
import userEvent from "@testing-library/user-event";
import { AppFilterDropdown } from "../AppFilterDropdown";

vi.mock("../../lib/tauri", () => ({
  activateWindow: vi.fn().mockResolvedValue(undefined),
}));

function Dropdown() {
  const [appFilter, setAppFilter] = useState<string | null>(null);
  return (
    <AppFilterDropdown
      appFilter={appFilter}
      setAppFilter={setAppFilter}
      appCounts={{ "chrome.exe": 5, "notepad.exe": 2 }}
      appLastUsed={{ "chrome.exe": "2026-05-01", "notepad.exe": "2026-05-02" }}
      appIcons={{}}
    />
  );
}

describe("AppFilterDropdown", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.removeItem("appSortMode");
  });

  function open() {
    render(<Dropdown />);
    const trigger = screen.getByRole("button", { name: "Filter by app" });
    fireEvent.click(trigger);
    return trigger;
  }

  it("activates the search dialog and ignores only the blur from its own activation", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    open();
    expect(activateWindow).toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Filter by app" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveFocus();
    fireEvent(window, new Event("blur"));
    expect(screen.getByRole("listbox", { name: "Apps" })).toBeInTheDocument();
    clock.mockReturnValue(now + 1000);
    fireEvent(window, new Event("blur"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("searches, clears the search and changes the sort order", async () => {
    open();
    const input = screen.getByRole("textbox");
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(status).toHaveTextContent("No apps found");
    expect(status.closest('[role="listbox"]')).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    await userEvent.type(input, "chrom");
    expect(status).toBeEmptyDOMElement();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("notepad");
    const sort = screen.getByRole("button", { name: "Most used" });
    fireEvent.click(sort);
    expect(sort).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("chrome");
  });

  it("cycles Tab through search and sort buttons and sorts without closing", async () => {
    const trigger = open();
    const input = screen.getByRole("textbox");
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Last used" })).toHaveFocus();
    await userEvent.tab();
    const most = screen.getByRole("button", { name: "Most used" });
    expect(most).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(most).toHaveFocus();
    expect(most).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("chrome");
    await userEvent.tab();
    const alpha = screen.getByRole("button", { name: "Alphabetical" });
    expect(alpha).toHaveFocus();
    await userEvent.tab();
    expect(input).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(alpha).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent("Alphabetical");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(alpha).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("keeps caret keys in search, selects by keyboard and returns focus on clear", async () => {
    const trigger = open();
    await userEvent.keyboard("{Home}{End}");
    expect(screen.getByRole("textbox")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{End}");
    expect(screen.getByRole("option", { name: /chrome/ })).toHaveFocus();
    await userEvent.keyboard("{Home}{Enter}");
    expect(screen.getByRole("group", { name: "App filter: notepad" })).toBeInTheDocument();
    expect(trigger).toHaveAccessibleName("Change app filter, notepad");
    expect(trigger).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Clear app filter “notepad”" }));
    expect(trigger).toHaveAccessibleName("Filter by app");
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape from the keyboard hook instead of the window hiding", () => {
    open();
    act(() => {
      expect(closeTopEscapeLayer()).toBe(true);
    });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
