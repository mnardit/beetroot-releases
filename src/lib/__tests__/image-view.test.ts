import { describe, expect, it } from "vitest";
import {
  anchoredScroll,
  clampScroll,
  clickZoomScale,
  defaultZoom,
  fitScale,
  fitWidthScale,
  resolveScale,
} from "../image-view";

const viewport = { width: 640, height: 360 };

describe("image view", () => {
  it("fits both sides of a large image", () => {
    expect(fitScale({ width: 3840, height: 2160 }, viewport)).toBeCloseTo(1 / 6);
    // A square image is limited by the height, not the width.
    expect(fitScale({ width: 512, height: 512 }, viewport)).toBeCloseTo(360 / 512);
  });

  it("never enlarges a small image to fit", () => {
    expect(fitScale({ width: 16, height: 16 }, viewport)).toBe(1);
    expect(fitWidthScale({ width: 300, height: 2000 }, viewport)).toBe(1);
  });

  it("opens a tall image at the viewport width, other images fitted", () => {
    expect(defaultZoom({ width: 1280, height: 6000 })).toEqual({ mode: "fit-width" });
    expect(defaultZoom({ width: 3840, height: 2160 })).toEqual({ mode: "fit" });
    expect(resolveScale({ mode: "fit-width" }, { width: 1280, height: 6000 }, viewport)).toBe(0.5);
  });

  it("zooms a tiny image to 4x and others to the actual size", () => {
    expect(clickZoomScale({ width: 16, height: 16 })).toBe(4);
    expect(clickZoomScale({ width: 64, height: 64 })).toBe(4);
    expect(clickZoomScale({ width: 65, height: 16 })).toBe(1);
  });

  it("keeps the clicked image point under the pointer after a zoom", () => {
    // Point (1920, 1080) of a 4K image, clicked at viewport (320, 180), shown at 100%.
    const pos = anchoredScroll(
      { x: 1920, y: 1080 },
      { x: 320, y: 180 },
      1,
      { x: 12, y: 12 },
      { width: 3864, height: 2184 },
      viewport,
    );
    expect(pos).toEqual({ left: 1612, top: 912 });
  });

  it("does not scroll past the image edges", () => {
    expect(clampScroll(-50, 9999, { width: 1000, height: 800 }, viewport)).toEqual({
      left: 0,
      top: 440,
    });
    expect(clampScroll(30, 30, { width: 100, height: 100 }, viewport)).toEqual({ left: 0, top: 0 });
  });
});
