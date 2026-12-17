import { createContext, useContext } from "react";

export type Language =
  | "en"
  | "ru"
  | "de"
  | "es"
  | "zh"
  | "ja"
  | "fr"
  | "pt"
  | "ko"
  | "tr"
  | "it"
  | "pl"
  | "nl"
  | "uk"
  | "th"
  | "hi"
  | "id"
  | "vi"
  | "cs"
  | "hu"
  | "ro"
  | "sv"
  | "da"
  | "fi"
  | "nb"
  | "ms";
export const LANGUAGES: { id: Language; label: string }[] = [
  { id: "en", label: "English" },
  { id: "ru", label: "Русский" },
  { id: "de", label: "Deutsch" },
  { id: "es", label: "Español" },
  { id: "zh", label: "中文" },
  { id: "ja", label: "日本語" },
  { id: "fr", label: "Français" },
  { id: "pt", label: "Português" },
  { id: "ko", label: "한국어" },
  { id: "tr", label: "Türkçe" },
  { id: "it", label: "Italiano" },
  { id: "pl", label: "Polski" },
  { id: "nl", label: "Nederlands" },
  { id: "uk", label: "Українська" },
  { id: "th", label: "ไทย" },
  { id: "hi", label: "हिन्दी" },
  { id: "id", label: "Bahasa Indonesia" },
  { id: "vi", label: "Tiếng Việt" },
  { id: "cs", label: "Čeština" },
  { id: "hu", label: "Magyar" },
  { id: "ro", label: "Română" },
  { id: "sv", label: "Svenska" },
  { id: "da", label: "Dansk" },
  { id: "fi", label: "Suomi" },
  { id: "nb", label: "Norsk Bokmål" },
  { id: "ms", label: "Bahasa Melayu" },
];

