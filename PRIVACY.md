# Privacy Policy

**Beetroot Clipboard Manager**

**Last updated:** 2026-12-17

This policy describes Beetroot 1.6.8. Versions before 1.6.7 store AI keys in WebView settings instead of Windows Credential Manager.

## 1. What Beetroot Stores

Beetroot is a Windows clipboard manager created by [Max Nardit](https://max.nardit.com). While monitoring is enabled, it captures supported clipboard content unless an exclusion or size limit applies. Clipboard history can contain passwords, personal information, financial data and private communications.

Stored history includes text, HTML for formatted paste, PNG images, timestamps, notes, stars, tags, source application names, window titles, app icons and executable names or paths. The database is not encrypted. Other software running as your Windows user may be able to read it.

Tag names, colors and assignments stay in the local history database. On first setup or upgrade to 1.6.8, profiles without tags get four examples (`work`, `personal`, `code` and `ideas`). If you delete them, they stay deleted.

The default data location is `%APPDATA%/com.beetroot.desktop/`, containing `clipboard.db`, the `images/` folder and database backups. **Settings > Data** shows the actual selected folder, which can differ after a Move or Switch. Sync software can upload files you keep in a synced folder.

Non-secret settings, including preferences, model selection and custom prompts, are stored separately in the WebView’s `localStorage`. The excluded program file names are stored there as `excludedApps` in `beetroot_settings`.

Local diagnostic output can include app names and file paths. Beetroot doesn’t upload it. Redact private details before sharing it.

### API Keys

Cloud API keys saved in Settings are stored in Windows Credential Manager, separately from settings. New keys briefly pass through the key editor and native command when saved. The native app loads them for provider requests. There is no frontend command to read a saved key back.

On managed or roaming Windows profiles, Credential Manager entries can roam between computers and `%APPDATA%` can be redirected.

On upgrade, Beetroot keeps an existing key in Credential Manager. Otherwise, it writes and verifies the legacy key before removing the old copy from WebView settings. If migration fails, you can retry or explicitly discard the old key. Ordinary settings saves cannot overwrite pending keys. Existing backups or old profiles may still contain legacy copies. Credential Manager does not protect against malicious software running as your Windows user.

Provider and model changes save automatically. Use **Save key now** or the delete button separately for the key. **Test** sends the saved key to the provider without sending clipboard content.

## 2. Network Activity

I don't collect usage analytics or crash reports. Beetroot has no history sync service.

Beetroot runs on Microsoft WebView2. Windows and Edge settings and Microsoft’s privacy policy govern the diagnostic data WebView2 sends to Microsoft. See [Data and privacy in WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/data-privacy).

| Action                              | Data sent                                                                                 | Destination / trigger                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloud AI transform                  | Clip text or image, prompt, built-in instruction, model parameters and API authentication | Selected provider, when you request a transform                                                                                                          |
| Saved-key test                      | API authentication in a model-list request, no clipboard content                          | Selected provider, when you press **Test**                                                                                                               |
| Local AI transform                  | Clip text or image, prompt, built-in instruction and model parameters                     | Your loopback server, when you request a transform                                                                                                       |
| Local endpoint test / model listing | Model-list request, no clipboard content                                                  | Your loopback server during setup or automatic model discovery                                                                                           |
| Update check                        | HTTP request for release metadata, no clipboard content or AI keys                        | [GitHub release metadata](https://github.com/mnardit/beetroot-releases/releases/latest/download/latest.json) at startup if enabled, or on a manual check |
| Update download                     | HTTP requests for the chosen installer                                                    | GitHub's release delivery infrastructure when you choose to install                                                                                      |
| External link                       | Normal browser request                                                                    | The destination website when you open a link                                                                                                             |

Internet services receive connection metadata such as your IP address. Their handling of that metadata is governed by their own policies, not by this document. Microsoft Store updates are handled by Microsoft Store, separately from Beetroot's built-in updater.

Disabling automatic updates stops the startup check, not manual checks, downloads, AI requests or browser links. Clipboard history, search and bundled code-language detection work offline. Windows OCR works offline once you install a supported OCR language. Installation may need internet access.

Beetroot saves successful AI results in local history and copies them to the clipboard. The prompt name and model can appear in history. When the window is hidden, completion and failure notifications can show the prompt name.

When you paste or copy a saved clip, Beetroot puts it back on the Windows clipboard. Windows clipboard history and other clipboard apps can keep or sync that content, including AI results, under their own settings.

### Cloud AI

Beetroot supports OpenAI, Gemini, Anthropic and DeepSeek. Cloud features require your own provider API key. Beetroot can submit images to all four providers, including DeepSeek. Processing depends on the selected model’s image support.

A cloud transform sends the full plain text of one clip or its image (base64-encoded, with its format), the chosen prompt, a built-in instruction and model parameters directly to the provider, authenticated with your key. Beetroot does not attach HTML formatting, notes, tags, source app details, window titles or other clips. Images may expose everything visible in a screenshot and any embedded PNG metadata. Consider the sensitivity of the content before submitting it. Beetroot does not control the provider's retention, training policies, processing locations or account settings.

| Provider  | API endpoint                        | Provider information                                                                                                                                                                                                     |
| --------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OpenAI    | `api.openai.com`                    | [API data controls](https://developers.openai.com/api/docs/guides/your-data)                                                                                                                                             |
| Gemini    | `generativelanguage.googleapis.com` | [Gemini API terms and data use](https://ai.google.dev/gemini-api/terms)                                                                                                                                                  |
| Anthropic | `api.anthropic.com`                 | [Claude API data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) · [Privacy policy](https://www.anthropic.com/legal/privacy)                                                        |
| DeepSeek  | `api.deepseek.com`                  | [Open Platform terms and data use (§5.5)](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) · [Privacy policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) |

Processing may take place outside your country. Check your provider's current API terms and any applicable organizational requirements before sending personal or confidential data. Beetroot does not establish those legal arrangements for you.

### Local AI

Beetroot restricts local AI connections to `localhost`, `127.0.0.1` or `[::1]` over HTTP or HTTPS. The server address may end in `/v1`. Beetroot rejects embedded credentials and does not follow redirects. The local server receives the selected text or image, prompt, built-in instruction and model parameters without a cloud API key. Beetroot may request the model list automatically for Ollama or to select a model when none is specified.

A downloaded model running locally can work without internet access. The local server's own logging, model downloads, forwarding and network activity are outside Beetroot's control. Configure that server accordingly; a loopback address alone does not guarantee its processing stays offline.

### Children

Beetroot has no accounts and isn’t directed at children. Cloud AI providers set their own age and data-use rules. For example, the [Gemini API terms](https://ai.google.dev/gemini-api/terms) require users to be at least 18.

## 3. Exclusions and Masking

Beetroot skips copies marked with `CF_CLIPBOARD_VIEWER_IGNORE`, `Clipboard Viewer Ignore` or `ExcludeClipboardContentFromMonitorProcessing`, or with `CanIncludeInClipboardHistory` set to zero. A zero `CanUploadToCloudClipboard` flag alone does not exclude a copy from local history. The plain-text hotkey leaves the clipboard intact when any of these restrictions apply, so formatting may remain. If Beetroot cannot verify the history and monitoring exclusions, it skips capture.

This depends on the copying application publishing the marker. It is not a guarantee that all passwords are detected. Sensitive text copied without such a marker can enter history. Pause monitoring before handling content you do not want recorded. Monitoring resumes when Beetroot restarts.

**Don't save clips from** in **Settings > General** skips new clips from matching programs. Beetroot reads clipboard content before checking the source and may retain the last excluded text or an image fingerprint in memory to suppress a repeated event. It does not add that copy to history. Unknown sources may still be saved. Excluding an app leaves earlier clips in place.

Beetroot checks locally for likely passwords and keys. It masks matching text in the list and preview, including recognized text in the OCR preview. **Reveal** shows the text for that preview. Switching clips, closing the preview or hiding Beetroot masks it again. Masking does not redact the image or change the original stored text. Copy and paste still use the original. To transform masked text, reveal it first. Detection can miss sensitive content.

## 4. Retention and Deletion

The history limit controls how many unprotected clips you see and how many Beetroot keeps after periodic cleanup. The default is 500. You can change it or turn on age-based deletion in **Settings > General**. Neither cleanup rule removes starred or tagged clips.

To remove clips from history right away, delete them or use **Settings > Data > Clear history**. Clearing history keeps starred and tagged clips unless you include them. It always keeps tag definitions, including names and colors. You can’t undo **Clear history**.

**Open in viewer** writes a temporary PNG copy for your image viewer. Beetroot tries to remove these copies at the next startup. Your viewer may keep its own copies.

Deleting a history entry is not secure erasure. Undo state, database backups, recovery copies, temporary viewer files and backups made by you or other software may still retain content. Database backups do not include separate PNG image files, WebView settings or Credential Manager keys. Check Windows clipboard history and other clipboard apps separately for copies.

### Removing Your Data

1. Note the selected data folder in **Settings > Data**. Delete saved keys for each cloud provider in **Settings > AI** before uninstalling.
2. Quit Beetroot from its tray menu, then uninstall it if you no longer use it.
3. In the current and any older data folders, remove only Beetroot’s files. These include `clipboard.db`, any `clipboard.db-wal` and `clipboard.db-shm` files, images, database backups and recovery copies. Delete a whole folder only after checking that nothing else is in it.
4. Close your image viewer and check `%TEMP%\com.beetroot.desktop.view\` for temporary PNG copies left by **Open in viewer**. Remove those copies.
5. Check your Windows profile for remaining Beetroot WebView settings and Credential Manager entries. Uninstalling Beetroot or deleting its history doesn’t always remove them.

Do not post databases, API keys, unredacted screenshots or other private content in a public issue.

## 5. Backup and Recovery

Beetroot keeps up to three rotating database backups and up to three version snapshots. On first launch of a version it attempts a snapshot of an existing database before running migrations. It also requests a backup after roughly 100 history writes. These copies cover the database only.

On database corruption, startup attempts recovery from a valid backup after retaining the original database. Other startup failures stop with an error. Recovery may lose changes since the last usable backup; neither automatic backups nor recovery guarantee against data loss.

If the selected folder is unavailable at startup, Beetroot can fall back to the default folder and retain the saved location for a later launch.

**Move** copies the database and images to a separate empty folder. Neither folder may contain the other. The old history remains. **Switch** copies nothing. Choose a different folder. It must be empty or contain a recognized Beetroot `clipboard.db`, except when switching back to the default folder. Both actions restart Beetroot. Settings blocks detected cloud-sync folders, removable drives and network drives for both actions.

### Exporting Clipboard History

1. In **Settings > Data**, note the full path shown under **Data location**. Use this actual selected directory, which may differ from the default `%APPDATA%/com.beetroot.desktop/` after a Move or Switch.
2. Right-click the Beetroot system tray icon and select **Quit**. Wait for the app to exit. Closing or hiding the popup leaves it running in the tray and does not stop database writes.
3. Keep Beetroot stopped while copying the entire selected directory. Include `clipboard.db`, any `clipboard.db-wal` and `clipboard.db-shm` files still present, the `images/` folder and database backups. Do not mix files from different locations or copies.

Copying only the base database while the app is running can omit committed recent history. A database-only export does not include PNG files. Neither a database export nor a complete history-folder copy includes the separately stored WebView settings or Credential Manager keys.

## 6. Security Measures and Limits

- The WebView CSP restricts direct connections; AI and updater requests run in native code and are not constrained by that CSP.
- Database operations use native commands and parameterized queries. Image access and deletion validate their paths.
- Text capture is limited to 1 MiB of UTF-8 data. Clipboard image capture is limited to 10 MiB of base64 data (7.5 MiB decoded). For image files copied in Explorer, Beetroot keeps the original PNG or converts JPEG, WebP, GIF, BMP or AVIF to PNG. The file and resulting PNG must each fit the decoded limit. AI transforms have [separate limits and timeouts](docs/public/AI_SETUP.md#troubleshooting).
- Repeated events for the same clipboard content are suppressed within 500 ms; distinct content has no global capture throttle.
- Low-level keyboard and mouse hooks handle popup input. Beetroot can briefly queue keys while the popup opens so you can start typing a search immediately. It does not keep a keystroke log.
- The optional **Copy notification** displays a confirmation such as “Copied” without showing the clipboard contents.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and the security model.

## 7. Questions and Changes

For general questions, use [GitHub Issues](https://github.com/mnardit/beetroot-releases/issues) without sharing private data. For vulnerabilities, use the [private reporting form](https://github.com/mnardit/beetroot-releases/security/advisories/new). Information you voluntarily submit in an issue or report is shared with GitHub and the people who can access that report; it is not automatic application telemetry.

This policy describes the desktop application, not the privacy practices of GitHub, Microsoft Store, AI providers or linked websites. The app does not require a Beetroot account. Local operation alone does not determine anyone's obligations under privacy law.

Changes to this policy are recorded in the repository; the date above identifies this revision.
