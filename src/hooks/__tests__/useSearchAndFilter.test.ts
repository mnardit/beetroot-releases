import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { makeEntry } from "../../test/fixtures";

// Mock useDebouncedValue to return value immediately (no delay)
vi.mock("../useDebouncedValue", () => ({
  useDebouncedValue: <T>(value: T) => value,
}));

// Mock the Tauri IPC searchItems function
const mockSearchItems = vi.fn();

vi.mock("../../lib/tauri", () => ({
  searchItems: (...args: unknown[]) => mockSearchItems(...args),
}));

import { useSearchAndFilter } from "../useSearchAndFilter";

const textItems = [
  makeEntry(1, { content: "hello world" }),
  makeEntry(2, { content: "foo bar baz" }),
  makeEntry(3, { content: "clipboard manager", starred: true }),
];

const mixedItems = [
  makeEntry(1, { content: "text item" }),
  makeEntry(2, { content_type: "image", image_path: "/img/2.png" }),
  makeEntry(3, { content: "another text", starred: true }),
  makeEntry(4, { content_type: "image", image_path: "/img/4.png" }),
];

function makeSearchResponse(
  items: ReturnType<typeof makeEntry>[],
  matches?: Record<number, { field: string; indices: [number, number][] }[]>,
) {
  return {
    items: items.map((item) => ({
      ...item,
      matches: matches?.[item.id] ?? [],
    })),
    total_unfiltered: items.length,
    filter_counts: {
      all: items.length,
      starred: items.filter((i) => i.starred).length,
      text: items.filter((i) => i.content_type === "text").length,
      image: items.filter((i) => i.content_type === "image").length,
      notes: items.filter((i) => i.note && i.note.trim() !== "").length,
    },
    app_counts: {},
    app_last_used: {},
    regex_error: false,
  };
}

