import { readFileSync } from "node:fs";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { customAccent, oklab, rgb } from "../accent";
import { themes, getTheme, applyTheme, type ThemeColors } from "../themes";

const REQUIRED_KEYS: (keyof ThemeColors)[] = [
  "--surface-window",
  "--surface-chrome",
  "--surface-raised",
  "--surface-hover",
  "--surface-selected",
  "--fill-subtle",
  "--ink",
  "--ink-muted",
  "--ink-disabled",
  "--hairline",
  "--border-control",
  "--accent",
  "--accent-hover",
  "--accent-pressed",
  "--on-accent",
  "--accent-text",
  "--accent-soft",
  "--focus-ring",
  "--highlight",
  "--success",
  "--success-soft",
  "--warning",
  "--warning-soft",
  "--danger",
  "--danger-fill",
  "--danger-fill-hover",
  "--danger-fill-pressed",
  "--on-danger",
  "--danger-soft",
  "--info",
  "--info-soft",
  "--star",
  "--tag-0",
  "--tag-1",
  "--tag-2",
  "--tag-3",
  "--tag-4",
  "--tag-5",
  "--tag-6",
  "--tag-7",
  "--pill-surface",
  "--pill-border",
  "--pill-ink",
  "--pill-check",
  "--scrim",
  "--syntax-keyword",
  "--syntax-string",
  "--syntax-number",
  "--syntax-comment",
  "--syntax-title",
  "--syntax-attr",
  "--syntax-deletion",
];

const ALIASES = {
  "--bg-app": "--surface-window",
  "--bg-panel": "--surface-chrome",
  "--text-primary": "--ink",
  "--text-muted": "--ink-muted",
  "--text-disabled": "--ink-disabled",
  "--accent-main": "--accent",
  "--text-on-accent": "--on-accent",
  "--border-base": "--hairline",
  "--state-danger": "--danger",
  "--overlay-bg": "--scrim",
  "--text-caption": "--text-caption-size",
  "--text-sm": "--text-label-size",
  "--text-md": "--text-title-size",
  "--text-lg": "--text-title-size",
  "--space-1": "--sp-6",
  "--space-2": "--sp-8",
  "--space-3": "--sp-12",
  "--space-4": "--sp-20",
  "--space-5": "--sp-24",
  "--space-6": "--sp-40",
  "--z-shortcuts": "--z-dialog",
};

const stylesheet = document.createElement("style");
beforeAll(() => {
  stylesheet.textContent = ["tokens", "base", "ClipboardList", "EmptyState", "Settings"]
    .map((name) => readFileSync(`src/styles/${name}.css`, "utf8"))
    .join("\n");
  document.head.append(stylesheet);
});
afterAll(() => stylesheet.remove());

