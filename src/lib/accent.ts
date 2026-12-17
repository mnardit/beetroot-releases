import type { Theme, ThemeColors } from "./themeColors";

export function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function hex(channels: number[]): string {
  return "#" + channels.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("");
}

function mix(a: number[], b: number[], amount: number): number[] {
  return a.map((c, i) => c + (b[i] - c) * amount);
}

function linearRgb(color: number[]): number[] {
  return color.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
}

function luminance(color: number[]): number {
  const [r, g, b] = linearRgb(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Linear sRGB to OKLab, with L in [0, 1].
export function oklab(color: number[]): number[] {
  const [r, g, b] = linearRgb(color);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function contrast(a: number[], b: number[]): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function alpha(rgba: string): number {
  return parseFloat(rgba.slice(rgba.lastIndexOf(",") + 1));
}

function findState(
  fill: number[],
  towards: number[],
  valid: (color: number[]) => boolean,
  other?: number[],
): number[] | undefined {
  const previous = other ? [oklab(fill), oklab(other)] : [oklab(fill)];
  for (let step = 1; step <= 255; step++) {
    const state = mix(fill, towards, step / 255).map(Math.round);
    if (!valid(state)) break;
    const [l, a, b] = oklab(state);
    if (previous.every(([x, y, z]) => Math.hypot(l - x, a - y, b - z) >= 0.01)) return state;
  }
}

/** Vary lightness along the chosen hue, keeping the nearest usable fill. */
export function customAccent(
  theme: Theme,
  pick: string,
): { accepted: boolean; colors: ThemeColors } {
  const c = theme.colors;
  const refused = { accepted: false, colors: c };
  if (!/^#[0-9a-f]{6}$/i.test(pick)) return refused;
  if (pick.toLowerCase() === c["--accent"]) return { accepted: true, colors: c };
  const dark = theme.scheme === "dark";
  const picked = rgb(pick);
  const [, a, b] = oklab(picked);
  if (Math.hypot(a, b) < 0.02) return refused;
  // On light surfaces, darkening a yellow to pass contrast turns it into an ochre.
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (!dark && hue >= 90 && hue <= 115) return refused;
  const ink = rgb(c["--ink"]);
  const ground = rgb(c["--surface-window"]);
  const bases = [ground, rgb(c["--surface-chrome"]), rgb(c["--surface-raised"])];
  const surfaces = [...bases, rgb(c["--surface-hover"]), rgb(c["--surface-selected"])];
  const white = rgb("#ffffff");
  const black = rgb("#000000");
  const darkest = dark ? ground : ink;
  const labels =
    contrast(picked, white) >= contrast(picked, darkest) ? [white, darkest] : [darkest, white];
  const soft = alpha(c["--accent-soft"]);
  const muted = rgb(c["--ink-muted"]);
  const subtle = alpha(c["--fill-subtle"]);
  const visible = (color: number[]) => bases.every((bg) => contrast(color, bg) >= 3);
  const shift = (color: number[], step: number) =>
    mix(color, step > 0 ? white : black, Math.abs(step) / 255).map(Math.round);

  function statesFor(fill: number[]) {
    for (const label of labels) {
      if (contrast(fill, label) < 4.5) continue;
      const valid = (color: number[]) => contrast(color, label) >= 4.5 && visible(color);
      const hover = findState(fill, dark ? white : black, valid);
      if (!hover) continue;
      const pressed = findState(fill, black, valid, hover);
      if (pressed) return { label, hover, pressed };
    }
  }

  for (let step = 0; step <= 255; step++) {
    for (const delta of [step, -step]) {
      const fill = shift(picked, delta);
      if (!visible(fill)) continue;
      const tinted = bases.map((bg) => mix(bg, fill, soft));
      if (
        !tinted.every(
          (bg, i) =>
            contrast(bg, bases[i]) >= 1.15 &&
            contrast(bg, ink) >= 4.5 &&
            contrast(bg, muted) >= 4.5,
        )
      )
        continue;
      // Tag chips sit on multi-selected rows on the window ground.
      if (contrast(mix(tinted[0], ink, subtle), muted) < 4.5) continue;
      const states = statesFor(fill);
      if (!states) continue;
      const backgrounds = [...surfaces, ...tinted];
      let text = fill;
      for (let i = 1; i <= 255 && !backgrounds.every((bg) => contrast(text, bg) >= 4.5); i++) {
        text = shift(fill, dark ? i : -i);
      }
      if (!backgrounds.every((bg) => contrast(text, bg) >= 4.5)) continue;
      let highlight = alpha(c["--highlight"]);
      while (
        highlight > 0 &&
        !surfaces.every((bg) => contrast(ink, mix(bg, fill, highlight)) >= 4.5)
      ) {
        highlight = Math.round(highlight * 100 - 1) / 100;
      }
      if (highlight <= 0) continue;
      const colors = {
        ...c,
        "--accent": hex(fill),
        "--accent-hover": hex(states.hover),
        "--accent-pressed": hex(states.pressed),
        "--on-accent": hex(states.label),
        "--accent-text": hex(text),
        "--focus-ring": hex(text),
        "--accent-soft": `rgba(${fill.join(", ")}, ${soft})`,
        "--highlight": `rgba(${fill.join(", ")}, ${highlight})`,
      };
      return { accepted: true, colors };
    }
  }
  return refused;
}
