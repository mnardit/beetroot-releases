import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANGUAGES, createTranslator } from "../i18n";
import { clipDate, formatClipTime, formatTimeAgo } from "../time-ago";

const now = Date.UTC(2026, 11, 15, 12);
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();

describe("formatClipTime", () => {
  beforeEach(() => vi.useFakeTimers({ now }));
  afterEach(() => {
    vi.useRealTimers();
    createTranslator("en");
  });

  it.each([
    [-10, "<1m"],
    [0, "<1m"],
    [59, "<1m"],
    [60, "1m"],
    [3599, "59m"],
    [3600, "1h"],
    [86399, "23h"],
    [86400, "1d"],
    [604799, "6d"],
  ] as const)("formats %i elapsed seconds as %s", (seconds, expected) => {
    expect(formatClipTime(ago(seconds)).short).toBe(expected);
  });

  it("switches to local dates at one week and supplies a narrower alternative", () => {
    const date = new Date(ago(604800));
    const time = formatClipTime(date.toISOString());
    expect(time.short).toBe(date.toLocaleDateString("en", { month: "short", day: "numeric" }));
    expect(time.numeric).toBe(date.toLocaleDateString("en", { month: "numeric", day: "numeric" }));
    expect(time.full).toContain("7 days ago");
    expect(time.full).toContain("2026");
  });

  it("uses narrow localized units and full relative and absolute times in every language", () => {
    const date = ago(14 * 60)
      .slice(0, -1)
      .replace("T", " ");
    for (const { id } of LANGUAGES) {
      createTranslator(id);
      const time = formatClipTime(date);
      expect(time.short).toContain((14).toLocaleString(id));
      expect(time.short).not.toContain("ago");
      expect(time.full).toContain(new Intl.RelativeTimeFormat(id).format(-14, "minute"));
      expect(time.full).toContain(
        new Intl.DateTimeFormat(id, {
          dateStyle: "full",
          timeStyle: "medium",
        }).format(new Date(ago(14 * 60))),
      );
    }
  });

  it("uses a localized fallback if the WebView lacks narrow units", () => {
    const number = vi.spyOn(Intl, "NumberFormat").mockImplementation(() => {
      throw new RangeError("Unsupported unit");
    });
    try {
      createTranslator("de");
      expect(formatClipTime(ago(0)).short).toBe("jetzt");
      expect(formatClipTime(ago(7200)).short).toBe(
        new Intl.RelativeTimeFormat("de", { style: "narrow" }).format(-2, "hour"),
      );
    } finally {
      number.mockRestore();
    }
  });

  it("accepts compact ISO offsets", () => {
    expect(clipDate("2026-12-15T14:00:00+0200").getTime()).toBe(now);
  });

  it("formats older preview dates in the app language", () => {
    const value = ago(604800);
    createTranslator("de");
    expect(formatTimeAgo(value)).toBe(new Date(value).toLocaleDateString("de"));
  });

  it("keeps the preview format and handles invalid timestamps", () => {
    expect(formatTimeAgo(ago(0).slice(0, -1))).toBe("now");
    expect(formatTimeAgo(ago(0))).toBe("now");
    expect(formatTimeAgo("2026-12-15T14:00:00+02:00")).toBe("now");
    expect(formatTimeAgo("invalid")).toBe("—");
    expect(formatClipTime("invalid").short).toBe("—");
  });
});
