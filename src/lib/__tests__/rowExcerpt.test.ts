import { describe, expect, it, vi } from "vitest";
import { fitRowExcerpt, measureRowExcerpt } from "../rowExcerpt";

const mono = (start: number, end: number) => (end - start) * 7;
describe("row excerpts", () => {
  it("fits code tabs to stops measured from the start of the displayed line", () => {
    const line = document.createElement("span");
    document.body.append(line);
    line.style.whiteSpace = "pre";
    line.getBoundingClientRect = () => new DOMRect(0, 0, 260, 20);
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      measureText: (text: string) => ({ width: text.length * 7 }),
    } as CanvasRenderingContext2D);
    try {
      const text = "\t\t\t\tconst target = 1;";
      const { start, end } = measureRowExcerpt(line, text, [10, 15], false);
      expect(text.slice(start, end)).toBe("\t\tconst target = 1;");

      // The leading ellipsis occupies the first column of the four-column stop.
      line.style.tabSize = "4";
      line.getBoundingClientRect = () => new DOMRect(0, 0, 49, 20);
      expect(measureRowExcerpt(line, "a\thit", [2, 4], true)).toEqual({ start: 0, end: 5 });
    } finally {
      line.remove();
      canvas.mockRestore();
    }
  });

  it("fills a wide line and hands the first overflow to CSS", () => {
    const text = "x".repeat(500);
    expect(fitRowExcerpt(text, 910, mono)).toEqual({ start: 0, end: 131 });
    expect(fitRowExcerpt(text, 280, mono)).toEqual({ start: 0, end: 41 });
    expect(fitRowExcerpt("short", 280, mono)).toEqual({ start: 0, end: 5 });
  });
  it.each(["😀", "e\u0301", "👨‍👧‍👧"])("never cuts the overflowing grapheme %s", (grapheme) => {
    const text = "x".repeat(31) + grapheme + "end";
    expect(fitRowExcerpt(text, 31 * 7, mono).end).toBe(31 + grapheme.length);
  });
  it("shifts a hit the ellipsis would hide, unless the entire line fits", () => {
    expect(fitRowExcerpt("x".repeat(50), 210, mono, [29, 29], 7).start).toBe(20);
    expect(fitRowExcerpt("x".repeat(30), 210, mono, [29, 29], 7).start).toBe(0);
  });
  it("budgets one leading ellipsis for backend and locally shifted windows", () => {
    const text = "x".repeat(50);
    expect(fitRowExcerpt(text, 70, mono, [0, 2], 7, true)).toEqual({ start: 0, end: 10 });
    for (const omitted of [false, true]) {
      expect(fitRowExcerpt(text, 70, mono, [49, 49], 7, omitted)).toEqual({ start: 41, end: 50 });
    }
  });
  it("keeps context around a distant hit, backing up near the end", () => {
    const text = "x".repeat(500);
    expect(fitRowExcerpt(text, 210, mono, [340, 345])).toEqual({ start: 330, end: 361 });
    expect(fitRowExcerpt(text, 210, mono, [498, 499])).toEqual({ start: 470, end: 500 });
    expect(fitRowExcerpt(text, 210, mono, [10, 15])).toEqual({ start: 0, end: 31 });
  });
});
