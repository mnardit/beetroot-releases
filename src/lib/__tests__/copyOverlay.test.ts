import { readFileSync } from "node:fs";
import { invoke } from "@tauri-apps/api/core";
import { Window } from "happy-dom";
import { expect, it, vi } from "vitest";
import { showCopyOverlay } from "../tauri";
import { applyThemeColors, getTheme } from "../themes";

it.each(["pure-dark", "beetroot-light"])("renders and replays the copy pill in %s", async (id) => {
  const root = document.documentElement;
  const { lang, dir } = root;
  const cssText = root.style.cssText;
  const dataset = { ...root.dataset };
  const stylesheet = document.createElement("style");
  stylesheet.textContent = readFileSync("src/styles/tokens.css", "utf8");
  const overlay = new Window({
    width: 240,
    height: 64,
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
    },
  });
  try {
    document.head.append(stylesheet);
    const theme = getTheme(id);
    applyThemeColors(theme);
    root.lang = "ar";
    root.dir = "rtl";
    const text = "تم النسخ".repeat(10);
    await showCopyOverlay(text, "cursor", 1000, "fade-down");
    const [command, args] = vi.mocked(invoke).mock.lastCall!;
    expect(command).toBe("show_copy_overlay");
    const { label, tokens, animation, pillSize } = args as {
      label: string;
      tokens: Record<string, string>;
      animation: string;
      pillSize: [number, number];
    };
    // happy-dom has no layout, so the measurement must fall back to the design size.
    expect(pillSize).toEqual([204, 28]);
    for (const [name, value] of Object.entries(tokens)) {
      expect(value.trim(), name).not.toBe("");
      expect(value, name).not.toContain("var(");
    }
    expect(tokens).not.toHaveProperty("--surface-chrome");
    expect(tokens["--pill-surface"]).toBe(theme.colors["--pill-surface"]);
    expect(tokens["--shadow-md"]).toBe(
      id === "beetroot-light"
        ? "0 4px 14px rgba(42, 28, 32, 0.12)"
        : "0 4px 14px rgba(0, 0, 0, 0.45)",
    );

    overlay.document.write(readFileSync("public/overlay.html", "utf8"));
    const show = Reflect.get(overlay, "__overlay_show");
    show(label, tokens, 300, animation);

    expect(overlay.document.documentElement.lang).toBe("ar");
    expect(overlay.document.documentElement.dir).toBe("rtl");
    const pill = overlay.document.querySelector('[role="status"]')!;
    expect(pill.className).toBe("pill enter");
    const labelNode = pill.querySelector("#label")!;
    expect(labelNode.textContent).toBe(text);
    const pillStyle = overlay.getComputedStyle(pill);
    expect(pillStyle.boxSizing).toBe("border-box");
    expect(pillStyle.maxWidth).toBe("204px");
    expect(pillStyle.minHeight).toBe("28px");
    expect(pillStyle.gap).toBe("6px");
    expect(overlay.document.documentElement.style.getPropertyValue("--pill-border")).toBe(
      theme.colors["--pill-border"],
    );
    const style = overlay.getComputedStyle(labelNode);
    expect(style.minWidth).toBe("0");
    expect(style.whiteSpace).toBe("nowrap");
    expect(style.overflow).toBe("hidden");
    expect(style.textOverflow).toBe("ellipsis");
    const check = overlay.getComputedStyle(pill.querySelector("svg")!);
    expect(check.width).toBe("14px");
    expect(check.height).toBe("14px");
    expect(check.flexShrink).toBe("0");

    show("コピー済み", { ...tokens, lang: "ja", dir: "ltr" }, 300, animation);
    expect(overlay.document.documentElement.lang).toBe("ja");
    expect(overlay.document.documentElement.dir).toBe("ltr");
    expect(pill.className).toBe("pill pulse");
    Reflect.get(overlay, "__overlay_hide")();
    expect(pill.className).toBe("pill exit-fade-down");
  } finally {
    overlay.close();
    stylesheet.remove();
    root.lang = lang;
    root.dir = dir;
    root.style.cssText = cssText;
    for (const key of Object.keys(root.dataset)) delete root.dataset[key];
    Object.assign(root.dataset, dataset);
  }
});

it.each([
  [108, 36, [108, 36]],
  [108, 0, [204, 28]],
  [Infinity, 36, [204, 28]],
])("sends a usable pill size for a %d × %d measurement", async (width, height, pillSize) => {
  const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
  try {
    measure.mockReturnValueOnce(new DOMRect(0, 0, width, height));
    await showCopyOverlay("คัดลอกแล้ว", "cursor", 1000, "fade-down");
    expect(vi.mocked(invoke).mock.lastCall![1]).toMatchObject({ pillSize });
    expect(measure.mock.contexts[0]).toMatchObject({
      style: { boxSizing: "border-box", minHeight: "var(--pill-h)" },
    });
  } finally {
    measure.mockRestore();
  }
});
