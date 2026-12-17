import { describe, expect, it } from "vitest";
import { placeMenu } from "../menu-placement";
import { formatJson } from "../json-view";

const viewport = { width: 680, height: 480 };

describe("placeMenu", () => {
  it("opens below the button when it fits", () => {
    expect(placeMenu({ top: 80, bottom: 108, right: 660 }, 160, viewport)).toEqual({
      top: 112,
      right: 20,
      maxHeight: 360,
    });
  });

  it("opens above the button when there is more room there, and scrolls inside it", () => {
    const place = placeMenu({ top: 400, bottom: 428, right: 660 }, 200, viewport);
    expect(place).toEqual({ bottom: 84, right: 20, maxHeight: 388 });
  });

  it("never runs past the window edge", () => {
    const place = placeMenu({ top: 20, bottom: 48, right: 680 }, 900, viewport);
    expect(place.maxHeight).toBe(420);
    expect(place.right).toBe(8);
  });
});

describe("formatJson", () => {
  it("leaves deeply nested and excessively expanded JSON unformatted", () => {
    expect(formatJson("[".repeat(12000) + "0" + "]".repeat(12000))).toBeNull();
    expect(formatJson("[".repeat(60) + "0,".repeat(1000) + "0" + "]".repeat(60))).toBeNull();
    const quoted = JSON.stringify(['"['.repeat(500)]);
    expect(formatJson(quoted)).toEqual(JSON.stringify(JSON.parse(quoted), null, 2));
  });

  it("lays out JSON with two-space indents and rejects text that is not JSON", () => {
    expect(formatJson('{"a":[1]}')).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(formatJson("{not json")).toBeNull();
    expect(formatJson("42")).toBeNull();
  });

  it("keeps the clip as copied when formatting would change a number or a string", () => {
    expect(formatJson('{"id":9007199254740993}')).toBeNull();
    expect(formatJson('{"price": 1.0}')).toBeNull();
    expect(formatJson('{"name":"caf\\u00e9"}')).toBeNull();
    expect(formatJson('{"a":1,"a":2}')).toBeNull();
    // Only whitespace differs: formatted.
    expect(formatJson('{ "a" : [1, 2],\n "b": "x  y" }')).toBe(
      '{\n  "a": [\n    1,\n    2\n  ],\n  "b": "x  y"\n}',
    );
  });
});
