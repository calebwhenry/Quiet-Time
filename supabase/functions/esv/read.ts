// Turns Crossway's HTML for an ESV chapter into what Quiet Time shows: each verse's plain text, and separately its
// paragraphs, poetry lines and section titles. The words are never changed; the divine name is written LORD.

/** [verse, character offset in the verse, kind, title or indent]. h title, d description, p paragraph, l line. As in src/layout.ts. */
export type Mark = [number, number, "h" | "d" | "l", string | number] | [number, number, "p"];
export interface Chapter { verses: { id: number; text: string }[]; layout: Record<string, Mark[]> }

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", emsp: " ", ensp: " ", thinsp: " ", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", mdash: "—", ndash: "–", hellip: "…" };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d, x, n) => d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : NAMED[n] ?? all);
const VOID = new Set(["br", "hr", "img", "link", "input", "meta"]);

export function read(html: string): Chapter {
  const text = new Map<number, string>(), layout: Record<string, Mark[]> = {};
  const open: { tag: string; hush: boolean; name: boolean; title: "h" | "d" | null }[] = [];
  let at = 0, heading = "", fresh = true, pending: (["h" | "d", string] | ["l", number] | ["p"])[] = [];
  const begin = (p: ["l", number] | ["p"]) => { pending = pending.filter((x) => x[0] === "h" || x[0] === "d"); pending.push(p); fresh = true; };
  const write = (raw: string) => {
    if (!at) return;
    const s = raw.replace(/\s+/g, " "), had = text.get(at) ?? "";
    if (!s.trim()) { if (had && !had.endsWith(" ")) text.set(at, had + " "); return; }
    const start = had ? had.trimEnd() + (fresh || had.endsWith(" ") || s.startsWith(" ") ? " " : "") : "";
    if (pending.length) {
      const marks = layout[`${Math.floor(at / 1_000_000)}/${Math.floor(at / 1000) % 1000}`] ??= [];
      for (const p of pending) marks.push([at % 1000, start.length, ...p] as Mark);
      pending = [];
    }
    text.set(at, start + s.replace(/^ /, "")); fresh = false;
  };
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z]\w*)([^>]*)>|([^<]+)/gi)) {
    if (m[4] !== undefined) {
      if (open.some((e) => e.hush)) continue;
      const s = decode(m[4]), said = open.some((e) => e.name) ? s.toUpperCase() : s;
      if (open.some((e) => e.title)) heading += said; else write(said);
      continue;
    }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const i = open.map((e) => e.tag).lastIndexOf(tag);
      if (i < 0) continue;
      const kind = open[i].title, x = heading.replace(/\s+/g, " ").trim();
      if (kind) { if (x) pending.push([kind, x]); heading = ""; }
      open.length = i; continue;
    }
    const of = (n: string) => new RegExp(`\\b${n}\\s*=\\s*["']([^"']*)`, "i").exec(m[3])?.[1] ?? "", cls = of("class").split(/\s+/);
    if (tag === "br") { fresh = true; continue; }
    if (VOID.has(tag) || /\/\s*$/.test(m[3])) continue;
    const id = /^v(\d{8})/.exec(of("id")), number = cls.includes("verse-num") || cls.includes("chapter-num");
    if (id && number) at = +id[1];
    if (tag === "p") begin(["p"]);
    if (cls.includes("line")) begin(["l", cls.some((c) => /^indent(-\d)?$/.test(c)) ? 2 : 1]);
    const title = /^h[3-6]$/.test(tag) ? (cls.includes("psalm-title") ? "d" : "h") : null;
    if (title) { heading = ""; pending = pending.filter((x) => x[0] === "h" || x[0] === "d"); }
    open.push({ tag, title, name: cls.includes("divine-name"),
      hush: number || ["h1", "h2", "small", "sup", "script", "style"].includes(tag) || cls.some((c) => /^(footnotes?|extra_text|copyright|audio|crossrefs?)$/.test(c)) });
  }
  return { verses: [...text].map(([id, s]) => ({ id, text: s.trim() })).filter((v) => v.text).sort((a, b) => a.id - b.id), layout };
}
/** Tags and classes only, to see what changed if a page can't be read. Never the words. */
export const shape = (html: string) => [...new Set([...html.matchAll(/<(\w+)([^>]*)>/g)].map((m) => `${m[1]}.${/class="([^"]*)"/.exec(m[2])?.[1] ?? ""}`))].join(" ").slice(0, 900);
