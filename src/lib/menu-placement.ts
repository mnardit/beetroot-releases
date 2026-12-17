interface MenuPlacement {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
}

/** Gap (px) between the menu and its button, and the margin kept from the window edge. */
const GAP = 4;
const EDGE = 8;

/**
 * Place a menu under its button, or above it when it does not fit below and there is more
 * room above. The menu scrolls inside `maxHeight`, so it is never cut off by the window.
 */
export function placeMenu(
  anchor: { top: number; bottom: number; right: number },
  menuHeight: number,
  viewport: { width: number; height: number },
): MenuPlacement {
  const right = Math.max(EDGE, viewport.width - anchor.right);
  const below = viewport.height - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  if (menuHeight <= below || below >= above) {
    return { top: anchor.bottom + GAP, right, maxHeight: Math.max(0, below) };
  }
  return { bottom: viewport.height - anchor.top + GAP, right, maxHeight: Math.max(0, above) };
}
