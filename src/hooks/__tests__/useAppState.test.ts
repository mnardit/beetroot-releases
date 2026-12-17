import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import * as windowApi from "@tauri-apps/api/window";
import type { ClipboardEntry } from "../../types/clipboard";
import type { AppSettings } from "../../lib/settings";
import {
  enableAutostart,
  disableAutostart,
  isAutostartEnabled,
  isIsolatedBuild,
  getApiKeyStatus,
  getOsBuild,
  activateWindow,
  showCopyOverlay,
} from "../../lib/tauri";
import { consumeExpectedFocus } from "../../lib/activation";

import { migrateSecretsFromLocalStorage } from "../../lib/secrets-migration";
vi.mock("../../lib/secrets-migration", () => ({
  migrateSecretsFromLocalStorage: vi.fn().mockResolvedValue(undefined),
}));

// --- Mock setup ---

function makeEntry(
  id: number,
  content = `item-${id}`,
  type: "text" | "image" = "text",
): ClipboardEntry {
  return {
    id,
    content,
    content_hash: `hash-${id}`,
    content_type: type,
    image_path: type === "image" ? `/images/${id}.png` : null,
    html_content: null,
    note: null,
    starred: false,
    created_at: "2024-01-01",
    last_used: "2024-01-01",
    source_app: null,
    source_title: null,
  };
}

const defaultSettings: AppSettings = {
  maxHistorySize: 500,
  hotkey: "Ctrl+Backquote",
  plainTextHotkey: "",
  autostart: false,
  autoUpdateEnabled: true,
  theme: "beetroot-dark",
  autoDeleteDays: 0,
  language: "en",
  pasteMode: "auto",
  pasteFormat: "plain",
  accentColor: "",
  fontSize: "default",
  uiFont: "system",
  codeFont: "system",
  windowEffect: "mica",
  aiProvider: "openai",

  openaiModel: "gpt-6-luna",

  geminiModel: "gemini-3.5-flash-lite",

  anthropicModel: "claude-haiku-5-5",

  deepseekModel: "deepseek-flash",
  localEndpoint: "http://127.0.0.1:1234",
  localModel: "",
  customAIPrompts: [],
  alwaysOnTop: false,
  windowMode: "normal" as const,
  windowPosition: "center" as const,
  shortcutPinWindow: "Alt+KeyP",
  shortcutFollowCursor: "Alt+KeyF",
  rememberTypeFilter: false,
  showCopiedOverlay: true,
  overlayPosition: "cursor",
  overlayDuration: "comfortable",
  overlayAnimation: "fade-down",
  excludedApps: [],
};

// Mock dependencies BEFORE importing useAppState

const mockAddItem = vi.fn();
const mockAddImageItem = vi.fn();
const mockStageDelete = vi.fn().mockResolvedValue(undefined);
const mockCommitDeletes = vi.fn().mockResolvedValue(undefined);
const mockUndoDelete = vi.fn().mockResolvedValue(1);
const mockHideDuringDelete = vi.fn(() => vi.fn());
const mockPinItem = vi.fn().mockResolvedValue(undefined);
const mockTouchItem = vi.fn().mockResolvedValue(undefined);
const mockUpdateNote = vi.fn().mockResolvedValue(undefined);
let mockItems: ClipboardEntry[] = [];
let mockRefreshKey = 0;

const mockBump = vi.fn();
vi.mock("../useDatabase", () => ({
  useDatabase: () => ({
    refreshKey: mockRefreshKey,
    bump: mockBump,
    addItem: mockAddItem,
    addImageItem: mockAddImageItem,
    starItem: mockPinItem,
    touchItem: mockTouchItem,
    updateNote: mockUpdateNote,
  }),
}));

// Mock useSearchAndFilter since it now does IPC calls.
// The mock returns mockItems as filtered results and computes
// filterCounts/hasImages/hasNotes from them.
const mockSearchQuery = { value: "" };
const mockSearchMode = { value: "fuzzy" as string };
const mockTypeFilter = { value: "all" as string };
const mockRegexError = { value: null as string | null };
const mockSetTagFilter = vi.fn();
const mockAppFilter = { value: null as string | null };
const mockTagFilter = { value: null as string | null };
const mockTagCounts = { value: {} as Record<string, number> };

vi.mock("../useSearchAndFilter", () => ({
  useSearchAndFilter: () => ({
    query: mockSearchQuery.value,
    setQuery: (v: string) => {
      mockSearchQuery.value = v;
    },
    searchMode: mockSearchMode.value,
    setSearchMode: (v: string) => {
      mockSearchMode.value = v;
    },
    typeFilter: mockTypeFilter.value,
    setTypeFilter: (v: string) => {
      mockTypeFilter.value = v;
    },
    appFilter: mockAppFilter.value,
    setAppFilter: (v: string | null) => {
      mockAppFilter.value = v;
    },
    appCounts: {},
    appLastUsed: {},
    tagFilter: mockTagFilter.value,
    setTagFilter: (v: unknown) => {
      if (typeof v !== "function") mockTagFilter.value = v as string | null;
      mockSetTagFilter(v);
    },
    tagCounts: mockTagCounts.value,
    filtered: mockItems,
    searchPending: false,
    hideDuringDelete: mockHideDuringDelete,
    matchMap: new Map(),
    titleMatchMap: new Map(),
    noteMatchMap: new Map(),
    filterCounts: {
      all: mockItems.length,
      starred: mockItems.filter((i: ClipboardEntry) => i.starred).length,
      text: mockItems.filter((i: ClipboardEntry) => i.content_type === "text").length,
      image: mockItems.filter((i: ClipboardEntry) => i.content_type === "image").length,
      notes: mockItems.filter((i: ClipboardEntry) => i.note && i.note.trim() !== "").length,
    },
    hasImages: mockItems.some((i: ClipboardEntry) => i.content_type === "image"),
    hasNotes: mockItems.some((i: ClipboardEntry) => i.note && i.note.trim() !== ""),
    regexError: mockRegexError.value,
    refresh: vi.fn(),
  }),
}));

vi.mock("../useClipboardMonitor", () => ({
  useClipboardMonitor: vi.fn(),
}));

vi.mock("../useWindowVisibility", () => ({
  useWindowVisibility: vi.fn(),
}));

vi.mock("../useKeyboardNav", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../useKeyboardNav")>()),
  useKeyboardNav: vi.fn(),
}));

const mockMarkDone = vi.fn();
vi.mock("../useOnboarding", () => ({
  useOnboarding: () => ({
    shouldShow: false,
    markDone: mockMarkDone,
  }),
}));

vi.mock("../usePlainTextHotkey", () => ({
  usePlainTextHotkey: vi.fn(),
}));

const mockSubmitJob = vi.fn().mockResolvedValue(1);
vi.mock("../useBackgroundJobs", () => ({
  useBackgroundJobs: () => ({
    submitJob: mockSubmitJob,
    cancelJob: vi.fn().mockResolvedValue(true),
  }),
}));

vi.mock("../useUpdater", () => ({
  useUpdater: () => ({
    status: { state: "idle" },
    checkForUpdates: vi.fn(),
    downloadAndInstall: vi.fn(),
    restartApp: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

const mockSaveSettings = vi.fn((_s: AppSettings) => true);
let mockLoadSettingsOverride: Partial<AppSettings> | null = null;
vi.mock("../../lib/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/settings")>()),
  loadSettings: vi.fn(() => ({ ...defaultSettings, ...mockLoadSettingsOverride })),
  saveSettings: (s: AppSettings) => mockSaveSettings(s),
  FONT_SIZE_PX: { compact: 11, small: 12, default: 13, large: 14, larger: 16, largest: 18 },
}));

const mockPasteItem = vi.fn().mockResolvedValue(undefined);
const mockCopyToClipboard = vi.fn().mockResolvedValue(undefined);
vi.mock("../../lib/paste", () => ({
  pasteItem: (...args: unknown[]) => mockPasteItem(...args),
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...args),
}));

