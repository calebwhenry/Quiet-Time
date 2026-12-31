// The NIV's own paragraphs, poetry lines and section titles. The data is private (section titles belong to the
// translation), so it is loaded once from a file in Settings, kept in a members-only table and cached here.
// Nothing in it is ever typed or checked: it only shapes how Scripture is shown.
import * as idb from "./idb";
import { sb } from "./supabase";
import { h } from "./ui";
import { splitId } from "./books";

/** [verse, character offset in the verse, kind, title or indent]. h title, d description, n note, p paragraph, l line */
export type Mark = [number, number, "h" | "d" | "n" | "p" | "l", string | number];
export type Layout = Record<string, Mark[]>;
interface Packed { app: string; type: string; v: number; gz: string }
let layout: Layout | null = null;
let pending: Promise<boolean> | null = null;
// Other versions bring their own, book by book. One version is on screen at a time.
const others: Record<string, Layout> = {};
let showing = "niv84";
export const layoutFor = (version: string, part: Layout) => { Object.assign((others[version] ??= {}), Object.fromEntries(Object.entries(part).map(([k, m]) => [k, psalm(k, m)]))); };
export const forgetLayout = (version: string) => { delete others[version]; };
/** The NASB heads each psalm with its number, which the page already shows, and gives its superscription as one more title. */
function psalm(key: string, marks: Mark[]): Mark[] {
  const number = (m: Mark) => m[2] === "h" && /^PSALM \d+$/.test(String(m[3]));
  if (!key.startsWith("19/") || !marks.some(number)) return marks;
  let named = false;
  return marks.filter((m) => !number(m)).map((m) => {
    if (m[0] !== 1 || m[1] !== 0 || m[2] !== "h") return m;
    if (named || String(m[3]).startsWith("BOOK ")) return [1, 0, "d", m[3]];
    named = true; return m;
  });
}
export const showLayout = (version: string) => { showing = version; };
const current = (): Layout | null => (showing === "niv84" ? layout : others[showing] ?? null);

async function unpack(p: Packed): Promise<Layout> {
  if (p?.type !== "bible-layout" || typeof p.gz !== "string") throw new Error("That isn’t a Quiet Time paragraphs file.");
  const bytes = Uint8Array.from(atob(p.gz), (c) => c.charCodeAt(0));
  const data = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if (!Array.isArray(data?.["1/1"])) throw new Error("That paragraphs file is damaged.");
  return data;
}
/** Resolves true once paragraphs are available (from this device, or from the cloud the first time). */
export function loadLayout(): Promise<boolean> {
  if (layout) return Promise.resolve(true);
  return pending ??= (async () => {
    let packed = await idb.get<Packed>("kv", "bible-layout");
    if (!packed && navigator.onLine) {
      const { data } = await sb.from("bible_layouts").select("data").maybeSingle();
      packed = (data as any)?.data ?? undefined;
      if (packed) await idb.put("kv", packed, "bible-layout");
    }
    if (packed) layout = await unpack(packed);
    return !!layout;
  })().catch(() => false).finally(() => { pending = null; });
}
async function upload(packed: Packed) {
  const { error } = await sb.from("bible_layouts").upsert({ id: 1, data: packed, updated_at: new Date().toISOString() });
  if (error) throw error;
}
/** Settings (only for whoever runs the app): keep the file where every member can read it. */
export async function importLayout(text: string) {
  let packed: Packed;
  try { packed = JSON.parse(text); } catch { throw new Error("That isn’t a Quiet Time paragraphs file."); }
  const next = await unpack(packed);
  await upload(packed);
  await idb.put("kv", packed, "bible-layout");
  layout = next;
}
export const setLayoutForTest = (l: Layout | null) => { layout = l; };

export function marksFor(id: number): Mark[] {
  const { b, c, v } = splitId(id);
  return current()?.[`${b}/${c}`]?.filter((m) => m[0] === v) ?? [];
}

/** Mostly verse (Psalms, Proverbs, much of the prophets): long lines wrap with a hanging indent. */
export function isPoetry(id: number): boolean {
  const { b, c } = splitId(id);
  const m = current()?.[`${b}/${c}`] ?? [];
  const n = (k: string) => m.filter((x) => x[2] === k).length;
  return n("l") > 2 * n("p");
}

