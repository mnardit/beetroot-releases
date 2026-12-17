import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useDatabase } from "../useDatabase";
import { dbSaveImageItem } from "../../lib/tauri";

// Mock db module
const mockUpsertItem = vi.fn().mockResolvedValue(undefined);
const mockPruneOldItems = vi.fn().mockResolvedValue(undefined);
const mockToggleStar = vi.fn().mockResolvedValue(undefined);
const mockTouchItem = vi.fn().mockResolvedValue(undefined);
const mockUpdateNote = vi.fn().mockResolvedValue(undefined);
const mockDeleteOlderThan = vi.fn().mockResolvedValue(0);

vi.mock("../../lib/db", () => ({
  upsertItem: (...args: unknown[]) => mockUpsertItem(...args),
  pruneOldItems: (...args: unknown[]) => mockPruneOldItems(...args),
  toggleStar: (...args: unknown[]) => mockToggleStar(...args),
  touchItem: (...args: unknown[]) => mockTouchItem(...args),
  updateNote: (...args: unknown[]) => mockUpdateNote(...args),
  deleteOlderThan: (...args: unknown[]) => mockDeleteOlderThan(...args),
}));

vi.mock("../../lib/tauri", () => ({
  dbSaveImageItem: vi.fn().mockResolvedValue(undefined),
}));

describe("useDatabase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["text", "image"])(
    "does not submit %s persistence when capture expires during hashing",
    async (kind) => {
      let release!: (value: ArrayBuffer) => void;
      const digest = vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(
        () =>
          new Promise<ArrayBuffer>((resolve) => {
            release = resolve;
          }),
      );
      const { result } = renderHook(() => useDatabase(500));
      let current = true;
      const pending =
        kind === "text"
          ? result.current.addItem("captured", undefined, undefined, undefined, () => current)
          : result.current.addImageItem("captured-image", undefined, undefined, () => current);
      current = false;
      try {
        await act(async () => {
          release(new ArrayBuffer(32));
          await pending;
        });
        expect(mockUpsertItem).not.toHaveBeenCalled();
        expect(dbSaveImageItem).not.toHaveBeenCalled();
        expect(mockPruneOldItems).not.toHaveBeenCalled();
        expect(result.current.refreshKey).toBe(0);
      } finally {
        digest.mockRestore();
      }
    },
  );

  it("returns refreshKey starting at 0", () => {
    const { result } = renderHook(() => useDatabase(500));
    expect(result.current.refreshKey).toBe(0);
  });

  it("addItem calls db.upsertItem and bumps refreshKey", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.addItem("  test content  ");
    });

    // Content is now stored verbatim (no trim) — code blocks / markdown
    // indentation / trailing newlines round-trip exactly.
    expect(mockUpsertItem).toHaveBeenCalledWith(
      "  test content  ",
      expect.any(String),
      undefined,
      undefined,
      undefined,
    );
    expect(result.current.refreshKey).toBe(keyBefore + 1);
  });

  it("addItem skips empty strings", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.addItem("   ");
    });

    expect(mockUpsertItem).not.toHaveBeenCalled();
    expect(result.current.refreshKey).toBe(keyBefore);
  });

  it("starItem calls db.toggleStar and bumps refreshKey", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.starItem(1, true);
    });

    expect(mockToggleStar).toHaveBeenCalledWith(1, true);
    expect(result.current.refreshKey).toBe(keyBefore + 1);
  });

  it("touchItem calls db.touchItem and bumps refreshKey", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.touchItem(1);
    });

    expect(mockTouchItem).toHaveBeenCalledWith(1);
    expect(result.current.refreshKey).toBe(keyBefore + 1);
  });

  it("updateNote calls db.updateNote and bumps refreshKey", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.updateNote(1, "my note");
    });

    expect(mockUpdateNote).toHaveBeenCalledWith(1, "my note");
    expect(result.current.refreshKey).toBe(keyBefore + 1);
  });

  it("addImageItem saves image and upserts, bumps refreshKey", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.addImageItem("base64data");
    });

    expect(dbSaveImageItem).toHaveBeenCalledWith(
      "base64data",
      expect.any(String), // hash
      undefined,
      undefined,
    );
    expect(result.current.refreshKey).toBe(keyBefore + 1);
  });

  it("addImageItem skips empty base64", async () => {
    const { result } = renderHook(() => useDatabase(500));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.addImageItem("");
    });

    expect(dbSaveImageItem).not.toHaveBeenCalled();
    expect(result.current.refreshKey).toBe(keyBefore);
  });

  it("calls onError when addItem fails", async () => {
    const onError = vi.fn();
    mockUpsertItem.mockRejectedValueOnce(new Error("DB locked"));

    const { result } = renderHook(() => useDatabase(500, onError));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    const keyBefore = result.current.refreshKey;

    await act(async () => {
      await result.current.addItem("fail");
    });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining("DB locked"));
    // refreshKey should NOT bump on error
    expect(result.current.refreshKey).toBe(keyBefore);
  });

  it("calls onError and re-throws when starItem fails", async () => {
    const onError = vi.fn();
    mockToggleStar.mockRejectedValueOnce(new Error("star failed"));

    const { result } = renderHook(() => useDatabase(500, onError));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    await act(async () => {
      await expect(result.current.starItem(1, true)).rejects.toThrow("star failed");
    });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining("star failed"));
  });

  it("calls onError when touchItem fails", async () => {
    const onError = vi.fn();
    mockTouchItem.mockRejectedValueOnce(new Error("touch failed"));

    const { result } = renderHook(() => useDatabase(500, onError));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    await act(async () => {
      await result.current.touchItem(1);
    });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining("touch failed"));
  });

  it("calls onError when updateNote fails", async () => {
    const onError = vi.fn();
    mockUpdateNote.mockRejectedValueOnce(new Error("note failed"));

    const { result } = renderHook(() => useDatabase(500, onError));

    await vi.waitFor(() => {
      expect(result.current.refreshKey).toBeGreaterThanOrEqual(0);
    });

    await act(async () => {
      await result.current.updateNote(1, "test");
    });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining("note failed"));
  });
});
