// One detached canvas for row text and dates. Reading the computed font also
// works with presets whose CSS shorthand cannot be serialized as style.font.
let canvas: HTMLCanvasElement | undefined;

export function textContext(element: HTMLElement) {
  canvas ??= document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const style = getComputedStyle(element);
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return context;
}

const listeners = new Set<() => void>();
let observer: MutationObserver | undefined;

function notify() {
  for (const listener of listeners) listener();
}

function fontSettings() {
  const style = document.documentElement.style;
  return ["--font-size", "--font-ui-preset", "--font-code-preset"]
    .map((name) => style.getPropertyValue(name))
    .join("\n");
}

// Font presets can change text widths without resizing their containers.
// Ignore unrelated root style changes (theme, accent, transparency).
export function onFontChange(listener: () => void) {
  if (!observer) {
    let settings = fontSettings();
    observer = new MutationObserver(() => {
      const next = fontSettings();
      if (settings === next) return;
      settings = next;
      notify();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    document.fonts?.addEventListener("loadingdone", notify);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      observer?.disconnect();
      observer = undefined;
      document.fonts?.removeEventListener("loadingdone", notify);
    }
  };
}
