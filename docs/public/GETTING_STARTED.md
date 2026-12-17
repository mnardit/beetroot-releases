# Getting Started with Beetroot

Start with a clip you want to use again.

**Documentation scope:** Current source and the 1.6.8 GitHub installers. See the [documentation index](index.md).
**Last updated:** 2026-12-17

---

## Install Beetroot

Use the [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x), an installer or a package manager.

### Installer (recommended)

Download the x64 `.exe` or `.msi` installer from [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases/latest) and run it on Windows 10 or 11.

### Scoop

```
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot
```

### Winget

```
winget install MNardit.Beetroot
```

### Chocolatey

```
choco install beetroot
```

---

## First Launch

Once you open Beetroot, look for its icon in the system tray near the clock.

While monitoring is on, Beetroot saves supported text and images unless an exclusion or size limit applies. Pause monitoring before copying private text. Monitoring resumes when Beetroot restarts. Masking hides likely passwords and keys on screen but saves the original. To skip future clips from an app, right-click one of its clips and choose **Don’t save clips from …**.

---

## Five Essential Actions

### 1. Open Beetroot

Press `` Ctrl+` `` (Ctrl and the key to the left of `1`). Beetroot opens on the monitor where your pointer is. In normal mode you can often browse clips without taking focus away from your app.

> If the shortcut is awkward on your keyboard, change it in Settings > Shortcuts.

### 2. Paste from History

Open Beetroot using the hotkey, then select a clip and press **Enter**. In normal paste mode it returns to the original input and pastes. Pinned windows, copy-only settings or an unavailable target copy with feedback instead; focus the destination and paste manually.

### 3. Search Your History

Start typing after the shortcut, including with a Chinese, Japanese or Korean input method. Search checks text and notes and can match app names and window titles. Press Enter to use the selected result. Focusing search can end an Explorer rename. If that happens, paste manually.

### 4. Star or Tag Important Clips

Press **Alt+S** to star a clip or **Alt+G** to tag it. Try **Ctrl+G** to filter by tag or type `#work` in search. Profiles without tags get four examples once (`work`, `personal`, `code` and `ideas`). Automatic cleanup keeps starred and tagged clips.

### 5. Transform a Clip

Press **Alt+T**. Eight built-in text actions, including Sort Lines, work offline. For AI prompts on text or images, set up a cloud key or a local model in Settings > AI.

---

## Common Keyboard Shortcuts

| Shortcut               | Action                                                        |
| ---------------------- | ------------------------------------------------------------- |
| `` Ctrl+` ``           | Show or hide Beetroot                                         |
| **Arrow Up / Down**    | Navigate the clip list                                        |
| **Arrow Left / Right** | Switch tabs when search is empty                              |
| **Enter**              | Paste, or copy in pinned or copy-only mode                    |
| **Space**              | Toggle preview from the list                                  |
| **Escape**             | Close the top layer, clear search or hide Beetroot            |
| **Alt+S**              | Star / unstar the selected clip                               |
| **Alt+G**              | Edit tags of the selected clip                                |
| **Ctrl+G**             | Filter the list by tag                                        |
| **Alt+T**              | Open the Transform menu                                       |
| **Alt+Delete**         | Delete the selected clip                                      |
| **Ctrl+C**             | Copy the selected clip to clipboard                           |
| **Ctrl+1 to Ctrl+9**   | Paste or copy one of the first nine clips in the current list |

For the full list, see [Keyboard Shortcuts](KEYBOARD_SHORTCUTS.md).

---

## Next Steps

- Read the full **[User Guide](USER_GUIDE.md)** for a walkthrough of the app.
- Set up **[AI Transforms](AI_SETUP.md)** to translate, summarize, fix grammar, and more.
- Check the **[FAQ](FAQ.md)** if you have questions.

---

_Last updated: 2026-12-17_
