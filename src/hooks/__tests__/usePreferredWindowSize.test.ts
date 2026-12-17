import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { usePreferredWindowSize, PREFERRED_SIZE_KEY } from "../usePreferredWindowSize";

describe("usePreferredWindowSize", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke).mockClear();
  });

  it("gives the saved size back to the show path on start", () => {
    localStorage.setItem(PREFERRED_SIZE_KEY, JSON.stringify({ width: 900, height: 700 }));
    renderHook(() => usePreferredWindowSize());
    expect(invoke).toHaveBeenCalledWith("set_preferred_window_size", { width: 900, height: 700 });
  });

  it("ignores the old default only when importing the legacy position", () => {
    const size = { width: 680, height: 480 };
    localStorage.setItem("beetroot_window_pos", JSON.stringify({ x: 10, y: 20, ...size }));
    renderHook(() => usePreferredWindowSize());
    expect(invoke).not.toHaveBeenCalledWith("set_preferred_window_size", expect.anything());
    expect(localStorage.getItem(PREFERRED_SIZE_KEY)).toBe("null");

    localStorage.setItem(PREFERRED_SIZE_KEY, JSON.stringify(size));
    renderHook(() => usePreferredWindowSize());
    expect(invoke).toHaveBeenCalledWith("set_preferred_window_size", size);
  });

  it("adopts the size saved with the window position once", () => {
    localStorage.setItem(
      "beetroot_window_pos",
      JSON.stringify({ x: 10, y: 20, width: 600, height: 400 }),
    );
    renderHook(() => usePreferredWindowSize());
    expect(invoke).toHaveBeenCalledWith("set_preferred_window_size", { width: 600, height: 400 });
    expect(JSON.parse(localStorage.getItem(PREFERRED_SIZE_KEY)!)).toEqual({
      width: 600,
      height: 400,
    });
  });

  it("a fresh install never adopts a size the app fitted later", () => {
    renderHook(() => usePreferredWindowSize());
    // The position hook saves the automatic fit of the first show.
    localStorage.setItem(
      "beetroot_window_pos",
      JSON.stringify({ x: 10, y: 20, width: 614, height: 408 }),
    );
    renderHook(() => usePreferredWindowSize());
    expect(invoke).not.toHaveBeenCalledWith("set_preferred_window_size", expect.anything());
  });

  it("sends nothing without a saved size or with a broken one", () => {
    renderHook(() => usePreferredWindowSize());
    localStorage.setItem(PREFERRED_SIZE_KEY, '{"width":-1,"height":"x"}');
    renderHook(() => usePreferredWindowSize());
    expect(invoke).not.toHaveBeenCalledWith("set_preferred_window_size", expect.anything());
  });

  it("saves a size the user chose", async () => {
    let handler: ((e: { payload: { width: number; height: number } }) => void) | undefined;
    vi.mocked(listen).mockImplementationOnce(async (_name, cb) => {
      handler = cb as typeof handler;
      return () => {};
    });
    renderHook(() => usePreferredWindowSize());
    expect(listen).toHaveBeenCalledWith("preferred-window-size", expect.any(Function));
    handler!({ payload: { width: 1024, height: 720 } });
    expect(JSON.parse(localStorage.getItem(PREFERRED_SIZE_KEY)!)).toEqual({
      width: 1024,
      height: 720,
    });
  });
});