const CLS = { h: "sec-title", d: "sec-desc", n: "sec-note" } as const;
function blocks(marks: Mark[]): Node[] {
  const out: Node[] = [];
  const titled = marks.some((m) => m[2] === "h" || m[2] === "n" || (m[2] === "d" && m[3]));
  for (const [, , k, x] of marks) {
    if (k === "h") out.push(h("span", { class: CLS.h, role: "heading", "aria-level": "3" }, String(x)));
    else if (k === "d" || k === "n") { if (x) out.push(h("span", { class: CLS[k] }, String(x))); }
    else {
      if (!titled) out.push(h("span", { class: k === "p" ? "ly-para" : "ly-line" }));
      if (k === "l" && x) out.push(h("span", { class: "ly-ind", style: `width:${Number(x) * 1.7}em` }));
    }
  }
  return out;
}
/** What comes before a verse: its section title, a new paragraph or a new line of poetry. */
export const beforeVerse = (id: number, first = false): Node[] => {
  const m = marksFor(id).filter((x) => x[1] === 0 && !(first && (x[2] === "p" || x[2] === "l")));
  return blocks(m);
};
/** Titles only, for the writing column. */
export const titlesBefore = (id: number): Mark[] => marksFor(id).filter((x) => x[1] === 0 && !!x[3] && x[2] !== "p" && x[2] !== "l");
export const startsParagraph = (id: number) => marksFor(id).some((x) => x[1] === 0 && x[2] === "p");

/** Breaks inside a verse. `el` holds exactly the verse's text (possibly with words wrapped in links). */
export function breakVerse(el: HTMLElement, id: number) {
  const marks = marksFor(id);
  if (!marks.length) return;
  const inner = [...new Set(marks.filter((m) => m[1] > 0).map((m) => m[1]))].sort((a, b) => b - a);
  for (const off of inner) {
    const at = pointAt(el, off);
    if (at) for (const n of blocks(marks.filter((m) => m[1] === off))) el.insertBefore(n, at);
  }
  // A psalm's superscription is part of verse 1 in this edition: set it apart.
  if (marks.some((m) => m[1] === 0 && m[2] === "d" && !m[3])) {
    const stop = el.querySelector(":scope > .ly-para, :scope > .ly-line");
    const box = h("span", { class: "superscript" });
    while (el.firstChild && el.firstChild !== stop) box.append(el.firstChild);
    el.prepend(box);
  }
  // Each later line is a row of its own, so its indent and any highlight belong to the text itself.
  let row: HTMLElement | null = null;
  for (const n of Array.from(el.childNodes)) {
    const e = n instanceof HTMLElement ? n : null;
    if (e?.matches(".ly-para, .ly-line, .sec-title, .sec-desc, .sec-note")) { row = h("span", { class: "ly-row" }); e.after(row); continue; }
    if (!row) continue;
    if (e?.matches(".ly-ind")) { row.style.setProperty("--in", e.style.width); e.remove(); } else row.append(n);
  }
  el.querySelectorAll(".ly-row:empty").forEach((x) => x.remove());
}
/** The child of `el` that starts at a text offset, splitting plain text where needed. */
function pointAt(el: HTMLElement, off: number): Node | null {
  let n = 0;
  for (const child of Array.from(el.childNodes)) {
    const len = child.textContent?.length ?? 0;
    if (off <= n) return child;
    if (off < n + len) return child.nodeType === Node.TEXT_NODE ? (child as Text).splitText(off - n) : child;
    n += len;
  }
  return null;
}

/** Where a verse's own lines begin (offsets into its text), and where the text starts after a psalm's superscription. */
export function linesOf(id: number): { start: number; breaks: number[] } {
  const m = marksFor(id), inner = m.filter((x) => x[1] > 0 && (x[2] === "l" || x[2] === "p")).map((x) => x[1]).sort((a, b) => a - b);
  const start = m.some((x) => x[1] === 0 && x[2] === "d" && !x[3]) ? inner[0] ?? 0 : 0;
  return { start, breaks: inner.filter((x) => x > start) };
}
