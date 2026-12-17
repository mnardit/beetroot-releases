/** Keys that scroll the open preview's content instead of moving through the list. */
export type PreviewScrollKey = "pageup" | "pagedown" | "home" | "end" | "left" | "right";

/** Share of the visible height that Page Up / Page Down scroll, keeping some context. */
const PAGE_SHARE = 0.9;
/** Pixels that Left / Right scroll a wide clip sideways. */
const SIDE_STEP = 48;

/** Scroll the preview content (the image viewport for images). False when nothing scrolled. */
export function scrollPreviewContent(key: PreviewScrollKey, root: ParentNode = document): boolean {
  const el =
    root.querySelector<HTMLElement>(".preview-image__viewport") ??
    root.querySelector<HTMLElement>(".preview-panel__body");
  if (!el) return false;
  const page = Math.max(1, el.clientHeight * PAGE_SHARE);
  switch (key) {
    case "pageup":
      el.scrollTop = Math.max(0, el.scrollTop - page);
      break;
    case "pagedown":
      el.scrollTop = el.scrollTop + page;
      break;
    case "home":
      el.scrollTop = 0;
      el.scrollLeft = 0;
      break;
    case "end":
      el.scrollTop = el.scrollHeight;
      break;
    case "left":
      el.scrollLeft = Math.max(0, el.scrollLeft - SIDE_STEP);
      break;
    case "right":
      el.scrollLeft = el.scrollLeft + SIDE_STEP;
      break;
  }
  return true;
}

/** Event that asks the open preview to move keyboard focus into its controls. */
export const PREVIEW_TAB_EVENT = "beetroot:preview-tab";