export const en = {
  // General
  cancel: "Cancel",
  save: "Save",
  delete: "Delete",
  close: "Close",
  paste: "Paste",
  deleted: "Deleted 1 clip",
  undo: "Undo",

  // Search
  "search.label": "Search clips",
  "search.placeholder": "Search clips or type #tag…",
  "search.regexPlaceholder": "Regex pattern...",
  "search.resultCount": "{count} found",
  "search.clear": "Clear search",
  "search.regexTooltip": "Regular expression search",
  "search.unclosedGroup": "Unclosed group",
  "search.closeGroup": "Add a closing parenthesis.",
  "search.unclosedClass": "Unclosed character class",
  "search.closeClass": "Add a closing bracket.",
  "search.fixRegex": "Check the pattern or turn off regular expression search.",
  "search.invalidRegex": "Invalid regex",

  // Filter
  "filter.previous": "Previous filters",
  "filter.next": "Next filters",
  "filter.label": "Filters",
  "filter.type": "Clip type",
  "filter.oneClip": "{count} clip",
  "filter.all": "All",
  "filter.allTags": "All tags",
  "filter.byApp": "Filter by app",
  "filter.appActive": "App filter: {name}",
  "filter.changeApp": "Change app filter, {name}",
  "filter.clearApp": "Clear app filter “{name}”",
  "filter.changeTag": "Change tag filter, {name}",
  "filter.tagActive": "Tag filter: {name}",
  "filter.clearTag": "Clear tag filter “{name}”",
  "filter.pinned": "Starred",
  "filter.text": "Text",
  "filter.images": "Images",
  "filter.notes": "Notes",
  "filter.apps": "Apps",
  "filter.searchApps": "Search apps…",
  "filter.sortLastUsed": "Last used",
  "filter.sortMostUsed": "Most used",
  "filter.sortAlpha": "Alphabetical",
  "filter.noAppsFound": "No apps found",
  "filter.aiTransform": "AI transform",
  "filter.tags": "Tags",
  "filter.searchTags": "Search tags…",
  "filter.searchTagsLabel": "Search tags",
  "filter.clearTagSearch": "Clear tag search",
  "filter.noTagsFound": "No tags found",
  "tags.title": "Tags",
  "tags.titleMany": "Tags for {count} clips",
  "tags.findPlaceholder": "Find or create a tag…",
  "tags.findLabel": "Find or create a tag",
  "tags.create": "Create “{name}”",
  "tags.savedHint": "Saved as you go",
  "tags.mixedCount": "Applied to {assigned} of {total} selected clips",
  "tags.removeFromAll": "Remove from all selected clips",
  "tags.showClips": "Show clips tagged “{name}”",
  "tagColor.0": "Coral",
  "tagColor.1": "Amber",
  "tagColor.2": "Ochre",
  "tagColor.3": "Emerald",
  "tagColor.4": "Teal",
  "tagColor.5": "Sky",
  "tagColor.6": "Violet",
  "tagColor.7": "Orchid",
  "tagColor.none": "No color",
  "tags.empty": "No tags yet. Type a name and press Enter.",
  "tags.invalid": "A tag name has 1–32 characters, without # or line breaks.",
  "tags.nameRequired": "Enter a tag name.",
  "tags.removeHash": "Remove # from the tag name.",
  "tags.removeControls": "Remove line breaks and control characters from the tag name.",
  "tags.tooLong": "Shorten the tag name to 32 characters or fewer.",
  "tags.saveFailed": "Could not save tags",
  "confirm.deleteClipTitle": "Delete this clip?",
  "confirm.deleteTagged": "This clip is tagged. Deleting it will remove it from your history.",
  "confirm.deleteClipButton": "Delete clip",
  "confirm.deleteClipsTitle": "Delete {total} clips?",
  "confirm.deleteTaggedOne":
    "One selected clip is tagged. All {total} selected clips will be removed from your history.",
  "confirm.deleteTaggedMany":
    "{tagged} of the {total} selected clips are tagged. All selected clips will be removed from your history.",
  "confirm.deleteClipsButton": "Delete {total} clips",
  "confirm.deleteTagTitle": "Delete the tag \u201c{name}\u201d?",
  "confirm.deleteTagOne":
    "The clip will stay in your history. If it has no other tags or star, it can be removed during cleanup.",
  "confirm.deleteTagMany":
    "This removes the tag from {count} clips. The clips will stay in your history. Clips with no other tags or star can be removed during cleanup.",
  "confirm.deleteTagButton": "Delete tag",
  "confirm.mergeTitle": "Merge “{source}” into “{target}”?",
  "confirm.mergeMessage":
    "Clips tagged “{source}” will get “{target}”. The “{source}” tag will be deleted. Clips that already have both tags will keep one copy of “{target}”.",
  "confirm.mergeButton": "Merge tags",

  // Empty state
  "empty.noMatch": "No matching clips",
  "empty.noMatchHint": "Try a different search term",
  "empty.tagHint": "Try another tag or clear the filter.",
  "empty.filterHint": "Try another filter or clear the filters.",
  "empty.clearFilters": "Clear filters",
  "empty.noItems": "Clipboard history is empty",
  "empty.noItemsHint": "Copy something to get started",

  // Footer
  "footer.toggle": "Toggle",
  "footer.selectionActions": "Selection actions",
  "footer.window": "Window",
  "footer.selected": "{count} selected \u00B7 Ctrl+Click to toggle",
  "footer.navigate": "Navigate",
  "footer.tagHintAction": "Tag and keep",
  "footer.selectedShort": "{count} selected",
  "footer.tagsLabel": "Edit tags for {count} selected clips",
  "footer.separatorMenu": "Paste selected clips, separated by",
  "footer.shortcuts": "Keyboard shortcuts",
  "footer.resumeMonitor": "Resume monitoring",
  "footer.pauseMonitor": "Pause monitoring",
  "footer.pinWindow": "Pin on top",
  "footer.settings": "Settings",
  "footer.followCursorOn": "Follow cursor",
  "footer.resume": "Resume",
  "footer.monitorPaused": "Clipboard monitoring paused",

  // Separator menu
  "sep.newline": "Newline",
  "sep.comma": "Comma",
  "sep.space": "Space",
  "sep.tab": "Tab",
  "sep.none": "None",

  // Toast
  "toast.pasted": "Pasted",
  "toast.copied": "Copied to clipboard",
  "toast.pasteFailed": "Paste failed",
  "toast.loadFailed": "Could not load the full clip. Try again.",
  "toast.viewerFailed": "Failed to open image in viewer",
  "toast.explorerFailed": "Failed to open Explorer",
  "toast.deletedItems": "Deleted {count} clips",
  "toast.restoredClip": "Restored 1 clip",
  "toast.restoredItems": "Restored {count} clips",
  "toast.oneImage": "Select one image at a time.",
  "toast.pastedItems": "Pasted {count} clips",
  "toast.copiedItemsSkipped": "Copied {count} clips ({skipped} images skipped)",
  "toast.pastedItemsSkipped": "Pasted {count} clips ({skipped} images skipped)",
  "toast.ocrSuccess": "Text extracted and added to history",
  "toast.ocrEmpty": "No text found in image",
  "toast.ocrFailed": "OCR failed",
  "toast.aiProcessing": "Processing {name}...",
  "toast.aiCompleted": "✓ {name}",
  "toast.aiFailed": "{name} — {error}",
  "toast.pinned": "Starred",
  "toast.unpinned": "Unstarred",
  "toast.ocrStarted": "Extracting text...",
  "toast.imageFormatNotSupported": "This image format is not supported from File Explorer",
  "toast.settingsSaveFailed": "Couldn't save settings — your browser storage may be full",

  // Settings
  "settings.title": "Settings",
  "settings.saved": "Saved",
  "settings.change": "Change",
  "settings.reverted": "Couldn’t save. The setting is back to its last saved value.",
  "settings.hotkeyUnavailable": "{key} is unavailable. The hotkey was not changed.",
  "settings.rollbackFailed": "Couldn’t restore the previous setting. Restart Beetroot.",
  "settings.invalidEndpoint":
    "Invalid endpoint. Use a local HTTP or HTTPS URL without credentials.",
  "settings.moveNotEmpty":
    "This folder isn’t empty. Nothing changed. Choose an empty folder or use Switch.",
  "settings.moveInvalid":
    "Can’t use this folder. Nothing changed. Choose a separate, empty folder.",
  "settings.moveMissingImage":
    "An image in your history is missing. Nothing moved. Exit Beetroot from the tray, reopen it and try again.",
  "settings.moveFailed": "Couldn’t move the data. Beetroot still uses the original folder.",
  "settings.moveTitle": "Move the data folder?",
  "settings.switchTitle": "Switch data folders?",
  "settings.movePath": "Beetroot will copy the database and images to {path} and restart.",
  "settings.switchPath":
    "Beetroot will restart using the history in {path} without copying anything.",
  "settings.switchEmptyPath":
    "Beetroot will restart using {path} without copying anything. You’ll start with an empty history.",
  "settings.moveRestart": "Move and restart",
  "settings.clearHistory": "Clear history",
  "settings.clearHint": "Starred and tagged clips are kept by default.",
  "settings.clearTitle": "Clear history?",
  "settings.clearSome":
    "Clips and images to delete: {count}. Starred or tagged clips to keep: {kept}. This cannot be undone.",
  "settings.clearAll":
    "All {total} clips and their images will be deleted, including starred and tagged clips. This cannot be undone.",
  "settings.includeProtected": "Also delete starred and tagged clips",
  "settings.theme": "Theme",
  "settings.system": "System",
  "settings.historyLimit": "History limit",
  "settings.unlimited": "Unlimited",
  "settings.hotkeyRecording": "Press a key combination...",
  "settings.hotkeyReset": "Reset",
  "settings.plainTextHotkeyHint": "Paste clipboard as plain text, stripping formatting.",
  "settings.plainTextHotkeyNone": "None",
  "settings.plainTextHotkeyConflict": "Plain text hotkey must differ from the main hotkey",
  "settings.shortcutConflict":
    "Shortcuts must be unique — two actions cannot share the same key combination",
  "settings.autostart": "Autostart",
  "settings.autostart.disabledByUser":
    "Autostart was disabled in Windows Task Manager. Re-enable it there: Task Manager → Startup apps → Beetroot → Enable.",
  "settings.autostart.disabledByPolicy":
    "Autostart is disabled by your organization's policy or not supported on this device.",
  "settings.autoUpdate": "Auto-update",
  "settings.autoUpdateHint":
    "When disabled, the app makes no automatic network connections (unless you use AI transforms).",
  "settings.rememberFilter": "Remember selected filter",
  "settings.rememberFilterHint":
    "Keep the last selected filter (Starred, Text, etc.) when closing the window.",
  "settings.copiedOverlay": "Copy notification",
  "settings.copiedOverlayHint": "Show a brief confirmation when you copy something.",
  "settings.overlayPosition": "Position",
  "settings.overlayPosition.cursor": "Near cursor",
  "settings.overlayPosition.topCenter": "Top center",
  "settings.overlayPosition.bottomCenter": "Bottom center",
  "settings.overlayDuration": "Duration",
  "settings.overlayDuration.quick": "Quick",
  "settings.overlayDuration.comfortable": "Comfortable",
  "settings.overlayDuration.visible": "Visible",
  "settings.overlayAnimation": "Animation",
  "settings.overlayAnimation.fadeDown": "Fade down",
  "settings.overlayAnimation.fadeUp": "Fade up",
  "settings.overlayAnimation.fade": "Fade",
  "settings.overlayAnimation.scaleDown": "Scale down",
  "settings.overlayAnimation.pop": "Pop",
  "settings.overlayAnimation.blur": "Blur",
  "overlay.copied": "Copied",
  "settings.autoDelete": "Auto-delete after",
  "settings.never": "Never",
  "settings.1day": "1 day",
  "settings.7days": "7 days",
  "settings.30days": "30 days",
  "settings.dataLocation": "Data location",
  "settings.dataLocationHint":
    "Move copies your database and images to a new folder, and Switch points to a different folder without copying (empty folder = fresh start).",
  "settings.moving": "Moving...",
  "settings.move": "Move",
  "settings.switch": "Switch",
  "settings.switching": "Switching...",
  "settings.data": "Data",
  "settings.tags": "Tags",
  "settings.tagsEmpty": "No tags yet. Create one here, or select a clip and press Alt+G.",
  "settings.tagRename": "Rename tag {name}",
  "settings.tagDelete": "Delete tag {name}",
  "settings.tagColor": "Color of {name}: {color}",
  "settings.tagColorMenu": "Colors for tag {name}",
  "settings.tagColumn": "Tag",
  "settings.clipsColumn": "Clips",
  "settings.sortByName": "Sort by name",
  "settings.sortByCount": "Sort by clip count",
  "settings.tagsShown": "{shown} of {total} tags",
  "settings.manageTags": "Manage tags",
  "settings.newTag": "New tag",
  "settings.tagName": "Tag name",
  "settings.createTag": "Create tag",
  "settings.tagExistsNamed": "A tag named “{name}” already exists.",
  "settings.saveName": "Save name",
  "settings.cancelRename": "Cancel rename",
  "settings.deleting": "Deleting...",
  "settings.saving": "Saving...",
  "settings.language": "Language",
  "settings.pasteMode": "Clip click action",
  "settings.pasteAuto": "Auto-paste",
  "settings.pasteCopy": "Copy only",
  "settings.accentColor": "Accent color",
  "settings.resetAccent": "Reset",
  "settings.accentRefused": "This color doesn’t provide enough contrast for this theme.",
  "settings.fontSize": "Font size",
  "settings.fontCompact": "Compact",
  "settings.fontSmall": "Small",
  "settings.fontDefault": "Default",
  "settings.fontLarge": "Large",
  "settings.fontLarger": "Larger",
  "settings.fontLargest": "Largest",
  "settings.uiFont": "UI font",
  "settings.uiFontHint": "Font for interface elements and plain text.",
  "settings.codeFont": "Code font",
  "settings.codeFontHint": "Font for code, regex, JSON, and monospace content.",
  "settings.pasteFormat": "Paste format",
  "settings.pasteFormatPlain": "Plain text",
  "settings.pasteFormatOriginal": "Original",
  "settings.pasteModeHint": "Auto-paste types directly into the active app.",
  "settings.pasteFormatHint": "Plain text strips formatting, and Original keeps rich text.",
  "settings.autoDeleteHint":
    "Automatically removes clips older than this, except starred and tagged ones.",
  "settings.historyLimitHint":
    "Oldest clips are removed when the limit is reached, except starred and tagged ones.",
  "settings.windowEffectHint": "Mica requires Windows 11, and Acrylic works on Windows 10+.",
  "settings.windowPosition": "Window position",
  "settings.windowPositionHint": "Where the window appears on the monitor when opened via hotkey.",
  "settings.positionCenter": "Center",
  "settings.positionTopLeft": "Top left",
  "settings.positionTopRight": "Top right",
  "settings.positionBottomLeft": "Bottom left",
  "settings.positionBottomRight": "Bottom right",

  // Settings tabs
  "settings.previousTabs": "Previous tabs",
  "settings.nextTabs": "Next tabs",
  "settings.previousOptions": "Previous options",
  "settings.nextOptions": "Next options",
  "settings.tabGeneral": "General",
  "settings.tabAppearance": "Appearance",
  "settings.tabAI": "AI",
  "settings.tabData": "Data",
  "settings.tabShortcuts": "Shortcuts",
  "settings.tabAbout": "About",

  // About
  "settings.aboutVersion": "Version {version}",
  "settings.aboutGithub": "GitHub",
  "settings.aboutReportIssue": "Report issue",
  "settings.aboutPrivacy": "Privacy policy",
  "settings.aboutTerms": "Terms of service",
  "settings.aboutCredits": "Built with Tauri + React",
  "settings.checkForUpdates": "Check for updates",

  // AI
  "settings.aiModel": "Model",
  "settings.aiPrompts": "Custom prompts",
  "settings.aiPromptName": "Name",
  "settings.aiPromptText": "Prompt instruction",
  "settings.aiAddPrompt": "+ Add prompt",
  "settings.aiQuickAccess": "Quick menu (max 5)",
  "settings.aiQuickAccessHint": "Appears in right-click menu.",
  "settings.aiKeyInput": "API key",
  "settings.aiSaveKey": "Save key now",
  "settings.aiDeleteKey": "Delete saved key",
  "settings.aiKeySaved": "Key saved in Windows Credential Manager",
  "settings.aiKeyMissing": "No saved key",
  "settings.aiKeyStorageError": "Could not update the saved key or its status. Try again.",
  "settings.aiMigrationError":
    "Could not migrate or load API keys. Existing keys have been preserved.",
  "settings.aiRetryKeys": "Retry key migration",
  "settings.aiDiscardLegacy": "Discard old key",
  "settings.aiConfirmDiscard": "Confirm discard",
  "settings.aiDiscardLegacyConfirm":
    "Discard the old {provider} API key? You will need to enter it again. Other keys and keys already in Windows Credential Manager will be kept.",
  "settings.aiTestKey": "Test",
  "settings.aiKeyValid": "API key is valid",
  "settings.aiKeyInvalid": "API key is invalid",
  "settings.aiKeyTesting": "Testing...",
  "settings.aiModelNanoDesc":
    "Fastest and cheapest — simple transforms (uppercase, cleanup, summarize).",
  "settings.aiModelMiniDesc": "Smarter — complex tasks (rewrite, translate, code generation).",
  "settings.aiDescription": "Requires your own OpenAI API key (BYOK) from platform.openai.com.",
  "settings.aiProvider": "AI provider",
  "settings.aiLocalPreset": "Local AI preset",
  "settings.aiProviderOpenai": "OpenAI",
  "settings.aiProviderLocal": "Local LLM",
  "settings.localEndpoint": "Endpoint URL",
  "settings.localEndpointHint": "OpenAI-compatible endpoint (LM Studio, Ollama, llama.cpp).",
  "settings.localModel": "Model name",
  "settings.localModelHint": "Leave empty to auto-detect",
  "settings.localTestConnect": "Test",
  "settings.localConnectedShort": "Connected",
  "settings.localFailed": "Failed",
  "settings.localCustom": "Custom",
  "settings.aiProviderGemini": "Google Gemini",
  "settings.geminiDescription": "Requires your own Gemini API key (BYOK) from aistudio.google.com.",
  "settings.geminiModelFlashDesc": "Fast & smart — best price-performance for reasoning tasks.",
  "settings.geminiModelFlashLiteDesc": "Fastest & cheapest — lightweight, high-volume tasks.",
  "settings.aiProviderAnthropic": "Anthropic",
  "settings.anthropicDescription":
    "Requires your own Anthropic API key (BYOK) from console.anthropic.com.",
  "settings.anthropicModelHaikuDesc": "Fastest & cheapest — lightweight tasks, high throughput.",
  "settings.anthropicModelSonnetDesc": "Fast & smart — best balance of speed and quality.",
  "settings.aiProviderDeepSeek": "DeepSeek",
  "settings.deepseekDescription":
    "Requires your own DeepSeek API key (BYOK) from platform.deepseek.com.",
  "settings.deepseekModelChatDesc": "Fast & versatile — best for everyday text transformations.",
  "settings.deepseekModelReasonerDesc":
    "Deep reasoning — complex tasks, chain-of-thought analysis.",
  "settings.aiQuickHeader": "Quick",
  "settings.promptType": "Prompt type",
  "settings.promptTypeText": "Text",
  "settings.promptTypeImage": "Image",

  // Loading
  loading: "Loading...",

  // Context menu
  "ctx.paste": "Paste",
  "ctx.copy": "Copy",
  "ctx.pin": "Star",
  "ctx.unpin": "Unstar",
  "ctx.preview": "Preview",
  "ctx.transform": "Transform",
  "ctx.openInViewer": "Open in viewer",
  "ctx.showInExplorer": "Show in Explorer",
  "ctx.ocr": "Extract text (OCR)",
  "ctx.tags": "Tags…",
  "ctx.excludeApp": "Don't save clips from {app}",
  "toast.appExcluded": "Clips from {app} will not be saved",
  "settings.excludedApps": "Don't save clips from",
  "settings.excludedAppsHint": "Clips copied in these apps are not added to history.",
  "settings.excludedAppsEmpty": "No apps excluded.",
  "settings.excludedAppsPick": "Choose an app…",
  "settings.excludedAppsType": "Program file name, e.g. app.exe",
  "settings.excludedAppsAdd": "Add",
  "settings.excludedAppsInvalid": "Enter a program file name, such as app.exe",
  "settings.excludedAppRemove": "Remove {app}",
  "settings.excludedAppsFull": "The list is full ({max} apps). Remove an app to add another.",

  // Transform
  "transform.title": "Transform text",
  "transform.upper": "UPPERCASE",
  "transform.lower": "lowercase",
  "transform.titleCase": "Title Case",
  "transform.trim": "Normalize whitespace",
  "transform.nospaces": "Remove spaces",
  "transform.singleline": "Single line",
  "transform.sortlines": "Sort lines",
  "transform.dedup": "Remove duplicates",

  // AI Transforms
  "transform.apply": "Apply",
  "transform.sendsTo": "Sends the clip to {provider}",
  "transform.aiSection": "AI transforms",
  "transform.searchPlaceholder": "Search transforms...",
  "transform.noResults": "No matches",
  "transform.noApiKey": "Set API key in Settings",
  "transform.setup": "Set up AI in Settings",
  "transform.noEndpoint": "Set local LLM endpoint in Settings",

  // AI Builtin prompt names
  "ai.grammar": "Fix grammar",
  "ai.translate": "Any to English",
  "ai.summarize": "Summarize",
  "ai.professional": "Make professional",
  "ai.codeFormat": "Format as code",
  "ai.bulletPoints": "Bullet points",
  "ai.simplify": "Simplify",
  "ai.makeShorter": "Make shorter",
  "ai.explain": "Explain this",
  "ai.extractData": "Extract key data",

  // AI Vision prompts
  "ai.readText": "Read text",
  "ai.describe": "Describe image",
  "ai.extractImageData": "Extract data",
  "ai.summarizeImage": "Summarize image",
  "ai.translateImage": "Translate image text",

  // Preview
  "preview.moreActions": "More actions",
  "preview.editTags": "Edit tags…",
  "preview.addTags": "Add tags…",
  "preview.chars": "characters",
  "preview.char": "character",
  "preview.lines": "lines",
  "preview.line": "line",
  "preview.failed": "Failed to load image",
  "preview.loading": "Loading...",
  "preview.fit": "Fit",

  // Shortcuts
  "shortcuts.title": "Keyboard shortcuts",
  "shortcuts.paste": "Paste selected clip",
  "shortcuts.copy": "Copy selected clip",
  "shortcuts.preview": "Preview selected clip",
  "shortcuts.transform": "Transform text",
  "shortcuts.pin": "Star / unstar clip",
  "shortcuts.tags": "Edit tags",
  "shortcuts.tagExample": "#tag",
  "shortcuts.ctrlClick": "Ctrl+Click",
  "shortcuts.rightClick": "Right-click",
  "shortcuts.tagSearch": "Find clips with a tag (type in search)",
  "shortcuts.tagFilter": "Filter by tag",
  "shortcuts.deleteItem": "Delete selected clip",
  "shortcuts.quickPaste": "Quick paste by position",
  "shortcuts.quickCopy": "Quick copy by position",
  "shortcuts.multiSelect": "Multi-select clips",
  "shortcuts.contextMenu": "Context menu",
  "shortcuts.firstLast": "First / last clip",
  "shortcuts.navigate": "Navigate list",
  "shortcuts.switchTab": "Switch tab",
  "shortcuts.closeWindow": "Close window",
  "shortcuts.pinWindow": "Pin / unpin window",
  "shortcuts.followCursor": "Toggle follow cursor",

  // Onboarding
  "onboarding.step1.title": "Meet Beetroot",
  "onboarding.step1.desc":
    "Your smart clipboard manager. Beetroot captures everything you copy and keeps it organized with search, filters, and AI transforms.",
  "onboarding.step2.title": "Press {hotkey} to open",
  "onboarding.step2.desc":
    "Beetroot lives in your system tray and captures everything you copy. Use this hotkey to instantly show or hide the window.",
  "onboarding.step3.title": "Smart search",
  "onboarding.step3.desc": "Type to find a clip. Press Space to preview it.",
  "onboarding.step4.title": "AI transforms",
  "onboarding.step4.desc":
    "Select any text clip and press Alt+T to transform it with AI — summarize, translate, fix grammar, and more.",
  "onboarding.step5.title": "You're all set",
  "onboarding.step5.desc": "Click any clip to paste it.",
  "onboarding.skip": "Skip",
  "onboarding.next": "Next",
  "onboarding.getStarted": "Get started",

  // Clipboard item
  "item.type.url": "URL",
  "item.type.email": "Email",
  "item.type.code": "Code",
  "item.type.json": "JSON",
  "item.type.color": "Color",
  "item.type.text": "Text",
  "item.type.image": "Image",
  "item.pin": "Star",
  "item.unpin": "Unstar",
  "item.tags": "Tags: {tags}",
  "item.imageError": "Error",
  "item.imageLoading": "Loading...",
  "item.imageAlt": "Clipboard image",
  "preview.imageAlt": "Clipboard image preview",

  // Date groups
  "group.today": "Today",
  "group.yesterday": "Yesterday",
  "group.older": "Older",

  // Aria labels
  "aria.clipboardHistory": "Clips",
  "aria.closeSettings": "Close settings",
  "onboarding.position": "Step {index} of {total}",
  "aria.previewPanel": "Clip preview",
  "aria.transformMenu": "Transform text menu",
  "aria.listCount": "{count} clips",

  // Error boundary
  "error.title": "Something went wrong",
  "error.retry": "Retry",
  "error.cleanup": "Auto-cleanup failed",
  "error.saveClip": "Failed to save clip",
  "error.saveImage": "Failed to save image",
  "error.starClip": "Failed to toggle star",
  "error.touchClip": "Failed to update last use",
  "error.updateNote": "Failed to update note",
  "warning.unstableDrive":
    "This drive type (USB/network) may cause database corruption. A local drive is recommended.",
  "warning.cloudSync":
    "{service} sync detected. Cloud-synced folders can corrupt the database. Choose a local folder instead.",
  "notification.dbRestored": "Database restored from backup. Some recent clips may be missing.",
  "notification.dbFreshCreated":
    "Database was corrupted and could not be recovered. A fresh database was created.",
  "notification.dbCorrupted": "The database is damaged. Restart Beetroot to recover your data.",

  // Update
  "update.available": "Update available: v{version}",
  "update.downloading": "Downloading update...",
  "update.ready": "Update ready. Restart to apply.",
  "update.restart": "Restart now",
  "update.later": "Later",
  "update.error": "Update failed: {error}",
  "update.checking": "Checking for updates...",
  "update.upToDate": "You're up to date",
  "update.download": "Download and install",

  // Context menu notes
  "ctx.addNote": "Add note",
  "ctx.editNote": "Edit note",

  // Preview notes
  "preview.note": "Note",
  "preview.addNote": "Add a note...",
  "preview.addNoteShort": "Add note",
  "preview.transform": "Transform",
  "preview.ocr": "OCR",
  "preview.ai": "AI",
  "preview.wrap": "Wrap",
  "preview.copyPlain": "Copy as plain text",
  "preview.delete": "Delete",

  // Context menu URL
  "ctx.openUrl": "Open in browser",

  // Welcome guide
  "settings.showWelcomeGuide": "Show welcome guide",

  // Window effect
  "settings.windowEffect": "Window effect",
  "settings.effectMica": "Mica",
  "settings.effectAcrylic": "Acrylic",
  "settings.effectSolid": "Solid",
  "settings.shortcutGlobalHotkey": "Global hotkey",
  "settings.shortcutPlainText": "Plain text paste hotkey",
  "settings.shortcutPinWindowHint": "Use pinned mode with a screen reader.",
  "settings.shortcutPinWindow": "Pin window on top",
  "settings.shortcutFollowCursor": "Follow cursor",
  "settings.shortcutsGlobalHint": "Global hotkeys work even when Beetroot is minimized.",
  "settings.shortcutsLocalHint": "Local shortcuts work only when Beetroot is focused.",
  "settings.shortcutClear": "Clear",

  // Statistics
  "stats.totalItems": "Total clips",
  "stats.textItems": "Text clips",
  "stats.imageItems": "Image clips",
  "stats.pinnedItems": "Starred clips",
  "stats.taggedItems": "Tagged clips",
  "stats.dbSize": "Database size",
  "stats.imagesDirSize": "Images folder size",
  "preview.actions": "Clip actions",
  "preview.zoom": "Zoom",
  "preview.scale": "Scale",
  "preview.zoomIn": "Zoom in",
  "preview.zoomOut": "Zoom out",
  "preview.fitWidth": "Fit width",
  "preview.actualSize": "Actual size",
  "preview.copyText": "Copy text",
  "preview.pasteAsPlain": "Paste as plain text",
  "preview.pasteWithFormatting": "Paste with formatting",
  "preview.copyWithFormatting": "Copy with formatting",
  "preview.formatted": "Formatted",
  "preview.position": "{index} of {total}",
  "preview.sensitive": "Sensitive content",
  "preview.reveal": "Reveal",
  "preview.hide": "Hide",
  "toast.revealToTransform": "This clip looks sensitive. Reveal it in the preview to transform it.",
} as const;

