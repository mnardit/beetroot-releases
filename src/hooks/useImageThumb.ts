import { useState, useEffect, useMemo } from "react";
import { readImageBase64, readImageThumbnail, type ImageThumbnail } from "../lib/tauri";
import { THUMB_CACHE_MAX } from "../lib/constants";

type CachedImage = ImageThumbnail | { src: string; width?: never; height?: never };

const thumbCache = new Map<string, CachedImage>();
/** Single-entry cache for full-size preview — preview is one-at-a-time, no need for LRU. */
const previewCache = new Map<string, CachedImage>();

/** Module-level pending loads — shared across all component instances, never cancelled */
const pendingLoads = new Map<string, Promise<CachedImage>>();

/** Test-only handles. Do not use from production code. */
export const _testing = { thumbCache, previewCache, pendingLoads };

function thumbCacheSet(key: string, value: CachedImage) {
  if (thumbCache.has(key)) thumbCache.delete(key);
  if (thumbCache.size >= THUMB_CACHE_MAX) {
    const oldest = thumbCache.keys().next().value;
    if (oldest !== undefined) thumbCache.delete(oldest);
  }
  thumbCache.set(key, value);
}

function previewCacheSet(key: string, value: CachedImage) {
  // Single-entry: drop everything before adding new
  previewCache.clear();
  previewCache.set(key, value);
}

/** Retry a failed read or decode without evicting any list thumbnails. */
export function invalidatePreviewImage(imagePath: string) {
  previewCache.delete(imagePath);
}

export const THUMB_ERROR = "__error__";

/**
 * Cache key encodes both path and maxDim so list thumbnails and full-size
 * previews are stored independently.
 */
function cacheKey(imagePath: string, maxDim: number | null, maxHeight?: number): string {
  return maxDim !== null
    ? `${imagePath}?dim=${maxDim}${maxHeight ? `x${maxHeight}` : ""}`
    : imagePath;
}

function getCached(key: string, isFullSize: boolean): CachedImage | undefined {
  return isFullSize ? previewCache.get(key) : thumbCache.get(key);
}

function setCached(key: string, value: CachedImage, isFullSize: boolean) {
  if (isFullSize) {
    previewCacheSet(key, value);
  } else {
    thumbCacheSet(key, value);
  }
}

/** Start loading an image (or join an existing load). Always completes, never cancelled. */
function loadImage(
  imagePath: string,
  maxDim: number | null,
  maxHeight?: number,
): Promise<CachedImage> {
  const key = cacheKey(imagePath, maxDim, maxHeight);
  // Another instance may have finished between render and this effect.
  const cached = getCached(key, maxDim === null);
  if (cached) return Promise.resolve(cached);
  const existing = pendingLoads.get(key);
  if (existing) return existing;

  const isFullSize = maxDim === null;
  const fetchFn = isFullSize
    ? readImageBase64(imagePath).then((b64) => ({ src: `data:image/png;base64,${b64}` }))
    : readImageThumbnail(imagePath, maxDim, maxHeight);

  const promise = fetchFn
    .then((image) => {
      setCached(key, image, isFullSize);
      return image;
    })
    .catch(() => {
      const error = { src: THUMB_ERROR };
      setCached(key, error, isFullSize);
      return error;
    })
    .finally(() => {
      pendingLoads.delete(key);
    });

  pendingLoads.set(key, promise);
  return promise;
}

/**
 * Load and cache an image for display.
 *
 * @param imagePath  Path to the image file, or `null` for no-op.
 * @param maxDim     If provided, the image is downscaled via the backend
 *                   `read_image_thumbnail` command (PNG, aspect-ratio preserved).
 *                   Stored in 100-entry LRU `thumbCache`.
 *                   Pass `null` (default) to load the full-resolution image via
 *                   `read_image_base64` — stored in single-entry `previewCache`
 *                   (preview is one-at-a-time so larger cache wastes heap).
 */
export function useImageThumb(imagePath: string | null, maxDim: number | null = null) {
  return useCachedImage(imagePath, maxDim)?.src ?? null;
}

export function useListThumbnail(imagePath: string | null, slotWidth = 48) {
  // Wait for the list probe so the first request also uses the right crop.
  return useCachedImage(slotWidth ? imagePath : null, slotWidth * 2, 64);
}

function useCachedImage(imagePath: string | null, maxDim: number | null, maxHeight?: number) {
  const isFullSize = maxDim === null;
  const key = imagePath ? cacheKey(imagePath, maxDim, maxHeight) : null;

  // Get cached value synchronously (no effect needed for cached values)
  const cachedValue = useMemo(
    () => (key ? (getCached(key, isFullSize) ?? null) : null),
    [key, isFullSize],
  );

  // asyncImage is keyed by the cache key it was loaded for. When the image
  // path changes (e.g. virtualized row reuse, preview navigation) the stale
  // src is gated out until the new key's load resolves — without this, the
  // hook briefly returned the previous image while the new one loaded.
  const [asyncImage, setAsyncImage] = useState<{ key: string; image: CachedImage } | null>(null);

  useEffect(() => {
    // Skip if no path or already cached
    if (!imagePath || !key || cachedValue) return;

    let mounted = true;

    loadImage(imagePath, maxDim, maxHeight).then((result) => {
      if (mounted) setAsyncImage({ key, image: result });
    });

    return () => {
      mounted = false;
    };
  }, [imagePath, key, maxDim, maxHeight, cachedValue]);

  // Return cached value if available, otherwise the async-loaded value
  // ONLY if it matches the current key (prevents flashing the previous image).
  return cachedValue ?? (asyncImage && asyncImage.key === key ? asyncImage.image : null);
}
