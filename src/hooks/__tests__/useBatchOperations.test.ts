import { afterEach, describe, it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { renderHook, act } from "@testing-library/react";
import { useBatchOperations } from "../useBatchOperations";
import { defaultSettings, makeEntry } from "../../test/fixtures";

describe("batch auto-paste", () => {
  afterEach(() => {
    delete window.__beetrootPopup;
    vi.clearAllMocks();
  });

  it.each(["pasted", "copied", "reopened", "stale", "stale write", "injection failure"])(
    "uses only the original popup target and handles its hide (%s)",
    async (outcome) => {
      window.__beetrootPopup = 7;
      const hideGenerationRef = { current: 0 };
      const showInfo = vi.fn();
      const showError = vi.fn();
      const onCopied = vi.fn();
      const filtered = [makeEntry(1)];
      const { result } = renderHook(() =>
        useBatchOperations({
          filtered,
          settings: defaultSettings(),
          hideGenerationRef,
          deleteClips: vi.fn(),
          showInfo,
          onCopied,
          showError,
          t: (key) => key,
        }),
      );
      act(() => result.current.handleToggleMultiSelect(1));
      vi.mocked(invoke).mockResolvedValueOnce(filtered[0]);
      if (outcome.startsWith("stale")) {
        vi.mocked(invoke).mockImplementationOnce(async () => {
          window.__beetrootPopup = 9;
          if (outcome === "stale write") throw new Error("Stale paste request");
          return 42;
        });
      } else {
        vi.mocked(invoke).mockResolvedValueOnce(42);
        vi.mocked(invoke).mockImplementationOnce(async () => {
          hideGenerationRef.current++;
          window.__beetrootPopup = outcome === "reopened" ? 9 : 8;
          if (outcome === "injection failure") throw new Error("SendInput failed");
          return { status: outcome === "pasted" ? "pasted" : "copied" };
        });
      }
      await act(async () => result.current.handleBatchCopy("\n"));
      if (outcome.startsWith("stale")) expect(invoke).toHaveBeenCalledTimes(2);
      else
        expect(invoke).toHaveBeenCalledWith("paste_selected_item", { generation: 7, sequence: 42 });
      expect(result.current.multiSelected.size).toBe(
        outcome === "pasted" || outcome === "copied" ? 0 : 1,
      );
      if (outcome === "injection failure")
        expect(showError).toHaveBeenCalledExactlyOnceWith("toast.pasteFailed");
      else expect(showError).not.toHaveBeenCalled();
      expect(onCopied).toHaveBeenCalledTimes(outcome === "copied" ? 1 : 0);
      expect(showInfo).toHaveBeenCalledTimes(outcome === "pasted" ? 1 : 0);
    },
  );
});

describe("useBatchOperations handleBatchDelete", () => {
  it.each([true, false])(
    "stages every selected image in one operation (success %s)",
    async (success) => {
      const items = Array.from({ length: 25 }, (_, i) =>
        makeEntry(i + 1, { content_type: "image", image_path: "/images/" + i + ".png" }),
      );
      const deleteClips = vi.fn().mockResolvedValue(success);
      const { result } = renderHook(() =>
        useBatchOperations({
          filtered: items,
          deleteClips,
          showInfo: vi.fn(),
          showError: vi.fn(),
          t: (key) => key,
        }),
      );
      const ids = items.map((item) => item.id);
      act(() => result.current.setMultiSelected(new Set(ids)));
      await act(async () => result.current.handleBatchDelete());
      expect(deleteClips).toHaveBeenCalledExactlyOnceWith(ids);
      expect([...result.current.multiSelected]).toEqual(success ? [] : ids);
    },
  );

  it("leaves clips hidden by the filter alone and keeps them selected", async () => {
    const deleteClips = vi.fn().mockResolvedValue(true);
    const deps = {
      deleteClips,
      showInfo: vi.fn(),
      showError: vi.fn(),
      t: (key: string) => key,
    };
    const both = [makeEntry(1), makeEntry(2)];
    const { result, rerender } = renderHook(
      ({ filtered }) => useBatchOperations({ ...deps, filtered }),
      { initialProps: { filtered: both } },
    );
    act(() => result.current.handleToggleMultiSelect(1));
    act(() => result.current.handleToggleMultiSelect(2));

    rerender({ filtered: [both[0]] });
    expect([...result.current.multiSelected]).toEqual([1]);
    rerender({ filtered: both });
    expect(result.current.multiSelected.size).toBe(2);

    rerender({ filtered: [both[0]] });
    await act(async () => result.current.handleBatchDelete());
    expect(deleteClips).toHaveBeenCalledWith([1]);
    rerender({ filtered: both });
    expect([...result.current.multiSelected]).toEqual([2]);
  });
});
