import { describe, it, expect } from "vitest";
import { tokenize, assignLines, linksFor, diffMarks, type ILChapter } from "./interlinear";

describe("tokenize (must match tools/align_interlinear.py)", () => {
  it("splits on spaces and punctuation, keeps apostrophes and hyphens inside words", () => {
    expect(tokenize("“It’s Beth-el,” he said--and God's word.").map((t) => t.w))
      .toEqual(["It’s", "Beth-el", "he", "said", "and", "God's", "word"]);
  });
  it("ignores dashes and quotes on their own", () => {
    expect(tokenize("— ' - “").length).toBe(0);
  });
});

describe("assignLines", () => {
  it("keeps original word order while staying near each word's English line", () => {
    expect(assignLines([0, 0, 1, null, 2], 3)).toEqual([0, 0, 1, 1, 2]);
    const r = assignLines([2, 0, 0, 2], 3);
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThanOrEqual(r[i - 1]);
  });
});

describe("links", () => {
  const v = { n: 3, m: [], k: [0, 1, 2, 2, 1, 2, 2, 0, 2] };
  it("maps both ways", () => {
    const l = linksFor(v as any, 3)!;
    expect(l.e2m.get(2)).toEqual([1, 0]);
    expect(l.m2e.get(1)).toEqual([0, 2]);
  });
  it("refuses links when the verse text has a different word count", () => {
    expect(linksFor(v as any, 4)).toBeNull();
  });
  it("finds different-word marks for a verse", () => {
    const ch: ILChapter = { lang: "el", v: {}, d: [{ o: [[43021015, 4, "G0025"], [43021015, 9, "G5368"], [43021016, 3, "G0025"]] }] };
    expect([...diffMarks(ch, 43021015).keys()]).toEqual([4, 9]);
  });
});
