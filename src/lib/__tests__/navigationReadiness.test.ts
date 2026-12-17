import { describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import script from "../../../src-tauri/src/navigation-dispatch.js?raw";

function harness() {
  const invoke = vi.fn().mockResolvedValue(undefined);
  const host: Record<string, unknown> = { __beetrootPopup: 7, __TAURI_INTERNALS__: { invoke } };
  const dispatch = runInNewContext(`${script}\ndispatchNoFocusNavigation`, { window: host }) as (
    handler: string,
    action: string,
    vk: number,
    generation: number,
    retry: boolean,
    escape?: number,
  ) => void;
  return { host, invoke, dispatch };
}

describe("no-focus navigation readiness", () => {
  it.each([
    ["__beetrootNav", "down", 0x28],
    ["__beetrootAction", "space", 0x20],
    ["__beetrootAction", "enter", 0x0d],
  ] as const)(
    "hands missing %s/%s back to the native generation guard once",
    (handler, action, vk) => {
      const { host, invoke, dispatch } = harness();
      dispatch(handler, action, vk, 7, true);
      expect(invoke).toHaveBeenCalledExactlyOnceWith("retry_no_focus_navigation", {
        vk,
        generation: 7,
      });
      const ready = vi.fn();
      host[handler] = ready;
      // The native retry re-enters its main-thread active/generation guard before this eval.
      dispatch(handler, action, vk, 7, false);
      expect(ready).toHaveBeenCalledExactlyOnceWith(action);
      expect(invoke).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [0x1000045, "ê"],
    [0x20, "^"],
    [0x1000053, "^s"],
    [0x100004c, "ł"],
  ] as const)("retries the exact search text for %i (%s)", (vk, text) => {
    const { invoke, dispatch } = harness();
    dispatch("__beetrootAction", "search:" + text, vk, 7, true);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("retry_no_focus_navigation", {
      vk,
      generation: 7,
      text,
    });
    dispatch("__beetrootAction", "search:" + text, vk, 7, false);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("delivers ready navigation immediately without a duplicate retry", () => {
    const { host, invoke, dispatch } = harness();
    const ready = vi.fn();
    host.__beetrootNav = ready;
    dispatch("__beetrootNav", "down", 0x28, 7, true);
    expect(ready).toHaveBeenCalledExactlyOnceWith("down");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not retry again when readiness is still absent at the bounded handoff", () => {
    const { invoke, dispatch } = harness();
    dispatch("__beetrootNav", "down", 0x28, 7, false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not duplicate an action when an installed handler throws", () => {
    const { host, invoke, dispatch } = harness();
    host.__beetrootAction = () => {
      throw new Error("handler failed");
    };
    dispatch("__beetrootAction", "enter", 0x0d, 7, true);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("confirm_no_focus", {
      generation: 7,
      enterDone: true,
    });
  });

  it.each([undefined, 8])("ignores Enter settling after a change to popup %s", async (next) => {
    const { host, invoke, dispatch } = harness();
    let finish!: () => void;
    host.__beetrootAction = () => new Promise<void>((resolve) => (finish = resolve));
    dispatch("__beetrootAction", "enter", 0x0d, 7, true);
    host.__beetrootPopup = next;
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each(["rejected", "missing", "retry failed"])(
    "settles Enter once when the handler is %s",
    async (failure) => {
      const { host, invoke, dispatch } = harness();
      if (failure === "rejected") host.__beetrootAction = () => Promise.reject(new Error("paste"));
      if (failure === "retry failed") invoke.mockRejectedValueOnce(new Error("retry"));
      dispatch("__beetrootAction", "enter", 0x0d, 7, failure !== "missing");
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenLastCalledWith("confirm_no_focus", {
          generation: 7,
          enterDone: true,
        }),
      );
      expect(invoke).toHaveBeenCalledTimes(failure === "retry failed" ? 2 : 1);
    },
  );

  it("resumes interception only after Enter settles in a still-open popup", async () => {
    const { host, invoke, dispatch } = harness();
    let finish!: () => void;
    host.__beetrootAction = () => new Promise<void>((resolve) => (finish = resolve));
    dispatch("__beetrootAction", "enter", 0x0d, 7, true);
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledExactlyOnceWith("confirm_no_focus", {
        generation: 7,
        enterDone: true,
      }),
    );
  });
});

describe("no-focus delete acknowledgement", () => {
  it("acknowledges the staged delete only after it succeeds", async () => {
    const { host, invoke, dispatch } = harness();
    let finish!: (ok: boolean) => void;
    host.__beetrootAction = () => new Promise<boolean>((resolve) => (finish = resolve));
    dispatch("__beetrootAction", "delete", 0x300, 7, true);
    expect(invoke).not.toHaveBeenCalled();
    finish(true);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledExactlyOnceWith("confirm_no_focus", {
        generation: 7,
        deleteDone: true,
      }),
    );
  });

  it.each(["missing", "ignored", "failed", "rejected", "threw", "stale"])(
    "clears a %s delete without granting undo",
    async (mode) => {
      const { host, invoke, dispatch } = harness();
      if (mode === "stale") host.__beetrootPopup = 9;
      if (mode !== "missing")
        host.__beetrootAction = () => {
          if (mode === "threw") throw new Error("failed");
          if (mode === "rejected") return Promise.reject(new Error("failed"));
          return mode === "ignored" ? undefined : false;
        };
      dispatch("__beetrootAction", "delete", 0x300, 7, false);
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenCalledExactlyOnceWith("confirm_no_focus", {
          generation: 7,
          deleteDone: false,
        }),
      );
    },
  );
});

describe("no-focus Escape", () => {
  it.each([undefined, 9])(
    "keeps a stale action out of popup %s and guards Escape natively",
    (id) => {
      const { host, invoke, dispatch } = harness();
      const action = vi.fn();
      host.__beetrootAction = action;
      host.__beetrootPopup = id;
      dispatch("__beetrootAction", "enter", 0x0d, 7, true);
      dispatch("__beetrootAction", "escape", 0x1b, 7, true, 42);
      expect(action).not.toHaveBeenCalled();
      expect(invoke).toHaveBeenCalledExactlyOnceWith("hide_window", { generation: 7 });
    },
  );

  it("goes to the page first and does not hide when the page handles it", () => {
    const { host, invoke, dispatch } = harness();
    const ready = vi.fn();
    host.__beetrootAction = ready;
    dispatch("__beetrootAction", "escape", 0x1b, 7, true, 42);
    expect(ready).toHaveBeenCalledExactlyOnceWith("escape");
    expect(invoke).toHaveBeenCalledExactlyOnceWith("confirm_no_focus", {
      generation: 7,
      escape: 42,
    });
  });

  it("hides the window when the page still cannot take it after the retry", () => {
    const { invoke, dispatch } = harness();
    dispatch("__beetrootAction", "escape", 0x1b, 7, false);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("hide_window", { generation: 7 });
  });

  it("hides the window when the page handler throws", () => {
    const { host, invoke, dispatch } = harness();
    host.__beetrootAction = () => {
      throw new Error("handler failed");
    };
    dispatch("__beetrootAction", "escape", 0x1b, 7, true, 42);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("hide_window", { generation: 7 });
  });
});
