import type { AppIconData } from "../hooks/useAppIcons";

/** Top-30 exe→human-readable name mapping */
const APP_NAME_MAP: Record<string, string> = {
  "chrome.exe": "Chrome",
  "firefox.exe": "Firefox",
  "msedge.exe": "Edge",
  "Code.exe": "VS Code",
  "Typora.exe": "Typora",
  "notepad.exe": "Notepad",
  "explorer.exe": "Explorer",
  "WINWORD.EXE": "Word",
  "EXCEL.EXE": "Excel",
  "POWERPNT.EXE": "PowerPoint",
  "Teams.exe": "Teams",
  "slack.exe": "Slack",
  "Discord.exe": "Discord",
  "Telegram.exe": "Telegram",
  "WindowsTerminal.exe": "Terminal",
  "cmd.exe": "Command Prompt",
  "powershell.exe": "PowerShell",
  "idea64.exe": "IntelliJ",
  "webstorm64.exe": "WebStorm",
  "sublime_text.exe": "Sublime Text",
  "Obsidian.exe": "Obsidian",
  "notion.exe": "Notion",
  "alacritty.exe": "Alacritty",
  "mintty.exe": "Git Bash",
  "Opera.exe": "Opera",
  "brave.exe": "Brave",
  "vivaldi.exe": "Vivaldi",
  "Cursor.exe": "Cursor",
  "windsurf.exe": "Windsurf",
  "phpstorm64.exe": "PhpStorm",
};

export function getAppDisplayName(
  exeName: string | null,
  appIcons?: Record<string, AppIconData>,
): string {
  if (!exeName) return "";
  // Check hardcoded map first (curated names > OS names)
  const lower = exeName.toLowerCase();
  for (const [key, val] of Object.entries(APP_NAME_MAP)) {
    if (key.toLowerCase() === lower) return val;
  }
  // Check app icons cache (OS-provided display name)
  if (appIcons?.[exeName]?.displayName) return appIcons[exeName]!.displayName;
  // Fallback: strip .exe, capitalize first letter
  const stripped = exeName.replace(/\.exe$/i, "");
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}
