import { useEffect, useRef } from "react";
import { startMonitor, stopMonitor, MONITOR_UPDATE_EVENT } from "tauri-plugin-clipboard-api";
import { listen } from "@tauri-apps/api/event";
import { cacheWrapperSource } from "../lib/tauri";
import { resetSuppression } from "../lib/paste";
import { captureClipboard } from "../lib/clipboard-capture";
import { createLogger } from "../lib/log";
import type { TranslationKey } from "../lib/i18n";
import { cacheExePath } from "./useAppIcons";
import { rememberSourceExe } from "../lib/knownApps";
import { isExcludedApp } from "../lib/excludedApps";

const log = createLogger("clipboard");
// The plugin owns one watcher. Serialize start/stop across retries and React mounts.
let monitorLifecycle = Promise.resolve();

export function useClipboardMonitor(
  onNewText: (
    text: string,
    html?: string,
    sourceApp?: string,
    sourceTitle?: string,
    isCurrent?: () => boolean,
  ) => void,
  onNewImage: (
    base64: string,
    sourceApp?: string,
    sourceTitle?: string,
    isCurrent?: () => boolean,
  ) => void,
  paused = false,
  onWarning?: (key: TranslationKey) => void,
  excludedApps: string[] = [],
) {
  const textRef = useRef(onNewText);
  const imageRef = useRef(onNewImage);
  const warningRef = useRef(onWarning);
  const excludedRef = useRef(excludedApps);
  const pausedRef = useRef(paused);
  const pauseGeneration = useRef(0);
  const lastTextRef = useRef<{ value: string; at: number } | null>(null);
  const lastImageRef = useRef<{ value: string; at: number } | null>(null);
  /** Content of the last clip skipped because its app is excluded. */
  const excludedContentRef = useRef<string | null>(null);
  const suppressedSequence = useRef<number | null>(null);

  useEffect(() => {
    textRef.current = onNewText;
    imageRef.current = onNewImage;
    warningRef.current = onWarning;
    if (excludedRef.current !== excludedApps) {
      // Content skipped under the old list must not stay blocked once the app is allowed.
      if (excludedRef.current.join("\n").toLowerCase() !== excludedApps.join("\n").toLowerCase())
        excludedContentRef.current = null;
      excludedRef.current = excludedApps;
    }
    if (pausedRef.current !== paused) {
      pauseGeneration.current++;
      resetSuppression();
      suppressedSequence.current = null;
      lastTextRef.current = null;
      lastImageRef.current = null;
    }
    pausedRef.current = paused;
  });

  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    let unlisten: (() => void) | undefined;
    let ownsMonitor = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    async function capture(gen: number) {
      const pauseGen = pauseGeneration.current;
      const isCurrent = () =>
        !cancelled &&
        gen === generation &&
        !pausedRef.current &&
        pauseGen === pauseGeneration.current;
      if (!isCurrent()) return;
      const result = await captureClipboard(isCurrent);
      if (!result || !isCurrent()) return;
      if (suppressedSequence.current === result.sequence) return;
      if (result.suppress(result.sequence)) {
        suppressedSequence.current = result.sequence;
        return;
      }
      const source = result.source;
      // The source was read inside the same verified clipboard sequence as the content.
      // Checked before any warning, so an excluded app gets no toast either. Matches the
      // program file name; an unknown source is stored as before.
      const content = result.content;
      const value = !content
        ? null
        : content.kind === "text"
          ? content.value
          : `${content.value.length}:${content.value.slice(0, 256)}:${content.value.length > 320 ? content.value.slice(-64) : ""}`;
      const contentKey = content && value !== null ? `${content.kind}:${value}` : null;
      if (isExcludedApp(source?.exe_file, excludedRef.current)) {
        excludedContentRef.current = contentKey;
        return;
      }
      // An app that renders its clipboard data on demand hands it over when it closes. That
      // announces the same content again with no owner, credited to the window in front.
      if (!source?.has_owner && contentKey !== null && contentKey === excludedContentRef.current)
        return;
      if (contentKey !== null) excludedContentRef.current = null;
      if (result.warning) warningRef.current?.(result.warning);
      if (!content || value === null) return;
      const now = Date.now();
      const ref = content.kind === "text" ? lastTextRef : lastImageRef;
      if (ref.current?.value === value && now - ref.current.at < 500) return;
      ref.current = { value, at: now };
      if (source?.wrapper) {
        // Make the wrapper icon available before the new clip triggers an icon lookup.
        await cacheWrapperSource(source.wrapper).catch((error) =>
          log.warn("Could not cache wrapper source", error),
        );
        if (!isCurrent()) return;
      }
      if (source?.exe_name && source.exe_path) cacheExePath(source.exe_name, source.exe_path);
      if (source?.exe_name && source.exe_file) rememberSourceExe(source.exe_name, source.exe_file);
      if (content.kind === "text")
        textRef.current(content.value, content.html, source?.exe_name, source?.title, isCurrent);
      else imageRef.current(content.value, source?.exe_name, source?.title, isCurrent);
    }

    async function stopOwnedMonitor() {
      unlisten?.();
      unlisten = undefined;
      if (ownsMonitor) {
        ownsMonitor = false;
        await stopMonitor();
      }
    }

    function setup(attempt = 0) {
      const gen = ++generation;
      resetSuppression();
      suppressedSequence.current = null;
      lastTextRef.current = null;
      lastImageRef.current = null;
      unlisten?.();
      unlisten = undefined;
      monitorLifecycle = monitorLifecycle
        .then(async () => {
          await stopOwnedMonitor();
          if (cancelled || gen !== generation) return;
          const listener = await listen(MONITOR_UPDATE_EVENT, async (event) => {
            if (event.payload === "clipboard update") await capture(gen);
          });
          if (cancelled || gen !== generation) {
            listener();
            return;
          }
          unlisten = listener;
          ownsMonitor = true;
          await startMonitor();
          if (cancelled || gen !== generation) await stopOwnedMonitor();
        })
        .catch(async (error) => {
          await stopOwnedMonitor().catch((error) =>
            log.warn("Clipboard monitor stop failed", error),
          );
          if (cancelled || gen !== generation) return;
          generation++;
          log.warn("Clipboard monitor setup failed", error);
          if (attempt < 3) retryTimer = setTimeout(() => setup(attempt + 1), 1000 * 2 ** attempt);
        });
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible" || cancelled) return;
      clearTimeout(retryTimer);
      setup();
    }
    setup();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      resetSuppression();
      generation++;
      clearTimeout(retryTimer);
      unlisten?.();
      unlisten = undefined;
      monitorLifecycle = monitorLifecycle
        .then(stopOwnedMonitor)
        .catch((error) => log.warn("Clipboard monitor stop failed", error));
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);
}
