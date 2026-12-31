import { describe, it, expect } from "vitest";
import { endIn, numberIn, parseRefs, formatRange, verseIdsInRange, versesIn } from "./books";
describe("refs", () => {
  it("parses common forms", () => {
    expect(parseRefs("Gen 1:1-3")).toEqual([{ s: 1001001, e: 1001003 }]);
    expect(parseRefs("John 1")).toEqual([{ s: 43001001, e: 43001051 }]);
    expect(parseRefs("1 Cor 13:4-7, 13")).toEqual([{ s: 46013004, e: 46013007 }, { s: 46013013, e: 46013013 }]);
    expect(parseRefs("Ps 23–24; Rom 8:28")!.length).toBe(2);
    expect(parseRefs("Genesis 1:31-2:3")).toEqual([{ s: 1001031, e: 1002003 }]);
    expect(parseRefs("Jude")).toEqual([{ s: 65001001, e: 65001025 }]);
    expect(parseRefs("Gen 51")).toBeNull();
    expect(parseRefs("Foo 1")).toBeNull();
  });
  it("formats", () => {
    expect(formatRange(1001001, 1002025)).toBe("Genesis 1–2");
    expect(formatRange(1001001, 1001003)).toBe("Genesis 1:1–3");
  });
  it("skips NIV-omitted verses", () => {
    expect(verseIdsInRange(40017020, 40017022)).toEqual([40017020, 40017022]);
  });
  // The counts are those of the books as API.Bible sends them.
  it.each([["niv84", 31086], ["niv11", 31087], ["nasb95", 31103], ["nlt", 31064], ["csb", 31087], ["kjv", 31102], ["esv", 31087]] as const)("has every verse of the %s once", (v, n) => {
    const ids = verseIdsInRange(1001001, 66022021, v);
    expect(ids.length).toBe(n); expect(new Set(ids).size).toBe(n); expect(versesIn(v)).toBe(n);
  });
  it("knows where versions number verses differently", () => {
    expect(verseIdsInRange(4001019, 4001023, "nlt")).toEqual([4001019, 4001020, 4001022]);
    expect([numberIn(4001020, "nlt"), numberIn(4001020, "kjv"), numberIn(4001019, "nlt")]).toEqual(["20–21", "20", "19"]);
    expect(endIn(66012017, "csb")).toBe(66012018); expect(endIn(66012017, "kjv")).toBe(66012017); expect(endIn(66012016, "csb")).toBe(66012016);
    expect(verseIdsInRange(47013012, 47013014, "csb")).toEqual([47013012, 47013013]);
    expect(verseIdsInRange(66012001, 66013018, "nlt").length).toBe(36);
    expect(verseIdsInRange(40017001, 40017027, "kjv")).toContain(40017021);
  });
});

import { findRefs } from "./books";
describe("findRefs", () => {
  const f = (t: string) => findRefs(t).map((x) => t.slice(x.start, x.end));
  it("finds references in running text", () => {
    expect(f("Read Romans 8:28 and 1 Cor 13:4-7, then Ps. 23 and Song of Songs 2:1.")).toEqual(["Romans 8:28", "1 Cor 13:4-7", "Ps. 23", "Song of Songs 2:1"]);
  });
  it("ignores ordinary words and impossible chapters", () => {
    expect(f("This is 3 times. Point 2: be still. Jude 9 and Obadiah 2 but John 99:1")).toEqual(["Jude 9", "Obadiah 2"]);
  });
});

describe("findRefs with numbered books", () => {
  const f = (t: string) => findRefs(t).map((x) => t.slice(x.start, x.end));
  it("finds a numbered book after an ordinary word", () => {
    expect(f("See 1 Corinthians 1:1 now, then read 2 Timothy 3:16 and Point 3 John 3:16")).toEqual(["1 Corinthians 1:1", "2 Timothy 3:16", "John 3:16"]);
    expect(f("Chapter 1 John 4:8")).toEqual(["1 John 4:8"]);
  });
});
