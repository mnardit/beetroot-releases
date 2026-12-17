import { getCurrentWindow, Effect, EffectState } from "@tauri-apps/api/window";
import { customAccent, rgb } from "./accent";
import { themes, type Theme } from "./themeColors";
export { themes, type ThemeColors } from "./themeColors";

/** Enable a native window effect (Mica or Acrylic) or clear all effects. */
function toggleNativeEffects(effect: "mica" | "acrylic" | "off"): void {
  const win = getCurrentWindow();
  if (effect === "off") {
    win.clearEffects().catch((e) => console.warn("Failed to clear window effects:", e));
  } else {
    win
      .setEffects({
        effects: [effect === "mica" ? Effect.Mica : Effect.Acrylic],
        state: EffectState.FollowsWindowActiveState,
      })
      .catch((e) => console.warn("Failed to set window effects:", e));
  }
}

/** Look up a theme by ID, falling back to the first theme (beetroot-dark). */
export function getTheme(id: string): Theme {
  return themes.find((t) => t.id === id) ?? themes[0];
}

function systemThemeQuery() {
  return globalThis.matchMedia?.("(prefers-color-scheme: dark)");
}

export function watchSystemTheme(onChange: () => void) {
  const query = systemThemeQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** Resolve "auto" to a concrete theme, falling back to the default dark palette. */
export function resolveThemeId(id: string): string {
  if (id !== "auto") return id;
  return systemThemeQuery()?.matches === false ? "beetroot-light" : "beetroot-dark";
}

/** Set the palette independently of native effects, including for the first paint. */
export function applyThemeColors(theme: Theme, colors = theme.colors): void {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.scheme = theme.scheme;
  for (const [key, value] of Object.entries(colors)) {
    root.style.setProperty(key, value);
  }
  root.style.setProperty("--bg-app-rgb", rgb(colors["--surface-window"]).join(", "));
  root.style.setProperty(
    "--shadow-rgb",
    theme.scheme === "light" ? rgb(colors["--ink"]).join(", ") : "0, 0, 0",
  );
}

function syncWindowActivity() {
  document.documentElement.classList.toggle("is-inactive", !document.hasFocus());
}

export function applyTheme(id: string, accentColor?: string, windowEffect?: string): boolean {
  const theme = getTheme(resolveThemeId(id));
  const accent = accentColor ? customAccent(theme, accentColor) : undefined;
  applyThemeColors(theme, accent?.colors);

  // Keep bars and floating surfaces opaque. Pure Dark always uses true OLED black.
  const effect =
    theme.id === "pure-dark" || !windowEffect || windowEffect === "solid"
      ? "off"
      : windowEffect === "acrylic"
        ? "acrylic"
        : "mica";
  window.addEventListener("focus", syncWindowActivity);
  window.addEventListener("blur", syncWindowActivity);
  syncWindowActivity();
  const style = document.documentElement.style;
  style.setProperty("--bg-app-alpha", effect === "off" ? "1" : "0.9");
  style.setProperty("--backdrop-blur", effect === "acrylic" ? "20px" : "0px");
  document.body.style.background = effect === "off" ? "" : "transparent";
  toggleNativeEffects(effect);
  return accent?.accepted ?? true;
}
