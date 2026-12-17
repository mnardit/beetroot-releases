/** The text selected inside `root`, or "" when nothing there is selected. */
export function selectedTextIn(root: Element | null): string {
  const selection = window.getSelection();
  if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) return "";
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return "";
  return selection.toString();
}

export function ownsTextUndo(target: EventTarget | null): boolean {
  // Pinned mode focuses search on show. An untouched empty search has no edits,
  // but clearing a typed query can itself be undone in WebView2.
  if (target instanceof HTMLInputElement && target.classList.contains("search-input")) {
    return target.value !== "" || !!document.queryCommandEnabled?.("undo");
  }
  return (
    target instanceof HTMLElement &&
    !!target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')
  );
}

/** Replace the selection and notify React just as a typed edit would. */
export function insertInputText(input: HTMLInputElement, key: string) {
  const start = input.selectionStart ?? 0;
  const text = input.value.slice(0, start) + key + input.value.slice(input.selectionEnd ?? start);
  // Use the native setter so React observes the change on the input event.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
  input.setSelectionRange(start + key.length, start + key.length);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
