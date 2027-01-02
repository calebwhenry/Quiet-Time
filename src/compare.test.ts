import { describe, it, expect } from "vitest";
import { compare, dashEdits, tokenize } from "./compare";

const SRC = "In the beginning God created the heavens and the earth.";

describe("compare", () => {
  it("empty input has no errors", () => {
    const r = compare("", SRC);
    expect(r.errors).toEqual([]); expect(r.complete).toBe(false);
  });
  it("correct prefix and in-progress word are not errors", () => {
    expect(compare("In the begin", SRC).errors).toEqual([]);
    expect(compare("In the beginning G", SRC).firstError).toBe(-1);
  });
  it("a finished wrong word is flagged once, without cascading", () => {
    const r = compare("In teh beginning God created", SRC);
    expect(r.errors).toEqual([[3, 6]]);
    expect(r.hint).toContain("the");
  });
  it("a wrong character in an in-progress word is flagged immediately", () => {
    expect(compare("In the bx", SRC).errors.length).toBe(1);
  });
  it("an inserted extra word only flags that word", () => {
    const r = compare("In the very beginning God created", SRC);
    expect(r.errors).toEqual([[7, 11]]);
  });
  it("a deleted word shows a missing marker, later words stay correct", () => {
    const r = compare("In beginning God created", SRC);
    expect(r.errors).toEqual([]);
    expect(r.missing).toEqual([3]);
    expect(r.hint).toBe("Missing “the”");
  });
  it("case and punctuation matter", () => {
    expect(compare("in the beginning ", SRC).errors.length).toBe(1);
    expect(compare(SRC.replace(".", ","), SRC).complete).toBe(false);
  });
  it("complete only when every token matches", () => {
    expect(compare(SRC, SRC).complete).toBe(true);
    expect(compare(SRC.slice(0, -1), SRC).complete).toBe(false);
  });
  it("whitespace, line breaks and NBSP are equivalent", () => {
    expect(compare("In  the\nbeginning God created the heavens and the earth.", SRC).complete).toBe(true);
  });
  it("typographic equivalences", () => {
    const src = "“I’m here”—he said… pages 1–2";
    expect(compare("\"I'm here\"--he said... pages 1-2", src).complete).toBe(true);
    expect(compare(src, src).complete).toBe(true);
  });
  describe("dashes", () => {
    /** Types a text one key at a time, as the writing column does it. `moments` are what it looks like after each key. */
    const type = (keys: string, source: string) => {
      let text = ""; const moments: string[] = [];
      const put = (caret: number | null) => { for (const [a, b] of dashEdits(text, source, caret).reverse()) text = text.slice(0, a) + "—" + text.slice(b); };
      for (const k of keys) { text += k; put(text.length); moments.push(text); expect(compare(text, source).errors, text).toEqual([]); }
      put(null);
      return { text, moments };
    };
    // Some texts write the dash as two hyphens with a space after.
    for (const source of ["a crop—thirty, sixty—or more", "a crop-- thirty, sixty-- or more", "a crop -- thirty, sixty -- or more"]) {
      const gap = source.includes("-- ") ? " " : "", before = source.includes(" --") ? " " : "";
      for (const dash of ["-", "--", "—"])
        it(`"${dash}" works in "${source}"`, () => {
          const r = type(`a crop${before}${dash}${gap}thirty, sixty${before}${dash}${gap}or more`, source);
          expect(r.text).toBe(`a crop${before}—${gap}thirty, sixty${before}—${gap}or more`);
          expect(compare(r.text, source).complete).toBe(true);
        });
    }
    it("waits for a second hyphen before changing the first", () => {
      expect(type("crop--t", "crop—thirty").moments.slice(4)).toEqual(["crop-", "crop—", "crop—t"]);
      expect(type("crop-t", "crop—thirty").moments.slice(4)).toEqual(["crop-", "crop—t"]);
    });
    it("leaves real hyphens alone", () => {
      expect(type("a demon-possessed man—he", "a demon-possessed man—he").text).toBe("a demon-possessed man—he");
      expect(type("a demon-possessed man-he", "a demon-possessed man—he").text).toBe("a demon-possessed man—he");
      expect(compare("a demon—possessed", "a demon-possessed man").errors).toEqual([[7, 8]]);
    });
    it("doesn't finish a verse on the first of two hyphens", () => {
      expect(compare("the land-", "the land—").complete).toBe(false);
      expect(compare("the land-", "the land—").firstError).toBe(-1);
      expect(compare("the land—", "the land—").complete).toBe(true);
      expect(type("the land-", "the land--").text).toBe("the land—"); // moved on
    });
    it("says how to type one that's missing", () => {
      expect(compare("a crop thirty", "a crop-- thirty").hint).toBe("Missing “—” (type two hyphens)");
    });
  });
  it("editing an earlier word updates errors", () => {
    expect(compare("In the beginnin God", SRC).errors).toEqual([[7, 15]]);
    expect(compare("In the beginning God", SRC).errors).toEqual([]);
  });
  it("tokens keep raw offsets", () => {
    expect(tokenize("Lord's, ok").map((t) => [t.raw, t.start])).toEqual([["Lord's", 0], [",", 6], ["ok", 8]]);
  });
  it("a misspelled word is paired with the word it replaces", () => {
    const src = "And the earth was without form, and void; and darkness";
    const r = compare("And the earth was without from and", src);
    expect(r.hint).toBe("\u201Cfrom\u201D should be \u201Cform\u201D");
    expect(r.errors).toEqual([[26, 30]]);
    expect(r.missing).toEqual([31]);
  });
  it("trailing space after a partial word makes it an error", () => {
    expect(compare("In the begin ", SRC).errors.length).toBe(1);
  });

  it("does not flag an apostrophe while the word is still being typed", () => {
    for (const [typed, src] of [["Don'", "Don't be afraid."], ["Don\u2019", "Don't be afraid."], ["in Israel'", "in Israel's camp"], ["He said, \"I don'", "He said, \"I don't know.\""], ["the sons'", "the sons' wives"]])
      expect(compare(typed, src).firstError).toBe(-1);
    expect(compare("Dont'", "Don't be afraid.").firstError).toBe(0);   // still wrong
    expect(compare("Do'", "Do not").firstError).toBe(2);
    expect(compare("Don' ", "Don't be afraid.").firstError).toBe(0);   // moved on without finishing it
  });
  it("never asks for the KJV's marks of pronunciation", () => {
    const src = "And A´bi-shai and Zeru-i´ah´s went.";
    expect(compare("And Abi-shai and Zeru-iah´s went.", src).complete).toBe(true); // made-up words
    expect(compare(src, src).complete).toBe(true);
    expect(compare("And Abishag", src).firstError).toBe(4);
  });
});
