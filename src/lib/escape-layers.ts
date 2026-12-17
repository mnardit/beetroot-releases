import { useEffect, useRef } from "react";

/**
 * Layers that close on Escape and live inside a component (the preview's More menu,
 * Settings). The app's single Escape entry point closes the most recent one first.
 */
const layers: (() => void)[] = [];

/** Register `close` as the top layer; returns the function that removes it. */
export function pushEscapeLayer(close: () => void): () => void {
  layers.push(close);
  return () => {
    const index = layers.lastIndexOf(close);
    if (index >= 0) layers.splice(index, 1);
  };
}

/** Close the top registered layer. False when there is none. */
export function closeTopEscapeLayer(): boolean {
  const close = layers[layers.length - 1];
  if (!close) return false;
  close();
  return true;
}

/** While `active`, Escape from the app's entry point runs `close` (its latest version). */
export function useEscapeLayer(active: boolean, close: () => void): void {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    if (!active) return;
    return pushEscapeLayer(() => closeRef.current());
  }, [active]);
}
