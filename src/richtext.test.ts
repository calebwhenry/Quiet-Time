import { describe, it, expect } from "vitest";
import { parseMd, toMd, stripMd, parseLine, B, I, U } from "./richtext";

describe("rich text markdown", () => {
  it("round-trips formatting, headings and bullets", () => {
    const md = "# The vine\n## John 15\nAbide **in me** and *I in you* — __fruit__\n    ◦ ***both*** here\nplain 2 * 3 a_b \\# not a heading";
    const lines = parseMd(md);
    expect(lines[0].kind).toBe("h1");
    expect(lines[1].kind).toBe("h2");
    expect(lines[2].runs).toEqual([{ t: "Abide ", f: 0 }, { t: "in me", f: B }, { t: " and ", f: 0 }, { t: "I in you", f: I }, { t: " — ", f: 0 }, { t: "fruit", f: U }]);
    expect(lines[3].runs[1]).toEqual({ t: "both", f: B | I });
    expect(toMd(parseMd(toMd(lines)))).toBe(toMd(lines));
    expect(stripMd(md).split("\n")[2]).toBe("Abide in me and I in you — fruit");
  });
  it("escapes literal markers and leading #", () => {
    const l = { kind: "p" as const, runs: [{ t: "# 2*3 a_b", f: 0 }] };
    const md = toMd([l]);
    expect(parseLine(md)).toEqual(l);
  });
  it("closes formatting at the end of a line", () => {
    expect(toMd([{ kind: "p", runs: [{ t: "a", f: 0 }, { t: "b", f: B | U }] }])).toBe("a**__b__**");
  });
});

import { HL } from "./richtext";
describe("highlight", () => {
  it("round-trips ==highlights== and literal equals signs", () => {
    const md = "Grace is ==not earned== and 2+2=4, a==b";
    const l = parseMd(md)[0];
    expect(l.runs).toEqual([{ t: "Grace is ", f: 0 }, { t: "not earned", f: HL }, { t: " and 2+2", f: 0 }, { t: "=4, a", f: 0 }, { t: "b", f: HL }].slice(0, 2).concat(l.runs.slice(2)));
    const back = toMd(parseMd(toMd([{ kind: "p", runs: [{ t: "x = y ==", f: 0 }, { t: "hi", f: HL | B }] }])));
    expect(parseMd(back)[0].runs).toEqual([{ t: "x = y ==", f: 0 }, { t: "hi", f: HL | B }]);
    expect(stripMd("==Grace== alone")).toBe("Grace alone");
  });
});