export type TranslationKey = keyof typeof en;
export type TranslationDictionary = Partial<Record<TranslationKey, string>>;

/** Replace {key} placeholders in a translation string */
function interpolate(str: string, params?: Record<string, string | number>): string {
  if (!params) return str;
  return str.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? `{${key}}`));
}

type DictLoader = () => Promise<{ default: TranslationDictionary }>;

const loaders: Record<Language, DictLoader> = {
  en: () => Promise.resolve({ default: en }),
  ru: () => import("./locales/ru"),
  de: () => import("./locales/de"),
  es: () => import("./locales/es"),
  zh: () => import("./locales/zh"),
  ja: () => import("./locales/ja"),
  fr: () => import("./locales/fr"),
  pt: () => import("./locales/pt"),
  ko: () => import("./locales/ko"),
  tr: () => import("./locales/tr"),
  it: () => import("./locales/it"),
  pl: () => import("./locales/pl"),
  nl: () => import("./locales/nl"),
  uk: () => import("./locales/uk"),
  th: () => import("./locales/th"),
  hi: () => import("./locales/hi"),
  id: () => import("./locales/id"),
  vi: () => import("./locales/vi"),
  cs: () => import("./locales/cs"),
  hu: () => import("./locales/hu"),
  ro: () => import("./locales/ro"),
  sv: () => import("./locales/sv"),
  da: () => import("./locales/da"),
  fi: () => import("./locales/fi"),
  nb: () => import("./locales/nb"),
  ms: () => import("./locales/ms"),
};

