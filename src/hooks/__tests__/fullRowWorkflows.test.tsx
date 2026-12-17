import { useState } from "react";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { useDeleteHistory } from "../useDeleteHistory";
import { useDatabase } from "../useDatabase";
import { useClipboardActions } from "../useClipboardActions";
import { useBatchOperations } from "../useBatchOperations";
import { ContextMenu } from "../../components/ContextMenu";
import { pasteItem, copyToClipboard } from "../../lib/paste";
import { defaultSettings, makeEntry } from "../../test/fixtures";
import type { ClipboardEntry } from "../../types/clipboard";
import type { AIConfig } from "../../lib/openai";

vi.mock("../../lib/paste", () => ({
  pasteItem: vi.fn().mockResolvedValue(undefined),
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
}));

const full = makeEntry(1, {
  content: "  long document\n".repeat(100),
  html_content: "<pre>complete rich document</pre>",
  note: "keep this note",
  starred: true,
  created_at: "2025-01-02 03:04:05",
  last_used: "2025-06-07 08:09:10",
  source_app: "Editor",
  source_title: "Original document",
});
const preview = { ...full, content: full.content.slice(0, 200), html_content: null };
const second = makeEntry(2, { content: "second full document ".repeat(60) });
const image = makeEntry(3, {
  content_type: "image",
  image_path: "/images/a.png",
  note: "image note",
  starred: true,
});
const aiConfig: AIConfig = {
  provider: "local",
  hasKey: { openai: false, gemini: false, anthropic: false, deepseek: false },
  openaiModel: "gpt-6-luna",
  geminiModel: "gemini-3.5-flash-lite",
  anthropicModel: "claude-haiku-5-5",
  deepseekModel: "deepseek-flash",
  localEndpoint: "http://127.0.0.1:1234",
  localModel: "fixture",
};

function setup(filtered: ClipboardEntry[] = [preview]) {
  const showInfo = vi.fn();
  const showError = vi.fn();
  const hook = renderHook(() => {
    const db = useDatabase(0, showError);
    const [previewItem, setPreviewItem] = useState<ClipboardEntry | null>(null);
    const [transformItem, setTransformItem] = useState<ClipboardEntry | null>(null);
    const history = useDeleteHistory(
      false,
      db.bump,
      (key) => key,
      () => () => {},
    );
    const deps = {
      deleteClips: history.deleteClips,
      ...db,
      settings: defaultSettings({ pasteMode: "copy" }),
      previewItem,
      transformItem,
      setPreviewItem,
      setTransformItem,
      setContextMenu: vi.fn(),
      showInfo,
      showError,
      t: (key: string) => key,
    };
    return {
      ...db,
      ...useClipboardActions(deps),
      ...history,
      batch: useBatchOperations({ ...deps, filtered }),
      previewItem,
      transformItem,
      setPreviewItem,
      setTransformItem,
    };
  });
  return { ...hook, showInfo, showError };
}

