import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  pasteSelectedItem,
  writePasteClipboard,
  registerPlainTextHotkey,
  unregisterPlainTextHotkey,
} from "../lib/tauri";
import { readTextForPaste } from "../lib/clipboard-capture";
import { withClipboard } from "../lib/paste";
import { createLogger } from "../lib/log";
import type { AppSettings } from "../lib/settings";

const log = createLogger("plainTextHotkey");

export function usePlainTextHotkey(settings: AppSettings, mainHotkeyReady = true) {
  const hotkeyRef = useRef("");

  useEffect(() => {
    if (!mainHotkeyReady) return;
    const hotkey = settings.plainTextHotkey;
    const prev = hotkeyRef.current;

    // Unregister previous hotkey if it changed
    if (prev && prev !== hotkey) {
      unregisterPlainTextHotkey(prev).catch((e) =>
        log.warn("failed to unregister plain text hotkey", e),
      );
    }

    hotkeyRef.current = hotkey;

    if (!hotkey) return;

    // Register the hotkey in Rust (layout-aware via Windows API)
    registerPlainTextHotkey(hotkey).catch((e) =>
      log.warn("failed to register plain text hotkey", e),
    );

    // Listen for the "plain-text-paste" event emitted by the Rust hotkey handler
    let latest = 0;
    const unlisten = listen<{ requestId: number; sequence: number }>(
      "plain-text-paste",
      async ({ payload }) => {
        const { requestId, sequence } = payload;
        if (requestId <= latest) return;
        latest = requestId;
        try {
          const clip = await readTextForPaste(sequence);
          if (!clip || latest !== requestId) return;
          await withClipboard(async (write) => {
            if (latest !== requestId) return;
            // Do not strip private clipboard markers even when the text is unchanged.
            const expected = clip.rewritable
              ? await write(() =>
                  writePasteClipboard({ requestId, sourceSequence: sequence, text: clip.text }),
                )
              : sequence;
            if (latest === requestId) await pasteSelectedItem({ requestId }, expected);
          });
        } catch (e) {
          log.warn("plain text paste failed", e);
        }
      },
    );

    return () => {
      latest = Infinity;
      unregisterPlainTextHotkey(hotkey).catch((e) =>
        log.warn("failed to unregister plain text hotkey", e),
      );
      unlisten.then((fn_) => fn_()).catch(() => {});
    };
  }, [settings.plainTextHotkey, mainHotkeyReady]);
}
