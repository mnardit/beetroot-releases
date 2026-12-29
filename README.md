<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Beetroot clipboard manager for Windows" width="700" />
</p>

<h1 align="center">Beetroot</h1>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases">Source code</a> · <a href="CONTRIBUTING.md">Contribute</a> · <a href="https://max.nardit.com">Max Nardit</a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><img src="https://img.shields.io/github/v/release/mnardit/beetroot-releases?label=version" alt="Version"></a>
  <a href="https://github.com/mnardit/beetroot-releases/releases"><img src="https://img.shields.io/github/downloads/mnardit/beetroot-releases/total" alt="Downloads"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/price-free-brightgreen" alt="Free">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><strong>Download Beetroot (free)</strong></a> · <a href="https://apps.microsoft.com/detail/9ng50mkds58x">Microsoft Store</a> · <a href="https://max.nardit.com/beetroot">Website</a> · <a href="https://github.com/mnardit/beetroot-releases/releases">Changelog</a>
</p>

<p align="center">
  <b>English</b> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.ru.md">Русский</a> · <a href="README.zh.md">中文</a> · <a href="README.ja.md">日本語</a>
</p>

I missed Paste when I moved from Mac to Windows, so I built Beetroot, a free, open-source clipboard manager for Windows. No ads, trials or paid tiers.

`Win+V` is fine for the last few things you copied. For that command you copied last Tuesday, type the part you remember in Beetroot, filter text clips by source app and press `Enter` to paste. Your history survives a restart.

## What’s new in 1.6.8

**Tags.** Press `Alt+G` to tag a clip, then filter by tag with `Ctrl+G` or type `#work` in search. If you don’t have any tags yet, Beetroot adds four to get you started (`work`, `personal`, `code` and `ideas`). Rename or delete them as you like. Automatic cleanup never removes starred or tagged clips.

**Typing in your language.** You can start typing in Chinese, Japanese or Korean as soon as you open Beetroot. I also fixed accents, dead keys and AltGr on French, German, Spanish and Polish layouts. Thanks for the bug reports.

**A cleaner look.** I redid the clip list, Settings and the welcome guide. The shortcuts are easier to spot now.

## Screenshots

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Filtering clips by tag" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Zooming in on an image in preview" width="46%">
</p>

<details>
<summary>More screenshots</summary>

|                                                                                         |                                                                                             |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="Light theme" width="400">               | <img src="docs/screenshots/search.png" alt="Search highlights matches" width="400">         |
| <img src="docs/screenshots/masked.png" alt="A masked password with Reveal" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="Don’t save clips from an app" width="400"> |
| <img src="docs/screenshots/ai-menu.png" alt="AI transforms" width="400">                | <img src="docs/screenshots/settings-appearance.png" alt="Themes in Settings" width="400">   |

</details>

## Install

