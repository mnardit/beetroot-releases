# Frequently Asked Questions

Answers to the most common questions about Beetroot.

**Documentation scope:** Current source and the 1.6.8 GitHub installers. See the [documentation index](index.md).
**Last updated:** 2026-12-17

---

## General

**Q: Is Beetroot free?**
A: Yes. This source is available under [Apache 2.0](../../LICENSE), with personal and commercial use permitted under its terms. See [CONTRIBUTING.md](../../CONTRIBUTING.md) to participate.

**Q: Does Beetroot work on Windows 10?**
A: Yes. Windows 10 and Windows 11 are both supported. The Mica window effect is only available on Windows 11; Acrylic and Solid work on both.

**Q: Does Beetroot work on macOS or Linux?**
A: No. Beetroot is a Windows-only application.

**Q: How do I stop Beetroot from running?**
A: Right-click the system tray icon and select "Quit." To prevent it from starting with Windows, go to Settings > General and turn off Autostart.

**Q: How do I report a bug?**
A: Go to Settings > About and click "Report issue" to open a GitHub issue. Include what you were doing, what you expected, and what happened instead.

---

## Privacy and Security

**Q: Does Beetroot send my clipboard data anywhere?**
A: Beetroot stores history on your PC and has no sync service. When you request a cloud transform, Beetroot sends the selected clip’s full text or image, your prompt, a built-in instruction and model parameters to the chosen provider using your API key. It does not attach tags, notes, app details or other clips. See [PRIVACY.md](../../PRIVACY.md).

**Q: Does Beetroot capture passwords?**
A: Beetroot skips copies marked to exclude monitoring or Windows clipboard history. A restriction on cloud sync alone still allows local history. Without a marker or app exclusion, passwords can be saved. Local checks mask likely passwords and keys in the list and preview. **Reveal** shows the text in preview and lets you transform it. Copy and paste use the original stored text. Pause monitoring before copying anything you want to keep out of history. Monitoring resumes when Beetroot restarts.

**Q: Can I use Beetroot without an internet connection?**
A: History, search and tags work offline. Windows OCR works offline once you install a supported OCR language. Installation may need internet access. A downloaded model can run offline if your local server is configured for it. Cloud transforms, saved-key tests and standalone update checks need internet access.

