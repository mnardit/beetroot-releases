# Security Policy

## Supported Versions

Only the latest release is supported with security updates.

| Version | Supported |
| ------- | --------- |
| Latest  | Yes       |
| Older   | No        |

## Reporting a Vulnerability

Report vulnerabilities privately using GitHub's [Report a vulnerability](https://github.com/mnardit/beetroot-releases/security/advisories/new) form.

Do not open public issues for security vulnerabilities. I will acknowledge reports within 48 hours and provide a fix timeline within 7 days.

## Security Model

- **Local history:** Clipboard history, including tags, is stored locally, by default in `%APPDATA%/com.beetroot.desktop/`. Beetroot has no clipboard-hosting service. Cloud AI sends selected content to your chosen provider.
- **CSP enforced:** `connect-src 'self'` restricts WebView connections. AI requests and saved-key validation run in Rust; CSP does not constrain native Rust networking.
- **Loopback-only local AI:** Beetroot accepts HTTP or HTTPS on `localhost`, `127.0.0.1` or `[::1]` and does not follow redirects. The local server's own processing, logging and network activity are outside Beetroot's control.
- **Network activity:** Disabling automatic updates stops startup checks for [release metadata](https://github.com/mnardit/beetroot-releases/releases/latest/download/latest.json). Manual checks/downloads, cloud AI transforms and saved-key tests still use the internet. Local AI uses loopback HTTP or HTTPS. Store updates are handled by Microsoft Store.
- **Path validation:** Image imports from Explorer check canonical paths and reject UNC paths and protected system directories. History-image deletion checks that files belong to the app's image directory.
- **Capture limits:** Text is limited to 1 MiB of UTF-8 data and clipboard images to 10 MiB of base64 data (about 7.5 MiB decoded). AI requests have separate limits.
- **Clipboard duplicate suppression:** Repeated events for the same clipboard content are suppressed within 500ms. Distinct content is not subject to a global capture throttle.
- **Clipboard exclusions** skip copies marked with `CF_CLIPBOARD_VIEWER_IGNORE`, `Clipboard Viewer Ignore`, `ExcludeClipboardContentFromMonitorProcessing` or `CanIncludeInClipboardHistory` set to zero. A cloud-sync restriction alone does not prevent local capture. The app exclusion list in WebView `localStorage` matches program file names. Unknown sources may still be saved.
- **Local masking** hides likely passwords and keys in the list and preview. It does not encrypt or remove the stored text. Reveal the text in preview before transforming it.
- **Automatic cleanup** keeps starred and tagged clips. Clear history also keeps them by default.
- **Automatic backups** use the SQLite Backup API for up to three rotating backups and up to three version snapshots taken before migrations.
- **Auto-recovery:** Startup can restore a corrupt database from a valid backup after preserving the original. Other startup failures stop with an error; recovery is not a guarantee against data loss.
- **Data folders** must be local. Settings blocks Move and Switch for detected cloud-sync folders, removable drives and network drives.

See [PRIVACY.md](PRIVACY.md) for the full privacy policy.