export async function loadLanguage(lang: Language): Promise<TranslationDictionary> {
  const mod = await loaders[lang]();
  return mod.default;
}

/** Module-level active dictionary — updated by createTranslator for non-React consumers. */
let activeDict: TranslationDictionary = en;
let activeLanguage: Language = "en";

/** Get a translation outside React (e.g. ErrorBoundary class component). */
export function getTranslation(key: TranslationKey): string {
  return activeDict[key] ?? en[key];
}

/** Display the file extension using the conventional image format name. */
export function getImageFormat(path: string | null): string {
  const ext = path?.match(/\.([a-z0-9]+)$/i)?.[1].toUpperCase();
  return ext === "JPG" ? "JPEG" : ext || "PNG";
}

/** Get the active in-app language (for Intl APIs outside React context). */
export function getActiveLanguage(): Language {
  return activeLanguage;
}

export function createTranslator(_lang: Language, dict?: TranslationDictionary) {
  const d = dict ?? en;
  activeDict = d;
  activeLanguage = _lang;
  return function t(key: TranslationKey, params?: Record<string, string | number>): string {
    return interpolate(d[key] ?? en[key], params);
  };
}

export type TFunction = ReturnType<typeof createTranslator>;

export const I18nContext = createContext<TFunction>(createTranslator("en"));

export function useTranslation(): TFunction {
  return useContext(I18nContext);
}
