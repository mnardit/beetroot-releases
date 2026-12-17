import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exeFileForSource,
  loadKnownApps,
  rememberSourceExe,
  resetKnownAppsForTests,
} from "../knownApps";
import { getKnownApps } from "../tauri";

vi.mock("../tauri", () => ({ getKnownApps: vi.fn() }));

afterEach(resetKnownAppsForTests);

describe("exeFileForSource", () => {
  it("uses a program file name source as is and never guesses for a display name", () => {
    expect(exeFileForSource("Code.exe")).toBe("Code.exe");
    expect(exeFileForSource("Dictation Client")).toBeUndefined();
    expect(exeFileForSource(null)).toBeUndefined();
  });

  it("returns the remembered program file of a display-name source", () => {
    rememberSourceExe("Dictation Client", "python.exe");
    expect(exeFileForSource("Dictation Client")).toBe("python.exe");
  });
});

describe("loadKnownApps", () => {
  it("never offers legacy shared hosts in the picker or clip menu", async () => {
    for (const exe of [
      "MsEdgeWebView2.exe",
      "CefSharp.BrowserSubprocess.exe",
      "ApplicationFrameHost.exe",
    ]) {
      vi.mocked(getKnownApps).mockResolvedValue([
        { source_app: "Legacy", exe_file: exe, display_name: null },
      ]);
      expect(await loadKnownApps()).toEqual([]);
      expect(exeFileForSource("Legacy")).toBeUndefined();
      expect(exeFileForSource(exe)).toBeUndefined();
    }
  });

  it("keeps one entry per program file and remembers every source", async () => {
    vi.mocked(getKnownApps).mockResolvedValue([
      { source_app: "Dictation Client", exe_file: "python.exe", display_name: null },
      { source_app: "Voice Notes", exe_file: "Python.exe", display_name: "Voice Notes" },
      { source_app: "notepad.exe", exe_file: "notepad.exe", display_name: "Notepad" },
    ]);
    const apps = await loadKnownApps();
    expect(apps.map((app) => app.exeFile)).toEqual(["python.exe", "notepad.exe"]);
    expect(exeFileForSource("Voice Notes")).toBe("Python.exe");
  });
});
