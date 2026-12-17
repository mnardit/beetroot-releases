import { readFileSync } from "node:fs";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useKeyboardNav } from "../../hooks/useKeyboardNav";
import { renderHook, act, render, fireEvent, screen, cleanup } from "@testing-library/react";
import { invalidatePreviewImage, THUMB_ERROR, useImageThumb } from "../../hooks/useImageThumb";
import { PreviewImage } from "../PreviewImage";

vi.mock("../../hooks/useImageThumb", () => ({
  useImageThumb: vi.fn(() => "data:image/png;base64,AA"),
  THUMB_ERROR: "__error__",
  invalidatePreviewImage: vi.fn(),
}));

// A 680 x 400 viewport.
class FixedResizeObserver {
  constructor(private callback: ResizeObserverCallback) {}
  observe() {
    this.callback(
      [{ contentRect: { width: 680, height: 400 } } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => vi.stubGlobal("ResizeObserver", FixedResizeObserver));
afterEach(() => {
  cleanup();
  document.documentElement.dir = "ltr";
  vi.unstubAllGlobals();
  vi.mocked(useImageThumb).mockReset();
});

function load(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", { value: width, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: height, configurable: true });
  fireEvent.load(img);
}

function renderImage(width: number, height: number) {
  const view = render(<PreviewImage imagePath="/clip.png" onRetry={vi.fn()} alt="clip" />);
  const img = view.container.querySelector("img")!;
  load(img, width, height);
  return { ...view, img };
}

describe("PreviewImage", () => {
  it.each(["main", "numpad", "hook"])(
    "zooms about the viewport centre and resets to Fit (%s)",
    (mode) => {
      const isPreviewOpenRef = { current: true };
      renderHook(() =>
        useKeyboardNav({
          items: [],
          selectedIndex: 0,
          setSelectedIndex: vi.fn(),
          onStar: vi.fn(),
          onDelete: vi.fn(),
          onSelect: vi.fn(),
          hasActiveOverlayRef: { current: true },
          isPreviewOpenRef,
          isNoFocusRef: { current: mode === "hook" },
        }),
      );
      const { container, unmount } = render(
        <PreviewImage
          noFocusKeys={mode === "hook"}
          imagePath="/clip.png"
          onRetry={vi.fn()}
          alt="clip"
        />,
      );
      const img = container.querySelector("img")!;
      const viewport = img.parentElement!;
      viewport.getBoundingClientRect = img.getBoundingClientRect = () =>
        new DOMRect(30, 50, 680, 400);
      Object.defineProperties(viewport, {
        scrollWidth: { value: 1360 },
        scrollHeight: { value: 800 },
        clientWidth: { value: 680 },
        clientHeight: { value: 400 },
      });
      const press = (key: string, main: string, numpad: string, action: string) => {
        if (mode === "hook") act(() => window.__beetrootNav?.(action));
        else
          fireEvent.keyDown(viewport, {
            key,
            code: mode === "main" ? main : numpad,
            shiftKey: mode === "main" && key === "+",
          });
      };
      const plus = () => press("+", "Equal", "NumpadAdd", "zoom-in");
      plus();
      load(img, 1360, 800);
      const zoomOut = screen.getByRole("button", { name: "Zoom out" });
      const click = vi.spyOn(zoomOut, "click");
      press("-", "Minus", "NumpadSubtract", "zoom-out");
      expect(click).not.toHaveBeenCalled();
      if (mode === "hook")
        expect(invoke).toHaveBeenLastCalledWith("set_no_focus_view", { view: "image" });
      fireEvent.keyDown(viewport, { key: "+", ctrlKey: true });
      const note = render(<textarea />).getByRole("textbox");
      fireEvent.keyDown(note, { key: "+" });
      const menu = render(<div role="menu" />);
      plus();
      expect(img.style.width).toBe("680px");
      menu.unmount();
      isPreviewOpenRef.current = false;
      plus();
      expect(img.style.width).toBe("680px");
      isPreviewOpenRef.current = true;
      plus();
      expect(img.style.width).toBe("1360px");
      expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([340, 200]);
      plus();
      press("-", "Minus", "NumpadSubtract", "zoom-out");
      expect(img.style.width).toBe("1360px");
      press("0", "Digit0", "Numpad0", "zoom-fit");
      expect(img.style.width).toBe("680px");
      expect(screen.getByRole("radio", { name: "Fit" })).toHaveAttribute("aria-checked", "true");
      if (mode === "main") {
        press("=", "Equal", "", "zoom-in");
        expect(img.style.width).toBe("1360px");
      }
      unmount();
      if (mode === "hook")
        expect(invoke).toHaveBeenLastCalledWith("set_no_focus_view", { view: "none" });
    },
  );

  it("keeps the 16px transparency squares at both zoom levels and names the viewer keys", () => {
    render(<style>{readFileSync("src/styles/PreviewPanel.css", "utf8")}</style>);
    const { img, container } = renderImage(1360, 800);
    const tile = getComputedStyle(img).backgroundSize;
    expect(tile).toContain("var(--sp-32)");
    const zoomIn = container.querySelector('[data-zoom="zoom-in"]')!;
    expect(zoomIn).toHaveAttribute("aria-keyshortcuts", "+");
    const zoomOut = container.querySelector('[data-zoom="zoom-out"]')!;
    expect(zoomOut).toHaveAttribute("aria-disabled", "true");
    expect(zoomOut).not.toHaveAttribute("aria-keyshortcuts");
    expect(container.querySelector('[data-zoom="zoom-fit"]')).toHaveAttribute(
      "aria-keyshortcuts",
      "0",
    );
    fireEvent.click(zoomIn);
    expect(img.style.width).toBe("1360px");
    expect(zoomOut).toHaveAttribute("aria-keyshortcuts", "-");
    expect(getComputedStyle(img).backgroundSize).toBe(tile);
  });

  it("fits the whole of a wide image into the viewport", () => {
    const { img } = renderImage(3840, 2160);
    // 680 / 3840 limits more than 400 / 2160.
    expect(img.style.width).toBe("680px");
    expect(parseFloat(img.style.height)).toBeCloseTo(382.5);
  });

  it("fits a square image by its height", () => {
    const { img } = renderImage(512, 512);
    expect(img.style.height).toBe("400px");
    expect(img.style.width).toBe("400px");
  });

  it("shows a tiny image at its actual size and offers 4x", () => {
    const { img } = renderImage(16, 16);
    expect(img.style.width).toBe("16px");
    fireEvent.click(screen.getByRole("radio", { name: "4×" }));
    expect(img.style.width).toBe("64px");
    expect(img).toHaveClass("preview-panel__image--zoomed");
    expect(img.parentElement).not.toHaveClass("preview-image__viewport--pan");
  });

  it("opens a tall image at the viewport width", () => {
    const { img } = renderImage(1280, 6000);
    expect(img.style.width).toBe("680px");
    expect(screen.getByRole("radio", { name: "Fit width" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByRole("radio", { name: "Fit" }));
    expect(parseFloat(img.style.height)).toBe(400);
  });

  it("zooms to the actual size on click and back to fit on a second click", () => {
    const { img } = renderImage(3840, 2160);
    fireEvent.click(img, { clientX: 100, clientY: 100 });
    expect(img.style.width).toBe("3840px");
    expect(img.parentElement).toHaveClass("preview-image__viewport--pan");
    expect(screen.getByRole("radio", { name: "100%" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(img);
    expect(img.style.width).toBe("680px");
  });

  it("consumes only plain arrows while the focused viewport can pan", () => {
    const { img } = renderImage(1360, 800);
    const viewport = img.parentElement!;
    viewport.focus();
    const key = (key: string, options = {}) => fireEvent.keyDown(viewport, { key, ...options });
    expect(key("ArrowDown")).toBe(true);
    fireEvent.click(img);
    expect(key("ArrowDown", { shiftKey: true })).toBe(true);
    expect(key("ArrowRight", { isComposing: true })).toBe(true);
    expect(key("ArrowRight", { keyCode: 229 })).toBe(true);
    expect(key("ArrowRight")).toBe(false);
    expect(key("ArrowDown")).toBe(false);
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([40, 40]);
    expect(key("ArrowLeft")).toBe(false);
    expect(key("ArrowUp")).toBe(false);
    expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([0, 0]);
  });

  it.each(["ltr", "rtl"])(
    "selects scale options in visual order and announces the scale (%s)",
    (dir) => {
      document.documentElement.dir = dir;
      // Three options distinguish forward navigation from wrapping backwards.
      const { img } = renderImage(1280, 6000);
      const fit = screen.getByRole("radio", { name: "Fit" });
      const actual = screen.getByRole("radio", { name: "100%" });
      fireEvent.click(fit);
      expect(fit.tabIndex).toBe(0);
      expect(actual.tabIndex).toBe(-1);
      fireEvent.keyDown(fit, { key: dir === "rtl" ? "ArrowLeft" : "ArrowRight" });
      expect(actual).toHaveFocus();
      expect(actual).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("status")).toHaveTextContent("100%");
      fireEvent.keyDown(actual, { key: dir === "rtl" ? "ArrowRight" : "ArrowLeft" });
      expect(fit).toHaveFocus();
      expect(img.style.height).toBe("400px");
    },
  );

  it("keeps RTL loading and retry text inside the LTR pan viewport", () => {
    document.documentElement.dir = "rtl";
    const { container } = render(
      <>
        <style>{readFileSync("src/styles/PreviewPanel.css", "utf8")}</style>
        <PreviewImage imagePath="/clip.png" onRetry={vi.fn()} alt="clip" />
      </>,
    );
    const loading = screen.getByText("Loading...");
    expect(getComputedStyle(loading.parentElement!).direction).toBe("ltr");
    expect(getComputedStyle(loading).direction).toBe("rtl");
    fireEvent.error(container.querySelector("img")!);
    expect(getComputedStyle(screen.getByRole("alert")).direction).toBe("rtl");
  });

  it("bounds zoom steps and leaves both segments unchecked between presets", () => {
    const { img } = renderImage(1360, 800);
    const zoomIn = screen.getByRole("button", { name: "Zoom in" });
    const zoomOut = screen.getByRole("button", { name: "Zoom out" });
    expect(zoomOut).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(zoomIn);
    fireEvent.click(zoomIn);
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
    expect(img).toHaveClass("preview-panel__image--over");
    act(() => zoomIn.focus());
    fireEvent.click(zoomIn);
    expect(zoomIn).toHaveAttribute("aria-disabled", "true");
    expect(zoomIn).toBeEnabled();
    expect(zoomIn).toHaveFocus();
    fireEvent.click(zoomIn);
    expect(screen.getByRole("status")).toHaveTextContent("400%");
    fireEvent.click(zoomOut);
    expect(img.style.width).toBe("2720px");
    act(() => zoomOut.focus());
    fireEvent.click(zoomOut);
    fireEvent.click(zoomOut);
    expect(zoomOut).toHaveAttribute("aria-disabled", "true");
    expect(zoomOut).toBeEnabled();
    expect(zoomOut).toHaveFocus();
    fireEvent.click(zoomOut);
    expect(screen.getByRole("status")).toHaveTextContent("50%");
  });

  it.each(["read", "decode"])(
    "keeps zoom disabled after a %s failure and offers a retry",
    (failure) => {
      if (failure === "read") vi.mocked(useImageThumb).mockReturnValue(THUMB_ERROR);
      vi.mocked(invalidatePreviewImage).mockClear();
      const onRetry = vi.fn();
      const view = render(<PreviewImage imagePath="/clip.png" onRetry={onRetry} alt="clip" />);
      if (failure === "decode") fireEvent.error(view.container.querySelector("img")!);
      expect(screen.getByRole("alert")).toHaveTextContent("Failed to load image");
      expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
      expect(screen.getByRole("radio", { name: "Fit" })).toBeDisabled();
      expect(screen.queryByRole("radio", { checked: true })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(invalidatePreviewImage).toHaveBeenCalledWith("/clip.png");
      expect(onRetry).toHaveBeenCalledOnce();
    },
  );

  it("invalidates the failed preview without evicting the list thumbnail", async () => {
    const { _testing, invalidatePreviewImage } = await vi.importActual<
      typeof import("../../hooks/useImageThumb")
    >("../../hooks/useImageThumb");
    _testing.previewCache.set("/clip.png", { src: THUMB_ERROR });
    _testing.thumbCache.set("/clip.png?dim=96", { src: "thumbnail" });
    invalidatePreviewImage("/clip.png");
    expect(_testing.previewCache.has("/clip.png")).toBe(false);
    expect(_testing.thumbCache.get("/clip.png?dim=96")?.src).toBe("thumbnail");
    _testing.thumbCache.clear();
  });

  it.each([
    // Fractional centring, then a rendered width that differs from the calculated fit.
    [384, 533.334, 1440],
    [139, 588, 240],
    [384, 588, 1440],
    [580, 588, 2400],
  ])("keeps x=%i anchored on a centred %ipx image", (clientX, width, imageX) => {
    const { img } = renderImage(2880, 2160);
    const viewport = img.parentElement!;
    // The viewport has 14px padding. Only the fitted image has side margins.
    const left = (708 - width) / 2;
    viewport.getBoundingClientRect = () => new DOMRect(30, 50, 708, 428);
    img.getBoundingClientRect = () => new DOMRect(30 + left, 64, width, 400);
    Object.defineProperty(img, "offsetLeft", {
      get: () => (img.style.width === "2880px" ? 14 : Math.round(left)),
    });
    Object.defineProperty(img, "offsetTop", { value: 14 });
    Object.defineProperties(viewport, {
      scrollWidth: { value: 2908 },
      scrollHeight: { value: 2188 },
      clientWidth: { value: 693 },
      clientHeight: { value: 413 },
    });
    fireEvent.click(img, { clientX, clientY: 264 });
    expect(viewport.scrollLeft).toBe(14 + imageX - (clientX - 30));
    expect(viewport.scrollTop).toBe(14 + 1080 - 214);
  });

  it("still zooms on click after a drag and a return to Fit", () => {
    const { img, container } = renderImage(3840, 2160);
    const viewport = container.querySelector(".preview-image__viewport") as HTMLElement;
    fireEvent.click(img, { clientX: 100, clientY: 100 });
    Object.defineProperty(viewport, "scrollWidth", { value: 3840, configurable: true });
    Object.defineProperty(viewport, "clientWidth", { value: 680, configurable: true });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(viewport, { clientX: 200, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(viewport, { pointerId: 1 });
    fireEvent.click(img);
    expect(img.style.width).toBe("3840px");
    fireEvent.click(screen.getByRole("radio", { name: "Fit" }));
    Object.defineProperty(viewport, "scrollWidth", { value: 680, configurable: true });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 100, clientY: 100, pointerId: 2 });
    fireEvent.pointerUp(viewport, { pointerId: 2 });
    fireEvent.click(img, { clientX: 100, clientY: 100 });
    expect(img.style.width).toBe("3840px");
  });

  it("does not capture the pointer for a plain click", () => {
    const { img, container } = renderImage(1280, 6000);
    const viewport = container.querySelector(".preview-image__viewport") as HTMLElement;
    Object.defineProperty(viewport, "scrollHeight", { value: 3200, configurable: true });
    Object.defineProperty(viewport, "clientHeight", { value: 400, configurable: true });
    const capture = vi.fn();
    viewport.setPointerCapture = capture;
    fireEvent.pointerDown(viewport, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    expect(capture).not.toHaveBeenCalled();
    fireEvent.pointerMove(viewport, { clientX: 100, clientY: 160, pointerId: 1 });
    expect(capture).toHaveBeenCalledWith(1);
    fireEvent.pointerUp(viewport, { pointerId: 1 });
    expect(img).toBeInTheDocument();
  });

  it("does not offer a zoom that would change nothing", () => {
    // 300 x 2000 opens at fit-width: 300 px fits in 680, so that is already 100%.
    const { img } = renderImage(300, 2000);
    expect(img.style.width).toBe("300px");
    expect(img.className).not.toContain("preview-panel__image--zoomable");
  });
});
