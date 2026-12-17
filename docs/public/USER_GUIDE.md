# Beetroot User Guide

Beetroot is a clipboard manager for Windows. While monitoring is enabled it saves supported text and images, subject to exclusions and limits, so you can search, preview, transform and reuse them later.

**Documentation scope:** Current source and the 1.6.8 GitHub installers. See the [documentation index](index.md).
**Platform:** Windows 10 and Windows 11
**Price:** Free
**Last updated:** 2026-12-17

---

## Table of Contents

- [Getting Started](#getting-started)
- [Interface Overview](#interface-overview)
  - [Main Window](#main-window)
  - [Search Bar](#search-bar)
  - [Filter Bar](#filter-bar)
  - [Clipboard List](#clipboard-list)
  - [Footer Bar](#footer-bar)
  - [Preview Panel](#preview-panel)
  - [Context Menu](#context-menu)
  - [Transform Menu](#transform-menu)
  - [Settings](#settings)
  - [System Tray](#system-tray)
  - [Onboarding (Welcome Guide)](#onboarding-welcome-guide)
  - [Keyboard Shortcuts Panel](#keyboard-shortcuts-panel)
  - [Update Banner](#update-banner)
- [Features](#features)
  - [Clipboard Capture and History](#clipboard-capture-and-history)
  - [Search](#search)
  - [AI Transforms](#ai-transforms)
  - [OCR (Text Extraction from Images)](#ocr-text-extraction-from-images)
  - [Starring and Notes](#starring-and-notes)
  - [Tags](#tags)
  - [Batch Operations](#batch-operations)
  - [Themes and Appearance](#themes-and-appearance)
  - [Backup and Recovery](#backup-and-recovery)
  - [Multi-Monitor Support](#multi-monitor-support)
  - [No-Focus Window](#no-focus-window)
  - [Copy notification](#copy-notification)
  - [Window Position](#window-position)
  - [Pin Window (Always on Top)](#pin-window-always-on-top)
  - [Follow Cursor](#follow-cursor)
  - [Plain Text Paste](#plain-text-paste)
  - [Content Detection](#content-detection)
  - [Source App Tracking](#source-app-tracking)
  - [Auto-Update](#auto-update)
- [Settings Reference](#settings-reference)
  - [General Tab](#general-tab)
  - [Shortcuts Tab](#shortcuts-tab)
  - [Appearance Tab](#appearance-tab)
  - [AI Tab](#ai-tab)
  - [Tags Tab](#tags-tab)
  - [Data Tab](#data-tab)
  - [About Tab](#about-tab)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)

---

## Getting Started

Start with a few clips you want to use again.

1. **Install Beetroot.** Run the installer (.exe or .msi) and open Beetroot.

2. **Beetroot runs in the background.** Look for its icon in the system tray. Pause monitoring before copying sensitive content you do not want in history. Monitoring resumes when Beetroot restarts.

3. **Press `` Ctrl+` `` (the key to the left of `1`).** In normal mode Beetroot opens on the monitor where your cursor is.

4. **Copy something, then open Beetroot.** You'll see your copied text (or image) in the list. Copy a few more things -- they all appear in order.

5. **Paste from history.** Open with the hotkey, select a clip and press Enter. If the window is pinned, Copy only is on or the destination is gone, focus the destination and press Ctrl+V.

6. **Search your history.** Start typing after the shortcut. Press Enter to use the selected result. Giving search focus can end an Explorer rename. Paste manually if that happens.

7. **Preview a clip.** Press Space in the list to see the clip, zoom an image or add a note.

That's it. Beetroot runs silently in the background, capturing your clipboard. Open it whenever you need something you copied earlier.

> **Tip:** Change `` Ctrl+` `` in Settings > Shortcuts if it does not work on your keyboard.

---

## Interface Overview

### Main Window

The main window is what you see when you press the global hotkey. It has these sections from top to bottom:

![Main window layout](../screenshots/hero-dark.png)

| Section            | Description                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------- |
| **Drag handle**    | Only visible when window is pinned. Lets you drag the window around.                          |
| **Search bar**     | Type to search your clipboard history.                                                        |
| **Filter bar**     | Filter chips (All, Starred, Text, Images, Notes) plus Apps and Tags dropdowns when available. |
| **Clipboard list** | Scrollable list of your clips, grouped by date.                                               |
| **Footer bar**     | Shortcut hints, plus buttons for Help, Pause, Pin, Follow Cursor, and Settings.               |

**How the window behaves:**

- Can open without taking focus in normal and follow-cursor modes. Terminals and active input methods can require focus.
- Hides automatically when you click away (loses focus)
- Press `Escape` to dismiss the top layer, clear a search or hide the window.
- When pinned, stays visible and doesn't hide on blur

---

### Search Bar

Start typing after the shortcut. Search supports Chinese, Japanese and Korean input methods, as well as accents, dead keys and AltGr.

![Search results](../screenshots/search.png)

| Element                 | Description                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| **Search input**        | Type to search. Results update instantly (with a tiny delay to avoid flickering).              |
| **Regex toggle (`.*`)** | Click to switch between normal search and regex search. Highlighted when regex mode is active. |
| **Result count**        | Shows matches for a query or an app or tag filter.                                             |
| **Clear button (X)**    | Clears the search text.                                                                        |

> **Tip:** Search looks at clip content, notes, source app names, and window titles. If your normal search doesn't find what you need, try the regex toggle for pattern matching.

---

### Filter Bar

Below the search bar, filter chips let you narrow what's shown.

| Filter      | Shows                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------- |
| **All**     | Every clip in your history.                                                                 |
| **Starred** | Only clips you've starred (marked as favorites).                                            |
| **Text**    | Only text clips (no images).                                                                |
| **Images**  | Image clips. Visible when there are images or the tab is selected.                          |
| **Notes**   | Clips with notes. Visible when there are notes or the tab is selected.                      |
| **Apps**    | Text clips from the selected app, such as Chrome or VS Code.                                |
| **Tags**    | Filter by tag (`Ctrl+G`). Appears for tags used in this tab or when a tag filter is active. |

Narrow windows can hide the counts on filter chips.

**Apps dropdown:** Click Apps to see sources of text clips in the current tab. The dropdown includes:

- A search field to find apps by name
- Sort buttons: by last used, most used, or alphabetical
- An "AI Transform" entry for clips generated by AI

When search is empty, press Left or Right to switch tabs. Turn on **Remember selected filter** in Settings > General to keep the type filter between openings.

---

### Clipboard List

The list groups clips by the date you last used them. You’ll see Today, Yesterday and earlier dates.

Each clip row shows:

| Element                   | Description                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| **App icon**              | Small icon of the application the text was copied from. AI-generated clips show a sparkle icon. |
| **Content preview**       | An excerpt with search matches highlighted, a sensitive content label or an image thumbnail.    |
| **Content type badge**    | URL, Email, Code, JSON or a color swatch when detected.                                         |
| **Note and tags**         | Note text and up to two tag names, depending on the available width.                            |
| **Time**                  | Relative time or a short date.                                                                  |
| **Star button**           | Click to star/unstar a clip. Starred clips are never auto-deleted.                              |
| **Delete button**         | Click to remove a clip from history.                                                            |
| **Multi-select checkbox** | Appears when multi-select mode is active.                                                       |

**New clip animation:** When a new clip arrives, it flashes briefly at the top of the list.

**Pasting indicator:** When you paste a clip, it briefly shows a "pasting" state.

---

### Footer Bar

The bottom bar of the main window.

**Normal mode:**

| Element              | Description                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Hint text**        | Shows shortcuts for the current selection, such as Enter to paste or copy.                                                              |
| **? button**         | Opens the keyboard shortcuts panel.                                                                                                     |
| **Pause button**     | Pauses or resumes clipboard monitoring. When paused, a yellow banner appears above the list. Monitoring resumes when Beetroot restarts. |
| **Pin button**       | Toggles "Pin on top" mode. See [Pin Window](#pin-window-always-on-top).                                                                 |
| **Crosshair button** | Toggles "Follow cursor" mode. See [Follow Cursor](#follow-cursor).                                                                      |
| **Gear button**      | Opens Settings.                                                                                                                         |

**Multi-select mode** (when one or more clips are checked):

| Element            | Description                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| **Selected count** | Shows how many clips you selected.                                                                   |
| **Tags…**          | Edits tags for the selection.                                                                        |
| **Paste dropdown** | Merges selected text clips and pastes them. Choose a separator: Newline, Comma, Space, Tab, or None. |
| **Delete button**  | Deletes all selected clips.                                                                          |
| **Cancel button**  | Exits multi-select mode.                                                                             |

---

### Preview Panel

Press `Space` in the clip list or choose **Preview** in the context menu.

![Code preview](../screenshots/preview-code.png)

| Element                | Description                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Header and actions** | Source app when available, content type, clip details and actions such as Copy, Paste and Close.                                                       |
| **Content area**       | Text with syntax highlighting for code, or an image. Click to zoom, drag to pan, or choose Fit or 100%. **Open in viewer** opens a temporary PNG copy. |
| **Color swatch**       | If the clip is a color value, shows a visual preview of that color.                                                                                    |
| **Language badge**     | For code clips, shows the detected programming language (e.g., "javascript", "python").                                                                |
| **Note input**         | Expand to add or edit a note. Press Enter or click Save to keep it. Escape cancels the edit.                                                           |
| **Tags**               | Click a tag to filter the list. Use Alt+G to edit tags.                                                                                                |

**Keyboard shortcuts in Preview:**

- `Arrow Up / Arrow Down` -- Navigate to the previous / next clip without closing preview
- `Space` or `Escape` -- Close
- `Ctrl+C` copies selected text or the whole clip.
- For images, use `+` and `-` to zoom, `0` to fit and `Alt+O` to open your viewer when available.
- `Enter` in the note field -- Save note and blur

---

### Context Menu

Right-click any clip (or press `Shift+F10` / the `ContextMenu` key) to see the context menu.

| Menu Item                   | When Visible                                                       | Keyboard Hint |
| --------------------------- | ------------------------------------------------------------------ | ------------- |
| **Paste**                   | In auto-paste mode (not pinned, not copy-only)                     | Enter         |
| **Copy**                    | Always                                                             | Ctrl+C        |
| **Star / Unstar**           | Always                                                             | Alt+S         |
| **Tags…**                   | Always                                                             | Alt+G         |
| **Preview**                 | Always                                                             | Space         |
| **Transform**               | Text and image clips                                               | Alt+T         |
| **Open in viewer**          | Image clips                                                        | --            |
| **Show in Explorer**        | Image clips only                                                   | --            |
| **Extract text (OCR)**      | Image clips only                                                   | --            |
| **Open in browser**         | When an HTTP or HTTPS link is detected                             | --            |
| **AI Quick Access prompts** | Matching text or image prompts when configured, except masked text | --            |
| **Don't save clips from …** | When the program file is known and not already excluded            | --            |
| **Delete**                  | Always                                                             | Alt+Del       |

Navigate with `Arrow Up/Down`, activate with `Enter` or click, close with `Escape`.

Quick Access shows up to five prompts for the current clip type. Selecting one runs it immediately.

---

### Transform Menu

Open the panel with `Alt+T` or via the context menu. Text clips have local actions and text prompts. Images have image prompts.

![AI commands](../screenshots/ai-menu.png)

**Local text transforms (no AI needed)**

| Transform             | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| **UPPERCASE**         | Converts all text to uppercase.                                    |
| **lowercase**         | Converts all text to lowercase.                                    |
| **Title Case**        | Capitalizes the first letter of each word.                         |
| **Trim whitespace**   | Removes leading/trailing whitespace and collapses multiple spaces. |
| **Remove Spaces**     | Removes all spaces from the text.                                  |
| **Single Line**       | Joins all lines into one, replacing line breaks with spaces.       |
| **Sort Lines**        | Sorts all lines alphabetically.                                    |
| **Remove Duplicates** | Removes duplicate lines, keeping the first occurrence of each.     |

Each text transform shows a live preview of the first 60 characters.

**Search filter:** When the menu has 6 or more items, a search field appears at the top so you can quickly filter transforms and AI prompts by name.

**AI transforms:** Choose a matching prompt to send this clip’s text or image to your selected provider. Reveal masked text in preview first. Successful results are saved in history.

If AI is not configured, the menu points you to Settings for a key or local endpoint.

The AI section shows the provider and the model name when known.

---

### Settings

Open Settings from the gear icon in the footer. Changes save as you go. Press Enter or leave a text field to commit a local model setting. Cloud keys have their own **Save key now** button. Escape cancels a draft or closes Settings.

The seven tabs appear in this order.

1. General
2. Shortcuts
3. Appearance
4. AI
5. Tags
6. Data
7. About

See the [Settings Reference](#settings-reference) section for details.

---

### System Tray

Beetroot places an icon in your Windows system tray (notification area).

**Icon:** Adapts automatically to your Windows theme (light or dark taskbar).

| Action          | Result                            |
| --------------- | --------------------------------- |
| **Left-click**  | Show or hide the Beetroot window. |
| **Right-click** | Opens a menu with three options.  |

**Tray menu:**

| Menu Item          | Description               |
| ------------------ | ------------------------- |
| **Show Clipboard** | Open Beetroot with focus. |
| **Settings**       | Open Settings.            |
| **Quit**           | Exit Beetroot completely. |

---

### Onboarding (Welcome Guide)

The welcome guide walks you through five steps the first time you open Beetroot.

![Beetroot welcome guide](../screenshots/welcome.png)

| Step | Title                      | Content                                                   |
| ---- | -------------------------- | --------------------------------------------------------- |
| 1    | Meet Beetroot              | Introduction to what Beetroot does.                       |
| 2    | Press `` Ctrl+` `` to open | Shows your current shortcut and explains the system tray. |
| 3    | Smart search               | Type to search and press Space in the list to preview.    |
| 4    | AI transforms              | How to transform text with Alt+T.                         |
| 5    | You're all set             | Click a clip to paste it.                                 |

Navigate with arrow keys or click Next/Skip. You can replay this guide anytime from Settings > About > "Show welcome guide".

---

### Keyboard Shortcuts Panel

A quick-reference overlay. Open it by clicking the `?` button in the footer bar. Press `Escape` or `?` again to close.

---

### Update Banner

When an update is available, a banner appears at the top of the main window.

| State           | What you see                                                                               |
| --------------- | ------------------------------------------------------------------------------------------ |
| **Available**   | "Update available: vX.Y.Z" with **Download and install** and **Later**.                    |
| **Downloading** | "Downloading update..." with a progress percentage.                                        |
| **Installing**  | **Download and install** starts the installer. Beetroot closes and restarts automatically. |

Standalone builds also let you check manually in Settings > About. Microsoft Store manages updates for Store builds.

---

## Features

### Clipboard Capture and History

While monitoring is on, Beetroot saves supported text and images that pass the checks below.

**What gets captured:**

- Text and optional HTML for formatted paste, each up to 1 MiB of UTF-8 data. If a copy offers both an image and usable text, Beetroot prefers text.
- Clipboard images up to 10 MiB of base64 data (7.5 MiB decoded).
- From Explorer, copy one PNG, JPG/JPEG, WebP, GIF, BMP or AVIF file at a time. Beetroot keeps PNG bytes and converts other formats to PNG, using the first frame for animations. Both the source file and PNG must fit 7.5 MiB. Conversion skips images over 16,384 pixels on either side or 40 million pixels in total.

**What doesn't get captured:**

- Copies marked `CF_CLIPBOARD_VIEWER_IGNORE`, `Clipboard Viewer Ignore` or `ExcludeClipboardContentFromMonitorProcessing`, or with `CanIncludeInClipboardHistory` set to zero. A zero `CanUploadToCloudClipboard` alone still permits local history.
- Content copied while monitoring is paused
- Content copied in apps you excluded (see below)

**Excluding apps.** Right-click a clip and choose **Don't save clips from …**, or add the app in Settings > General > **Don't save clips from**. Beetroot matches the program file name, using the clipboard owner when available and a foreground app as a fallback. Excluding a browser applies to all its tabs. If a tool uses a helper such as `python.exe`, excluding the helper also affects other tools using it. Unknown sources can still be saved. You can exclude up to 100 programs.

The exclusion list is stored in the WebView’s `localStorage`. It stays with your settings when you change history folders. Excluding a program leaves its earlier clips in place.

**Sensitive content:** Local checks hide likely passwords and keys in the list and preview. The original stays in the database and is used for copy and paste. Choose **Reveal** in preview before transforming masked text. The preview masks likely secrets in OCR text too, but leaves image pixels unchanged. Pause monitoring if you need to prevent capture. Monitoring resumes when Beetroot restarts.

**Deduplication.** Repeat notifications for the same content within 500 ms are suppressed. Copy the same text again later and Beetroot updates its last-used time, moving it to the top of the list.

**History limit** controls how many unprotected clips you see. The default is 500. The numbered choices in **Settings > General** are 100, 250, 500 and 1,000. Beetroot can read a saved limit of up to 10,000. Periodic cleanup removes the least recently used clips first and skips starred and tagged clips. To remove clips right away, delete them or use **Settings > Data > Clear history**.

**Auto-delete:** In Settings > General you can remove clips 1, 7 or 30 days after creation. Both cleanup rules spare starred and tagged clips. Undo also protects restored clips for the current session.

**Ordering:** Clips are sorted by most recently used (copied or pasted). Starred and tagged clips are always included regardless of the history limit. Use the **Starred** filter to view only starred clips.

> **Tip:** Star important clips (Alt+S) so they're never automatically removed, no matter what your history limit or auto-delete settings are.

---

### Search

Beetroot offers two search modes: **normal search** and **regex search**.

#### Normal Search (default)

Start typing to search. Beetroot folds accents (so "cafe" can find "café") and normalizes whitespace. It adds later kinds of matches when earlier steps find fewer than five results.

1. **Contiguous substring match** in clip content and notes -- highest priority.
2. **Word-start matching** matches the beginnings of words, for example "pro pla" for "project plan".
3. **Secondary fields** -- searches source app name and window title.
4. **Secondary word-start matching** -- word-start matching applied to secondary fields.
5. **Fuzzy search (Levenshtein)** -- tolerates typos when exact methods find fewer than 5 results.

Results are ranked by match quality, then by recency. The list highlights matches.

Type an existing one-word tag, for example `#work invoice`. Combine tags to require all of them. An unknown `#name` is ordinary search text. Tag tokens work only in normal search.

#### Regex Search

Click `.*` and type a pattern supported by the Rust regex engine, for example `\d{3}-\d{4}`.

- Case-insensitive by default
- Invalid patterns show an error indicator in the search bar
- Searches content, notes, source app, and window title

Toggle back by clicking `.*` again.

> **Tip:** You can search across all fields -- if you remember the app you copied from but not the exact text, try searching for the app name.

---

### AI Transforms

A requested transform sends the full plain text or image of one clip, the prompt, a built-in instruction and model parameters. Cloud requests use your saved API key. Separate HTML, notes, tags, source details and other clips are not attached. Local AI uses a loopback server whose own logging and forwarding depend on its settings. See [PRIVACY.md](../../PRIVACY.md).

#### Supported Providers

| Provider          | Models                                                                         | API Key Source        |
| ----------------- | ------------------------------------------------------------------------------ | --------------------- |
| **OpenAI**        | `gpt-6-luna`, `gpt-6.1-terra`                                                  | platform.openai.com   |
| **Google Gemini** | `gemini-3.5-flash-lite`, `gemini-3.8-flash`                                    | aistudio.google.com   |
| **Anthropic**     | `claude-haiku-5-5`, `claude-sonnet-5-5`                                        | console.anthropic.com |
| **DeepSeek**      | `deepseek-flash`, `deepseek-flash-thinking` (same model with thinking enabled) | platform.deepseek.com |
| **Local LLM**     | A model served by Ollama, LM Studio or a compatible local server               | No key needed         |

#### Setup

1. Open Settings > AI.
2. Select your provider.
3. For cloud providers, paste your key, click **Save key now**, then **Test**. The key is saved in Windows Credential Manager. Test authenticates a model-list request without sending clip content. Provider and model changes save automatically.
4. For Local LLM, select LM Studio or Ollama, or enter a custom address with or without a trailing `/v1`. Click **Test**. See [AI Setup](AI_SETUP.md) for details.

#### Built-in Prompts

The 10 built-in text prompts are listed below. Images have five more prompts, **Read text**, **Describe image**, **Extract data**, **Summarize image** and **Translate image text**. Beetroot can send images to all four cloud providers, including DeepSeek. The model must accept images.

| Prompt            | What it does                                          |
| ----------------- | ----------------------------------------------------- |
| Fix Grammar       | Corrects grammatical errors without changing meaning. |
| Any to English    | Detects the language and translates to English.       |
| Summarize         | Condenses text into 2-3 key sentences.                |
| Make Professional | Rewrites in a clear, business-appropriate tone.       |
| Format as Code    | Applies proper indentation and formatting.            |
| Bullet Points     | Converts text into a bulleted list.                   |
| Simplify          | Rewrites in plain, simple language.                   |
| Make Shorter      | Condenses to roughly half the length.                 |
| Explain This      | Explains in simple terms for anyone.                  |
| Extract Key Data  | Extracts names, dates, numbers, URLs from text.       |

#### Custom Prompts

Settings > AI holds up to 20 prompts, including the 15 built-ins. Each custom prompt has:

- A name (up to 20 characters)
- An instruction text (up to 500 characters)
- A type (text or image) and a Quick Access checkbox

#### Quick Access

Check the Quick column for up to five text prompts and five image prompts. Matching prompts appear in the right-click menu.

#### Using AI Transforms

**Method 1: Transform panel**

1. Select a text or image clip. For masked text, open preview and choose **Reveal** first.
2. Press `Alt+T` (or right-click > Transform).
3. Choose a text transform (instant) or an AI prompt (sends to your provider).
4. Beetroot saves successful results in history. AI results also go to the clipboard. Beetroot rejects responses marked as truncated.

**Method 2: Quick Access from context menu**

1. Right-click an image or unmasked text clip.
2. Click a Quick Access AI prompt.
3. The AI result is saved in history and copied to the clipboard. Windows clipboard history and other clipboard apps may keep or sync it.

> **Tip:** The timeout per transform request is 90 seconds for cloud providers and 180 seconds for local models. The input limit is 100,000 UTF-8 bytes of text or 14,000,000 bytes of base64 image data.

---

### OCR (Text Extraction from Images)

Windows OCR works offline once you install a supported OCR language. Installation may need internet access.

**How to use OCR:**

1. Copy an image (screenshot, photo, etc.).
2. Open Beetroot and find the image clip.
3. Right-click it and select "Extract text (OCR)".
4. Beetroot extracts the text and saves it as a new text clip.

A notification reports success or empty text. OCR in preview shows the result with a Copy action and does not add a clip automatically.

> **Tip:** OCR uses your Windows language settings. It works best with clear, high-contrast text.

---

### Starring and Notes

**Starring** marks a clip as a favorite:

- Starred clips are never auto-deleted, even when history limits are reached.
- Use the **Starred** filter chip to view only your starred clips.
- Toggle with the star icon on each clip, `Alt+S`, or right-click > Star/Unstar.

**Notes** let you annotate any clip:

- Open the Preview panel (press `Space`) and type in the "Note" field at the bottom.
- Press Enter or click Save to keep the note. Escape cancels the edit.
- The list shows the note below the clip text.
- You can filter to show only clips with notes using the "Notes" filter chip.
- Notes are included in search.

---

### Tags

A clip can have several tags. Names, colors and assignments are local to the history database. On first setup or upgrade, Beetroot adds `work`, `personal`, `code` and `ideas` once if there are no tags. You can rename or delete them.

- Press `Alt+G` or right-click a clip and choose **Tags…**. In Preview, press `Alt+G` or open **More actions** and choose **Add tags…** or **Edit tags…**.
- Check a tag to add it, uncheck it to remove it.
- Type in the editor to find a tag: exact names come first, then names that start with the text, then names that contain it. `Enter` adds the highlighted tag, or creates the typed name when no tag matches. **Create "name"** creates it when other tags only contain the text. `Down` and `Up` move between the field and the list, `Space` checks or unchecks a tag, and the first `Escape` clears the field. Changes are saved at once.
- With several clips selected (`Ctrl+Click` or `Ctrl+Space`), click **Tags…** in the footer, or open the editor on one of them, to change all of them. A tag that only some of them have shows a mixed checkbox and how many have it (for example 2/3); click it to add the tag to all, or click the minus button to remove it from all.
- Tag names have 1 to 32 characters. They cannot contain `#`, line breaks or control characters. "Work" and "work" are the same tag.
- The list shows up to two tag names on each clip. The preview panel shows all of them. Click one to show the clips with that tag.
- Use the **Tags** dropdown in the filter bar (`Ctrl+G`), or type `#name` in the search field, to show only clips with a tag. The × next to an active tag clears the filter.
- **Tagged clips are kept** when old clips are removed by the history limit or by auto-delete, as starred clips are. Deleting a tagged clip yourself asks for confirmation first; Undo brings it back with its tags.
- Create, rename, merge and delete tags in Settings > Tags. Deleting a tag does not delete its clips.
- Pick one of eight colors in Settings > Tags. Example tags come with colors. You can change or remove a color.

---

### Batch Operations

Select multiple clips and act on them at once.

**How to enter multi-select mode:**

- `Ctrl+Click` on any clip, or
- `Ctrl+Space` to toggle the currently highlighted clip

Checkboxes appear on each clip when multi-select is active. The footer bar switches to show batch actions.

**Available batch actions:**

| Action     | Description                                                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Paste**  | Combines selected text in list order using Newline, Comma, Space, Tab or None. Mixed selections skip images. You can use one image on its own. |
| **Tags…**  | Edits the tags of all selected clips.                                                                                                          |
| **Delete** | Deletes all selected clips. Shows an undo toast.                                                                                               |
| **Cancel** | Exits multi-select mode.                                                                                                                       |

---

### Themes and Appearance

Beetroot comes with 9 themes plus a System (auto) option:

| Theme                     | Style                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------- |
| **System**                | Follows your Windows light/dark preference.                                        |
| **Beetroot Dark**         | Warm dark theme with pink accent. The signature look.                              |
| **Beetroot Light**        | Warm light theme with pink accent.                                                 |
| **Tokyo Night Storm**     | Cool dark blue with soft blue accent.                                              |
| **Gruvbox Material Hard** | Retro dark with a muted blue-green accent.                                         |
| **GitHub Light Pro**      | Clean white with blue accent.                                                      |
| **Nord Snow**             | Soft light grey with muted blue accent.                                            |
| **Cyberpunk Dark**        | Deep dark with cyan neon accent.                                                   |
| **Cyberpunk Light**       | Light grey with magenta accent.                                                    |
| **Pure Dark**             | True black (#000000) for OLED displays. Forces solid background (no transparency). |

**Custom accent color:** Use the picker in Settings > Appearance. Beetroot can reject a color with insufficient contrast.

**Window effects**

- **Mica** -- Subtle desktop wallpaper tint behind the window. Default on Windows 11.
- **Acrylic** -- Frosted glass blur. Default on Windows 10. Also available on Windows 11.
- **Solid** -- No transparency. Best for performance or if effects cause issues.

> **Tip:** Pure Dark theme always uses solid background regardless of your window effect setting -- this ensures true black for OLED screens.

**Font customization:**

- **Font size:** 6 options from Compact (11px) to Largest (18px). Default is 13px.
- **UI font:** 8 options including System Default, Inter, Open Sans, Montserrat, Noto Sans, Verdana, Tahoma, and Arial.
- **Code font:** System (default), Consolas, Cascadia Mono, JetBrains Mono, Courier New or Lucida Console.

---

### Backup and Recovery

Beetroot creates database backups. They do not include separate image files, WebView settings or API keys and are not a guarantee against data loss.

**Automatic backups:**

- Beetroot creates timestamped backups of your database periodically (triggered by write activity).
- It keeps up to 3 rolling backups.
- On first launch of a version, Beetroot attempts a snapshot of the existing database before migrations. It keeps up to three version snapshots.

**Corruption recovery:**

- On startup, Beetroot checks database integrity.
- If corruption is detected, recovery first retains the original database and then looks for a valid backup. Other startup failures stop with an error.
- After a successful restore, the notification warns that some recent clips may be missing.
- If no valid backup exists, a fresh database is created.

**Manual backup:**

- Quit Beetroot from the tray, then copy your selected data directory, including image files and any database sidecars. Follow the [backup instructions](../../PRIVACY.md#exporting-clipboard-history). There is no complete-profile backup button in the app.

> **Tip:** Keep the original database and backups when investigating a recovery error. Do not repeatedly delete or replace them to force startup.

---

### Multi-Monitor Support

In normal mode Beetroot opens on the monitor with your pointer, centered by default. Pinned mode can restore your saved position. Follow Cursor opens near the pointer.

---

### No-Focus Window

In normal and follow-cursor modes, you can often navigate without taking focus away from the original application. Start typing after the shortcut to search. An active input method can give Beetroot focus.

Keeping focus in the original application can preserve a temporary input such as an Explorer rename field. Clicking search can close that field; if it is no longer available, Beetroot copies the clip instead of pasting into a different target. Pinned windows also copy instead of automatically pasting.

For recognized terminal applications, Beetroot opens with focus. Automatic paste attempts to return focus to the captured terminal before hiding the popup, then checks the destination again before sending Ctrl+V. If the destination cannot be verified, the content remains copied for manual pasting.

---

### Copy notification

By default, a small “Copied” notification appears near your cursor when you copy something. It matches your theme and lets clicks pass through.

You’ll also see it if Beetroot copies a clip but can’t paste it after the popup closes. This can happen if you’re still holding a modifier key or the destination changes. Click the destination and press `Ctrl+V` to paste.

In **Settings > General**, turn on **Copy notification** to adjust **Position**, **Duration** and **Animation**. If you turn it off, you won’t see that confirmation when the popup is closed.

---

### Window Position

By default, the Beetroot window opens in the center of the current monitor. You can change this in Settings > General to one of 5 presets:

| Position         | Placement                            |
| ---------------- | ------------------------------------ |
| **Center**       | Centered on the monitor (default).   |
| **Top Left**     | Anchored to the top-left corner.     |
| **Top Right**    | Anchored to the top-right corner.    |
| **Bottom Left**  | Anchored to the bottom-left corner.  |
| **Bottom Right** | Anchored to the bottom-right corner. |

The chosen position applies across all monitors.

---

### Pin Window (Always on Top)

Pin mode keeps the Beetroot window visible on top of all other windows. It stays open even when you click on another application.

**How to activate:**

- Click the pin icon in the footer bar, or
- Press your "Pin window" shortcut (default: `Alt+P` when Beetroot is focused)

**Behavior changes when pinned:**

- The window does NOT hide when it loses focus.
- Clicking a clip **copies** it to your clipboard instead of auto-pasting (because the target app isn't guaranteed to be correct).
- A draggable handle appears at the top of the window so you can reposition it.
- The Enter key copies instead of pasting.

**How to unpin:** Click the pin icon again, or press the shortcut again.

---

### Follow Cursor

Follow Cursor places the popup near your cursor when it opens. It does not continuously follow the mouse while you use the list.

**How to activate:**

- Click the crosshair icon in the footer bar, or
- Press your "Follow cursor" shortcut (default: `Alt+F` when Beetroot is focused)

This is useful when you want Beetroot to always be near where you're working.

**How to deactivate:** Click the crosshair icon again, or press the shortcut again.

---

### Plain Text Paste

Sometimes you copy formatted text (bold, colors, links) but want to paste it as plain text.

**Global plain text hotkey:**

- Set a global hotkey in Settings > Shortcuts > "Plain text paste hotkey".
- The hotkey normally pastes text without formatting. To preserve monitoring, history or cloud restrictions, Beetroot pastes marked content unchanged. Formatting can remain.
- This hotkey is optional (disabled by default) and works system-wide, even when Beetroot is hidden.

**Paste format setting:**

- In Settings > General, you can choose between "Plain text" (default) and "Original" for the paste format.
- With **Plain text**, Beetroot pastes without formatting by default. For a clip with saved HTML, choose **Paste with formatting** in Preview to keep the formatting for that paste.
- "Original" uses saved HTML when available.

---

### Content Detection

Beetroot looks for these patterns in text clips.

| Type      | Detection                                                             |
| --------- | --------------------------------------------------------------------- |
| **URL**   | Starts with `http://`, `https://` or `www.`                           |
| **Email** | Single email address with a domain                                    |
| **Code**  | Programming keywords, braces, SQL, shell commands or similar patterns |
| **JSON**  | Valid JSON starting with `{` or `[`                                   |
| **Color** | Hex (`#ff0000`), RGB (`rgb(255,0,0)`) or HSL values                   |

The list can show type badges and the preview identifies the content type.

For detected HTTP or HTTPS links, the context menu offers **Open in browser**.

For color clips, a small colored square shows the actual color.

---

### Source App Tracking

Beetroot tracks which application you copied from:

- Hover over a clip’s icon to see the source name when available.
- Use **Apps** to filter text clips by source. Image clips can have source information but don’t appear in this filter.
- Preview shows the source app when known. Window titles can appear in search matches.

AI-generated clips show a sparkle icon instead of an app icon.

---

### Auto-Update

Standalone builds check [GitHub release metadata](https://github.com/mnardit/beetroot-releases/releases/latest/download/latest.json) after startup by default.

- When an update is available, a banner appears at the top of the main window.
- Choose **Download and install** to start the installer. Beetroot closes and restarts automatically. Choose **Later** to dismiss the banner.
- You can also check manually from Settings > About.

Disabling automatic updates stops startup checks, not manual checks, downloads or optional AI/key-test requests. Microsoft Store installations update through Microsoft Store, not this updater.

---

## Settings Reference

### General Tab

| Setting                      | Options                                                | Default    | Description                                                                                                                           |
| ---------------------------- | ------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Language**                 | 26 languages                                           | Automatic  | Choose the interface language by its native name. Beetroot uses the WebView language on first launch if supported, otherwise English. |
| **History limit**            | 100, 250, 500, 1,000 or turn off size-based cleanup    | 500        | Controls the list and periodic cleanup. Starred and tagged clips are exempt. Delete clips or clear history for immediate removal.     |
| **Remember selected filter** | ON / OFF                                               | OFF        | Keep the type filter when closing the window.                                                                                         |
| **Clip click action**        | Auto-paste, Copy only                                  | Auto-paste | "Auto-paste" types the clip directly into the active app. "Copy only" just copies to clipboard.                                       |
| **Paste format**             | Plain text, Original                                   | Plain text | Preview’s **Paste with formatting** overrides the default for a clip with saved HTML.                                                 |
| **Auto-delete after**        | Never, 1 day, 7 days, 30 days                          | Never      | Automatically removes clips older than this, except starred and tagged clips.                                                         |
| **Don't save clips from**    | List of apps                                           | Empty      | Clips copied in these apps are not saved. Add an app from history or by its program file name, for example `app.exe`.                 |
| **Window position**          | Center, Top Left, Top Right, Bottom Left, Bottom Right | Center     | Where the Beetroot window appears on the current monitor.                                                                             |
| **Copy notification**        | ON / OFF                                               | ON         | Show a brief confirmation when you copy something. **Position**, **Duration** and **Animation** appear when it’s on.                  |
| **Autostart**                | ON / OFF                                               | ON         | Launch Beetroot automatically when you log into Windows.                                                                              |
| **Auto-update**              | ON / OFF                                               | ON         | Check for updates after startup on standalone builds. Manual checks remain available.                                                 |

| Languages available                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| English, Russian, German, Spanish, Chinese, Japanese, French, Portuguese, Korean, Turkish, Italian, Polish, Dutch, Ukrainian, Thai, Hindi, Indonesian, Vietnamese, Czech, Hungarian, Romanian, Swedish, Danish, Finnish, Norwegian Bokmal, Malay |

---

### Shortcuts Tab

This tab has two sections:

**Global hotkeys** (work even when Beetroot is minimized):

| Shortcut                    | Default                                   | Required | Description                                                                          |
| --------------------------- | ----------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| **Global hotkey**           | `` Ctrl+` `` (the key to the left of `1`) | Yes      | Show/hide the Beetroot window.                                                       |
| **Plain text paste hotkey** | None                                      | No       | Paste plain text unless clipboard restrictions require keeping the original formats. |

**Local shortcuts** (in the open popup):

| Shortcut              | Default | Required | Description                |
| --------------------- | ------- | -------- | -------------------------- |
| **Pin window on top** | `Alt+P` | No       | Toggle always-on-top mode. |
| **Follow cursor**     | `Alt+F` | No       | Toggle follow-cursor mode. |

**To record a new shortcut:**

1. Click **Change** next to the shortcut.
2. The button changes to "Press a key combination..."
3. Press your desired key combination (e.g., `Ctrl+Shift+V`).
4. Beetroot saves an available shortcut automatically.

Click "Reset" to go back to the default. Click "Clear" to disable an optional shortcut.

> **Tip:** Shortcuts must be unique -- you can't assign the same key combination to two different actions.

---

### Appearance Tab

| Setting           | Options                                                                                   | Default                                   | Description                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Theme**         | System + 9 themes                                                                         | System                                    | See [Themes and Appearance](#themes-and-appearance).                                                     |
| **Accent color**  | Color picker                                                                              | Theme default                             | Override the theme's accent color. Click "Reset" to return to the theme default.                         |
| **Font size**     | Compact (11px), Small (12px), Default (13px), Large (14px), Larger (16px), Largest (18px) | Default (13px)                            | Sets the interface text size.                                                                            |
| **UI font**       | System Default, Inter, Open Sans, Montserrat, Noto Sans, Verdana, Tahoma, Arial           | System Default                            | Font for all interface text and plain-text content.                                                      |
| **Code font**     | System, Consolas, Cascadia Mono, JetBrains Mono, Courier New, Lucida Console              | System                                    | For code, regex, JSON and monospace content.                                                             |
| **Window effect** | Mica (Win11 only), Acrylic, Solid                                                         | Mica on Windows 11, Acrylic on Windows 10 | Mica is a subtle desktop wallpaper tint. Acrylic is frosted glass blur. Solid is opaque with no effects. |

> **Tip:** Theme and font size changes save as you go. To undo a change, select the previous value.

---

### AI Tab

| Setting      | Options                                               | Default | Description                             |
| ------------ | ----------------------------------------------------- | ------- | --------------------------------------- |
| **Provider** | OpenAI, Google Gemini, Anthropic, DeepSeek, Local LLM | OpenAI  | Which AI service to use for transforms. |

**Cloud settings**

See [Supported Providers](#supported-providers) for the model choices. Use **Save key now** to store your key. **Test** checks the saved key with the provider.

**Local LLM**

| Field        | Description                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| Preset       | LM Studio (port 1234), Ollama (port 11434), or Custom endpoint.                                                |
| Endpoint URL | HTTP or HTTPS on `localhost`, `127.0.0.1` or `[::1]`. A final `/v1` is optional.                               |
| Test button  | Checks the server and requests the model list.                                                                 |
| Model        | Ollama offers a dropdown when models are found. LM Studio shows the detected model. Custom accepts a model ID. |

**Custom prompts section** (shared across all providers):

| Field                 | Description                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Quick Access checkbox | Choose up to five prompts per type.                                                      |
| Built-in prompts      | 10 text and 5 image prompts with editable Quick Access settings.                         |
| Custom prompts        | Your own prompts. Each has a Name (max 20 chars) and Prompt instruction (max 500 chars). |
| + Add prompt          | Creates a custom text or image prompt. The limit of 20 includes built-ins.               |

---

### Tags Tab

Lists every tag with its clip count, including unused tags. Changes save as you go.

- **Search tags** finds tags by name. **New tag** creates a tag that no clip has yet.
- Click **Tag** or **Clips** above the list to sort by name or by number of clips.
- Click a tag’s name or press `Enter` on it to close Settings and show its clips.
- Click the pencil or press `F2` to rename a tag. Renaming it to the name of another tag offers to merge the two: clips with either tag end up with the other one.
- Click the trash icon or press `Delete` to delete a tag. A tag with clips asks first. Deleting a tag keeps its clips.
- Click the dot at the start of a row to give the tag a color. Choose Coral, Amber, Ochre, Emerald, Teal, Sky, Violet or Orchid, or **No color**. A tag keeps its color when renamed. When two tags are merged, the result keeps the color of the tag it was merged into, or takes the other one's if it had none.
- `Up`, `Down`, `Home` and `End` move between tags.

---

### Data Tab

| Setting           | Description                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Data location** | Shows the current folder where your database and images are stored. Default: `%APPDATA%\com.beetroot.desktop\`                                                               |
| **Move button**   | Copy the database and images to a separate empty folder and restart. Neither folder can contain the other. The original history remains. A missing image can stop the move.  |
| **Switch button** | Restart in a different folder without copying history. Choose an empty folder for a fresh history, a folder with a recognized Beetroot `clipboard.db` or the default folder. |
| **Clear history** | Keeps tag definitions. Starred and tagged clips stay unless you include them. You can’t undo this action.                                                                    |

**Data statistics:**

| Stat               | Description                       |
| ------------------ | --------------------------------- |
| Total items        | Number of clips in your history.  |
| Text items         | Number of text clips.             |
| Image items        | Number of image clips.            |
| Starred items      | Number of starred clips.          |
| Tagged clips       | Number of clips with a tag.       |
| Database size      | Size of the SQLite database file. |
| Images folder size | Total size of stored image files. |

**Manage tags** opens the Tags tab.

> **Tip:** Move and Switch block detected cloud-sync folders, removable drives and network drives. Choose a local, unsynced folder outside protected system directories and below the drive root. If a custom folder is missing at startup, Beetroot can use the default folder temporarily.

---

### About Tab

Shows:

- Beetroot version number
- "Check for updates" button with status display on standalone builds
- Links to GitHub, **Report issue**, **Privacy policy** and **Terms of service**
- "Built with Tauri + React" credit
- "Show welcome guide" button to replay the onboarding wizard

---

## Keyboard Shortcuts

### Global Shortcuts (work everywhere)

| Shortcut                                  | Action                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `` Ctrl+` `` (the key to the left of `1`) | Show/hide Beetroot (customizable)                                                                     |
| Plain text hotkey                         | Paste plain text unless restricted clipboard formats must be preserved (customizable, off by default) |

### Main Window

| Shortcut                         | Action                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `Arrow Up / Down`                | Navigate the clip list                                                          |
| `Arrow Left / Right`             | Switch tabs with an empty search field                                          |
| `Home`                           | Jump to first clip                                                              |
| `End`                            | Jump to last clip                                                               |
| `Page Up / Page Down`            | Jump 10 clips up/down                                                           |
| `Enter`                          | Paste selected clip (or copy, if pinned/copy-only mode)                         |
| `Space`                          | Toggle preview from the list                                                    |
| `Escape`                         | Dismiss the top layer, clear search or hide Beetroot                            |
| `Ctrl+1` through `Ctrl+9`        | Paste or copy the first through ninth clips in the open list                    |
| `Ctrl+C`                         | Copy selected clip to clipboard (without pasting)                               |
| `Alt+S`                          | Star / unstar selected clip                                                     |
| `Alt+T`                          | Open Transform menu for selected clip                                           |
| `Alt+G`                          | Edit tags of the selected clip (or of all selected clips)                       |
| `Ctrl+G`                         | Open the Tags filter when available, unless an existing shortcut takes priority |
| `Alt+Delete`                     | Delete the selection                                                            |
| `Ctrl+Z`                         | Undo deletion while available outside text editing                              |
| `Ctrl+Space`                     | Toggle multi-select on current clip                                             |
| `Ctrl+Click`                     | Toggle multi-select on clicked clip                                             |
| `Right-click`                    | Open context menu                                                               |
| `Shift+F10` or `ContextMenu` key | Open context menu for selected clip (keyboard)                                  |
| `Alt+P`                          | Pin / unpin window (customizable)                                               |
| `Alt+F`                          | Toggle follow cursor (customizable)                                             |

### Search Bar

| Shortcut                          | Action                    |
| --------------------------------- | ------------------------- |
| Start typing                      | Search after the shortcut |
| `.*` button                       | Toggle regex search mode  |
| `X` button or select all + delete | Clear search              |

### Preview Panel

| Shortcut            | Action                                      |
| ------------------- | ------------------------------------------- |
| `Arrow Up / Down`   | Navigate to previous / next clip in preview |
| `Space` or `Escape` | Close preview                               |
| `Ctrl+C`            | Copy selected text or the whole clip        |
| `Alt+G`             | Edit tags of the previewed clip             |
| `+` / `-` / `0`     | Zoom in, zoom out or fit an image           |
| `Alt+O`             | Open an image in your viewer when available |

### Transform Menu

| Shortcut            | Action           |
| ------------------- | ---------------- |
| `Arrow Up / Down`   | Choose an action |
| `Enter`             | Run the action   |
| `Escape` or `Alt+T` | Close the menu   |

### Context Menu

| Shortcut           | Action                   |
| ------------------ | ------------------------ |
| `Arrow Up / Down`  | Navigate menu items      |
| `Enter` or `Space` | Activate selected option |
| `Escape`           | Close menu               |

### Settings

| Shortcut                                  | Action                           |
| ----------------------------------------- | -------------------------------- |
| `Escape`                                  | Cancel a draft or close Settings |
| `Arrow Up / Down` or `Arrow Left / Right` | Navigate the Settings tabs       |
| `Home / End`                              | Jump to first / last tab         |

### Filter Bar

| Shortcut             | Action                      |
| -------------------- | --------------------------- |
| `Arrow Left / Right` | Switch between filter chips |
| `Home / End`         | Jump to first / last filter |

---

## Troubleshooting

### Beetroot won't open / hotkey doesn't work

- Make sure Beetroot is running (check for the icon in the system tray).
- Your hotkey might conflict with another application. Go to Settings > Shortcuts and try a different key combination.
- On German and French keyboards, the key to the left of `1` usually reads `^` or `²`. You can record a new shortcut in **Settings > Shortcuts**.

### Clipboard monitoring is paused

- Look for a yellow "Clipboard monitoring paused" banner at the top of the list.
- Click the pause/play button in the footer bar to resume. Monitoring resumes when Beetroot restarts.

### Beetroot says the database is damaged

- On startup, Beetroot attempts recovery after retaining the original database. Other startup failures stop with an error; keep the original and backups for investigation.
- After a successful restore, a notification warns that some recent clips may be missing.
- If no backup is available, a fresh database will be created.

### Cloud sync warning

Settings blocks Move and Switch when it detects a sync folder such as OneDrive, Dropbox, Google Drive or iCloud. Choose an unsynced folder.

### USB or network drive warning

Move and Switch reject detected removable and network drives. Use a local, unsynced folder.

### AI transforms not working

- **"Set API key in Settings"** means you need to enter a key for the selected provider in Settings > AI and click **Save key now**.
- **"API key is invalid"**: Double-check your key. Make sure you're using the correct key for the selected provider.
- **"Request timed out"**: The AI provider took too long to respond. Try again later or switch to a faster model.
- **"Empty response"**: The AI returned no content. Try a different prompt or model.
- **“Text too long for AI transform”** The limit applies to the whole clip, even if you highlight just part of it. Copy a shorter section as a new clip, then transform that clip.
- **Local LLM "Failed"**: Make sure your local model server (Ollama, LM Studio) is running and the endpoint URL is correct.

### OCR found no text

- OCR works best with clear, high-contrast text on a solid background.
- Very small, blurry, or stylized text may not be recognized.
- Check that Windows has OCR support installed for the language in the image. Installing it may need internet access.

### Window appears on the wrong monitor

In normal mode Beetroot opens on the monitor where your mouse cursor is. If it appears on the wrong screen, move your cursor to the desired monitor before pressing the hotkey.

### App icons not showing

Some applications (especially UWP/Store apps) may not show their icon. Beetroot uses multiple methods to find icons, but some apps store theirs in non-standard locations. This is cosmetic only and doesn't affect functionality.

### Settings won't save

- If you see an error message, read it carefully -- it usually explains what went wrong (e.g., shortcut conflict).
- Make sure no two shortcuts use the same key combination.
- The plain text hotkey must be different from the main hotkey.

---

## FAQ

**Q: Is Beetroot free?**
A: Yes, completely free.

**Q: Does Beetroot send my clipboard data anywhere?**
A: Beetroot stores history on your PC and has no sync service. When you request a cloud transform, Beetroot sends the selected clip’s full text or image, your prompt, a built-in instruction and model parameters to the chosen provider using your API key. It does not attach tags, notes, app details or other clips. See [PRIVACY.md](../../PRIVACY.md).

**Q: Can I use Beetroot without an internet connection?**
A: History, search and tags work offline. Windows OCR works offline once you install a supported OCR language. Installation may need internet access. A downloaded model can run offline if your local server is configured for it. Cloud transforms, saved-key tests and standalone update checks need internet access.

**Q: Does Beetroot capture passwords?**
A: Beetroot skips copies marked to exclude monitoring or Windows clipboard history. A restriction on cloud sync alone still allows local history. Without a marker or app exclusion, passwords can be saved. Local checks mask likely passwords and keys in the list and preview. **Reveal** shows the text in preview and lets you transform it. Copy and paste use the original stored text. Pause monitoring before copying anything you want to keep out of history. Monitoring resumes when Beetroot restarts.

**Q: Where is my data stored?**
A: By default, in `%APPDATA%\com.beetroot.desktop\`. Settings > Data shows your actual selected history folder. WebView settings and API keys are stored separately.

**Q: Can I sync my clipboard history across computers?**
A: Beetroot has no sync service. Keep the database out of synced folders to avoid corruption. Windows clipboard history and other clipboard apps can keep or sync clips you paste or copy, including AI results, under their own settings.

**Q: How do I remove a clip from history?**
A: Press `Alt+Delete` or right-click > Delete. Confirm for tagged clips. Use **Undo** or `Ctrl+Z` before hiding the popup. While pinned, Undo covers up to 20 deletions for up to 10 minutes. Deleting a clip does not erase backup copies.

**Q: What happens when I reach the history limit?**
A: The limit controls how many unprotected clips you see. Periodic cleanup removes the least recently used ones first and skips starred and tagged clips. For immediate removal, delete clips or use **Settings > Data > Clear history**.

**Q: Can I use multiple AI providers?**
A: You can configure keys for all providers, but only one is active at a time. Switch between them in Settings > AI. Your keys are saved for each provider.

**Q: How do I stop Beetroot from running?**
A: Right-click the system tray icon and select "Quit". To prevent it from starting with Windows, go to Settings > General and turn off Autostart.

**Q: Does Beetroot work on Windows 10?**
A: Yes. Windows 10 and Windows 11 are both supported. The Mica window effect is only available on Windows 11; Acrylic and Solid work on both.

**Q: What keyboard layouts are supported?**
A: Start typing immediately after the hotkey, including with Chinese, Japanese and Korean input methods. Search supports accents, AltGr and dead keys. Change the default `` Ctrl+` `` in Settings > Shortcuts if needed.

**Q: Can I export my clipboard history?**
A: Quit Beetroot from the tray and copy the entire selected history folder, including images and database sidecars. See the [backup instructions](../../PRIVACY.md#exporting-clipboard-history).

**Q: How do I report a bug?**
A: Go to Settings > About and click "Report issue" to open a GitHub issue. Include what you were doing, what you expected, and what happened instead.

---

_Last updated: 2026-12-17_