describe("full-row consuming workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "db_get_item") {
        const row = [full, second, image].find((row) => row.id === (args as { id: number }).id);
        if (!row) throw new Error("Row not found");
        return row;
      }
      if (command === "db_undo_delete") return 1;
      return undefined;
    });
  });

  it.each(["single", "batch"])(
    "%s delete and undo leave image bytes and full rows in storage",
    async (mode) => {
      const { result } = setup([preview, image]);
      const ids = mode === "single" ? [3] : [1, 3];
      act(() => result.current.batch.setMultiSelected(new Set(ids)));
      await act(async () => {
        if (mode === "single") await result.current.deleteClips(ids);
        else await result.current.batch.handleBatchDelete();
      });
      expect(invoke).toHaveBeenCalledWith("db_stage_delete", { ids, token: expect.any(String) });
      const token = (
        vi.mocked(invoke).mock.calls.find(([name]) => name === "db_stage_delete")![1] as {
          token: string;
        }
      ).token;
      await act(async () => {
        result.current.undo();
      });
      expect(invoke).toHaveBeenCalledWith("db_undo_delete", { token });
      await act(async () => {
        await result.current.finishSession();
      });
      expect(invoke).toHaveBeenCalledWith("db_commit_deletes", { tokens: [token] });
      expect(invoke).not.toHaveBeenCalledWith("db_get_item", expect.anything());
      expect(invoke).not.toHaveBeenCalledWith("read_image_base64", expect.anything());
    },
  );

  it("new image capture persists bytes and row in one IPC operation", async () => {
    const { result } = setup();
    await act(async () => {
      await result.current.addImageItem("image-snapshot", "Editor", "Image");
    });
    expect(invoke).toHaveBeenCalledWith("db_save_image_item", {
      base64Data: "image-snapshot",
      contentHash: expect.any(String),
      sourceApp: "Editor",
      sourceTitle: "Image",
    });
    expect(invoke).not.toHaveBeenCalledWith("save_image", expect.anything());
    expect(invoke).not.toHaveBeenCalledWith("db_upsert_image_item", expect.anything());
  });

  it("batch copy loads full text, keeps display order and reports the skipped image", async () => {
    const { result, showInfo } = setup([
      preview,
      image,
      { ...second, content: second.content.slice(0, 200) },
    ]);
    act(() => [2, 3, 1].forEach((id) => result.current.batch.handleToggleMultiSelect(id)));
    await act(async () => {
      await result.current.batch.handleBatchCopy("\n---\n");
    });
    expect(pasteItem).toHaveBeenCalledWith(
      expect.objectContaining({ content: full.content + "\n---\n" + second.content }),
      false,
      "plain",
      expect.any(Function),
      0,
    );
    expect(showInfo).toHaveBeenCalledWith("toast.copiedItemsSkipped");
    expect(result.current.batch.multiSelected.size).toBe(0);
  });

  it("batch copy does not partially consume when a later row is missing", async () => {
    const { result, showError, showInfo } = setup([preview, makeEntry(99)]);
    act(() => [1, 99].forEach((id) => result.current.batch.handleToggleMultiSelect(id)));
    await act(async () => {
      await result.current.batch.handleBatchCopy("\n");
    });
    expect(invoke).toHaveBeenCalledWith("db_get_item", { id: 1 });
    expect(invoke).toHaveBeenCalledWith("db_get_item", { id: 99 });
    expect(invoke).not.toHaveBeenCalledWith("db_stage_delete", expect.anything());
    expect(pasteItem).not.toHaveBeenCalled();
    expect(showInfo).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalledWith("toast.loadFailed");
    expect([...result.current.batch.multiSelected]).toEqual([1, 99]);
  });

  it.each(["handleSelect", "handleCopyToClipboard"] as const)(
    "%s consumes full content and HTML",
    async (action) => {
      const { result } = setup();
      await act(async () => {
        await result.current[action](preview);
      });
      if (action === "handleSelect")
        expect(pasteItem).toHaveBeenCalledWith(full, false, "plain", expect.any(Function), 0);
      else expect(copyToClipboard).toHaveBeenCalledWith(full, "plain");
    },
  );

  it.each(["handleSelect", "handleCopyToClipboard", "handleTransform", "batchCopy"] as const)(
    "%s aborts rather than consuming a preview on load failure",
    async (action) => {
      vi.mocked(invoke).mockRejectedValue(new Error("Row unavailable"));
      const { result, showError, showInfo } = setup();
      act(() => result.current.batch.handleToggleMultiSelect(1));
      await act(async () => {
        if (action === "batchCopy") await result.current.batch.handleBatchCopy("\n");
        else await result.current[action](preview);
      });
      expect(pasteItem).not.toHaveBeenCalled();
      expect(copyToClipboard).not.toHaveBeenCalled();
      expect(result.current.transformItem).toBeNull();
      expect(invoke).not.toHaveBeenCalledWith("db_touch_item", expect.anything());
      expect(showInfo).not.toHaveBeenCalled();
      expect(showError).toHaveBeenCalledWith("toast.loadFailed");
      expect(result.current.batch.multiSelected.has(1)).toBe(true);
    },
  );

  it.each(["preview", "transform"] as const)(
    "%s reopens on the first action after an external close",
    async (overlay) => {
      const { result } = setup();
      const open = () =>
        overlay === "preview"
          ? result.current.handlePreview(preview)
          : result.current.handleTransform(preview);
      const current = () =>
        overlay === "preview" ? result.current.previewItem : result.current.transformItem;
      await act(async () => {
        await open();
      });
      expect(current()).toEqual(full);
      act(() => {
        if (overlay === "preview") result.current.setPreviewItem(null);
        else result.current.setTransformItem(null);
      });
      await act(async () => {
        await open();
      });
      expect(current()).toEqual(full);
      await act(async () => {
        await open();
      });
      expect(current()).toBeNull();
    },
  );

  it.each([false, true])("quick AI uses only full content (load fails: %s)", async (fails) => {
    if (fails) vi.mocked(invoke).mockRejectedValue(new Error("Row unavailable"));
    const submitJob = vi.fn().mockResolvedValue(7);
    const onError = vi.fn();
    const { container } = render(
      <ContextMenu
        x={0}
        y={0}
        item={preview}
        onClose={vi.fn()}
        onStar={vi.fn()}
        onDelete={vi.fn()}
        onPreview={vi.fn()}
        onError={onError}
        quickAccessPrompts={[
          { id: "fixture", name: "Summarize", prompt: "Summarize", quickAccess: true },
        ]}
        aiConfig={aiConfig}
        submitJob={submitJob}
      />,
    );
    fireEvent.click(
      Array.from(container.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("Summarize"),
      )!,
    );
    await waitFor(() => {
      if (fails) expect(onError).toHaveBeenCalled();
      else
        expect(submitJob).toHaveBeenCalledWith(
          expect.objectContaining({ inputText: full.content }),
        );
    });
    if (fails) expect(submitJob).not.toHaveBeenCalled();
  });
});