Beetroot runs on Windows 10 and 11. Download the [x64 installer (.exe or .msi)](https://github.com/mnardit/beetroot-releases/releases/latest), install from the [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) or use a package manager.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

You can choose from 26 interface languages and 9 themes.

## Find a clip and use it

Press `Ctrl` and the key to the left of `1`, then start typing. On a US keyboard that’s `` Ctrl+` ``. Search can handle typos and finds words in notes and window titles too. Click `.*` for a regular expression or type `#work invoice` to find “invoice” in clips tagged `work`.

`Ctrl+click` several text clips to paste them together. Press `Space` in the list to preview code, add a note or zoom and pan an image. Right-click a screenshot and choose **Extract text (OCR)** to read the text on your PC with Windows OCR.

`Alt+T` opens the **Transform** menu. You can sort lines or remove duplicates offline.

For translations, summaries or your own prompts, set up a model in **Settings > AI**. Bring your own API key for OpenAI, Gemini, Anthropic or DeepSeek, or run a local model with Ollama or LM Studio. There’s no Beetroot subscription. Cloud and local models that support images can read the text in a screenshot or describe a picture. [AI setup](docs/public/AI_SETUP.md) · [User guide](docs/public/USER_GUIDE.md)

## Keyboard shortcuts

The first shortcut works anywhere. The rest are for the open clip list.

| Keys                     | Action                                                        |
| ------------------------ | ------------------------------------------------------------- |
| `Ctrl` + key left of `1` | Show or hide Beetroot                                         |
| `↑` / `↓`                | Select a clip                                                 |
| `←` / `→`                | Switch tabs when search is empty                              |
| `Enter` / `Ctrl+C`       | Paste / copy                                                  |
| `Ctrl+1` to `Ctrl+9`     | Paste or copy one of the first nine clips in the current list |
| `Space`                  | Toggle preview                                                |
| `Alt+S`                  | Star or unstar                                                |
| `Alt+G` / `Ctrl+G`       | Edit tags / filter by tag                                     |
| `Alt+T` / `Shift+F10`    | Open Transform / open the context menu                        |
| `Alt+P` / `Alt+F`        | Pin the window / open near the cursor                         |
| `Alt+Delete` / `Ctrl+Z`  | Delete / undo a recent deletion                               |
| `Esc`                    | Close a menu, clear search or hide Beetroot                   |

In **Settings > Shortcuts** you can change the global shortcut, set one for plain-text paste and remap Pin and Follow Cursor. [All shortcuts](docs/public/KEYBOARD_SHORTCUTS.md)

## FAQ

**What stays on my PC?** I don't collect usage analytics or crash reports. Beetroot saves history and tags in a local, unencrypted database and images as PNG files. If you run a cloud AI prompt, the provider you picked gets that one clip in full, text or image, plus your prompt. Beetroot leaves out notes, tags and other clips. [Privacy](PRIVACY.md)

**What about passwords?** If an app tells Windows to skip monitoring or leave a copy out of clipboard history, Beetroot skips it too. Beetroot masks likely passwords and keys in the list and preview but still saves the original. Choose **Reveal** to see it. To skip future clips from an app, right-click one and choose **Don’t save clips from …**. You can also pause monitoring before you copy. Monitoring resumes when Beetroot restarts.

**Where’s my API key stored?** In Windows Credential Manager, separate from your settings. Click **Save key now** in **Settings > AI**. Cloud transforms and **Test** use the saved key. **Test** doesn’t send a clip.

**Can I work offline?** Yes. History and search work offline. Windows OCR works offline once you install a supported OCR language. You may need internet access for the installation. A model you’ve downloaded can run offline too. What your local server logs or forwards depends on its settings.

**Where’s my data?** The default folder is `%APPDATA%\com.beetroot.desktop\`. Check **Settings > Data** for yours. Quit Beetroot from the tray before [backing up the whole folder](PRIVACY.md#exporting-clipboard-history). Settings and keys are separate. Keep the folder off network drives and out of OneDrive, Dropbox and Google Drive. Automatic database backups don’t include images or settings.

**How much history does Beetroot keep?** The default limit is 500 clips, plus starred and tagged clips. In Settings you can raise it to 1,000 or choose Unlimited. Cleanup runs periodically. To remove clips right away, delete them or clear history.

**How do updates work?** The standalone app checks GitHub after startup and lets you choose when to install. Turn off automatic checks in **Settings > General** or check manually in **Settings > About**. Microsoft Store handles its own updates.

## Troubleshooting

**The shortcut does nothing.** Check the tray icon and try another shortcut in Settings. Another app may be using yours.

**The clip copied but didn’t paste.** This can happen if the window is pinned, **Copy only** is on or the original input field is no longer active. Click where you want to paste and press `Ctrl+V`. Windows can also block automatic paste into an app running as administrator.

**OCR missed the text.** Check for OCR support for your language in Windows **Settings > Time & language > Language & region** (**Language** on Windows 10). Try a clearer screenshot.

**The update failed.** If you’re on 1.0.5 or earlier, [download the latest installer](https://github.com/mnardit/beetroot-releases/releases/latest) and update manually.

**Windows SmartScreen showed a warning.** Windows may warn you if it doesn’t recognize the publisher. The Tauri signature Beetroot checks on updates is separate from the Windows publisher signature. Get Beetroot from [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) or the [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). [More answers](docs/public/FAQ.md)

## Feedback

[Report a bug or suggest a feature](https://github.com/mnardit/beetroot-releases/issues). Tell me your Beetroot version (**Settings > About**), Windows version (`winver`) and how to reproduce the problem. Please hide private clips and keys in screenshots and remove app names and paths from any diagnostic output you share. Report security issues [privately](SECURITY.md).

## Contributing

Thanks for helping with translations and small fixes. Please talk to me before starting a bigger change. You’ll need Windows for native development, but frontend checks also run on Linux and macOS. You don’t need signing keys.

[Source](https://github.com/mnardit/beetroot-releases) · [Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Documentation](docs/public/index.md) · [Changelog](CHANGELOG.md)

## Code signing policy

Beetroot’s Windows installers are **not signed yet**. I’m applying to the [SignPath Foundation](https://signpath.org) program for open-source projects. Once Beetroot is accepted, signed releases will carry this note: “Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).”

- GitHub Actions builds each release from the source code in this repository.
- Committer, reviewer and approver: [Max Nardit](https://github.com/mnardit). I review outside contributions before merging them and approve each release for signing by hand.
- Privacy: Beetroot connects to GitHub to check for updates (you can turn off automatic checks) and to an AI provider only when you use it. See the [Privacy Policy](PRIVACY.md).

## License and credits

Beetroot is licensed under the [Apache License 2.0](LICENSE). Use it at home or at work, change it or share it. The license has the details. [NOTICE](NOTICE) · [Third-party licenses](THIRD_PARTY_NOTICES.md) · [Terms](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Fonts and SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
