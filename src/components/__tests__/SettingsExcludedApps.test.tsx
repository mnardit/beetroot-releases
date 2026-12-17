import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsExcludedApps } from "../SettingsExcludedApps";
import { getKnownApps } from "../../lib/tauri";
import { resetKnownAppsForTests } from "../../lib/knownApps";

vi.mock("../../lib/tauri", () => ({
  getKnownApps: vi.fn(),
}));

function setup(apps: string[] = []) {
  const onChange = vi.fn();
  render(<SettingsExcludedApps apps={apps} onChange={onChange} />);
  return onChange;
}

describe("SettingsExcludedApps", () => {
  afterEach(() => {
    cleanup();
    resetKnownAppsForTests();
  });

  // Rows as get_known_apps returns them: history sources and icon-cache entries, with the
  // program file, and a name only when the icon cache has one.
  beforeEach(() => {
    vi.mocked(getKnownApps).mockResolvedValue([
      { source_app: "Beetroot", exe_file: "beetroot.exe", display_name: "Beetroot" },
      { source_app: "Code.exe", exe_file: "Code.exe", display_name: null },
      { source_app: "Dictation Client", exe_file: "python.exe", display_name: null },
      { source_app: "notepad.exe", exe_file: "notepad.exe", display_name: "Notepad" },
      { source_app: "Typeless.exe", exe_file: "Typeless.exe", display_name: "Typeless" },
      { source_app: "Voice Notes", exe_file: "python.exe", display_name: "Voice Notes" },
    ]);
  });

  it("keeps Add and the typed program name in one unit after the chooser", async () => {
    render(
      <style>
        {["tokens", "Settings"]
          .map((name) => readFileSync(`src/styles/${name}.css`, "utf8"))
          .join("\n")}
      </style>,
    );
    setup();
    const chooser = await screen.findByRole("combobox");
    const field = chooser.closest<HTMLElement>(".settings__select")!;
    field.style.fontSize = "18px";
    expect(getComputedStyle(field).flexBasis).toBe("192px");
    const input = screen.getByRole("textbox");
    const add = screen.getByRole("button", { name: "Add" });
    const entry = input.closest(".settings__excluded-entry");
    expect(entry).toContainElement(add);
    expect(entry?.previousElementSibling).toContainElement(chooser);
  });

  it("lists program files seen in history, apps without an icon included", async () => {
    const onChange = setup(["notepad.exe"]);
    const select = await screen.findByRole("combobox", { name: "Choose an app…" });
    const options = Array.from(select.querySelectorAll("option")).map((o) => [
      o.value,
      o.textContent,
    ]);
    expect(options).toEqual([
      ["", "Choose an app…"],
      ["python.exe", "Dictation Client (python.exe)"],
      ["Typeless.exe", "Typeless (Typeless.exe)"],
      ["Code.exe", "VS Code (Code.exe)"],
    ]);
    fireEvent.change(select, { target: { value: "python.exe" } });
    expect(onChange).toHaveBeenCalledWith(["notepad.exe", "python.exe"]);
  });

  it("names excluded apps with their OS name, but a runtime by its own name", async () => {
    vi.mocked(getKnownApps).mockResolvedValue([
      { source_app: "olk.exe", exe_file: "olk.exe", display_name: "Outlook" },
      { source_app: "Dictation Client", exe_file: "python.exe", display_name: null },
    ]);
    setup(["olk.exe", "python.exe"]);
    expect(await screen.findByRole("button", { name: "Remove Outlook" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Dictation Client" })).toBeNull();
  });

  it("says the list is full and stops adding at the limit", async () => {
    const full = Array.from({ length: 100 }, (_, i) => `app${i}.exe`);
    const onChange = setup(full);
    expect(screen.getByRole("status")).toHaveTextContent("The list is full (100 apps)");
    const input = screen.getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    expect(input).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("adds a typed name with Enter and completes .exe", () => {
    const onChange = setup();
    const input = screen.getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    fireEvent.change(input, { target: { value: "wispr" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["wispr.exe"]);
  });

  it("does not add a name twice in another letter case", () => {
    const onChange = setup(["typeless.exe"]);
    const input = screen.getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    fireEvent.change(input, { target: { value: "TYPELESS.EXE" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses an invalid name and says why", () => {
    const onChange = setup();
    const input = screen.getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    fireEvent.change(input, { target: { value: "a|b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a program file name");
    expect(input).toHaveAccessibleDescription(/Enter a program file name/);
    fireEvent.change(input, { target: { value: "valid.exe" } });
    expect(input).not.toHaveAttribute("aria-describedby");
  });

  it("ignores Enter while an IME composition is open", () => {
    const onChange = setup();
    const input = screen.getByRole("textbox", { name: "Program file name, e.g. app.exe" });
    fireEvent.change(input, { target: { value: "app" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes an app", () => {
    const onChange = setup(["typeless.exe", "notepad.exe"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Notepad" }));
    expect(onChange).toHaveBeenCalledWith(["typeless.exe"]);
  });
});
