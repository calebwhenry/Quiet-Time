// The words here are made up: published translations never go in this repository.
import { describe, expect, it } from "vitest";
import { idOf, parse, pieces } from "../supabase/functions/bible/parse";
import structure from "../supabase/functions/bible/structure.json";

const t = (text: string, verseId?: string) => ({ type: "text", text, attrs: verseId ? { verseId } : {} });
const v = (sid: string) => ({ name: "verse", type: "tag", attrs: { number: sid.split(":")[1], style: "v", sid }, items: [{ type: "text", text: sid.split(":")[1] }] });
const para = (style: string, ...items: any[]) => ({ name: "para", type: "tag", attrs: { style }, items });
const char = (style: string, ...items: any[]) => ({ name: "char", type: "tag", attrs: { style }, items });

describe("reading API.Bible", () => {
  it("knows its verse ids", () => {
    expect(idOf("GEN.1.1")).toBe(1001001); expect(idOf("1JN 2:3")).toBe(62002003); expect(idOf("MAT.17.20-MAT.17.21")).toBe(40017020); expect(idOf("XYZ.1.1")).toBe(0);
  });
  it("keeps text, titles and paragraphs apart", () => {
    const { verses, layout } = parse([para("s1", t("A Title")), para("p", v("GEN 1:1"), t("First words. ", "GEN.1.1"), v("GEN 1:2"), t("Second words,", "GEN.1.2")), para("p", t("still second.", "GEN.1.2"))]);
    expect(verses).toEqual([{ id: 1001001, text: "First words." }, { id: 1001002, text: "Second words, still second." }]);
    expect(layout["1/1"]).toEqual([[1, 0, "h", "A Title"], [1, 0, "p"], [2, 14, "p"]]);
    expect(verses[1].text.slice(14)).toBe("still second.");
  });
  it("sets poetry lines, small capitals and joins styled words without adding spaces", () => {
    const { verses, layout } = parse([para("d", t("Of someone.")), para("q1", v("PSA 3:1"), char("nd", t("Lord", "PSA.3.1")), t(", hear", "PSA.3.1")), para("q2", t("“", "PSA.3.1"), char("it", t("me", "PSA.3.1")), t("!”", "PSA.3.1"))]);
    expect(verses).toEqual([{ id: 19003001, text: "LORD, hear “me!”" }]);
    expect(layout["19/3"]).toEqual([[1, 0, "d", "Of someone."], [1, 0, "l", 1], [1, 11, "l", 2]]);
  });
  it("falls back to the verse number when the text doesn't say, and skips notes", () => {
    const { verses } = parse([para("p", v("GEN 2:4"), t("Before"), { name: "note", type: "tag", items: [t("a footnote")] }, t(" after."))]);
    expect(verses).toEqual([{ id: 1002004, text: "Before after." }]);
  });
  it("leaves out numbers with no words", () => {
    expect(parse([para("p", v("MAT 17:20"), t("Words.", "MAT.17.20"), v("MAT 17:21"), t("[21]", "MAT.17.21"), v("MAT 17:22"), t("More.", "MAT.17.22"))]).verses.map((x) => x.id)).toEqual([40017020, 40017022]);
  });
  it("puts a title in the middle of a verse where the words go on", () => {
    expect(parse([para("p", v("GEN 2:4"), t("One.", "GEN.2.4")), para("s1", t("Next")), para("p", t("Two.", "GEN.2.4"))]).layout["1/2"]).toEqual([[4, 0, "p"], [4, 5, "h", "Next"], [4, 5, "p"]]);
  });
  it("keeps the editors' own lines out of the verses", () => {
    const { verses, layout } = parse([para("p", v("JHN 7:52"), t("Words.", "JHN.7.52")), para("p", t("———————", "JHN.7.52")), para("p", t("[The earliest manuscripts do not have this.]", "JHN.7.52")), para("p", v("JHN 7:53"), t("More.", "JHN.7.53"))]);
    expect(verses.map((x) => x.text)).toEqual(["Words.", "More."]); expect(layout["43/7"][1]).toEqual([53, 0, "n", "[The earliest manuscripts do not have this.]"]);
  });
  it("writes the divine name in capitals inside other small capitals", () => {
    expect(parse([para("p", v("MRK 1:3"), char("sc", t("The Lord’s way, lordly", "MRK.1.3")))]).verses[0].text).toBe("The LORD’s way, lordly");
  });
  it("finishes a name whose end alone is set small, and leaves other small capitals alone", () => {
    const x = (s: string) => t(s, "GEN.4.1");
    expect(parse([para("p", v("GEN 4:1"), x("The L"), char("sc", x("ord")), x(" and the Lord G"), char("sc", x("od")), x("; the L"), char("sc", x("ord’s")), x(" way, "), char("sc", x("A quoted line")))]).verses[0].text).toBe("The LORD and the Lord GOD; the LORD’s way, A quoted line");
  });
  it("asks for every chapter once, 200 verses at most at a time", () => {
    let requests = 0;
    for (const counts of structure.chapters) {
      const all = pieces(counts); requests += all.length;
      expect(all.flatMap(([a, z]) => Array.from({ length: z - a + 1 }, (_, i) => a + i))).toEqual(counts.map((_, i) => i + 1));
      for (const [a, z] of all) expect(counts.slice(a - 1, z).reduce((x, y) => x + y, 0)).toBeLessThanOrEqual(200);
    }
    expect(requests).toBeLessThan(260);
  });
});
