import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { dbCommitDeletes, dbStageDelete, dbUndoDelete } from "../lib/tauri";
import type { TFunction } from "../lib/i18n";
import { useToast } from "./useToast";

const PINNED_LIMIT = 20;
const PINNED_LIFETIME = 10 * 60_000;
const RETRY_DELAY = 1000;
const MAX_RETRY_DELAY = 60_000;

interface PendingDelete {
  token: string;
  time: number;
  toast?: number;
  reserved?: boolean;
}

/** The stack holds one token per gesture. SQLite keeps the original clips and images. */
export function useDeleteHistory(
  pinned: boolean,
  refresh: () => void,
  t: TFunction,
  hideDuringDelete: (ids: number[]) => () => void,
) {
  const { showInfo, showError, dismiss } = useToast();
  const stack = useRef<PendingDelete[]>([]);
  const restored = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isPinned = useRef(pinned);
  // Preserve key order even if Ctrl+Z or hide arrives before the delete IPC returns.
  const queue = useRef(Promise.resolve());
  const pending = useRef<PendingDelete[]>([]);
  const dirty = useRef(false);
  const retry = useRef(new Set<string>());
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retryDelay = useRef(RETRY_DELAY);
  const mounted = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const syncUndo = useCallback(() => {
    setCanUndo(stack.current.length > 0 || pending.current.length > 0);
  }, []);

  const commit = useCallback(
    async function commit(entries: PendingDelete[], release: string[] = []) {
      clearTimeout(retryTimer.current);
      for (const entry of entries) {
        if (entry.toast !== undefined) dismiss(entry.toast);
        retry.current.add(entry.token);
      }
      // Restored tokens release their history-limit exemption. SQLite only
      // deletes clips still marked pending for one of these gestures.
      for (const token of release) retry.current.add(token);
      if (!retry.current.size) return;
      try {
        await dbCommitDeletes([...retry.current]);
        retry.current.clear();
        retryDelay.current = RETRY_DELAY;
      } catch {
        if (!mounted.current) return;
        retryTimer.current = setTimeout(() => {
          queue.current = queue.current.then(() => commit([]));
        }, retryDelay.current);
        retryDelay.current = Math.min(MAX_RETRY_DELAY, retryDelay.current * 2);
      }
    },
    [dismiss],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(retryTimer.current);
    };
  }, []);

  const expire = useCallback(
    function expire() {
      clearTimeout(timer.current);
      if (!isPinned.current) return;
      const history = stack.current;
      const now = Date.now();
      let count = Math.max(0, history.length - PINNED_LIMIT);
      while (history[count] && history[count].time + PINNED_LIFETIME <= now) count++;
      if (count) {
        const expired = history.splice(0, count);
        syncUndo();
        queue.current = queue.current.then(() => commit(expired));
      }
      if (history.length) {
        timer.current = setTimeout(expire, history[0].time + PINNED_LIFETIME - now);
      }
    },
    [commit, syncUndo],
  );

  useEffect(() => {
    isPinned.current = pinned;
    expire();
    return () => clearTimeout(timer.current);
  }, [pinned, expire]);

  const finishSession = useCallback(() => {
    if (!dirty.current) return;
    const history = stack.current;
    const release = restored.current;
    stack.current = [];
    restored.current = [];
    pending.current = [];
    syncUndo();
    clearTimeout(timer.current);
    const next = stack.current;
    queue.current = queue.current.then(async () => {
      await commit(history, release);
      if (stack.current === next && !next.length && !pending.current.length && !retry.current.size)
        dirty.current = false;
    });
    return queue.current;
  }, [commit, syncUndo]);

  const undo = useCallback(
    (token?: string) => {
      const history = stack.current;
      const reservations = restored.current;
      // Bind each keypress to its gesture now, before a failed stage can expose an older one.
      const target = [...history, ...pending.current].reverse().find((entry) => !entry.reserved);
      if (!target || (token && token !== target.token)) return false;
      target.reserved = true;
      queue.current = queue.current.then(async () => {
        if (history === stack.current) expire();
        let index = history.indexOf(target);
        while (index >= 0) {
          const [entry] = history.splice(index, 1);
          syncUndo();
          try {
            const count = await dbUndoDelete(entry.token);
            if (count) reservations.push(entry.token);
            if (entry.toast !== undefined) dismiss(entry.toast);
            // A re-copy may already have made every clip in this gesture visible.
            if (!count && !token) {
              index = Math.min(index, history.length) - 1;
              if (history[index]?.reserved) return;
              continue;
            }
            refresh();
            if (count && history === stack.current) {
              showInfo(t(count === 1 ? "toast.restoredClip" : "toast.restoredItems", { count }));
            }
          } catch (e) {
            entry.reserved = false;
            history.splice(index, 0, entry);
            syncUndo();
            if (history === stack.current) expire();
            showError(String(e));
          }
          return;
        }
      });
      return true;
    },
    [dismiss, expire, refresh, showError, showInfo, t, syncUndo],
  );

  const deleteClips = useCallback(
    (ids: number[], confirmedTagged?: number[]) => {
      const history = stack.current;
      const entry: PendingDelete = { token: crypto.randomUUID(), time: Date.now() };
      const finish = hideDuringDelete(ids);
      dirty.current = true;
      pending.current.push(entry);
      // Publish the undo view before even a fast stage can finish and release
      // the hook's pending delete. Only the view owns the matching cleanup.
      flushSync(syncUndo);
      const result = queue.current.then(async () => {
        try {
          await dbStageDelete(ids, entry.token, confirmedTagged);
          const previous = history[history.length - 1];
          if (previous?.toast !== undefined) {
            dismiss(previous.toast);
            previous.toast = undefined;
          }
          history.push(entry);
          if (history === stack.current) {
            expire();
            if (history[history.length - 1] === entry) {
              entry.toast = showInfo(
                t(ids.length === 1 ? "deleted" : "toast.deletedItems", { count: ids.length }),
                {
                  label: t("undo"),
                  shortcut: "Ctrl+Z",
                  onClick: () => undo(entry.token),
                },
              );
            }
          }
          return true;
        } catch (e) {
          showError(String(e));
          return false;
        } finally {
          finish();
          if (history === stack.current) pending.current.shift();
          syncUndo();
          refresh();
        }
      });
      queue.current = result.then(() => {});
      return result;
    },
    [dismiss, expire, refresh, showError, showInfo, t, undo, hideDuringDelete, syncUndo],
  );

  return { deleteClips, undo, finishSession, canUndo };
}
