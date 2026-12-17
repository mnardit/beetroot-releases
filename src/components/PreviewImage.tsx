import { inlineStep } from "../lib/direction";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { IconAlertCircle, IconLoader2, IconZoomIn, IconZoomOut } from "@tabler/icons-react";
import { invalidatePreviewImage, THUMB_ERROR, useImageThumb } from "../hooks/useImageThumb";
import { useNoFocusView } from "../hooks/useKeyboardNav";
import { useTranslation } from "../lib/i18n";
import {
  anchoredScroll,
  clickZoomScale,
  defaultZoom,
  isTallImage,
  isTinyImage,
  fitScale,
  resolveScale,
  type ImageZoom,
  type Size,
} from "../lib/image-view";
import { Tooltip } from "./Tooltip";

interface PreviewImageProps {
  noFocusKeys?: boolean;
  imagePath: string;
  onRetry: () => void;
  onOpenInViewer?: () => void;
  viewerShortcut?: boolean;
  alt: string;
  /** Called with the actual size once the image has loaded. */
  onSize?: (size: Size) => void;
}

/** Movement (px) after which a press on the image is a drag, not a click. */
const DRAG_THRESHOLD = 4;
const MAX_SCALE = 4;
const PAN_STEP = 40;

/**
 * Image viewer of the preview: fits the whole image by default, opens tall images at the
 * viewport width from the top, zooms around the clicked point and pans by dragging.
 */
