import { describe, expect, it } from "vitest";
import {
  canExcludeMore,
  excludedAppLabel,
  isExcludedApp,
  MAX_EXCLUDED_APPS,
  normalizeExeName,
  sanitizeExcludedApps,
} from "../excludedApps";

describe("normalizeExeName", () => {
  it("accepts a name, a name without .exe and a full path", () => {
    expect(normalizeExeName(" typeless.exe ")).toBe("typeless.exe");
    expect(normalizeExeName("Typeless")).toBe("Typeless.exe");
    expect(normalizeExeName("C:\\Tools\\Wispr Flow.exe")).toBe("Wispr Flow.exe");
  });

  it("rejects what cannot be a file name", () => {
    for (const bad of ["", "   ", "a<b.exe", "a?.exe", "..", "x\u0085.exe", "x\u2028y", "C:\\"]) {
      expect(normalizeExeName(bad)).toBeNull();
    }
    expect(normalizeExeName(`${"a".repeat(256)}`)).toBeNull();
  });

  it("accepts a path copied with Explorer's Copy as path", () => {
    expect(normalizeExeName('"C:\\Tools\\typeless.exe"')).toBe("typeless.exe");
    expect(normalizeExeName(' "C:\\Program Files\\Wispr Flow\\Wispr Flow.exe" ')).toBe(
      "Wispr Flow.exe",
    );
    expect(normalizeExeName('"typeless.exe')).toBeNull();
  });

  it("rejects a bare extension", () => {
    expect(normalizeExeName(".exe")).toBeNull();
    expect(normalizeExeName("C:\\Tools\\.EXE")).toBeNull();
  });

  it("limits the length of the final name, .exe included", () => {
    expect(normalizeExeName("a".repeat(251))).toBe(`${"a".repeat(251)}.exe`);
    expect(normalizeExeName("a".repeat(252))).toBeNull();
    expect(normalizeExeName(`${"a".repeat(251)}.exe`)).toHaveLength(255);
  });
});

describe("canExcludeMore", () => {
  it("allows adding below the limit only", () => {
    expect(canExcludeMore([])).toBe(true);
    expect(canExcludeMore(Array(MAX_EXCLUDED_APPS - 1).fill("a.exe"))).toBe(true);
    expect(canExcludeMore(Array(MAX_EXCLUDED_APPS).fill("a.exe"))).toBe(false);
  });
});

describe("excludedAppLabel", () => {
  it("shows the program file only for a source whose key is not its program file", () => {
    expect(excludedAppLabel("Code.exe", "Code.exe", "VS Code")).toBe("VS Code");
    expect(excludedAppLabel("python.exe", "Dictation Client", "Dictation Client")).toBe(
      "Dictation Client (python.exe)",
    );
    expect(excludedAppLabel("tool.exe", "tool.exe", "")).toBe("tool.exe");
  });
});

describe("isExcludedApp", () => {
  it("matches without regard to letter case", () => {
    expect(isExcludedApp("TYPELESS.EXE", ["typeless.exe"])).toBe(true);
    expect(isExcludedApp("notepad.exe", ["typeless.exe"])).toBe(false);
    expect(isExcludedApp(null, ["typeless.exe"])).toBe(false);
    expect(isExcludedApp("", ["typeless.exe"])).toBe(false);
  });
});

describe("sanitizeExcludedApps", () => {
  it("keeps valid names once, in order", () => {
    expect(sanitizeExcludedApps(["b.exe", 3, "A", "a.exe", "B.EXE", "x|y"])).toEqual([
      "b.exe",
      "A.exe",
    ]);
  });

  it("returns an empty list for anything that is not an array", () => {
    expect(sanitizeExcludedApps("typeless.exe")).toEqual([]);
    expect(sanitizeExcludedApps(undefined)).toEqual([]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: MAX_EXCLUDED_APPS + 5 }, (_, i) => `app${i}.exe`);
    expect(sanitizeExcludedApps(many)).toHaveLength(MAX_EXCLUDED_APPS);
  });
});