**Q: How does Beetroot update?**
A: Standalone builds check [GitHub release metadata](https://github.com/mnardit/beetroot-releases/releases/latest/download/latest.json) after startup if enabled in Settings > General. You can check manually in Settings > About. Microsoft Store handles Store updates.

**Q: Where are my API keys stored?**
A: Windows Credential Manager stores a separate key per provider. On upgrade, an existing vault key takes priority over a legacy key. If migration fails, you can retry or discard the old key. Beetroot uses the saved key for transforms and key tests with that provider.

---

## Data

**Q: Where is my data stored?**
A: By default, in `%APPDATA%\com.beetroot.desktop\`. This includes a SQLite database file and an `images` folder. Settings > Data shows the actual selected location; WebView settings and API keys are stored separately.

**Q: Can I sync my clipboard history across computers?**
A: Beetroot has no sync service. Keep the database out of synced folders to avoid corruption. Windows clipboard history and other clipboard apps can keep or sync clips you paste or copy, including AI results, under their own settings.

**Q: Can I export my clipboard history?**
A: Quit Beetroot from the tray before copying your selected data folder, including the images and any database sidecars. See the [backup instructions](../../PRIVACY.md#exporting-clipboard-history). This does not export WebView settings or API keys.

**Q: What happens when I reach the history limit?**
A: The limit controls how many unprotected clips you see. Periodic cleanup removes the least recently used ones first and skips starred and tagged clips. For immediate removal, delete clips or use **Settings > Data > Clear history**.

**Q: How do I remove a clip from history?**
A: Press Alt+Delete or right-click > Delete. Undo is offered when restoration is available. This removes the entry from active history, not securely from every backup or recovery copy; see [retention and deletion](../../PRIVACY.md#4-retention-and-deletion).

**Q: How do I stop saving clips from one app?**
A: Right-click a clip from that app and choose **Don't save clips from …**, or add the app in Settings > General > **Don't save clips from**. You can pick an app already in your history or type its program file name, such as `app.exe`. This helps with voice input and tools that copy a lot. This list is stored in WebView `localStorage`, separately from history. Unknown sources can still be saved. Exclusion does not remove earlier clips.

---

## Features

**Q: Can I use multiple AI providers?**
A: You can configure keys for all providers, but only one is active at a time. Switch between them in Settings > AI. Your keys are saved for each provider.

**Q: What keyboard layouts are supported?**
A: Start typing immediately after the hotkey, including with Chinese, Japanese and Korean input methods. Search supports accents, AltGr and dead keys. Change the default `` Ctrl+` `` in Settings > Shortcuts if needed.

**Q: Can I group clips?**
A: Tags are local to the history database. Profiles without tags get `work`, `personal`, `code` and `ideas` once. Press `Alt+G` or right-click a clip > Tags… to add tags, then filter with the Tags dropdown (`Ctrl+G`) or type `#name` in the search field. Tagged clips are never removed by the history limit or auto-delete. Create, rename, merge or delete tags in Settings > Tags.

**Q: How does search work?**
A: Search runs in the Rust backend with ranked text and metadata matches, accent folding (so "cafe" can find "café") and typo-tolerant results. Regex mode is also available.

**Q: Can I use regex in search?**
A: Yes. Click the `.*` button in the search bar to switch to regex mode. Enter a pattern supported by the Rust regex engine. Regex search is case-insensitive by default.

**Q: How does OCR work?**
A: Windows OCR works offline once you install a supported OCR language. Installation may need internet access. Right-click an image clip and choose **Extract text (OCR)** to save the text as a new clip.

**Q: What is "Pin Window" mode?**
A: Pin mode keeps the Beetroot window visible on top of all other windows. When pinned, clicking a clip copies it to your clipboard instead of auto-pasting, because the target app might not be correct. A drag handle appears so you can move the window around.

**Q: What is "Follow Cursor" mode?**
A: Follow Cursor positions the popup near the cursor when it opens. It does not continuously chase the mouse while you use the list.

**Q: What is no-focus mode?**
A: Normal and follow-cursor hotkey openings can leave the original app focused while you select with navigation keys. Start typing to search. Clicking search or using an active input method can give Beetroot focus and end an Explorer rename. If the original input is no longer available, Beetroot copies with feedback instead of pasting into a different target. Pinned windows copy rather than automatically paste.

**Q: How do I change the “Copied” notification?**
A: In **Settings > General**, turn on **Copy notification** to adjust **Position**, **Duration** and **Animation**. The notification also appears if Beetroot copies a clip but can’t paste it after the popup closes. Click the destination and press `Ctrl+V`. If you turn off the notification, you won’t see that confirmation.

**Q: Can I navigate clips while in preview?**
A: Yes. Press Arrow Up or Arrow Down while the preview panel is open to browse through your clips without closing the panel.

**Q: Images from Explorer are not captured.**
A: Beetroot captures PNG, JPG, JPEG, WebP, GIF, BMP and AVIF files copied in File Explorer. It keeps PNG files unchanged and converts other formats to PNG, using the first frame when converting animations. Copy one file at a time. Conversion skips images over 16,384 pixels on either side or 40 million pixels in total. Beetroot skips the image if either the original file or the resulting PNG exceeds 7.5 MiB. Screenshots and bitmaps copied from image viewers use a separate capture path.

**Q: What is the plain text paste hotkey?**
A: An optional global hotkey (you set it in Settings > Shortcuts) that pastes the current clipboard content as plain text. To preserve clipboard restrictions, marked copies are pasted unchanged and can retain formatting. This works system-wide, even when Beetroot is hidden.

---

## Troubleshooting

**Q: The hotkey does not open Beetroot.**
A: Make sure Beetroot is running (check the system tray). Your hotkey might conflict with another application -- go to Settings > Shortcuts and try a different key combination. On German and French keyboards, the key to the left of `1` usually reads `^` or `²`.

**Q: Clipboard monitoring seems paused.**
A: Look for a yellow "Clipboard monitoring paused" banner. Click the pause/play button in the footer bar to resume. Monitoring resumes when Beetroot restarts.

**Q: Beetroot says the database is damaged.**
A: On startup, Beetroot attempts recovery after retaining the original database. It may restore a valid backup or create a fresh database if none is available. Other startup errors stop with a message. Keep the original and backups when investigating; recovery can lose recent history.

**Q: Beetroot warns about cloud sync or USB drives.**
A: Cloud sync and removable storage can interfere with database access. Prefer a local, unsynced drive. **Move** and **Switch** block detected sync folders, removable drives and network drives. Move requires a separate empty folder. Switch opens an existing Beetroot profile, the default folder or an empty folder without copying history. Both restart Beetroot.

**Q: AI transforms are not working.**
A: In Settings > AI, enter the selected provider's key, click **Save key now**, then **Test**. Provider and model choices save automatically. For local LLM, confirm your model server is running. See the [AI Setup Guide](AI_SETUP.md).

**Q: The window appears on the wrong monitor.**
A: In normal mode Beetroot opens on the monitor where your mouse cursor is. Move your cursor to the desired monitor before pressing the hotkey.

**Q: App icons are not showing for some applications.**
A: Some applications (especially UWP/Store apps) store their icons in non-standard locations. This is cosmetic and does not affect functionality.

**Q: Autostart does not work in the Microsoft Store version.**
A: The Store build uses a Windows startup task. Enable Autostart in Settings > General. If Windows disabled it, enable Beetroot under Startup apps in Task Manager. A system policy can also prevent autostart.

---

_Last updated: 2026-12-17_