const mockApplyTheme = vi.fn();
vi.mock("../../lib/themes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/themes")>()),
  applyTheme: (...args: unknown[]) => mockApplyTheme(...args),
}));

const mockShowInExplorer = vi.fn().mockResolvedValue(undefined);
const mockOpenImageExternal = vi.fn().mockResolvedValue(undefined);
const mockOcrImage = vi.fn().mockResolvedValue("OCR result text");
const mockCheckRecoveryNotice = vi.fn().mockResolvedValue(null);
vi.mock("../../lib/tauri", () => ({
  showInExplorer: (...args: unknown[]) => mockShowInExplorer(...args),
  openImageExternal: (...args: unknown[]) => mockOpenImageExternal(...args),
  ocrImage: (...args: unknown[]) => mockOcrImage(...args),
  checkRecoveryNotice: () => mockCheckRecoveryNotice(),
  changeHotkey: vi.fn().mockResolvedValue(undefined),
  enableAutostart: vi.fn().mockResolvedValue(undefined),
  disableAutostart: vi.fn().mockResolvedValue(undefined),
  isAutostartEnabled: vi.fn().mockResolvedValue(false),
  isIsolatedBuild: vi.fn().mockResolvedValue(false),
  setWindowMode: vi.fn().mockResolvedValue(undefined),
  setWindowPosition: vi.fn().mockResolvedValue(undefined),
  getApiKeyStatus: vi.fn().mockResolvedValue(false),
  getOsBuild: vi.fn().mockResolvedValue(22631),
  getAppIcon: vi.fn().mockResolvedValue({ exe_name: "", display_name: "", icon_base64: null }),
  getAllAppIcons: vi.fn().mockResolvedValue([]),
  getKnownApps: vi.fn().mockResolvedValue([]),
  hideWindow: vi.fn().mockResolvedValue(undefined),
  activateWindow: vi.fn().mockResolvedValue(undefined),
  showCopyOverlay: vi.fn().mockResolvedValue(undefined),
  dbStageDelete: (...args: unknown[]) => mockStageDelete(...args),
  dbUndoDelete: (...args: unknown[]) => mockUndoDelete(...args),
  dbCommitDeletes: (...args: unknown[]) => mockCommitDeletes(...args),
  dbListTags: vi.fn().mockResolvedValue([
    { name: "Work", count: 2, color: 5 },
    { name: "misc", count: 1, color: null },
  ]),
  dbGetItem: vi.fn().mockImplementation((id: number) => {
    const item = mockItems.find((i: { id: number }) => i.id === id);
    return Promise.resolve(item ?? mockItems[0]);
  }),
}));

// Mock Toast context
const mockShowError = vi.fn();
const mockShowInfo = vi.fn();
const mockDismissToast = vi.fn();
vi.mock("../useToast", () => ({
  useToast: () => ({
    showError: mockShowError,
    showInfo: mockShowInfo,
    dismiss: mockDismissToast,
  }),
}));

// Now import the hook under test
import { useAppState } from "../useAppState";
import { useKeyboardNav } from "../useKeyboardNav";
import { useWindowVisibility } from "../useWindowVisibility";
import { useClipboardMonitor } from "../useClipboardMonitor";