describe("useSearchAndFilter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: return all text items
    mockSearchItems.mockResolvedValue(makeSearchResponse(textItems));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls searchItems on mount and returns filtered results", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => {
      expect(result.current.filtered).toHaveLength(3);
    });

    expect(mockSearchItems).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "",
        search_mode: "fuzzy",
        type_filter: "all",
        app_filter: null,
        limit: 500,
      }),
    );
  });

  it("hides a pending batch through concurrent searches, then accepts the database refresh", async () => {
    const { result, rerender } = renderHook((key) => useSearchAndFilter(500, key), {
      initialProps: 0,
    });
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));
    let finish!: () => void;
    act(() => {
      finish = result.current.hideDuringDelete([1, 3]);
    });
    expect(result.current.filtered).toEqual([textItems[1]]);
    await act(async () => {
      rerender(1);
    });
    expect(result.current.filtered).toEqual([textItems[1]]);
    finish();
    await act(async () => {
      rerender(2);
    });
    expect(result.current.filtered).toEqual(textItems);
  });

  it("passes type_filter to searchItems when typeFilter changes", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(result.current.filtered.length).toBeGreaterThan(0));

    // Now change to starred filter
    mockSearchItems.mockResolvedValue(makeSearchResponse(textItems.filter((i) => i.starred)));

    act(() => {
      result.current.setTypeFilter("starred");
    });

    await waitFor(() => {
      expect(mockSearchItems).toHaveBeenCalledWith(
        expect.objectContaining({ type_filter: "starred" }),
      );
    });
  });

  it("passes search_mode and query to searchItems", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(result.current.filtered.length).toBeGreaterThan(0));

    act(() => {
      result.current.setSearchMode("regex");
      result.current.setQuery("hello.*");
    });

    await waitFor(() => {
      expect(mockSearchItems).toHaveBeenCalledWith(
        expect.objectContaining({ query: "hello.*", search_mode: "regex" }),
      );
    });
  });

  it("keeps late match context separate and masks values that cross its edges", async () => {
    const response = makeSearchResponse(textItems);
    mockSearchItems.mockResolvedValue({
      ...response,
      items: textItems.slice(0, 2).map((item, index) => ({
        ...item,
        matches: [
          {
            field: "content",
            indices: [[0, 5]],
            excerpt: index
              ? { before: 'password="', text: "abc1234567", after: '"' }
              : { before: "例".repeat(301), text: "needle", after: "" },
          },
        ],
      })),
    });
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    act(() => result.current.setQuery("needle"));
    await waitFor(() => expect(result.current.filtered).toHaveLength(2));
    expect(result.current.filtered[0]).toMatchObject({
      content: "hello world",
      matchExcerpt: "needle",
    });
    expect(result.current.filtered[1].sensitive).toBe(true);
    expect(result.current.filtered[1].matchExcerpt).toBeUndefined();
  });

  it("falls back to the row prefix when the excerpt starts deep inside a token or PEM block", async () => {
    const token = "aZ3kQ9xW".repeat(100);
    const contexts = [
      token,
      token + ".eyJ" + token.slice(0, 80),
      (token.slice(0, 64) + "\n").repeat(6),
    ];
    mockSearchItems.mockResolvedValue({
      ...makeSearchResponse(textItems),
      items: textItems.map((item, i) => ({
        ...item,
        matches: [
          {
            field: "content",
            indices: [[166, 171]],
            excerpt: {
              before: contexts[i].slice(-301),
              text: token.slice(-165) + "\nregion",
              after: "",
            },
          },
        ],
      })),
    });
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    act(() => result.current.setQuery("region"));
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));
    expect(result.current.filtered).toEqual(textItems);
    expect(result.current.matchMap.size).toBe(0);
  });

  it("sets regexError for invalid regex in regex mode", async () => {
    mockSearchItems.mockResolvedValue({ ...makeSearchResponse(textItems), regex_error: true });
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(mockSearchItems).toHaveBeenCalled());

    act(() => {
      result.current.setSearchMode("regex");
      result.current.setQuery("[invalid");
    });

    await waitFor(() => {
      expect(result.current.regexError).toBeTruthy();
      expect(result.current.filtered).toEqual([]);
    });
  });

  it("regexError is null for valid regex in regex mode", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(mockSearchItems).toHaveBeenCalled());

    act(() => {
      result.current.setSearchMode("regex");
      result.current.setQuery("hello.*");
    });

    await waitFor(() => {
      expect(result.current.regexError).toBeNull();
    });
  });

  it("regexError is null in fuzzy mode even with invalid regex chars", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(mockSearchItems).toHaveBeenCalled());

    act(() => {
      result.current.setSearchMode("fuzzy");
      result.current.setQuery("[invalid");
    });

    await waitFor(() => {
      expect(result.current.regexError).toBeNull();
    });
  });

  it("defaults to fuzzy search mode", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    expect(result.current.searchMode).toBe("fuzzy");
  });

  it("builds matchMap from response matches", async () => {
    mockSearchItems.mockResolvedValue({
      items: [
        {
          ...textItems[0],
          matches: [{ field: "content", indices: [[0, 4]] }],
        },
      ],
      total_unfiltered: 1,
      filter_counts: { all: 1, starred: 0, text: 1, image: 0, notes: 0 },
      app_counts: {},
      app_last_used: {},
    });

    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    act(() => {
      result.current.setQuery("hello");
    });

    await waitFor(() => {
      expect(result.current.matchMap.size).toBe(1);
      expect(result.current.matchMap.get(1)).toEqual([[0, 4]]);
    });
  });

  it("matchMap is empty when no query", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => expect(result.current.filtered.length).toBeGreaterThan(0));

    expect(result.current.matchMap.size).toBe(0);
  });

  it("handles empty items from search response", async () => {
    mockSearchItems.mockResolvedValue(makeSearchResponse([]));
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => {
      expect(result.current.filtered).toHaveLength(0);
    });

    expect(result.current.regexError).toBeNull();
  });

  it("defaults typeFilter to all", () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    expect(result.current.typeFilter).toBe("all");
  });

  it("returns filter_counts from search response", async () => {
    mockSearchItems.mockResolvedValue(makeSearchResponse(mixedItems));
    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => {
      expect(result.current.filterCounts.all).toBe(4);
      expect(result.current.filterCounts.text).toBe(2);
      expect(result.current.filterCounts.image).toBe(2);
    });
  });

  it("returns app_counts from search response", async () => {
    mockSearchItems.mockResolvedValue({
      ...makeSearchResponse(textItems),
      app_counts: { "chrome.exe": 2, "code.exe": 1 },
      app_last_used: { "chrome.exe": "2024-01-02", "code.exe": "2024-01-01" },
    });

    const { result } = renderHook(() => useSearchAndFilter(500, 0));

    await waitFor(() => {
      expect(result.current.appCounts["chrome.exe"]).toBe(2);
      expect(result.current.appCounts["code.exe"]).toBe(1);
    });
  });

  it("re-searches when refreshKey changes", async () => {
    const { rerender } = renderHook(({ limit, key }) => useSearchAndFilter(limit, key), {
      initialProps: { limit: 500, key: 0 },
    });

    await waitFor(() => expect(mockSearchItems).toHaveBeenCalledTimes(1));

    rerender({ limit: 500, key: 1 });

    await waitFor(() => {
      expect(mockSearchItems).toHaveBeenCalledTimes(2);
    });
  });

  it("reports a pending search until the results match the query", async () => {
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));
    let resolve!: (value: unknown) => void;
    mockSearchItems.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    act(() => result.current.setQuery("foo"));
    expect(result.current.searchPending).toBe(true);
    expect(result.current.filtered).toEqual([]);
    await act(async () => resolve(makeSearchResponse([textItems[1]])));
    expect(result.current.searchPending).toBe(false);

    mockSearchItems.mockReturnValueOnce(new Promise(() => {}));
    act(() => result.current.setTypeFilter("starred"));
    expect(result.current.searchPending).toBe(true);
    expect(result.current.filtered).toEqual([]);
  });

  it("settles a failed filter without stale rows and retries the same filter", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));
    mockSearchItems.mockRejectedValueOnce(new Error("offline"));
    await act(async () => result.current.setTypeFilter("starred"));
    expect(result.current.searchPending).toBe(false);
    expect(result.current.filtered).toEqual([]);
    expect(result.current.failure?.reason).toBe("offline");
    mockSearchItems.mockResolvedValueOnce(makeSearchResponse([textItems[2]]));
    act(() => result.current.failure!.onRetry());
    expect(result.current.searchPending).toBe(true);
    expect(result.current.failure).toBeUndefined();
    await waitFor(() => expect(result.current.filtered).toEqual([textItems[2]]));
    expect(mockSearchItems).toHaveBeenLastCalledWith(
      expect.objectContaining({ type_filter: "starred" }),
    );
  });

  it("passes tag_filter and keeps it when the current tab has no clips with the tag", async () => {
    mockSearchItems.mockResolvedValue({
      ...makeSearchResponse(textItems),
      tag_counts: { work: 2 },
    });
    const { result } = renderHook(() => useSearchAndFilter(500, 0));
    await waitFor(() => expect(result.current.tagCounts).toEqual({ work: 2 }));

    act(() => result.current.setTagFilter("work"));
    await waitFor(() =>
      expect(mockSearchItems).toHaveBeenCalledWith(expect.objectContaining({ tag_filter: "work" })),
    );

    // Images tab: no image has the tag. Dropping the tag would show unrelated images.
    mockSearchItems.mockResolvedValue({ ...makeSearchResponse([]), tag_counts: {} });
    act(() => result.current.setTypeFilter("image"));
    await waitFor(() => expect(result.current.tagCounts).toEqual({}));
    expect(result.current.tagFilter).toBe("work");
    expect(mockSearchItems).toHaveBeenLastCalledWith(
      expect.objectContaining({ tag_filter: "work", type_filter: "image" }),
    );
  });
});
