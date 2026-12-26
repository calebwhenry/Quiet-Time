// Turns API.Bible's JSON (a tree of paragraphs, verse numbers and text) into what Quiet Time keeps: each verse's plain
// text, and separately its paragraphs, poetry lines and section titles. The words themselves are never changed; the
// divine name, set in small capitals by the publisher, is written LORD as it is everywhere else in the app.

/** [verse, character offset in the verse, kind, title or indent]. h title, d description, n note, p paragraph, l line. As in src/layout.ts. */
export type Mark = [number, number, "h" | "d" | "n" | "p" | "l", string | number] | [number, number, "p"];
export interface Verse { id: number; text: string }
export interface Parsed { verses: Verse[]; layout: Record<string, Mark[]> }

export const USFM = ["GEN","EXO","LEV","NUM","DEU","JOS","JDG","RUT","1SA","2SA","1KI","2KI","1CH","2CH","EZR","NEH","EST","JOB","PSA","PRO","ECC","SNG","ISA","JER","LAM","EZK","DAN","HOS","JOL","AMO","OBA","JON","MIC","NAM","HAB","ZEP","HAG","ZEC","MAL","MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];

type Pending = { k: "h" | "d" | "n"; x: string } | { k: "p" } | { k: "l"; x: number };
const SKIP = new Set(["note", "figure", "chapter", "ref-note"]);

/** "GEN.1.1", "GEN 1:1" or "GEN.1.1-GEN.1.2" to an id. */
export function idOf(s: unknown): number {
  const m = /^([1-3A-Z]{3})[. ](\d+)[.:](\d+)/.exec(String(s ?? ""));
  const b = m ? USFM.indexOf(m[1]) + 1 : 0;
  return b ? b * 1_000_000 + Number(m![2]) * 1000 + Number(m![3]) : 0;
}
const plain = (n: any): string => n?.type === "text" ? String(n.text ?? "") : SKIP.has(n?.name) || n?.name === "verse" ? "" : (n?.items ?? []).map(plain).join("");
/** The divine name in small capitals, however this edition marks it. Other small capitals (quotations in the NASB) stay as written. */
const NAME = /\b(?:Lord|God|Yah)(?=\b|[’'])/g;
/** The NASB sets only the end of the name small: a plain L, then "ord". */
const small = (s: string, before: string) => /[LGY]$/.test(before) && /^(ord|od|ah)([’']s)?\s*$/.test(s) ? s.replace(/^[a-z]+/, (w) => w.toUpperCase()) : s.replace(NAME, (w) => w.toUpperCase());
const tidy = (s: string) => s.replace(/[\s¶]+/g, " ").trim();

export function parse(content: any[]): Parsed {
  const text = new Map<number, string>(), marks = new Map<number, Mark[]>();
  let at = 0, pending: Pending[] = [];

  function write(raw: string, id: number, fresh: { v: boolean }) {
    if (!id) return;
    const s = raw.replace(/[\s¶]+/g, " "), had = text.get(id) ?? "";
    if (!s.trim()) { if (had && !had.endsWith(" ")) text.set(id, had + " "); return; }
    const gap = had && (fresh.v || had.endsWith(" ") || s.startsWith(" ")) ? " " : "";
    const start = had ? had.trimEnd() + gap : "", next = start + s.replace(/^ /, "");
    if (pending.length) {
      const v = id % 1000, list = marks.get(id) ?? marks.set(id, []).get(id)!;
      for (const p of pending) list.push(p.k === "p" ? [v, start.length, "p"] : [v, start.length, p.k, p.x]);
      pending = [];
    }
    text.set(id, next); fresh.v = false;
  }
  function walk(n: any, caps: string, fresh: { v: boolean }) {
    if (!n || SKIP.has(n.name)) return;
    if (n.type === "text") {
      const id = idOf(n.attrs?.verseId ?? n.attrs?.sid) || at, s = String(n.text ?? "");
      if (id) at = id;
      write(caps === "nd" ? s.toUpperCase() : caps === "sc" ? small(s, text.get(id) ?? "") : s, id, fresh); return;
    }
    if (n.name === "verse") { at = idOf(n.attrs?.sid ?? n.attrs?.verseId) || (n.attrs?.number && at ? at - at % 1000 + (parseInt(n.attrs.number) || at % 1000) : at); return; }
    const style = String(n.attrs?.style ?? "");
    if (n.name === "row") { pending = pending.filter((p) => p.k !== "l" && p.k !== "p"); pending.push({ k: "l", x: 1 }); fresh.v = true; }
    if (n.name === "cell") fresh.v = true;
    for (const c of n.items ?? []) walk(c, style === "nd" || style === "sc" ? style : caps, fresh);
  }
  for (const block of content ?? []) {
    const style = String(block?.attrs?.style ?? "");
    const title = /^(s\d?|ms\d?|mt\d?|qa|sp|cl)$/.test(style) ? "h" : /^(r|mr|sr|rq)$/.test(style) ? "n" : /^(d|cd)$/.test(style) ? "d" : null;
    const inVerse = title === "d" && JSON.stringify(block.items ?? []).includes('"verseId"');
    if (title && !inVerse) {
      const x = tidy(plain(block));
      if (x && !/^(mt|cl)/.test(style)) // the app writes book and chapter names itself
        pending.push({ k: title, x });
      continue;
    }
    if (style === "b") continue;
    // The editors' own lines around a passage (a rule, a note about manuscripts) are not part of any verse.
    const said = tidy(plain(block));
    if (/^[—–\-_\s]{3,}$/.test(said)) continue;
    if (/^\[(?:The|Some|Many) (?:earliest|most|manuscripts)[^\]]*\]$/i.test(said)) { pending.push({ k: "n", x: said }); continue; }
    pending = pending.filter((p) => p.k !== "p" && p.k !== "l"); // an empty paragraph before this one
    if (inVerse) pending.push({ k: "d", x: "" });
    else {
      const q = /^(?:q|qm|li)(\d?)$/.exec(style);
      if (q) pending.push({ k: "l", x: Number(q[1] || 1) }); else if (style === "qr" || style === "qc") pending.push({ k: "l", x: 2 }); else pending.push({ k: "p" });
    }
    walk(block, "", { v: true });
  }

  const verses: Verse[] = [], layout: Record<string, Mark[]> = {};
  for (const id of [...text.keys()].sort((a, b) => a - b)) {
    const s = text.get(id)!.trim();
    if (!s || /^\[?\d*\]?$/.test(s)) continue; // a number kept only to hold the place of a verse this edition leaves out
    verses.push({ id, text: s });
    const m = marks.get(id);
    if (m) (layout[`${Math.floor(id / 1_000_000)}/${Math.floor(id / 1000) % 1000}`] ??= []).push(...m.filter((x) => x[1] < s.length));
  }
  return { verses, layout };
}

/** A book in as few requests as it can be asked for: whole chapters, never more than `max` verses at once. */
export function pieces(counts: number[], max = 200): [number, number][] {
  const out: [number, number][] = [];
  let from = 1, n = 0;
  counts.forEach((c, i) => {
    if (n && n + c > max) { out.push([from, i]); from = i + 1; n = 0; }
    n += c;
  });
  out.push([from, counts.length]);
  return out;
}