describe("useAppState", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(migrateSecretsFromLocalStorage).mockReset().mockResolvedValue(undefined);
    vi.mocked(getApiKeyStatus).mockReset().mockResolvedValue(false);
    vi.mocked(getOsBuild).mockReset().mockResolvedValue(22631);
    vi.mocked(isIsolatedBuild).mockResolvedValue(false);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockItems = [];
    mockRefreshKey = 0;
    mockSearchQuery.value = "";
    mockSearchMode.value = "fuzzy";
    mockTypeFilter.value = "all";
    mockAppFilter.value = null;
    mockTagFilter.value = null;
    mockRegexError.value = null;
    mockTagCounts.value = {};
    localStorage.removeItem("beetroot_tag_hint_done");
    mockLoadSettingsOverride = null;
    // Reset DOM state
    document.documentElement.lang = "";
    document.documentElement.style.cssText = "";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("credential bootstrap", () => {
    it("waits for migration and statuses before the Win10 settings save", async () => {
      let migrate!: () => void;
      let status!: (value: boolean) => void;
      vi.mocked(migrateSecretsFromLocalStorage).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            migrate = resolve;
          }),
      );
      vi.mocked(getApiKeyStatus).mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            status = resolve;
          }),
      );
      vi.mocked(getOsBuild).mockResolvedValue(19045);
      const { result } = renderHook(() => useAppState());
      await act(async () => {});
      expect(getApiKeyStatus).not.toHaveBeenCalled();
      expect(getOsBuild).not.toHaveBeenCalled();
      expect(mockSaveSettings).not.toHaveBeenCalled();
      await act(async () => {
        migrate();
      });
      expect(getApiKeyStatus).toHaveBeenCalledTimes(4);
      expect(getOsBuild).not.toHaveBeenCalled();
      expect(mockSaveSettings).not.toHaveBeenCalled();
      await act(async () => {
        status(true);
      });
      expect(result.current.keysReady).toBe(true);
      expect(result.current.aiConfig.hasKey.openai).toBe(true);
      expect(result.current.settings.windowEffect).toBe("acrylic");
      expect(mockSaveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ windowEffect: "acrylic" }),
      );
    });

    it("keeps startup saves blocked after migration failure and supports explicit retry", async () => {
      vi.mocked(migrateSecretsFromLocalStorage).mockRejectedValueOnce("Vault unavailable");
      const { result } = renderHook(() => useAppState());
      await act(async () => {});
      expect(result.current.keysReady).toBe(false);
      expect(result.current.keysError).toBe(true);
      expect(getApiKeyStatus).not.toHaveBeenCalled();
      expect(getOsBuild).not.toHaveBeenCalled();
      expect(isAutostartEnabled).not.toHaveBeenCalled();
      expect(mockSaveSettings).not.toHaveBeenCalled();
      await act(async () => {
        result.current.retryKeyMigration();
      });
      expect(result.current.keysReady).toBe(true);
      expect(result.current.keysError).toBe(false);
      expect(migrateSecretsFromLocalStorage).toHaveBeenCalledTimes(2);
      expect(getApiKeyStatus).toHaveBeenCalledTimes(4);
    });

    it("does not report missing keys or save settings when status lookup fails", async () => {
      vi.mocked(getApiKeyStatus).mockRejectedValueOnce("Vault unavailable");
      const { result } = renderHook(() => useAppState());
      await act(async () => {});
      expect(result.current.keysReady).toBe(false);
      expect(result.current.keysError).toBe(true);
      expect(getOsBuild).not.toHaveBeenCalled();
      expect(mockSaveSettings).not.toHaveBeenCalled();
    });

    it("does not continue startup saves after unmount during migration", async () => {
      let finish!: () => void;
      vi.mocked(migrateSecretsFromLocalStorage).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const { unmount } = renderHook(() => useAppState());
      unmount();
      await act(async () => {
        finish();
      });
      expect(getApiKeyStatus).not.toHaveBeenCalled();
      expect(mockSaveSettings).not.toHaveBeenCalled();
    });
  });

  // --- Initialization ---

  describe("initialization", () => {
    it("never reconciles installed autostart in an isolated build", async () => {
      vi.mocked(isIsolatedBuild).mockResolvedValue(true);
      mockLoadSettingsOverride = { autostart: true };
      renderHook(() => useAppState());
      await act(async () => {
        await Promise.resolve();
      });
      expect(isAutostartEnabled).not.toHaveBeenCalled();
      expect(enableAutostart).not.toHaveBeenCalled();
      expect(disableAutostart).not.toHaveBeenCalled();
    });
    it("returns default state values", () => {
      const { result } = renderHook(() => useAppState());

      expect(result.current.query).toBe("");
      expect(result.current.selectedIndex).toBe(0);
      expect(result.current.showSettings).toBe(false);
      expect(result.current.searchMode).toBe("fuzzy");
      expect(result.current.typeFilter).toBe("all");
      expect(result.current.monitorPaused).toBe(false);
      expect(result.current.previewItem).toBeNull();
      expect(result.current.transformItem).toBeNull();
      expect(result.current.contextMenu).toBeNull();
      expect(result.current.showShortcuts).toBe(false);
      expect(result.current.multiSelected.size).toBe(0);
      expect(result.current.newItemId).toBeNull();
      expect(result.current.pastingItemId).toBeNull();
    });

    it("loads settings from loadSettings()", () => {
      const { result } = renderHook(() => useAppState());

      expect(result.current.settings.theme).toBe("beetroot-dark");
      expect(result.current.settings.language).toBe("en");
      expect(result.current.settings.maxHistorySize).toBe(500);
      expect(result.current.settings.pasteFormat).toBe("plain");
    });

    it("reports loading as false when database is ready", () => {
      const { result } = renderHook(() => useAppState());
      expect(result.current.loading).toBe(false);
    });

    it("provides a translator function for the configured language", () => {
      const { result } = renderHook(() => useAppState());
      expect(typeof result.current.t).toBe("function");
    });

    it("reconciles autostart with OS state on startup: OS off + saved on → saved becomes off", async () => {
      // Seed settings with autostart=true
      mockLoadSettingsOverride = { autostart: true };

      // OS reports autostart as disabled; enable throws (e.g. MSIX disabled_by_user)
      vi.mocked(enableAutostart).mockRejectedValueOnce(new Error("disabled_by_user"));

      renderHook(() => useAppState());

      await vi.waitFor(() => {
        expect(mockSaveSettings).toHaveBeenCalledWith(
          expect.objectContaining({ autostart: false }),
        );
      });
    });
  });

  // --- Derived state ---

  describe("derived state", () => {
    it("returns all items when no query and typeFilter=all", async () => {
      mockItems = [makeEntry(1), makeEntry(2), makeEntry(3)];
      const { result } = renderHook(() => useAppState());

      // Wait for debounce
      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      expect(result.current.filtered).toHaveLength(3);
    });

    // Note: type/search filtering and regexError are tested in
    // useSearchAndFilter.test.ts (IPC-level) and Rust search tests.
    // These tests verify the useAppState wiring passes values through.

    it("sets hasImages from search hook", async () => {
      mockItems = [makeEntry(1, "text", "text"), makeEntry(2, "img", "image")];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      expect(result.current.filters).toContain("image");
    });

    it("hides the Images tab when no image items", async () => {
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      expect(result.current.filters).not.toContain("image");
    });

    it.each(["image", "notes"])("keeps the active %s tab after its last clip disappears", (tab) => {
      mockItems = [tab === "image" ? makeEntry(1, "", "image") : { ...makeEntry(1), note: "a" }];
      mockTypeFilter.value = tab;
      const { result, rerender } = renderHook(() => useAppState());
      mockItems = [];
      rerender();
      expect(result.current.filters).toContain(tab);
      act(() => vi.mocked(useKeyboardNav).mock.lastCall![0].onSwitchTab!(-1));
      rerender();
      expect(result.current.typeFilter).toBe("text");
      expect(result.current.filters).not.toContain(tab);
    });

    it("switches tabs in both directions and wraps around", async () => {
      mockItems = [makeEntry(1)];
      const { result, rerender } = renderHook(() => useAppState());
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      const opened = ([-1, 1, 1] as const).map((step) => {
        act(() => vi.mocked(useKeyboardNav).mock.lastCall![0].onSwitchTab!(step));
        rerender();
        return result.current.typeFilter;
      });
      expect(opened).toEqual(["text", "all", "starred"]);
    });

    it("follows a renamed tag and drops a deleted one in the tag filter", () => {
      const { result } = renderHook(() => useAppState());
      const update = () =>
        mockSetTagFilter.mock.lastCall![0] as (f: string | null) => string | null;
      mockSetTagFilter.mockClear();
      act(() => result.current.handleTagRenamed("work", "office"));
      expect([update()("Work"), update()("other"), update()(null)]).toEqual([
        "office",
        "other",
        null,
      ]);
      act(() => result.current.handleTagDeleted("OFFICE"));
      expect([update()("office"), update()("work")]).toEqual([null, "work"]);
    });

    it("clears search, type, app and tag filters at once", () => {
      const { result } = renderHook(() => useAppState());
      act(() => {
        result.current.setQuery("invoice");
        result.current.setTypeFilter("text");
        result.current.setAppFilter("Code.exe");
        result.current.setTagFilter("work");
      });
      expect(mockAppFilter.value).toBe("Code.exe");
      expect(mockTagFilter.value).toBe("work");
      act(() => result.current.clearFilters());
      expect(mockSearchQuery.value).toBe("");
      expect(mockTypeFilter.value).toBe("all");
      expect(mockAppFilter.value).toBeNull();
      expect(mockTagFilter.value).toBeNull();
    });

    it("empty items list returns empty filtered", async () => {
      mockItems = [];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      expect(result.current.filtered).toHaveLength(0);
      expect(result.current.filters).not.toContain("image");
    });
  });

  // --- Effects ---

  describe("effects", () => {
    it("applies theme on mount", () => {
      renderHook(() => useAppState());
      expect(mockApplyTheme).toHaveBeenCalledWith("beetroot-dark", "", "mica");
    });

    it("sets font size CSS variable on mount", () => {
      renderHook(() => useAppState());
      const fontSize = document.documentElement.style.getPropertyValue("--font-size");
      expect(fontSize).toBe("13px");
    });

    it("applies saved font presets and clears both for system fonts", () => {
      mockLoadSettingsOverride = { uiFont: "inter", codeFont: "consolas" };
      const { result } = renderHook(() => useAppState());
      const style = document.documentElement.style;
      expect(style.getPropertyValue("--font-ui-preset")).toBe('"Inter", sans-serif');
      expect(style.getPropertyValue("--font-code-preset")).toBe('"Consolas", monospace');

      act(() => result.current.handleSaveSettings(defaultSettings));
      expect(style.getPropertyValue("--font-ui-preset")).toBe("");
      expect(style.getPropertyValue("--font-code-preset")).toBe("");
    });

    it("sets document language on mount", () => {
      renderHook(() => useAppState());
      expect(document.documentElement.lang).toBe("en");
    });

    it("requests scrolling for a new query or filter but not for a refresh", () => {
      mockItems = [makeEntry(1), makeEntry(2), makeEntry(3)];
      const { result, rerender } = renderHook(() => useAppState());

      // Manually set selectedIndex via the setter
      act(() => {
        result.current.setSelectedIndex(2);
      });

      expect(result.current.selectedIndex).toBe(2);
      const version = result.current.selectionVersion;

      mockItems = [makeEntry(4), ...mockItems];
      rerender();
      expect(result.current.selectedIndex).toBe(0);
      expect(result.current.selectionVersion).toBe(version);

      mockSearchQuery.value = "item";
      rerender();
      const searched = result.current.selectionVersion;
      expect(searched).not.toBe(version);
      mockTypeFilter.value = "text";
      rerender();
      expect(result.current.selectionVersion).not.toBe(searched);
    });
  });

  // --- Callbacks ---

  describe("handleSelect", () => {
    it("calls pasteItem with the selected item", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleSelect(mockItems[0]);
        vi.advanceTimersByTime(150);
      });

      expect(mockPasteItem).toHaveBeenCalledWith(
        mockItems[0],
        true,
        "plain",
        expect.any(Function),
        0,
      );
    });

    it("calls touchItem after successful paste to bump last_used", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleSelect(mockItems[0]);
        vi.advanceTimersByTime(150);
      });

      expect(mockTouchItem).toHaveBeenCalledWith(1);
    });

    it("shows error toast when paste fails", async () => {
      mockPasteItem.mockRejectedValueOnce(new Error("paste failed"));
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleSelect(mockItems[0]);
        vi.advanceTimersByTime(150);
      });

      expect(mockShowError).toHaveBeenCalled();
    });
  });

  describe("handleDelete", () => {
    it("waits for confirmation before hiding a tagged, starred clip and offering Undo", async () => {
      mockItems = [{ ...makeEntry(1), tags: ["work"], starred: true }];
      const { result } = renderHook(() => useAppState());
      act(() => {
        void result.current.handleDelete(mockItems[0]);
      });
      expect(mockHideDuringDelete).not.toHaveBeenCalled();
      expect(mockStageDelete).not.toHaveBeenCalled();
      await act(async () => result.current.deleteConfirmation!.onConfirm());
      expect(mockHideDuringDelete).toHaveBeenCalledWith([1]);
      expect(mockStageDelete).toHaveBeenCalledWith([1], expect.any(String), [1]);
      expect(mockShowInfo).toHaveBeenCalledWith(
        "Deleted 1 clip",
        expect.objectContaining({ label: "Undo", shortcut: "Ctrl+Z" }),
      );
      await act(async () => {
        mockShowInfo.mock.lastCall![1].onClick();
      });
      expect(mockUndoDelete).toHaveBeenCalledWith(mockStageDelete.mock.calls[0][1]);
      expect(mockShowInfo).toHaveBeenCalledWith("Restored 1 clip");
    });

    it("preserves the selection and preview on cancel and drops pending confirmation on hide", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      mockItems = [1, 2].map((id) => ({ ...makeEntry(id), tags: ["work"] }));
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setMultiSelected(new Set([1, 2])));
      act(() => {
        void result.current.handleBatchDelete();
      });
      expect(result.current.deleteConfirmation).toMatchObject({ total: 2, tagged: 2 });
      await act(async () => result.current.deleteConfirmation!.onCancel());
      expect([...result.current.multiSelected]).toEqual([1, 2]);
      act(() => result.current.setPreviewItem(mockItems[0]));
      act(() => {
        void result.current.handlePreviewDelete(mockItems[0]);
      });
      expect(result.current.deleteConfirmation).toMatchObject({ total: 1, tagged: 1 });
      await act(async () => result.current.deleteConfirmation!.onCancel());
      expect(result.current.previewItem).toEqual(mockItems[0]);
      act(() => {
        void result.current.handleDelete(mockItems[0]);
      });
      const stale = result.current.deleteConfirmation!;
      const hide = vi
        .mocked(listen)
        .mock.calls.find(([event]) => event === "window-hidden")![1] as () => void;
      await act(async () => {
        hide();
        stale.onConfirm();
      });
      expect(result.current.deleteConfirmation).toBeNull();
      expect(mockStageDelete).not.toHaveBeenCalled();
      expect(mockHideDuringDelete).not.toHaveBeenCalled();
    });

    it("ends undo immediately and waits for the commit before opening Settings", async () => {
      mockItems = [makeEntry(1)];
      let finish!: () => void;
      mockCommitDeletes.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handleDelete(mockItems[0]);
      });
      expect(result.current.canUndo).toBe(true);
      await act(async () => {
        result.current.setShowSettings(true);
      });
      expect(mockCommitDeletes).toHaveBeenCalledWith([mockStageDelete.mock.calls[0][1]]);
      expect(result.current.canUndo).toBe(false);
      expect(result.current.showSettings).toBe(false);
      await act(async () => {
        finish();
      });
      expect(result.current.showSettings).toBe(true);
      expect(vi.mocked(useKeyboardNav).mock.lastCall![0].onUndo?.()).toBe(false);
    });

    it("confirms just the visible batch IDs and finalises them on hide", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      mockItems = [{ ...makeEntry(1), tags: ["work"] }, makeEntry(2)];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setMultiSelected(new Set([1, 2, 3])));
      act(() => {
        void result.current.handleBatchDelete();
      });
      expect(result.current.deleteConfirmation).toMatchObject({ total: 2, tagged: 1 });
      expect(mockStageDelete).not.toHaveBeenCalled();
      mockItems = [...mockItems, makeEntry(3)];
      act(() => result.current.setMultiSelected(new Set([3])));
      await act(async () => result.current.deleteConfirmation!.onConfirm());
      expect(mockStageDelete).toHaveBeenCalledWith([1, 2], expect.any(String), [1]);
      expect([...result.current.multiSelected]).toEqual([3]);
      expect(mockShowInfo).toHaveBeenCalledWith(
        "Deleted 2 clips",
        expect.objectContaining({ label: "Undo" }),
      );
      const hide = vi
        .mocked(listen)
        .mock.calls.find(([event]) => event === "window-hidden")![1] as () => void;
      await act(async () => {
        hide();
      });
      expect(mockCommitDeletes).toHaveBeenCalledWith([mockStageDelete.mock.calls[0][1]]);
      expect(vi.mocked(useKeyboardNav).mock.lastCall![0].onUndo?.()).toBe(false);
    });
  });

  describe("handleStar", () => {
    it("calls starItem with id and pin state", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        result.current.handleStar(1, true);
      });

      expect(mockPinItem).toHaveBeenCalledWith(1, true);
    });
  });

  describe("handlePreview", () => {
    it("clears the previous clip on a focused reopen but keeps a live preview on refocus", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());
      const show = () => vi.mocked(useWindowVisibility).mock.lastCall![0]();
      const hide = vi
        .mocked(listen)
        .mock.calls.find(([event]) => event === "window-hidden")![1] as () => void;
      act(show);
      act(() => result.current.setPreviewItem(mockItems[1]));
      act(show);
      expect(result.current.previewItem?.id).toBe(2);
      act(hide);
      expect(result.current.previewItem).toBeNull();
      // A Transform load started before hide can finish while hidden.
      act(() => result.current.setTransformItem(mockItems[1]));
      act(show);
      expect(result.current.previewItem).toBeNull();
      expect(result.current.transformItem).toBeNull();
      expect(result.current.previewOnTop).toBe(false);
    });

    it("invalidates a pending preview and delayed pinned focus on hide", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      mockLoadSettingsOverride = { windowMode: "pinned" };
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());
      const input = document.createElement("input");
      const focus = vi.spyOn(input, "focus");
      result.current.searchRef.current = input;
      const hide = vi
        .mocked(listen)
        .mock.calls.find(([event]) => event === "window-hidden")![1] as () => void;
      await act(async () => {
        const pending = result.current.handlePreview(mockItems[0]);
        hide();
        await pending;
        await vi.advanceTimersByTimeAsync(60);
      });
      expect(result.current.previewItem).toBeNull();
      expect(focus).not.toHaveBeenCalled();
      act(() => vi.mocked(useWindowVisibility).mock.lastCall![0]());
      act(() => result.current.setShowShortcuts(true));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60);
      });
      expect(focus).not.toHaveBeenCalled();
    });

    it("sets previewItem", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handlePreview(mockItems[0]);
      });

      // handlePreview fetches full item async via dbGetItem
      await vi.waitFor(() => {
        expect(result.current.previewItem).not.toBeNull();
      });
    });
  });

  describe("preview actions", () => {
    it("opens the previewed image by ID even when a different clip is selected", async () => {
      mockItems = [makeEntry(1), makeEntry(2, "", "image")];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setPreviewItem(mockItems[1]));
      await act(async () => {
        await result.current.handlePreviewAction("open-viewer");
      });
      expect(mockOpenImageExternal).toHaveBeenCalledExactlyOnceWith(2);
    });

    it("act on the previewed clip and wait while the next one loads", async () => {
      mockItems = [makeEntry(1), makeEntry(2), makeEntry(3)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[1]);
      });
      expect(result.current.previewItem?.id).toBe(2);
      // The list selection stays on the first row; Enter still pastes the shown clip.
      await act(async () => {
        result.current.handlePreviewAction("enter");
      });
      await vi.waitFor(() => expect(mockPasteItem).toHaveBeenCalled());
      expect(mockPasteItem.mock.calls[0][0].id).toBe(2);

      mockPasteItem.mockClear();
      const { dbGetItem } = await import("../../lib/tauri");
      let release!: (item: ClipboardEntry) => void;
      vi.mocked(dbGetItem).mockImplementationOnce(
        () => new Promise<ClipboardEntry>((resolve) => (release = resolve)),
      );
      const nav = vi.mocked(useKeyboardNav).mock.lastCall![0];
      act(() => {
        nav.onPreviewNavigate?.(mockItems[2]);
      });
      act(() => {
        result.current.handlePreviewAction("copy");
      });
      expect(mockCopyToClipboard).not.toHaveBeenCalled();
      await act(async () => {
        release(mockItems[2]);
      });
      expect(result.current.previewItem?.id).toBe(3);
    });

    it("closes after a delete and selects the row that took the clip's place", async () => {
      mockItems = [makeEntry(1), makeEntry(2), makeEntry(3)];
      const { result, rerender } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[1]);
      });
      await act(async () => {
        await result.current.handlePreviewDelete(mockItems[1]);
      });
      expect(mockStageDelete).toHaveBeenCalledWith([2], expect.any(String), undefined);
      expect(result.current.previewItem).toBeNull();
      mockItems = [makeEntry(1), makeEntry(3)];
      rerender();
      expect(result.current.selectedIndex).toBe(1);
    });

    it("stays open when the delete fails", async () => {
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[1]);
      });
      mockStageDelete.mockRejectedValueOnce(new Error("locked"));
      await act(async () => {
        await result.current.handlePreviewDelete(mockItems[1]);
      });
      expect(result.current.previewItem?.id).toBe(2);
    });

    it("copies the text selected in the preview on Ctrl+C in no-focus mode", async () => {
      mockItems = [makeEntry(1, "whole clip text")];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[0]);
      });
      const body = document.createElement("div");
      body.className = "preview-panel__body";
      body.textContent = "whole clip text";
      document.body.appendChild(body);
      const range = document.createRange();
      range.setStart(body.firstChild!, 6);
      range.setEnd(body.firstChild!, 10);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      await act(async () => {
        result.current.handlePreviewAction("copy");
      });
      expect(mockCopyToClipboard).toHaveBeenCalledTimes(1);
      expect(mockCopyToClipboard.mock.calls[0][0].content).toBe("clip");
      window.getSelection()!.removeAllRanges();
      body.remove();
    });

    it("ignores a load that finishes after the preview closed", async () => {
      mockItems = [makeEntry(1), makeEntry(2)];
      const { dbGetItem } = await import("../../lib/tauri");
      let release!: (item: ClipboardEntry) => void;
      vi.mocked(dbGetItem).mockImplementationOnce(
        () => new Promise<ClipboardEntry>((resolve) => (release = resolve)),
      );
      const { result } = renderHook(() => useAppState());
      act(() => {
        result.current.handlePreview(mockItems[1]);
      });
      act(() => result.current.setPreviewItem(null));
      await act(async () => {
        release(mockItems[1]);
      });
      expect(result.current.previewItem).toBeNull();
    });
  });

  describe("preview toolbar", () => {
    it("keeps the preview unstarred when the database write fails", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[0]);
      });
      mockPinItem.mockRejectedValueOnce(new Error("busy"));
      await act(async () => {
        await expect(result.current.handlePreviewStar(result.current.previewItem!)).rejects.toThrow(
          "busy",
        );
      });
      expect(result.current.previewItem?.starred).toBe(false);
      expect(mockShowInfo).not.toHaveBeenCalled();
    });

    it("stars from the preview and shows the new state at once", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[0]);
      });
      await act(async () => {
        await result.current.handlePreviewStar(result.current.previewItem!);
      });
      expect(mockPinItem).toHaveBeenCalledWith(1, true);
      expect(result.current.previewItem?.starred).toBe(true);
    });

    it("does not transform a masked credential until it is revealed in the preview", async () => {
      const secret = { ...makeEntry(1), content: "password=" + "aZ3kQ9xW".repeat(2) };
      mockItems = [secret];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handleTransform(secret);
      });
      expect(result.current.transformItem).toBeNull();
      await act(async () => {
        await result.current.handlePreview(secret);
      });
      act(() => result.current.handlePreviewReveal(1, null));
      await act(async () => {
        await result.current.handleTransform(secret);
      });
      expect(result.current.transformItem?.id).toBe(1);
    });

    it("blocks keyboard and pending image transforms while OCR is masked", async () => {
      const image = makeEntry(1, "", "image");
      mockItems = [image];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setPreviewItem(image));
      await act(async () => {
        const pending = result.current.handleTransform(image);
        result.current.handlePreviewReveal(null, image.id);
        await pending;
      });
      expect(result.current.transformItem).toBeNull();
      await act(async () => {
        result.current.handlePreviewAction("transform");
      });
      expect(result.current.transformItem).toBeNull();
      act(() => result.current.handlePreviewReveal(image.id, null));
      await act(async () => {
        result.current.handlePreviewAction("transform");
      });
      expect(result.current.transformItem?.id).toBe(image.id);
    });

    it("checks the whole clip, not the start the list holds", async () => {
      const full = {
        ...makeEntry(1),
        content: "x".repeat(300) + "\npassword=" + "aZ3kQ9xW".repeat(2),
      };
      mockItems = [full];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handleTransform({ ...full, content: "x".repeat(200) });
      });
      expect(result.current.transformItem).toBeNull();
    });

    it("a reveal of another clip does not allow this one", async () => {
      const secret = { ...makeEntry(1), content: "password=" + "aZ3kQ9xW".repeat(2) };
      mockItems = [secret];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handlePreviewReveal(2, null));
      await act(async () => {
        await result.current.handleTransform(secret);
      });
      expect(result.current.transformItem).toBeNull();
    });

    it("closes Transform when the window hides, also one still loading", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const handlers: Record<string, () => void> = {};
      vi.mocked(listen).mockImplementation(async (name, cb) => {
        handlers[name] = cb as () => void;
        return () => {};
      });
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {});
      await act(async () => {
        await result.current.handleTransform(mockItems[0]);
      });
      expect(result.current.transformItem?.id).toBe(1);
      act(() => handlers["window-hidden"]());
      expect(result.current.transformItem).toBeNull();
      let pending!: Promise<unknown>;
      act(() => {
        pending = result.current.handleTransform(mockItems[1]) as Promise<unknown>;
      });
      act(() => handlers["window-hidden"]());
      await act(async () => {
        await pending;
      });
      expect(result.current.transformItem).toBeNull();
      vi.mocked(listen).mockReset();
      vi.mocked(listen).mockResolvedValue(() => {});
    });

    it("pastes an HTML clip in the format the setting does not use", async () => {
      mockItems = [{ ...makeEntry(1), html_content: "<b>1</b>" }];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreviewPasteAlternate(mockItems[0]);
      });
      expect(mockPasteItem.mock.calls[0][2]).toBe("original");
    });
  });

  describe("Escape", () => {
    it("closes the topmost layer first and asks to hide only when nothing is open", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());
      await act(async () => {
        await result.current.handlePreview(mockItems[0]);
      });
      await act(async () => {
        await result.current.handleTransform(mockItems[0]);
      });
      expect(result.current.transformItem).not.toBeNull();
      let hide = true;
      act(() => {
        hide = result.current.handleEscape();
      });
      expect(hide).toBe(false);
      expect(result.current.transformItem).toBeNull();
      expect(result.current.previewItem).not.toBeNull();
      act(() => {
        hide = result.current.handleEscape();
      });
      expect(hide).toBe(false);
      expect(result.current.previewItem).toBeNull();
      act(() => {
        hide = result.current.handleEscape();
      });
      expect(hide).toBe(true);
    });

    it("closes Settings without hiding", () => {
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setShowSettings(true));
      let hide = true;
      act(() => {
        hide = result.current.handleEscape();
      });
      expect(hide).toBe(false);
      expect(result.current.showSettings).toBe(false);
    });
  });

  describe("handleTransform", () => {
    it("sets transformItem for text items", async () => {
      const textItem = makeEntry(1, "hello", "text");
      mockItems = [textItem];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleTransform(textItem);
      });

      await vi.waitFor(() => {
        expect(result.current.transformItem).not.toBeNull();
      });
    });

    it("does not set transformItem for image items", () => {
      const imageItem = makeEntry(1, "img", "image");
      mockItems = [imageItem];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleTransform(imageItem);
      });

      expect(result.current.transformItem).toBeNull();
    });
  });

  describe("handleApplyTransform", () => {
    it("clears transformItem and pastes transformed text", async () => {
      const item = makeEntry(1);
      mockItems = [item];
      const { result } = renderHook(() => useAppState());

      // First set a transform item (async — dbGetItem)
      act(() => {
        result.current.handleTransform(item);
      });
      await vi.waitFor(() => {
        expect(result.current.transformItem).not.toBeNull();
      });

      await act(async () => {
        await result.current.handleApplyTransform("TRANSFORMED");
      });

      expect(result.current.transformItem).toBeNull();
      expect(mockPasteItem).toHaveBeenCalledWith(
        expect.objectContaining({ content: "TRANSFORMED", content_type: "text" }),
        true,
        "plain",
        expect.any(Function),
        0,
      );
      expect(mockShowInfo).toHaveBeenCalled();
    });

    it("shows error toast when paste fails", async () => {
      mockPasteItem.mockRejectedValueOnce(new Error("fail"));
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleApplyTransform("text");
      });

      expect(mockShowError).toHaveBeenCalled();
    });
  });

  describe("submitJob", () => {
    it("exposes submitJob from useBackgroundJobs", () => {
      const { result } = renderHook(() => useAppState());
      expect(typeof result.current.submitJob).toBe("function");
    });

    it("delegates to background jobs hook", async () => {
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.submitJob({
          provider: "openai",

          model: "gpt-6-luna",
          prompt: "Summarize",
          promptName: "Summarize",
          inputText: "hello world",
        });
      });

      expect(mockSubmitJob).toHaveBeenCalledWith({
        provider: "openai",

        model: "gpt-6-luna",
        prompt: "Summarize",
        promptName: "Summarize",
        inputText: "hello world",
      });
    });
  });

  describe("handleOcr", () => {
    it("extracts text from image and adds to history", async () => {
      const imageItem = makeEntry(1, "img", "image");
      mockItems = [imageItem];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleOcr(imageItem);
      });

      expect(mockOcrImage).toHaveBeenCalledWith(imageItem.image_path);
      expect(mockAddItem).toHaveBeenCalledWith("OCR result text");
      expect(mockShowInfo).toHaveBeenCalled();
    });

    it("shows info toast when OCR returns empty text", async () => {
      mockOcrImage.mockResolvedValueOnce("   ");
      const imageItem = makeEntry(1, "img", "image");
      mockItems = [imageItem];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleOcr(imageItem);
      });

      expect(mockAddItem).not.toHaveBeenCalled();
      expect(mockShowInfo).toHaveBeenCalled();
    });

    it("shows error toast when OCR fails", async () => {
      mockOcrImage.mockRejectedValueOnce(new Error("OCR engine error"));
      const imageItem = makeEntry(1, "img", "image");
      mockItems = [imageItem];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleOcr(imageItem);
      });

      expect(mockShowError).toHaveBeenCalledWith(expect.stringContaining("OCR engine error"));
    });

    it("does nothing for non-image items", async () => {
      const textItem = makeEntry(1, "text", "text");
      mockItems = [textItem];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleOcr(textItem);
      });

      expect(mockOcrImage).not.toHaveBeenCalled();
    });
  });

  describe("handleShowInExplorer", () => {
    it("calls showInExplorer with the path", async () => {
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleShowInExplorer("/images/test.png");
      });

      expect(mockShowInExplorer).toHaveBeenCalledWith("/images/test.png");
    });

    it("shows error toast when showInExplorer fails", async () => {
      mockShowInExplorer.mockRejectedValueOnce(new Error("not found"));
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        await result.current.handleShowInExplorer("/images/test.png");
      });

      expect(mockShowError).toHaveBeenCalled();
    });
  });

  describe("handleBatchCopy", () => {
    it("joins selected text items with separator and pastes", async () => {
      mockItems = [
        makeEntry(1, "hello", "text"),
        makeEntry(2, "world", "text"),
        makeEntry(3, "foo", "text"),
      ];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      // Select items 1 and 3
      act(() => {
        result.current.handleToggleMultiSelect(1);
        result.current.handleToggleMultiSelect(3);
      });

      expect(result.current.multiSelected.size).toBe(2);

      await act(async () => {
        await result.current.handleBatchCopy("\n");
      });

      expect(mockPasteItem).toHaveBeenCalledWith(
        expect.objectContaining({ content: "hello\nfoo" }),
        true,
        "plain",
        expect.any(Function),
        0,
      );
      // Multi-select should be cleared after batch copy
      expect(result.current.multiSelected.size).toBe(0);
    });

    it.each([
      ["pinned", undefined, false, "Copied to clipboard"],
      ["normal", "copied", true, "Copied to clipboard"],
      ["normal", "pasted", true, "Pasted 1 clips"],
    ] as const)(
      "reports the actual batch result in %s mode (%s)",
      async (windowMode, status, autoPaste, message) => {
        mockLoadSettingsOverride = { windowMode };
        mockItems = [makeEntry(1, "text", "text")];
        mockPasteItem.mockResolvedValueOnce(status ? { status } : undefined);
        const { result } = renderHook(() => useAppState());
        act(() => result.current.handleToggleMultiSelect(1));
        await act(async () => result.current.handleBatchCopy("\n"));
        expect(mockPasteItem.mock.calls[0][1]).toBe(autoPaste);
        expect(mockShowInfo).toHaveBeenCalledWith(message);
      },
    );

    it.each([
      ["pinned", "auto", undefined, "Copied"],
      ["normal", "copy", undefined, "Copied"],
      ["normal", "auto", "copied", "Copied"],
      ["normal", "auto", "pasted", "Pasted"],
    ] as const)(
      "reports skipped images in %s / %s mode (%s)",
      async (windowMode, pasteMode, status, verb) => {
        mockLoadSettingsOverride = { windowMode, pasteMode, showCopiedOverlay: false };
        mockItems = [
          makeEntry(1),
          makeEntry(2, "", "image"),
          makeEntry(3),
          makeEntry(4, "", "image"),
        ];
        mockPasteItem.mockResolvedValueOnce(status ? { status } : undefined);
        const { result } = renderHook(() => useAppState());
        act(() => result.current.setMultiSelected(new Set([1, 2, 3, 4])));
        await act(async () => result.current.handleBatchCopy("\n"));
        expect(mockShowInfo).toHaveBeenCalledExactlyOnceWith(verb + " 2 clips (2 images skipped)");
      },
    );

    it("shows the copy overlay when native batch paste hides before falling back", async () => {
      mockItems = [makeEntry(1)];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleToggleMultiSelect(1));
      const current = windowApi.getCurrentWindow();
      const getWindow = vi
        .spyOn(windowApi, "getCurrentWindow")
        .mockReturnValue(Object.assign(current, { isVisible: async () => false }));
      try {
        mockPasteItem.mockResolvedValueOnce({ status: "copied" });
        await act(async () => result.current.handleBatchCopy("\n"));
        expect(showCopyOverlay).toHaveBeenCalledOnce();
      } finally {
        getWindow.mockRestore();
      }
    });

    it("cancels the batch if the popup hides while loading", async () => {
      const { listen } = await import("@tauri-apps/api/event");
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setMultiSelected(new Set([1, 2])));
      const hide = vi
        .mocked(listen)
        .mock.calls.find(([event]) => event === "window-hidden")![1] as () => void;
      await act(async () => {
        const pending = result.current.handleBatchCopy("\n");
        hide();
        await pending;
      });
      expect(mockPasteItem).not.toHaveBeenCalled();
    });

    it("counts UTF-8 bytes and separators before writing a batch", async () => {
      mockItems = [makeEntry(1, "界".repeat(349525), "text"), makeEntry(2, "a", "text")];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setMultiSelected(new Set([1, 2])));
      await act(async () => result.current.handleBatchCopy("\n"));
      expect(mockPasteItem).not.toHaveBeenCalled();
      expect(result.current.multiSelected.size).toBe(2);
    });

    it("pastes a single selected image", async () => {
      mockItems = [makeEntry(1, "img", "image")];
      const { result } = renderHook(() => useAppState());

      await act(async () => {
        vi.advanceTimersByTime(200);
      });

      act(() => {
        result.current.handleToggleMultiSelect(1);
      });

      await act(async () => {
        await result.current.handleBatchCopy("\n");
      });

      expect(mockPasteItem).toHaveBeenCalledWith(
        mockItems[0],
        true,
        "plain",
        expect.any(Function),
        0,
      );
      expect(result.current.multiSelected.size).toBe(0);
    });
  });

  describe("handleBatchDelete", () => {
    it("deletes all selected items and clears selection", async () => {
      mockItems = [makeEntry(1), makeEntry(2)];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleToggleMultiSelect(1);
        result.current.handleToggleMultiSelect(2);
      });

      await act(async () => {
        await result.current.handleBatchDelete();
      });

      expect(mockStageDelete).toHaveBeenCalledWith([1, 2], expect.any(String), undefined);
      expect(result.current.multiSelected.size).toBe(0);
      expect(mockShowInfo).toHaveBeenCalled();
    });
  });

  describe("handleToggleMultiSelect", () => {
    it("adds item to multi-select set", () => {
      mockItems = [makeEntry(5)];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleToggleMultiSelect(5);
      });

      expect(result.current.multiSelected.has(5)).toBe(true);
    });

    it("removes item from multi-select set on second toggle", () => {
      mockItems = [makeEntry(5)];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleToggleMultiSelect(5);
      });
      expect(result.current.multiSelected.has(5)).toBe(true);

      act(() => {
        result.current.handleToggleMultiSelect(5);
      });
      expect(result.current.multiSelected.has(5)).toBe(false);
    });
  });

  describe("handleSaveSettings", () => {
    it.each(["handleTogglePin", "handleToggleFollowCursor"] as const)(
      "keeps the previous window mode when %s cannot persist",
      (toggle) => {
        const { result } = renderHook(() => useAppState());
        const previous = result.current.settings;
        mockSaveSettings.mockReturnValueOnce(false);
        act(() => result.current[toggle]());
        expect(result.current.settings).toBe(previous);
        expect(mockShowError).toHaveBeenCalledOnce();
      },
    );

    it("merges a pending save with a newer window mode", () => {
      const { result } = renderHook(() => useAppState());
      const { handleSaveSettings, settings } = result.current;
      act(() => result.current.handleTogglePin());
      act(() => {
        handleSaveSettings({ ...settings, autostart: true });
      });
      expect(result.current.settings).toMatchObject({
        windowMode: "pinned",
        alwaysOnTop: true,
        autostart: true,
      });
    });

    it("saves settings without closing the settings panel", () => {
      const { result } = renderHook(() => useAppState());

      // Open settings first
      act(() => {
        result.current.setShowSettings(true);
      });
      expect(result.current.showSettings).toBe(true);

      const newSettings: AppSettings = {
        ...defaultSettings,
        theme: "gruvbox-hard",
        language: "ru",
      };

      act(() => {
        result.current.handleSaveSettings(newSettings);
      });

      expect(mockSaveSettings).toHaveBeenCalledWith(newSettings);
      expect(result.current.showSettings).toBe(true);
      expect(result.current.settings.theme).toBe("gruvbox-hard");
      expect(result.current.settings.language).toBe("ru");
    });

    it("keeps Settings open and leaves errors to the row when localStorage save fails", () => {
      // Simulate quota exceeded by making saveSettings return false.
      mockSaveSettings.mockReturnValueOnce(false);

      const { result } = renderHook(() => useAppState());

      // Open settings first
      act(() => {
        result.current.setShowSettings(true);
      });
      expect(result.current.showSettings).toBe(true);

      const newSettings: AppSettings = {
        ...defaultSettings,
        theme: "gruvbox-hard",
      };

      act(() => {
        result.current.handleSaveSettings(newSettings);
      });

      // Failed persistence must not publish the draft as saved state.
      expect(mockSaveSettings).toHaveBeenCalledWith(newSettings);
      expect(mockShowError).not.toHaveBeenCalled();
      expect(result.current.showSettings).toBe(true);
      expect(result.current.settings.theme).toBe(defaultSettings.theme);
    });
  });

  describe("handleExcludeApp", () => {
    /** The exclusion list the clipboard monitor received on the latest render. */
    const monitorList = () => vi.mocked(useClipboardMonitor).mock.lastCall?.[4];
    const undo = () => (mockShowInfo.mock.lastCall![1] as { onClick: () => void }).onClick();

    it("saves first, then hands the list to the monitor and offers Undo", () => {
      mockShowInfo.mockReturnValueOnce(17);
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("python.exe", "Dictation Client"));

      expect(mockSaveSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ excludedApps: ["python.exe"] }),
      );
      expect(result.current.settings.excludedApps).toEqual(["python.exe"]);
      expect(monitorList()).toEqual(["python.exe"]);
      expect(mockShowInfo).toHaveBeenCalledWith(
        "Clips from Dictation Client (python.exe) will not be saved",
        expect.objectContaining({ label: "Undo" }),
      );

      act(undo);
      expect(mockDismissToast).toHaveBeenCalledExactlyOnceWith(17);
      expect(mockSaveSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ excludedApps: [] }),
      );
      expect(result.current.settings.excludedApps).toEqual([]);
      expect(monitorList()).toEqual([]);
    });

    it("changes nothing and shows no success toast when the save fails", () => {
      mockSaveSettings.mockReturnValueOnce(false);
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("notepad.exe", "notepad.exe"));

      expect(result.current.settings.excludedApps).toEqual([]);
      expect(monitorList()).toEqual([]);
      expect(mockShowInfo).not.toHaveBeenCalled();
      expect(mockShowError).toHaveBeenCalledWith(
        "Couldn't save settings — your browser storage may be full",
      );
    });

    it("keeps the app excluded when Undo cannot be saved", () => {
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("notepad.exe", "notepad.exe"));
      mockSaveSettings.mockReturnValueOnce(false);
      act(undo);

      expect(mockDismissToast).not.toHaveBeenCalled();
      expect(result.current.settings.excludedApps).toEqual(["notepad.exe"]);
      expect(monitorList()).toEqual(["notepad.exe"]);
      expect(mockShowError).toHaveBeenCalledTimes(1);
    });

    it("Undo removes only its own app from the latest list", () => {
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("notepad.exe", "notepad.exe"));
      const undoNotepad = mockShowInfo.mock.lastCall![1] as { onClick: () => void };
      act(() => result.current.handleExcludeApp("python.exe", "Dictation Client"));
      act(() => undoNotepad.onClick());

      expect(result.current.settings.excludedApps).toEqual(["python.exe"]);
    });

    it("refuses an app when the list is full and says so", () => {
      mockLoadSettingsOverride = {
        excludedApps: Array.from({ length: 100 }, (_, i) => `app${i}.exe`),
      };
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("python.exe", "Dictation Client"));

      expect(mockSaveSettings).not.toHaveBeenCalledWith(
        expect.objectContaining({ excludedApps: expect.arrayContaining(["python.exe"]) }),
      );
      expect(result.current.settings.excludedApps).toHaveLength(100);
      expect(mockShowError).toHaveBeenCalledWith(
        "The list is full (100 apps). Remove an app to add another.",
      );
      expect(mockShowInfo).not.toHaveBeenCalled();
    });

    it("ends every open Undo offer when Settings opens", () => {
      mockShowInfo.mockReturnValueOnce(7).mockReturnValueOnce(8);
      const { result } = renderHook(() => useAppState());
      act(() => result.current.handleExcludeApp("notepad.exe", "notepad.exe"));
      act(() => result.current.handleExcludeApp("python.exe", "Dictation Client"));
      expect(mockDismissToast).not.toHaveBeenCalled();
      act(() => result.current.setShowSettings(true));
      expect(mockDismissToast).toHaveBeenCalledWith(7);
      expect(mockDismissToast).toHaveBeenCalledWith(8);
    });
  });

  describe("handleItemContextMenu", () => {
    it("sets context menu position and item", () => {
      const item = makeEntry(1);
      mockItems = [item];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleItemContextMenu(100, 200, item);
      });

      expect(result.current.contextMenu).toEqual({ x: 100, y: 200, item });
    });

    it("activates the window so Escape closes only the menu", () => {
      const item = makeEntry(1);
      mockItems = [item];
      vi.mocked(activateWindow).mockClear();
      const { result } = renderHook(() => useAppState());
      act(() => {
        result.current.handleItemContextMenu(100, 200, item);
      });
      expect(activateWindow).toHaveBeenCalledTimes(1);
      expect(consumeExpectedFocus()).toBe(true);
    });

    it("highlights the right-clicked row even right after keyboard navigation", () => {
      mockItems = [makeEntry(1), makeEntry(2), makeEntry(3)];
      const { result } = renderHook(() => useAppState());
      act(() => result.current.setSelectedIndex(1));
      expect(result.current.selectedIndex).toBe(1);

      act(() => {
        result.current.handleItemContextMenu(100, 200, mockItems[2]);
      });

      expect(result.current.selectedIndex).toBe(2);
      expect(result.current.contextMenu?.item.id).toBe(mockItems[2].id);
    });
  });

  // --- Overlay toggles ---

  describe("overlay state", () => {
    it("uses the same Copied label for text and images", () => {
      const { result } = renderHook(() => useAppState());
      const [onText, onImage] = vi.mocked(useClipboardMonitor).mock.lastCall!;
      onText("text");
      onImage("base64");
      const copied = result.current.t("overlay.copied");
      expect(vi.mocked(showCopyOverlay).mock.calls.map(([label]) => label)).toEqual([
        copied,
        copied,
      ]);
    });

    it("toggles showSettings", () => {
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.setShowSettings(true);
      });
      expect(result.current.showSettings).toBe(true);

      act(() => {
        result.current.setShowSettings(false);
      });
      expect(result.current.showSettings).toBe(false);
    });

    it("toggles showShortcuts", () => {
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.setShowShortcuts(true);
      });
      expect(result.current.showShortcuts).toBe(true);
    });

    it("clears previewItem via setter", async () => {
      const item = makeEntry(1);
      mockItems = [item];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handlePreview(item);
      });
      await vi.waitFor(() => {
        expect(result.current.previewItem).not.toBeNull();
      });

      act(() => {
        result.current.setPreviewItem(null);
      });
      expect(result.current.previewItem).toBeNull();
    });

    it("does not open the preview's tag editor under the Transform dialog", async () => {
      const item = makeEntry(1, "hello", "text");
      mockItems = [item];
      const { result } = renderHook(() => useAppState());
      act(() => {
        result.current.handleTransform(item);
      });
      await vi.waitFor(() => expect(result.current.transformItem).not.toBeNull());
      act(() => result.current.handleEditPreviewTags(item));
      expect(result.current.tagEditorItems).toBeNull();
      act(() => result.current.setTransformItem(null));
      act(() => result.current.handleEditPreviewTags(item));
      expect(result.current.tagEditorItems).toEqual([item]);
    });

    it("clears transformItem via setter", async () => {
      const item = makeEntry(1, "hello", "text");
      mockItems = [item];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleTransform(item);
      });
      await vi.waitFor(() => {
        expect(result.current.transformItem).not.toBeNull();
      });

      act(() => {
        result.current.setTransformItem(null);
      });
      expect(result.current.transformItem).toBeNull();
    });

    it("clears contextMenu via setter", () => {
      const item = makeEntry(1);
      mockItems = [item];
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.handleItemContextMenu(10, 20, item);
      });
      expect(result.current.contextMenu).not.toBeNull();

      act(() => {
        result.current.setContextMenu(null);
      });
      expect(result.current.contextMenu).toBeNull();
    });

    it("toggles monitorPaused", () => {
      const { result } = renderHook(() => useAppState());

      act(() => {
        result.current.setMonitorPaused(true);
      });
      expect(result.current.monitorPaused).toBe(true);
    });
  });

  // --- Updater ---

  describe("updater", () => {
    it("exposes updater state", () => {
      const { result } = renderHook(() => useAppState());
      expect(result.current.updater.status).toEqual({ state: "idle" });
    });
  });

  describe("first tag hint", () => {
    it("shows until a clip is tagged, then never again", async () => {
      mockItems = [makeEntry(1)];
      const { result, rerender } = renderHook(() => useAppState());
      await vi.waitFor(() => expect(result.current.tagCounts).toEqual({ Work: 0, misc: 0 }));
      expect(result.current.showTagHint).toBe(true);
      mockTagCounts.value = { Work: 1 };
      rerender();
      expect(result.current.tagCounts).toEqual({ Work: 1, misc: 0 });
      expect(result.current.showTagHint).toBe(false);
      // No clips are tagged anymore, but the hint stays away.
      mockTagCounts.value = {};
      rerender();
      expect(result.current.showTagHint).toBe(false);
      expect(localStorage.getItem("beetroot_tag_hint_done")).toBe("1");
    });

    it("is hidden while a search or a type tab could hide existing tags", () => {
      mockItems = [makeEntry(1)];
      mockSearchQuery.value = "abc";
      const { result } = renderHook(() => useAppState());
      expect(result.current.showTagHint).toBe(false);
    });
  });

  it("leaves Settings for a tag's clips with only the tag filter set", () => {
    const { result } = renderHook(() => useAppState());
    act(() => result.current.setShowSettings(true));
    mockSearchQuery.value = "abc";
    act(() => result.current.handleOpenTagFromSettings("work"));
    expect(result.current.showSettings).toBe(false);
    expect(mockSearchQuery.value).toBe("");
    expect(mockSetTagFilter).toHaveBeenLastCalledWith("work");
  });

  it("knows the colour of each tag that has one", async () => {
    const { result } = renderHook(() => useAppState());
    await vi.waitFor(() => expect(result.current.tagColors.get("work")).toBe(5));
    expect(result.current.tagColors.has("misc")).toBe(false);
  });
});