export function PreviewImage({
  noFocusKeys,
  imagePath,
  onRetry,
  onOpenInViewer,
  viewerShortcut,
  alt,
  onSize,
}: PreviewImageProps) {
  const t = useTranslation();
  const src = useImageThumb(imagePath);
  const [decodeFailed, setDecodeFailed] = useState(false);
  const failed = src === THUMB_ERROR || decodeFailed;
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<Size | null>(null);
  useNoFocusView(viewerShortcut ? "image-viewer" : "image", !!noFocusKeys && !!natural && !failed);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<ImageZoom | null>(null);
  /** Image point to keep under the viewport point after the next zoom. */
  const anchorRef = useRef<{ point: { x: number; y: number }; at: { x: number; y: number } }>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number; moved: boolean }>(null);
  const suppressClickRef = useRef(false);
  const beforeClick = useRef<{ zoom: ImageZoom; left: number; top: number }>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setViewport({ width: rect.width, height: rect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const current: ImageZoom = zoom ?? (natural ? defaultZoom(natural) : { mode: "fit" });
  const scale = natural ? resolveScale(current, natural, viewport) : 1;
  // Compared with the scale shown now: a narrow tall image at fit-width may already be at
  // its click zoom, and then a click would change nothing.
  const canZoomIn = natural ? scale < clickZoomScale(natural) : false;

  const handleLoaded = useCallback(
    (img: HTMLImageElement) => {
      if (img.naturalWidth <= 0) return;
      const size = { width: img.naturalWidth, height: img.naturalHeight };
      setNatural((prev) =>
        prev && prev.width === size.width && prev.height === size.height ? prev : size,
      );
      onSize?.(size);
    },
    [onSize],
  );

  // After a zoom, scroll so the anchored point stays where it was; otherwise start at the top.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    const img = imgRef.current;
    if (!el || !img) return;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor) return;
    const pos = anchoredScroll(
      anchor.point,
      anchor.at,
      scale,
      { x: img.offsetLeft, y: img.offsetTop },
      { width: el.scrollWidth, height: el.scrollHeight },
      { width: el.clientWidth, height: el.clientHeight },
    );
    el.scrollLeft = pos.left;
    el.scrollTop = pos.top;
  }, [scale]);

  /** Keep the image point under the cursor, or the viewport centre for toolbar zooms. */
  const zoomTo = useCallback(
    (next: ImageZoom, click?: React.MouseEvent<HTMLImageElement>) => {
      const el = viewportRef.current;
      const img = imgRef.current;
      if (el && img && natural && next.mode === "scale") {
        const view = el.getBoundingClientRect();
        const rect = img.getBoundingClientRect();
        const x = click?.clientX ?? view.left + el.clientWidth / 2;
        const y = click?.clientY ?? view.top + el.clientHeight / 2;
        // The rendered bounds include fractional centring margins, padding and any pan.
        if (rect.width && rect.height) {
          anchorRef.current = {
            point: {
              x: ((x - rect.left) / rect.width) * natural.width,
              y: ((y - rect.top) / rect.height) * natural.height,
            },
            at: { x: x - view.left, y: y - view.top },
          };
        }
      }
      setZoom(next);
    },
    [natural],
  );

  function handleClick(e: React.MouseEvent<HTMLImageElement>) {
    if (suppressClickRef.current) {
      // Only the click that ends a drag is skipped.
      suppressClickRef.current = false;
      return;
    }
    if (!natural) return;
    // Keep single-click zoom immediate. A double-click restores the original view.
    const el = viewportRef.current;
    if (onOpenInViewer && el) {
      if (e.detail === 2) return;
      beforeClick.current = { zoom: current, left: el.scrollLeft, top: el.scrollTop };
    }
    if (current.mode === "scale") {
      setZoom(defaultZoom(natural));
      return;
    }
    if (!canZoomIn) return;
    zoomTo({ mode: "scale", scale: clickZoomScale(natural) }, e);
  }

  function handleDoubleClick() {
    const saved = beforeClick.current;
    const el = viewportRef.current;
    if (saved && el) {
      flushSync(() => setZoom(saved.zoom));
      el.scrollLeft = saved.left;
      el.scrollTop = saved.top;
      beforeClick.current = null;
    }
    onOpenInViewer?.();
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = viewportRef.current;
    suppressClickRef.current = false;
    if (e.button !== 0 || !el) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
      moved: false,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const el = viewportRef.current;
    if (!drag || !el) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      // Capture only once it is a drag: a captured plain click would go to the viewport,
      // not to the image, and not toggle the zoom.
      el.setPointerCapture?.(e.pointerId);
    }
    drag.moved = true;
    // The browser keeps scroll positions inside the content.
    el.scrollLeft = drag.left - dx;
    el.scrollTop = drag.top - dy;
  }

  function handlePointerUp() {
    // A drag ends with a click on the image: it must not zoom.
    suppressClickRef.current = !!dragRef.current?.moved;
    dragRef.current = null;
  }

  const imgStyle: React.CSSProperties | undefined = natural
    ? { width: natural.width * scale, height: natural.height * scale }
    : undefined;
  const zoomed = current.mode !== "fit";
  const panning =
    zoomed &&
    natural &&
    (natural.width * scale > viewport.width || natural.height * scale > viewport.height);
  const percent = natural ? `${Math.round(scale * 100)}%` : "";
  const minimum = natural ? fitScale(natural, viewport) : 1;
  const options: { label: string; zoom: ImageZoom }[] = [
    { label: t("preview.fit"), zoom: { mode: "fit" } },
    { label: "100%", zoom: { mode: "scale", scale: 1 } },
  ];
  // Keep the existing shortcuts for unusually tall or tiny images.
  if (natural && isTallImage(natural)) {
    options.push({ label: t("preview.fitWidth"), zoom: { mode: "fit-width" } });
  }
  if (natural && isTinyImage(natural)) {
    options.push({ label: "4×", zoom: { mode: "scale", scale: MAX_SCALE } });
  }
  const selected = options.findIndex(({ zoom }) =>
    zoom.mode === "scale"
      ? current.mode === "scale" && current.scale === zoom.scale
      : current.mode === zoom.mode,
  );

  function handlePanKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!panning || e.target !== e.currentTarget || e.nativeEvent.isComposing || e.keyCode === 229)
      return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === "ArrowLeft") e.currentTarget.scrollLeft -= PAN_STEP;
    else if (e.key === "ArrowRight") e.currentTarget.scrollLeft += PAN_STEP;
    else if (e.key === "ArrowUp") e.currentTarget.scrollTop -= PAN_STEP;
    else if (e.key === "ArrowDown") e.currentTarget.scrollTop += PAN_STEP;
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  const canStepOut = !!natural && scale > minimum;
  const canStepIn = !!natural && scale < MAX_SCALE;
  function stepZoom(increase: boolean) {
    if (!(increase ? canStepIn : canStepOut)) return;
    const next = increase ? scale * 2 : scale / 2;
    if (next <= minimum) setZoom({ mode: "fit" });
    else zoomTo({ mode: "scale", scale: Math.min(MAX_SCALE, next) });
  }

  return (
    <div className="preview-image" data-viewer-shortcut={viewerShortcut || undefined}>
      <div
        ref={viewportRef}
        className={`preview-image__viewport${panning ? " preview-image__viewport--pan" : ""}`}
        role="group"
        tabIndex={0}
        aria-label={[t("item.type.image"), percent].filter(Boolean).join(", ")}
        onKeyDown={handlePanKey}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {failed ? (
          <div className="preview-image__state" role="alert">
            <IconAlertCircle aria-hidden="true" />
            {t("preview.failed")}
            <button
              type="button"
              className="bar-button"
              onClick={() => {
                invalidatePreviewImage(imagePath);
                onRetry();
              }}
            >
              {t("error.retry")}
            </button>
          </div>
        ) : (
          !natural && (
            <div className="preview-image__state" role="status">
              <IconLoader2 className="icon-spin" aria-hidden="true" />
              {t("preview.loading")}
            </div>
          )
        )}
        {src && !failed && (
          <img
            ref={(img) => {
              imgRef.current = img;
              // A cached image can finish loading before React attaches onLoad.
              if (img?.complete && img.naturalWidth > 0 && !natural) handleLoaded(img);
            }}
            src={src}
            alt={alt}
            draggable={false}
            hidden={!natural}
            className={`preview-panel__image${zoomed ? " preview-panel__image--zoomed" : canZoomIn ? " preview-panel__image--zoomable" : ""}${scale > 1 ? " preview-panel__image--over" : ""}`}
            style={imgStyle}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            onLoad={(e) => handleLoaded(e.currentTarget)}
            onError={() => setDecodeFailed(true)}
          />
        )}
      </div>
      <div
        className="popup-bar preview-image__controls"
        role="toolbar"
        aria-label={t("preview.zoom")}
      >
        <div
          className="preview-image__segments"
          role="radiogroup"
          aria-label={t("preview.scale")}
          onKeyDown={(e) => {
            const step = inlineStep(e.key);
            if (!step || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.stopPropagation();
            e.preventDefault();
            const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
            const index = buttons.indexOf(e.target as HTMLButtonElement);
            const next = (index + step + buttons.length) % buttons.length;
            buttons[next].focus();
            buttons[next].click();
          }}
        >
          {options.map(({ label, zoom }, index) => (
            <Tooltip
              key={label}
              text={zoom.mode === "scale" && zoom.scale === 1 ? t("preview.actualSize") : label}
              shortcut={natural && zoom.mode === "fit" ? "0" : undefined}
              describe={zoom.mode === "scale" && zoom.scale === 1}
            >
              <button
                type="button"
                className="preview-image__segment"
                role="radio"
                aria-checked={!!natural && index === selected}
                tabIndex={natural && index === Math.max(0, selected) ? 0 : -1}
                data-zoom={zoom.mode === "fit" ? "zoom-fit" : undefined}
                disabled={!natural}
                onClick={() => {
                  zoomTo(zoom);
                  if (zoom.mode === "fit-width") viewportRef.current?.scrollTo?.({ top: 0 });
                }}
              >
                {label}
              </button>
            </Tooltip>
          ))}
        </div>
        <Tooltip text={t("preview.zoomOut")} shortcut={canStepOut ? "-" : undefined}>
          <button
            type="button"
            className="bar-button bar-button--ghost preview-image__step"
            aria-label={t("preview.zoomOut")}
            data-zoom="zoom-out"
            disabled={!natural}
            aria-disabled={!canStepOut}
            onClick={() => stepZoom(false)}
          >
            <IconZoomOut aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip text={t("preview.zoomIn")} shortcut={canStepIn ? "+" : undefined}>
          <button
            type="button"
            className="bar-button bar-button--ghost preview-image__step"
            aria-label={t("preview.zoomIn")}
            data-zoom="zoom-in"
            disabled={!natural}
            aria-disabled={!canStepIn}
            onClick={() => stepZoom(true)}
          >
            <IconZoomIn aria-hidden="true" />
          </button>
        </Tooltip>
        <span className="preview-image__scale tabular-nums" role="status">
          {percent}
        </span>
      </div>
    </div>
  );
}
