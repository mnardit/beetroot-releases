import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "../Settings";
import { useAppState } from "../../hooks/useAppState";
import { usePlainTextHotkey } from "../../hooks/usePlainTextHotkey";
import { defaultSettings, keySettingsProps } from "../../test/fixtures";
import { loadSettings, saveSettings } from "../../lib/settings";

vi.mock("../../hooks/useClipboardMonitor", () => ({ useClipboardMonitor: vi.fn() }));

function Harness() {
  const state = useAppState();
  return (
    <>
      <button onClick={() => state.setShowSettings(true)}>Open settings</button>
      <output>{JSON.stringify(state.settings)}</output>
      {state.showSettings && (
        <Settings
          {...keySettingsProps()}
          settings={state.settings}
          onSave={state.handleSaveSettings}
          onClose={() => state.setShowSettings(false)}
        />
      )}
    </>
  );
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function PlainTextSettingsHarness() {
  const [settings, setSettings] = useState({
    ...defaultSettings(),
    plainTextHotkey: "Ctrl+Shift+V",
  });
  const [open, setOpen] = useState(true);
  usePlainTextHotkey(settings);
  return open ? (
    <Settings
      {...keySettingsProps()}
      settings={settings}
      onClose={() => setOpen(false)}
      onSave={(next) => {
        if (!saveSettings(next)) return false;
        setSettings(next);
        setOpen(false);
        return true;
      }}
    />
  ) : null;
}

describe("saved and native settings transaction", () => {
  const storage = localStorage;
  const initial = { ...defaultSettings(), plainTextHotkey: "Ctrl+Shift+KeyV" };
  let native: { main: string; plain: string; autostart: boolean };
  let operations: string[];
  let refuse: string;
  let block: ReturnType<typeof deferred> | null;
  let rollbackFailure: boolean;
  let rejectedKeys: string[];
  let delayCleanup: boolean;
  let pendingCleanup: (() => void)[];

  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: storage.getItem.bind(storage),
      setItem: storage.setItem.bind(storage),
      removeItem: storage.removeItem.bind(storage),
      clear: storage.clear.bind(storage),
    });
    localStorage.clear();
    saveSettings(initial);
    native = { main: initial.hotkey, plain: "", autostart: false };
    operations = [];
    refuse = "";
    block = null;
    rollbackFailure = false;
    rejectedKeys = [];
    delayCleanup = false;
    pendingCleanup = [];
    vi.mocked(invoke)
      .mockReset()
      .mockImplementation(async (command, args) => {
        const params = args as
          | { shortcutStr?: string; expectedShortcut?: string; action?: string }
          | undefined;
        if (
          command === "change_hotkey" ||
          (command === "replace_hotkey" && params?.action === "main")
        ) {
          const key = params!.shortcutStr!;
          const previous = native.main;
          operations.push(`main:${key}`);
          if (rejectedKeys.includes(key)) throw new Error("startup key occupied");
          if (block && key === "Ctrl+F9") await block.promise;
          if (refuse === "main" && key === "Ctrl+F9") throw new Error("main conflict");
          if (refuse === "nativeRollback" && key === "Ctrl+F9") {
            native.main = "";
            throw new Error(
              "Hotkey conflict. Rollback failed: restore unavailable. No hotkey is active.",
            );
          }
          if (rollbackFailure && key === initial.hotkey) throw new Error("restore unavailable");
          native.main = key;
          return command === "replace_hotkey" ? previous : undefined;
        } else if (
          command === "register_plain_text_hotkey" ||
          (command === "replace_hotkey" && params?.action === "plain_text")
        ) {
          const key = params!.shortcutStr!;
          const previous = native.plain;
          operations.push(`plain:${key}`);
          if (rejectedKeys.includes(key)) throw new Error("startup key occupied");
          if (refuse === "plain" && key === "Ctrl+F10") throw new Error("plain conflict");
          native.plain = key;
          return command === "replace_hotkey" ? previous : undefined;
        } else if (command === "unregister_plain_text_hotkey") {
          operations.push(`clear:${params?.expectedShortcut ?? "*"}`);
          const clear = () => {
            if (!params?.expectedShortcut || native.plain === params.expectedShortcut)
              native.plain = "";
          };
          if (delayCleanup && params?.expectedShortcut) pendingCleanup.push(clear);
          else clear();
        } else if (command === "autostart_enable" || command === "autostart_disable") {
          operations.push(command);
          if (block && command === "autostart_enable") await block.promise;
          if (refuse.startsWith("disabled_") && command === "autostart_enable")
            throw new Error(refuse);
          native.autostart = command === "autostart_enable";
        } else if (command === "search_items") {
          return {
            items: [],
            filter_counts: { all: 0, starred: 0, text: 0, image: 0, notes: 0 },
            app_counts: {},
            app_last_used: {},
            regex_error: null,
          };
        } else if (command === "get_key_labels") return {};
        else if (command === "get_os_build") return 22631;
        else if (command === "get_app_icons") return {};
        else if (command === "check_recovery_notice") return null;
        else if (command === "autostart_is_enabled") {
          operations.push(command);
          return native.autostart;
        } else return false;
      });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function openSettings() {
    const { container } = render(<Harness />);
    const ui = within(container);
    await act(async () => {
      fireEvent.click(ui.getByRole("button", { name: "Open settings" }));
    });
    fireEvent.click(ui.getByRole("tab", { name: "Shortcuts" }));
    operations = [];
    async function record(index = 0) {
      const code = index ? "F10" : "F9";
      const recorder = container.querySelectorAll(".settings__hotkey-recorder")[index];
      fireEvent.click(recorder);
      await act(async () => {
        fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft" });
        fireEvent.keyDown(recorder, { key: code, code, ctrlKey: true });
      });
    }
    async function autostart() {
      fireEvent.click(ui.getByRole("tab", { name: "General" }));
      await act(async () => {
        fireEvent.click(ui.getByRole("switch", { name: "Autostart" }));
      });
    }
    return { container, ui, record, autostart };
  }

  function failStorage() {
    return vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
  }

  it("only applies a committed accent and clears it with a successful theme change", async () => {
    saveSettings({ ...initial, theme: "beetroot-dark", accentColor: "" });
    const { ui } = await openSettings();
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    const picker = ui.getByLabelText("Accent color", { selector: "input" });
    const accent = () => document.documentElement.style.getPropertyValue("--accent");
    const original = accent();
    fireEvent.input(picker, { target: { value: "#ffd700" } });
    expect(loadSettings().accentColor).toBe("");
    expect(accent()).toBe(original);
    fireEvent.change(picker, { target: { value: "#ffd700" } });
    expect(loadSettings().accentColor).toBe("#ffd700");
    const accepted = accent();
    expect(accepted).not.toBe(original);

    const storage = failStorage();
    const theme = ui.getByRole("combobox", { name: "Theme" });
    fireEvent.change(theme, { target: { value: "beetroot-light" } });
    expect(theme).toHaveValue("beetroot-dark");
    expect(picker).toHaveValue("#ffd700");
    expect(accent()).toBe(accepted);
    expect(loadSettings().accentColor).toBe("#ffd700");

    storage.mockRestore();
    fireEvent.click(ui.getByRole("button", { name: "Retry" }));
    expect(loadSettings()).toMatchObject({ theme: "beetroot-light", accentColor: "" });
    expect(ui.getByRole("alert")).toHaveTextContent(/contrast/);
    expect(accent()).toBe("#b22d6e");
    expect(picker).toHaveValue(accent());
  });

  it("clears an auto accent refused on a live switch and keeps the open picker in sync", async () => {
    const media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal("matchMedia", () => media);
    saveSettings({ ...initial, theme: "auto", accentColor: "#ffd700" });
    const { ui } = await openSettings();
    fireEvent.click(ui.getByRole("tab", { name: "Appearance" }));
    const picker = ui.getByLabelText("Accent color", { selector: "input" });
    expect(picker).toHaveValue("#ffd700");

    function switchScheme(dark: boolean) {
      media.matches = dark;
      act(() => {
        media.dispatchEvent(new Event("change"));
      });
    }
    switchScheme(false);
    expect(picker).toHaveValue("#b22d6e");
    expect(ui.getByRole("alert")).toHaveTextContent(/contrast/);
    expect(ui.queryByRole("button", { name: "Reset" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("beetroot_settings")!)).toMatchObject({
      theme: "auto",
      accentColor: "",
    });
    switchScheme(true);
    expect(picker).toHaveValue("#c83a70");
    expect(ui.queryByRole("alert")).toBeNull();
    expect(loadSettings().accentColor).toBe("");

    fireEvent.change(picker, { target: { value: "#ff0000" } });
    switchScheme(false);
    expect(picker).toHaveValue("#ff0000");
    expect(loadSettings().accentColor).toBe("#ff0000");
  });

  it.each(["disabled_by_user", "disabled_by_policy"])(
    "keeps earlier changes after %s and shows guidance",
    async (status) => {
      const { record, autostart, ui } = await openSettings();
      await record();
      await record(1);
      refuse = status;
      await autostart();
      expect(native).toEqual({ main: "Ctrl+F9", plain: "Ctrl+F10", autostart: false });
      expect(ui.getByRole("alert")).toHaveTextContent(
        status === "disabled_by_user" ? /Task Manager/ : /administrator|policy/,
      );
      expect(ui.getByRole("switch", { name: "Autostart" })).toHaveAttribute(
        "aria-checked",
        "false",
      );
      refuse = "";
      const retry = ui.getByRole("button", { name: "Retry" });
      retry.focus();
      await act(async () => {
        fireEvent.click(retry);
      });
      expect(ui.getByRole("button", { name: "Close settings" })).toHaveFocus();
      expect(native.autostart).toBe(true);
      expect(ui.queryByRole("alert")).toBeNull();
    },
  );

  it.each([
    { main: "Ctrl+Backquote", plain: "" },
    { main: "", plain: "Alt+F6" },
  ])("restores actual predecessors after rejected startup keys %j", async (prior) => {
    const saved = { ...initial, hotkey: "Ctrl+F7", plainTextHotkey: "Ctrl+F8" };
    saveSettings(saved);
    rejectedKeys = [saved.hotkey, saved.plainTextHotkey];
    native = { ...prior, autostart: false };
    const { record, container } = await openSettings();
    failStorage();
    await record();
    await record(1);
    expect(native).toEqual({ ...prior, autostart: false });
    expect(loadSettings().hotkey).toBe("Ctrl+F7");
    expect(loadSettings().plainTextHotkey).toBe("Ctrl+F8");
    expect(JSON.parse(container.querySelector("output")!.textContent!).hotkey).toBe("Ctrl+F7");
  });

  it("restores a saved KeyZ as a prior registration after storage failure", async () => {
    saveSettings({ ...initial, hotkey: "Ctrl+KeyZ" });
    native.main = "Ctrl+KeyZ";
    const { record } = await openSettings();
    failStorage();
    await record();
    expect(invoke).toHaveBeenCalledWith("replace_hotkey", {
      action: "main",
      shortcutStr: "Ctrl+F9",
      restore: false,
    });
    expect(invoke).toHaveBeenCalledWith("replace_hotkey", {
      action: "main",
      shortcutStr: "Ctrl+KeyZ",
      restore: true,
    });
    expect(native.main).toBe("Ctrl+KeyZ");
  });

  it("runs a manual disable after a delayed startup enable", async () => {
    saveSettings({ ...initial, autostart: true });
    block = deferred();
    const { autostart } = await openSettings();
    expect(invoke).toHaveBeenCalledWith("autostart_enable");
    await autostart();
    expect(operations).toEqual([]);
    await act(async () => block!.resolve());
    expect(operations).toEqual(["autostart_is_enabled", "autostart_disable"]);
    expect(native.autostart).toBe(false);
    expect(loadSettings().autostart).toBe(false);
  });

  it.each([false, true])("restores actual autostart status %s on storage failure", async (old) => {
    const { autostart, ui } = await openSettings();
    native.autostart = old;
    failStorage();
    await autostart();
    expect(native.autostart).toBe(old);
    expect(loadSettings().autostart).toBe(false);
    expect(operations).toContain("autostart_is_enabled");
    expect(operations.includes("autostart_disable")).toBe(!old);
    expect(ui.getByRole("alert")).toHaveTextContent(/save/i);
  });
  it("keeps an alias-only Save registered after delayed old hook cleanup", async () => {
    saveSettings({ ...initial, plainTextHotkey: "Ctrl+Shift+V" });
    const view = render(<PlainTextSettingsHarness />);
    const ui = within(view.container);
    await act(async () => {});
    expect(native.plain).toBe("Ctrl+Shift+V");
    fireEvent.click(ui.getByRole("tab", { name: "Shortcuts" }));
    const recorder = view.container.querySelectorAll(".settings__hotkey-recorder")[1];
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft" });
    fireEvent.keyDown(recorder, { key: "Shift", code: "ShiftLeft", ctrlKey: true });

    delayCleanup = true;
    await act(async () => {
      fireEvent.keyDown(recorder, { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true });
    });
    expect(loadSettings().plainTextHotkey).toBe("Ctrl+Shift+KeyV");
    expect(native.plain).toBe("Ctrl+Shift+KeyV");
    expect(operations).toContain("plain:Ctrl+Shift+KeyV");
    expect(pendingCleanup.length).toBeGreaterThan(0);
    await act(async () => pendingCleanup.forEach((clear) => clear()));
    expect(native.plain).toBe("Ctrl+Shift+KeyV");
    expect(view.container.querySelector(".settings")).not.toBeInTheDocument();
  });

  it.each(["main", "plain"])("does not persist a rejected %s replacement", async (kind) => {
    const { ui, record } = await openSettings();
    refuse = kind;
    await record(kind === "main" ? 0 : 1);
    expect(ui.getByRole("alert")).toHaveTextContent(/unavailable/);
    expect(native).toEqual({
      main: initial.hotkey,
      plain: initial.plainTextHotkey,
      autostart: false,
    });
    expect(loadSettings().hotkey).toBe(initial.hotkey);
    expect(loadSettings().plainTextHotkey).toBe(initial.plainTextHotkey);
  });

  it("persists each key only after installation and leaves settings open", async () => {
    const { record, container } = await openSettings();
    const original = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (key === "beetroot_settings") {
        const settings = JSON.parse(value);
        expect(native.main).toBe(settings.hotkey);
        expect(native.plain).toBe(settings.plainTextHotkey);
        operations.push("persist");
      }
      original(key, value);
    });
    await record();
    await record(1);
    expect(loadSettings().hotkey).toBe("Ctrl+F9");
    expect(loadSettings().plainTextHotkey).toBe("Ctrl+F10");
    expect(container.querySelector(".settings")).toBeInTheDocument();
    expect(operations.lastIndexOf("persist")).toBeGreaterThan(operations.indexOf("plain:Ctrl+F10"));
  });

  it("re-reads settings after native registration and serializes a second shortcut", async () => {
    block = deferred();
    const props = { ...keySettingsProps(), settings: initial, onSave: vi.fn(), onClose: vi.fn() };
    const { container, rerender } = render(<Settings {...props} />);
    const ui = within(container);
    fireEvent.click(ui.getByRole("tab", { name: "Shortcuts" }));
    const recorders = container.querySelectorAll(".settings__hotkey-recorder");
    for (const [index, key] of ["F9", "F10"].entries()) {
      const recorder = recorders[index];
      fireEvent.click(recorder);
      fireEvent.keyDown(recorder, { key: "Control", code: "ControlLeft" });
      fireEvent.keyDown(recorder, { key, code: key, ctrlKey: true });
    }
    const settings = { ...initial, windowMode: "pinned" as const };
    rerender(<Settings {...props} settings={settings} />);
    expect(operations).toEqual(["main:Ctrl+F9"]);
    expect(props.onSave).not.toHaveBeenCalled();
    await act(async () => block!.resolve());
    expect(operations).toEqual(["main:Ctrl+F9", "plain:Ctrl+F10"]);
    expect(props.onSave).toHaveBeenNthCalledWith(1, { ...settings, hotkey: "Ctrl+F9" });
    expect(props.onSave).toHaveBeenNthCalledWith(2, {
      ...settings,
      hotkey: "Ctrl+F9",
      plainTextHotkey: "Ctrl+F10",
    });
  });

  it("does not close or write before native registration settles", async () => {
    const { record, container } = await openSettings();
    block = deferred();
    await record();
    fireEvent.click(container.querySelector(".settings__close")!);
    fireEvent.keyDown(container.querySelector(".settings")!, { key: "Escape" });
    expect(container.querySelector(".settings")).toBeInTheDocument();
    expect(loadSettings().hotkey).toBe(initial.hotkey);
    await act(async () => block!.resolve());
    expect(loadSettings().hotkey).toBe("Ctrl+F9");
    expect(operations.filter((op) => op === "main:Ctrl+F9")).toHaveLength(1);
  });

  it.each([true, false])(
    "surfaces rollback failure and blocks further writes, native=%s",
    async (internal) => {
      const { record, ui } = await openSettings();
      if (internal) refuse = "nativeRollback";
      else {
        rollbackFailure = true;
        failStorage();
      }
      await record();
      expect(ui.getByRole("alert")).toHaveTextContent(/restore unavailable/);
      await record(1);
      expect(operations).not.toContain("plain:Ctrl+F10");
      expect(loadSettings().hotkey).toBe(initial.hotkey);
    },
  );

  it.each([false, true])(
    "clears plain-text registration transactionally with storage failure=%s",
    async (fail) => {
      const { container } = await openSettings();
      if (fail) failStorage();
      const row = container.querySelectorAll(".settings__hotkey-row")[1] as HTMLElement;
      const clear = within(row).getByRole("button", { name: "Clear" });
      clear.focus();
      await act(async () => {
        fireEvent.click(clear);
      });
      if (!fail)
        expect(within(container).getByRole("button", { name: "Close settings" })).toHaveFocus();
      expect(native.plain).toBe(fail ? initial.plainTextHotkey : "");
      expect(loadSettings().plainTextHotkey).toBe(fail ? initial.plainTextHotkey : "");
    },
  );
});
