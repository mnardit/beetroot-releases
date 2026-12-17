/** How the preview sizes an image. `scale` 1 is the actual size. */
export type ImageZoom = { mode: "fit" } | { mode: "fit-width" } | { mode: "scale"; scale: number };

export interface Size {
  width: number;
  height: number;
}

/** Images up to this size (both sides, px) are small enough to offer a 4x view. */
const TINY_IMAGE_PX = 64;
/** An image this many times taller than wide opens at the viewport width, from the top. */
const TALL_IMAGE_RATIO = 2.5;

export function isTinyImage(image: Size): boolean {
  return image.width <= TINY_IMAGE_PX && image.height <= TINY_IMAGE_PX;
}

export function isTallImage(image: Size): boolean {
  return image.width > 0 && image.height / image.width >= TALL_IMAGE_RATIO;
}

/** The whole image inside the viewport. Never larger than the actual size. */
export function fitScale(image: Size, viewport: Size): number {
  if (image.width <= 0 || image.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return 1;
  }
  return Math.min(1, viewport.width / image.width, viewport.height / image.height);
}

/** The image as wide as the viewport, never larger than the actual size. */
export function fitWidthScale(image: Size, viewport: Size): number {
  if (image.width <= 0 || viewport.width <= 0) return 1;
  return Math.min(1, viewport.width / image.width);
}

/** The first view of an image: tall images fit the width and start at the top. */
export function defaultZoom(image: Size): ImageZoom {
  return isTallImage(image) ? { mode: "fit-width" } : { mode: "fit" };
}

export function resolveScale(zoom: ImageZoom, image: Size, viewport: Size): number {
  if (zoom.mode === "fit") return fitScale(image, viewport);
  if (zoom.mode === "fit-width") return fitWidthScale(image, viewport);
  return zoom.scale;
}

/** A click on a fitted image zooms in: to the actual size, or 4x for a tiny image. */
export function clickZoomScale(image: Size): number {
  return isTinyImage(image) ? 4 : 1;
}

/**
 * Scroll position that keeps an image point under the same viewport point after a zoom.
 * `point` is in image pixels, `at` in viewport pixels; `offset` is where the image starts in
 * the scrolled content (padding, or the centring margin of a small image).
 */
export function anchoredScroll(
  point: { x: number; y: number },
  at: { x: number; y: number },
  scale: number,
  offset: { x: number; y: number },
  content: Size,
  viewport: Size,
): { left: number; top: number } {
  return clampScroll(
    offset.x + point.x * scale - at.x,
    offset.y + point.y * scale - at.y,
    content,
    viewport,
  );
}

/** Keep a scroll position inside the content: no blank area past any edge. */
export function clampScroll(
  left: number,
  top: number,
  content: Size,
  viewport: Size,
): { left: number; top: number } {
  const maxLeft = Math.max(0, content.width - viewport.width);
  const maxTop = Math.max(0, content.height - viewport.height);
  return {
    left: Math.round(Math.min(maxLeft, Math.max(0, left))),
    top: Math.round(Math.min(maxTop, Math.max(0, top))),
  };
}
