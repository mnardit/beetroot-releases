import { describe, expect, it } from "vitest";
import { splitHighlightedLines } from "../highlight-lines";

describe("splitHighlightedLines", () => {
  it("splits plain lines", () => {
    expect(splitHighlightedLines("a\nb\n")).toEqual(["a", "b", ""]);
    expect(splitHighlightedLines("<span>a\r\nb</span>\r")).toEqual([
      "<span>a</span>",
      "<span>b</span>",
      "",
    ]);
  });

  it("closes and reopens a token that spans lines", () => {
    const html = 'x <span class="hljs-comment">/* one\ntwo */</span> y';
    expect(splitHighlightedLines(html)).toEqual([
      'x <span class="hljs-comment">/* one</span>',
      '<span class="hljs-comment">two */</span> y',
    ]);
  });

  it("keeps nested tokens open across lines", () => {
    const html = '<span class="a">1<span class="b">2\n3</span>4\n5</span>';
    expect(splitHighlightedLines(html)).toEqual([
      '<span class="a">1<span class="b">2</span></span>',
      '<span class="a"><span class="b">3</span>4</span>',
      '<span class="a">5</span>',
    ]);
  });

  it("keeps escaped text unchanged", () => {
    expect(splitHighlightedLines("a &lt; b\n&amp;")).toEqual(["a &lt; b", "&amp;"]);
  });
});
