// The words here are made up: published translations never go in this repository.
import { describe, expect, it } from "vitest";
import { read } from "../supabase/functions/esv/read";

describe("reading Crossway's ESV pages", () => {
  it("keeps verses, titles and paragraphs apart", () => {
    const { verses, layout } = read(`<h2 class="extra_text">John 1</h2><h3 id="p43001001_01-1">A Title</h3>
<p id="p43001001_06-1" class="starts-chapter"><b class="chapter-num" id="v43001001-1">1:1&nbsp;</b>First words<sup class="footnote"><a class="fn">[1]</a></sup> here. <b class="verse-num" id="v43001002-1">2&nbsp;</b>He said, <span class="woc">&#8220;Second.&#8221;</span></p>
<p id="p43001002_10-1">Still second.</p>`);
    expect(verses.map((v) => v.text)).toEqual(["First words here.", "He said, “Second.” Still second."]);
    expect(layout["43/1"].slice(0, 3)).toEqual([[1, 0, "h", "A Title"], [1, 0, "p"], [2, 19, "p"]]);
  });
  it("sets poetry, a psalm's title and the divine name", () => {
    const { verses, layout } = read(`<h3>A Title</h3><h4 class="psalm-title">Of Someone.</h4><p class="block-indent"><span class="begin-line-group"></span>
<span id="p19003001_01-1" class="line"><b class="chapter-num" id="v19003001-1">3:1&nbsp;</b>&nbsp;&nbsp;O <span class="divine-name">Lord</span>, one;</span><br /><span id="p2" class="indent line">&nbsp;&nbsp;&nbsp;&nbsp;two.</span><br /><span class="end-line-group"></span></p>`);
    expect(verses).toEqual([{ id: 19003001, text: "O LORD, one; two." }]);
    expect(layout["19/3"]).toEqual([[1, 0, "h", "A Title"], [1, 0, "d", "Of Someone."], [1, 0, "l", 1], [1, 13, "l", 2]]);
  });
});
