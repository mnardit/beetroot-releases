import { describe, expect, it } from "vitest";
import { applyTheme, getTheme } from "../themes";

describe("syntax colours", () => {
  it("keeps the theme's distinct keyword and attribute colours with a custom accent", () => {
    applyTheme("tokyo-storm", "#abcdef");
    const style = document.documentElement.style;
    expect(style.getPropertyValue("--syntax-keyword")).toBe("#bb9af7");
    expect(style.getPropertyValue("--syntax-attr")).toBe("#6fa8f5");
  });

  it("sets every syntax colour when a theme is applied", () => {
    applyTheme("beetroot-light");
    const style = document.documentElement.style;
    const { colors } = getTheme("beetroot-light");
    for (const name of [
      "keyword",
      "string",
      "number",
      "comment",
      "title",
      "attr",
      "deletion",
    ] as const) {
      const key = `--syntax-${name}` as const;
      expect(style.getPropertyValue(key)).toBe(colors[key]);
    }
  });
});
