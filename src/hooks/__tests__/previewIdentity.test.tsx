import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup, act } from "@testing-library/react";
import { useRef, useState } from "react";
import { useKeyboardNav } from "../useKeyboardNav";
import { useClipboardActions } from "../useClipboardActions";
import { dbGetItem } from "../../lib/tauri";
import { defaultSettings, makeEntry } from "../../test/fixtures";
import type { ClipboardEntry } from "../../types/clipboard";

vi.mock("../../lib/tauri", () => ({
  hideWindow: vi.fn().mockResolvedValue(undefined),
  dbGetItem: vi.fn(),
  showInExplorer: vi.fn(),
  showCopyOverlay: vi.fn(),
  ocrImage: vi.fn(),
}));
vi.mock("../../lib/paste", () => ({ pasteItem: vi.fn(), copyToClipboard: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ isVisible: vi.fn().mockResolvedValue(true) }),
}));

afterEach(() => {
  cleanup();
  delete window.__beetrootAction;
  delete window.__beetrootNav;
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("preview identity", () => {
  it("shows the latest requested clip when loads finish out of order", async () => {
    const slow = deferred<ClipboardEntry>();
    const fast = deferred<ClipboardEntry>();
    vi.mocked(dbGetItem).mockImplementation((id) => (id === 2 ? slow.promise : fast.promise));
    const { result } = renderHook(() => {
      const [previewItem, setPreviewItem] = useState<ClipboardEntry | null>(null);
      const previewSeqRef = useRef(0);
      const previewTargetRef = useRef<number | null>(null);
      const actions = useClipboardActions({
        settings: defaultSettings(),
        addItem: vi.fn(),
        starItem: vi.fn(),
        touchItem: vi.fn(),
        previewItem,
        transformItem: null,
        setPreviewItem,
        setTransformItem: vi.fn(),
        setContextMenu: vi.fn(),
        showError: vi.fn(),
        showInfo: vi.fn(),
        t: (key: string) => key,
        previewSeqRef,
        previewTargetRef,
      });
      return { actions, previewItem, previewTargetRef };
    });
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = result.current.actions.handlePreviewNavigate(makeEntry(2));
      second = result.current.actions.handlePreviewNavigate(makeEntry(3));
    });
    await act(async () => {
      fast.resolve(makeEntry(3, { content: "three" }));
      await second;
    });
    await act(async () => {
      slow.resolve(makeEntry(2, { content: "two" }));
      await first;
    });
    expect(result.current.previewItem?.id).toBe(3);
    expect(result.current.previewTargetRef.current).toBe(3);
  });

  it("sends Enter and Ctrl+C in the preview to the previewed clip, not the list selection", () => {
    const onSelect = vi.fn();
    const onCopy = vi.fn();
    const onPreviewAction = vi.fn();
    renderHook(() =>
      useKeyboardNav({
        items: [makeEntry(1), makeEntry(2), makeEntry(3)],
        selectedIndex: 0,
        setSelectedIndex: vi.fn(),
        onSelect,
        onCopy,
        onDelete: vi.fn(),
        onStar: vi.fn(),
        hasActiveOverlayRef: { current: true },
        isPreviewOpenRef: { current: true },
        previewIdRef: { current: 2 },
        onPreviewAction,
      }),
    );
    act(() => {
      window.__beetrootAction?.("enter");
      window.__beetrootAction?.("copy");
      window.__beetrootAction?.("star");
    });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onCopy).not.toHaveBeenCalled();
    expect(onPreviewAction.mock.calls).toEqual([["enter"], ["copy"], ["star"]]);
  });

  it("moves to the neighbour of the previewed clip after the list selection was reset", () => {
    const setSelectedIndex = vi.fn();
    const onPreviewNavigate = vi.fn();
    const items = [makeEntry(1), makeEntry(2), makeEntry(3), makeEntry(4)];
    renderHook(() =>
      useKeyboardNav({
        items,
        selectedIndex: 0,
        setSelectedIndex,
        onSelect: vi.fn(),
        onDelete: vi.fn(),
        onStar: vi.fn(),
        hasActiveOverlayRef: { current: true },
        isPreviewOpenRef: { current: true },
        previewIdRef: { current: 3 },
        onPreviewNavigate,
      }),
    );
    act(() => window.__beetrootNav?.("down"));
    expect(setSelectedIndex).toHaveBeenCalledWith(3);
    expect(onPreviewNavigate).toHaveBeenCalledWith(items[3]);
  });
});