describe("themes", () => {
  it("has at least 2 themes", () => {
    expect(themes.length).toBeGreaterThanOrEqual(2);
  });

  it("each theme has unique id", () => {
    const ids = themes.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("each theme defines all required color keys", () => {
    for (const theme of themes) {
      for (const key of REQUIRED_KEYS) {
        expect(theme.colors[key], `${theme.id} missing ${key}`).toBeDefined();
        expect(theme.colors[key]).toMatch(/^(#[0-9a-f]{6}|rgba\(.+\))$/i);
      }
    }
  });

  it("each theme has a non-empty name", () => {
    for (const theme of themes) {
      expect(theme.name.length).toBeGreaterThan(0);
    }
  });

  it("has exactly 9 themes", () => {
    expect(themes.length).toBe(9);
  });

  it("includes expected theme ids", () => {
    const ids = themes.map((t) => t.id);
    expect(ids).toContain("beetroot-dark");
    expect(ids).toContain("beetroot-light");
    expect(ids).toContain("tokyo-storm");
    expect(ids).toContain("gruvbox-hard");
    expect(ids).toContain("github-light");
    expect(ids).toContain("nord-snow");
    expect(ids).toContain("cyberpunk-dark");
    expect(ids).toContain("cyberpunk-light");
    expect(ids).toContain("pure-dark");
  });
});

describe("getTheme", () => {
  it("returns correct theme by id", () => {
    const theme = getTheme("tokyo-storm");
    expect(theme.id).toBe("tokyo-storm");
  });

  it("falls back to first theme for unknown id", () => {
    const theme = getTheme("nonexistent");
    expect(theme.id).toBe(themes[0].id);
  });

  it("falls back for empty string", () => {
    const theme = getTheme("");
    expect(theme.id).toBe(themes[0].id);
  });
});

function contrast(first: string, second: string) {
  function luminance(hex: string) {
    const [r, g, b] = rgb(hex).map((channel) => {
      const v = channel / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const [light, dark] = [first, second].map(luminance).sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

it.each(themes)(
  "keeps disabled controls, edges and segment marks legible on $id",
  ({ id, colors: c }) => {
    function composite(fg: number[], bg: string, alpha: number) {
      return (
        "#" +
        rgb(bg)
          .map((v, i) =>
            Math.round(fg[i] * alpha + v * (1 - alpha))
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")
      );
    }
    const grounds = [c["--surface-window"], c["--surface-chrome"], c["--surface-raised"]];
    if (id !== "pure-dark") {
      for (const desktop of ["#000000", "#ffffff"])
        grounds.push(composite(rgb(c["--surface-window"]), desktop, 0.9));
    }
    const fill = c["--fill-subtle"].slice(5, -1).split(",").map(Number);
    for (const ground of grounds) {
      const track = composite(fill, ground, fill[3]);
      expect(contrast(c["--border-control"], ground)).toBeGreaterThanOrEqual(3);
      expect(contrast(c["--ink-disabled"], ground)).toBeGreaterThanOrEqual(3);
      expect(contrast(c["--ink-disabled"], track)).toBeGreaterThanOrEqual(3);
      expect(contrast(c["--ink-muted"], track)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(c["--ink-muted"], c["--surface-raised"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c["--ink-muted"], c["--surface-selected"])).toBeGreaterThanOrEqual(3);
    expect(contrast(c["--ink-disabled"], c["--ink-muted"])).toBeGreaterThanOrEqual(1.4);
  },
);

describe("customAccent", () => {
  it.each(themes)("keeps custom states distinct and readable on $id", (theme) => {
    const dark = theme.scheme === "dark";
    const picks = dark
      ? ["#ff0000", "#00bbcc", "#ffd700", "#1a3a8a", "#cc2255", "#800080"]
      : ["#00aa44", "#ff6600", "#ff00ff"];
    for (const pick of picks) {
      const { accepted, colors: c } = customAccent(theme, pick);
      expect(accepted, pick).toBe(true);
      const bases = [c["--surface-window"], c["--surface-chrome"], c["--surface-raised"]];
      const states = [c["--accent"], c["--accent-hover"], c["--accent-pressed"]];
      for (const state of states) {
        expect(contrast(state, c["--on-accent"])).toBeGreaterThanOrEqual(4.5);
        for (const bg of bases) expect(contrast(state, bg)).toBeGreaterThanOrEqual(3);
      }
      for (const bg of [...bases, c["--surface-hover"], c["--surface-selected"]]) {
        expect(contrast(c["--accent-text"], bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(c["--focus-ring"], bg)).toBeGreaterThanOrEqual(3);
      }
      const [fill, hover, pressed] = states.map((state) => oklab(rgb(state)));
      expect(hover[0] > fill[0]).toBe(dark);
      expect(pressed[0]).toBeLessThan(Math.min(fill[0], hover[0]));
      for (const [a, b] of [
        [fill, hover],
        [fill, pressed],
        [hover, pressed],
      ]) {
        expect(Math.hypot(...a.map((v, i) => v - b[i]))).toBeGreaterThanOrEqual(0.01);
      }
    }
  });

  it("can switch to a white label for saturated red on a light theme", () => {
    const { accepted, colors } = customAccent(getTheme("beetroot-light"), "#ff0000");
    expect(accepted).toBe(true);
    expect(colors["--on-accent"]).toBe("#ffffff");
    expect(contrast(colors["--accent"], colors["--on-accent"])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)("refuses low-chroma picks on $id", (theme) => {
    for (const pick of ["#888888", "#888580", "#000000", "#ffffff"]) {
      expect(customAccent(theme, pick).accepted).toBe(false);
    }
  });
});

describe("applyTheme", () => {
  it("keeps the no-focus popup translucent but makes inactive pinned windows and Settings solid", () => {
    const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const ground = (child: string) => {
      const app = document.createElement("div");
      app.className = child === "settings" ? "app-container" : "app-container popup";
      const content = document.createElement("div");
      content.className = child;
      app.append(content);
      document.body.append(app);
      const blur = getComputedStyle(app).backdropFilter;
      const background = getComputedStyle(content).backgroundColor;
      app.remove();
      if (child !== "drag-handle") expect(["", "transparent"]).toContain(background);
      return blur;
    };
    try {
      applyTheme("beetroot-dark", undefined, "acrylic");
      expect(ground("settings")).toBe("blur(20px)");
      focused.mockReturnValue(false);
      window.dispatchEvent(new Event("blur"));
      expect(ground("drag-handle")).toBe("blur(0px)");
      expect(ground("settings")).toBe("blur(0px)");
      expect(ground("clip-list")).toBe("blur(20px)");
      expect(ground("empty-state")).toBe("blur(20px)");
      focused.mockReturnValue(true);
      window.dispatchEvent(new Event("focus"));
      expect(ground("drag-handle")).toBe("blur(20px)");
    } finally {
      focused.mockRestore();
    }
  });

  it.each(themes)("applies every token and resolves legacy aliases for $id", (theme) => {
    applyTheme(theme.id);
    const root = document.documentElement;
    const style = getComputedStyle(root);
    expect(root.dataset.theme).toBe(theme.id);
    expect(root.dataset.scheme).toBe(theme.scheme);
    for (const key of REQUIRED_KEYS) {
      expect(root.style.getPropertyValue(key), key).toBe(theme.colors[key]);
    }
    for (const [alias, target] of Object.entries(ALIASES)) {
      const value = style.getPropertyValue(target);
      expect(value, target).toBeTruthy();
      expect(style.getPropertyValue(alias), alias).toBe(value);
    }
    const light = theme.scheme === "light";
    expect(style.getPropertyValue("--shadow-rgb")).toBe(
      light ? rgb(theme.colors["--ink"]).join(", ") : "0, 0, 0",
    );
    expect(style.getPropertyValue("--shadow-sm")).toContain(light ? "0.08" : "0.4");
    expect(style.getPropertyValue("--shadow-md")).toContain(light ? "0.12" : "0.45");
    expect(style.getPropertyValue("--shadow-lg")).toContain(light ? "0.18" : "0.55");
  });

  it.each(["mica", "acrylic"])("keeps %s at 90% except for solid Pure Dark", (effect) => {
    const style = document.documentElement.style;
    applyTheme("beetroot-light", undefined, effect);
    expect(style.getPropertyValue("--bg-app-alpha")).toBe("0.9");
    applyTheme("pure-dark", undefined, effect);
    expect(style.getPropertyValue("--bg-app-alpha")).toBe("1");
    expect(style.getPropertyValue("--backdrop-blur")).toBe("0px");
  });

  it("derives the full accent palette and restores defaults on reset", () => {
    const style = document.documentElement.style;
    applyTheme("beetroot-dark", "#1a3a8a");
    expect(style.getPropertyValue("--accent")).not.toBe("#1a3a8a");
    expect(style.getPropertyValue("--on-accent")).toBe("#ffffff");
    expect(style.getPropertyValue("--focus-ring")).toBe(style.getPropertyValue("--accent-text"));
    const accent = rgb(style.getPropertyValue("--accent")).join(", ");
    expect(style.getPropertyValue("--accent-soft")).toBe(`rgba(${accent}, 0.24)`);
    expect(style.getPropertyValue("--highlight")).toContain(accent);
    for (const key of [
      "--accent",
      "--accent-hover",
      "--accent-pressed",
      "--accent-text",
    ] as const) {
      expect(style.getPropertyValue(key)).not.toBe(themes[0].colors[key]);
    }
    applyTheme("beetroot-dark");
    for (const key of REQUIRED_KEYS)
      expect(style.getPropertyValue(key)).toBe(themes[0].colors[key]);
  });

  it("uses dark label ink and keeps aliases current with a bright custom accent", () => {
    applyTheme("beetroot-dark", "#aaff00");
    const style = getComputedStyle(document.documentElement);
    expect(style.getPropertyValue("--text-on-accent")).toBe(themes[0].colors["--surface-window"]);
    expect(style.getPropertyValue("--accent-main")).toBe(style.getPropertyValue("--accent"));
    expect(style.getPropertyValue("--focus-ring")).toBe(style.getPropertyValue("--accent-text"));
  });

  it("falls back to the theme for an unsupported accent", () => {
    applyTheme("beetroot-light", "#ffd700");
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#b22d6e");
  });

  it("uses the theme-specific Orchid palette, including Nord and Gruvbox", () => {
    expect(themes.map((theme) => theme.colors["--tag-7"])).toEqual([
      "#df7ac7",
      "#a3338e",
      "#df7ac7",
      "#d3869b",
      "#a3338e",
      "#943b68",
      "#df7ac7",
      "#a3338e",
      "#df7ac7",
    ]);
  });
});
