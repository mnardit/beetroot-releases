import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbCommitDeletes, dbStageDelete, dbUndoDelete } from "../../lib/tauri";
import { useDeleteHistory } from "../useDeleteHistory";

vi.mock("../../lib/tauri", () => ({
  dbStageDelete: vi.fn(),
  dbUndoDelete: vi.fn(),
  dbCommitDeletes: vi.fn(),
}));
const showInfo = vi.fn();
const showError = vi.fn();
const dismiss = vi.fn();
vi.mock("../useToast", () => ({ useToast: () => ({ showInfo, showError, dismiss }) }));

function setup(pinned = false) {
  const refresh = vi.fn();
  const finish = vi.fn();
  const hide = vi.fn(() => finish);
  const hook = renderHook((mode) => useDeleteHistory(mode, refresh, (key) => key, hide), {
    initialProps: pinned,
  });
  return { ...hook, refresh, finish };
}
const token = (index: number) => vi.mocked(dbStageDelete).mock.calls[index][1];

describe("delete history", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(dbStageDelete).mockResolvedValue(undefined);
    vi.mocked(dbUndoDelete).mockResolvedValue(1);
    vi.mocked(dbCommitDeletes).mockResolvedValue(undefined);
    showInfo.mockReturnValue(1);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("replaces the toast but keeps each action available newest first until hide", async () => {
    const { result } = setup();
    await result.current.deleteClips([1, 2]);
    await result.current.deleteClips([3]);
    expect(dismiss).toHaveBeenCalledWith(1);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(dbCommitDeletes).not.toHaveBeenCalled();
    vi.mocked(dbUndoDelete).mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await act(async () => {
      result.current.undo();
      result.current.undo();
    });
    expect(dbUndoDelete).toHaveBeenNthCalledWith(1, token(1));
    expect(dbUndoDelete).toHaveBeenNthCalledWith(2, token(0));
    expect(showInfo).toHaveBeenCalledWith("toast.restoredItems");
    expect(result.current.undo()).toBe(false);
  });

  it("does not undo an earlier gesture when the requested delete fails to stage", async () => {
    const { result } = setup();
    await result.current.deleteClips([1]);
    vi.mocked(dbStageDelete).mockRejectedValueOnce("locked");
    await act(async () => {
      const pending = result.current.deleteClips([2]);
      expect(result.current.undo()).toBe(true);
      expect(await pending).toBe(false);
    });
    expect(dbUndoDelete).not.toHaveBeenCalled();
    await act(async () => {
      expect(result.current.undo()).toBe(true);
    });
    expect(dbUndoDelete).toHaveBeenCalledExactlyOnceWith(token(0));
  });

  it("reserves separate pending deletes for consecutive Undo requests", async () => {
    const { result } = setup();
    await result.current.deleteClips([1]);
    vi.mocked(dbStageDelete).mockRejectedValueOnce("locked");
    await act(async () => {
      const second = result.current.deleteClips([2]);
      const third = result.current.deleteClips([3]);
      result.current.undo();
      result.current.undo();
      await Promise.all([second, third]);
    });
    expect(dbUndoDelete).toHaveBeenCalledExactlyOnceWith(token(2));
    expect(result.current.canUndo).toBe(true);
  });

  it("skips an already recaptured clip when walking back through the session", async () => {
    const { result } = setup();
    await result.current.deleteClips([1]);
    await result.current.deleteClips([2]);
    vi.mocked(dbUndoDelete).mockResolvedValueOnce(0);
    await act(async () => {
      result.current.undo();
    });
    expect(dbUndoDelete).toHaveBeenNthCalledWith(1, token(1));
    expect(dbUndoDelete).toHaveBeenNthCalledWith(2, token(0));
    expect(showInfo).toHaveBeenLastCalledWith("toast.restoredClip");
  });

  it("orders immediate undo, hide and a new session around pending writes", async () => {
    const { result } = setup();
    const first = result.current.deleteClips([1]);
    result.current.undo();
    const second = result.current.deleteClips([2]);
    result.current.finishSession();
    expect(result.current.undo()).toBe(false);
    const third = result.current.deleteClips([3]);
    await Promise.all([first, second, third]);
    expect(dbUndoDelete).toHaveBeenCalledExactlyOnceWith(token(0));
    expect(dbCommitDeletes).toHaveBeenCalledExactlyOnceWith([token(1), token(0)]);
    expect(showInfo).toHaveBeenCalledTimes(1);
    await act(async () => {
      result.current.undo();
    });
    expect(dbUndoDelete).toHaveBeenLastCalledWith(token(2));
  });

  it("retries failed finalisation on the next session boundary without a hidden toast", async () => {
    const { result } = setup();
    await result.current.deleteClips([1]);
    vi.mocked(dbCommitDeletes).mockRejectedValueOnce("busy");
    await result.current.finishSession();
    expect(result.current.undo()).toBe(false);
    expect(showError).not.toHaveBeenCalled();
    await result.current.finishSession();
    expect(dbCommitDeletes).toHaveBeenNthCalledWith(2, [token(0)]);
  });

  it("backs off failed finalisation without reopening Undo or touching the next session", async () => {
    const { result } = setup();
    await result.current.deleteClips([1]);
    vi.mocked(dbCommitDeletes).mockRejectedValueOnce("busy").mockRejectedValueOnce("busy");
    await result.current.finishSession();
    expect(result.current.undo()).toBe(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(dbCommitDeletes).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(dbCommitDeletes).toHaveBeenNthCalledWith(2, [token(0)]);
    await result.current.deleteClips([2]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(dbCommitDeletes).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(dbCommitDeletes).toHaveBeenNthCalledWith(3, [token(0)]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dbCommitDeletes).toHaveBeenCalledTimes(3);
    await act(async () => {
      result.current.undo();
    });
    expect(dbUndoDelete).toHaveBeenCalledExactlyOnceWith(token(1));
    expect(result.current.undo()).toBe(false);
  });

  it("keeps the latest 20 pinned deletes, counting a whole batch as one", async () => {
    const { result } = setup(true);
    for (let i = 0; i < 20; i++) await result.current.deleteClips([2 * i, 2 * i + 1]);
    expect(dbCommitDeletes).not.toHaveBeenCalled();
    await result.current.deleteClips([40]);
    await vi.advanceTimersByTimeAsync(0);
    expect(dbCommitDeletes).toHaveBeenCalledExactlyOnceWith([token(0)]);
  });

  it("expires each pinned delete at ten minutes, even across a mode change", async () => {
    const { result, rerender } = setup(true);
    await result.current.deleteClips([1]);
    await vi.advanceTimersByTimeAsync(1000);
    await result.current.deleteClips([2]);
    await vi.advanceTimersByTimeAsync(599000);
    expect(dbCommitDeletes).toHaveBeenCalledExactlyOnceWith([token(0)]);
    rerender(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(dbCommitDeletes).toHaveBeenCalledTimes(1);
    rerender(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(dbCommitDeletes).toHaveBeenLastCalledWith([token(1)]);
  });

  it("does not finalise an undo already in flight at the pinned deadline", async () => {
    const { result } = setup(true);
    await result.current.deleteClips([1]);
    let resolve!: (count: number) => void;
    vi.mocked(dbUndoDelete).mockReturnValueOnce(
      new Promise<number>((done) => {
        resolve = done;
      }),
    );
    await vi.advanceTimersByTimeAsync(599999);
    result.current.undo();
    await vi.advanceTimersByTimeAsync(1);
    expect(dbCommitDeletes).not.toHaveBeenCalled();
    await act(async () => {
      resolve(1);
    });
    expect(showInfo).toHaveBeenCalledWith("toast.restoredClip");
  });

  it("refreshes on failure and retries a failed undo without losing the gesture", async () => {
    const { result, refresh, finish } = setup();
    vi.mocked(dbStageDelete).mockRejectedValueOnce("locked");
    expect(await result.current.deleteClips([1])).toBe(false);
    expect(finish).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    expect(showInfo).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledWith("locked");
    await result.current.deleteClips([2]);
    vi.mocked(dbUndoDelete).mockRejectedValueOnce("busy");
    await act(async () => {
      result.current.undo();
    });
    expect(showError).toHaveBeenCalledWith("busy");
    await act(async () => {
      result.current.undo();
    });
    expect(dbUndoDelete).toHaveBeenNthCalledWith(2, token(1));
  });
});
