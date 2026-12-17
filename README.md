# Beetroot

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md) · [日本語](README.ja.md)

**[Beetroot 1.6.8](https://github.com/mnardit/beetroot-releases/releases/tag/v1.6.8)** · [Download for Windows](https://github.com/mnardit/beetroot-releases/releases/latest) · [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) · [Website](https://max.nardit.com/beetroot)

I’m [Max Nardit](https://max.nardit.com). I made Beetroot, a free, open-source clipboard manager for Windows.

Win+V is handy for recent copies. What if you need a command you copied last Tuesday? Type the part you remember, pick the app you copied it from and press Enter to paste. Beetroot keeps your history across restarts.

## What’s new in 1.6.8

**Tags.** Press `Alt+G` to tag a clip. Press `Ctrl+G` to filter by tag, or type `#work` in search. If you don’t have any tags yet, Beetroot adds four to get you started (`work`, `personal`, `code` and `ideas`). Rename or delete them as you like. Automatic cleanup keeps starred and tagged clips.

**Typing in your language.** You can start typing in Chinese, Japanese or Korean as soon as you open Beetroot. I also fixed accents, dead keys and AltGr on French, German, Spanish and Polish layouts. Thanks for the bug reports.

**A cleaner look.** I redid the clip list, Settings and the welcome guide. The shortcuts are easier to spot now.

## Screenshots

<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Clipboard history in Beetroot’s dark theme" width="700">
</p>

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Filtering clips by tag" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Zooming in on an image in preview" width="46%">
</p>

<details>
<summary>More screenshots</summary>

|                                                                                         |                                                                                             |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="Light theme" width="400">               | <img src="docs/screenshots/search.png" alt="Search highlights matches" width="400">         |
| <img src="docs/screenshots/masked.png" alt="A masked password with Reveal" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="Don't save clips from an app" width="400"> |
| <img src="docs/screenshots/ai-menu.png" alt="AI transforms" width="400">                | <img src="docs/screenshots/settings-appearance.png" alt="Themes in Settings" width="400">   |

</details>

## Install

For Windows 10 and 11. Get the [x64 installer (.exe or .msi)](https://github.com/mnardit/beetroot-releases/releases/latest) or install Beetroot from the [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). If you use a package manager, pick one of these.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

## Find a clip and use it

Press `` Ctrl+` `` (Ctrl and the backtick key) and start typing. Try a word from a note, or click `.*` for a regular expression. Type `#work invoice` to find invoices in clips tagged `work`.

Ctrl+click several text clips to paste them together. Press Space in the list to preview code, add a note or zoom and pan an image. To get text out of a screenshot, right-click it and choose **Extract text (OCR)**. Windows does that on your PC.

`Alt+T` opens Transform. You can sort lines or remove duplicates offline. For translation or a summary, set up OpenAI, Gemini, Anthropic, DeepSeek or a local model in **Settings > AI**. [AI setup](docs/public/AI_SETUP.md) · [User guide](docs/public/USER_GUIDE.md)

## Keyboard shortcuts

The first shortcut works anywhere. The rest are for the open clip list.

| Keys                    | Action                                      |
| ----------------------- | ------------------------------------------- |
| `` Ctrl+` ``            | Show or hide Beetroot                       |
| `↑` / `↓`               | Select a clip                               |
| `←` / `→`               | Switch tabs when search is empty            |
| `Enter` / `Ctrl+C`      | Paste / copy                                |
| `Ctrl+1` to `Ctrl+9`    | Use clips 1 to 9 in the current list        |
| `Space`                 | Toggle preview                              |
| `Alt+S`                 | Star or unstar                              |
| `Alt+G` / `Ctrl+G`      | Edit tags / filter by tag                   |
| `Alt+T` / `Shift+F10`   | Open Transform / open the context menu      |
| `Alt+P` / `Alt+F`       | Pin the window / open near the pointer      |
| `Alt+Delete` / `Ctrl+Z` | Delete / undo a recent deletion             |
| `Esc`                   | Close a menu, clear search or hide Beetroot |

In **Settings > Shortcuts** you can change the global shortcut, set one for plain-text paste and remap Pin and Follow Cursor. [All shortcuts](docs/public/KEYBOARD_SHORTCUTS.md)

## FAQ

**What stays on my PC?** Beetroot has no telemetry. History and tags stay in a local, unencrypted database. Beetroot also stores images as PNG files. Cloud AI sends the selected clip’s full text or image, your prompt, a built-in instruction and model settings to the provider you chose. It leaves out notes, tags and other clips. [Privacy](PRIVACY.md)

**What about passwords?** Beetroot skips copies marked to exclude monitoring or Windows clipboard history. It hides likely passwords and keys in the list and preview. **Reveal** shows the original, which is still saved. To keep future clips from an app out of history, right-click one and choose **Don’t save clips from …**. You can also pause monitoring before you copy.

**Where’s my API key stored?** Click **Save key now** in **Settings > AI** to store it in Windows Credential Manager. Cloud transforms and **Test** use the saved key. The test sends no clip.

**Can I work offline?** Yes. History, search and Windows OCR work offline. So can a downloaded model running on a local server. Check that server’s logging and forwarding settings.

**Where’s my data?** The default folder is `%APPDATA%\com.beetroot.desktop\`. Check **Settings > Data** for yours. Quit Beetroot from the tray before [backing up the whole folder](PRIVACY.md#exporting-clipboard-history). Settings and keys are separate.

**How do updates work?** The standalone app checks GitHub after startup. You choose when to install. Turn off automatic checks in **Settings > General** or check manually under **About**. Microsoft Store handles its own updates.

## Troubleshooting

**The shortcut does nothing.** Check the tray icon and try another shortcut in Settings. Another app may be using yours.

**The clip copied but didn’t paste.** A pinned window, Copy only mode or a lost destination can cause this. Click where you want to paste and press `Ctrl+V`. Windows can also block automatic paste into an app running as administrator.

**OCR missed the text.** Check that the language pack is installed in Windows. Try a clearer screenshot.

**The updater failed or SmartScreen appeared.** For older versions (1.0.5 or earlier), update manually. Get the installer from [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) and check its origin before running it. Tauri update signatures and Windows publisher signatures are separate. [More answers](docs/public/FAQ.md)

## Feedback

[Report a bug or suggest a feature](https://github.com/mnardit/beetroot-releases/issues). Tell me your Beetroot version (**Settings > About**), Windows version (`winver`) and how to reproduce the problem. Please remove private clips and keys from screenshots. Report security issues [privately](SECURITY.md).

## Contributing

I welcome translations and small fixes. For a bigger change, please talk to me first. Native development needs Windows. Frontend checks also run on Linux and macOS. You don’t need signing keys.

[Source](https://github.com/mnardit/beetroot-releases) · [Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Documentation](docs/public/index.md) · [Changelog](CHANGELOG.md)

## License and credits

[Apache 2.0](LICENSE) permits personal and commercial use, modification and redistribution under its terms. [Author](NOTICE) · [Third-party licenses](THIRD_PARTY_NOTICES.md) · [Terms](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Fonts and SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
