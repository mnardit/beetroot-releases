import { describe, it, expect } from "vitest";
import { sortTagNames, tagKey, validTagName } from "../tags";

describe("validTagName", () => {
  it("trims and accepts ordinary names", () => {
    expect(validTagName("  work ")).toBe("work");
    expect(validTagName("код ревью")).toBe("код ревью");
    expect(validTagName("a\u00a0b")).toBe("a\u00a0b");
  });

  it("rejects empty, too long and # names", () => {
    expect(validTagName("   ")).toBeNull();
    expect(validTagName("a".repeat(33))).toBeNull();
    expect(validTagName("a".repeat(32))).toBe("a".repeat(32));
    expect(validTagName("#work")).toBeNull();
  });

  it("rejects the same control characters and separators as the database", () => {
    for (const bad of ["a\nb", "x\ty", "a\u007f", "a\u0085b", "a\u009f", "a\u2028b", "a\u2029b"]) {
      expect(validTagName(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("counts characters, not UTF-16 units", () => {
    expect(validTagName("\u{1f600}".repeat(32))).not.toBeNull();
  });
});

describe("tagKey", () => {
  it("folds Unicode case and normalization like the database", () => {
    expect(tagKey("Код")).toBe(tagKey("код"));
    expect(tagKey("\u00e9t\u00e9")).toBe(tagKey("E\u0301TE\u0301"));
    expect(tagKey(" Work ")).toBe("work");
    expect(tagKey("код")).not.toBe(tagKey("кот"));
  });
});

describe("sortTagNames", () => {
  it("sorts without regard to case", () => {
    expect(sortTagNames(["b", "A", "c"])).toEqual(["A", "b", "c"]);
    expect(sortTagNames(["Яблоко", "арбуз"])).toEqual(["арбуз", "Яблоко"]);
  });
});
