// The challenge at any length and in any of its orders, divided over however many days someone chooses.
//   harmony        Old and New Testament side by side, each book paired with the part of the Old it speaks to
//   canonical      Genesis to Revelation, as a printed Bible has them
//   chronological  as it happened: books that tell of the same days are woven together, chapter by chapter
//   gospels        Matthew, Mark, Luke and John, and nothing else
// No chapter is ever divided between two days.
import SEGMENTS from "./data/segments.json";
import ORDERS from "./data/orders.json"; // made and checked by scripts/orders.py
import WORDS from "./data/words.json"; // words in each chapter (KJV counts; the NIV runs about 8% shorter)
import { BOOK_NAMES, vid, lastVerse, splitId } from "./books";
import type { Passage } from "./store";

export const MIN_DAYS = 60, MAX_DAYS = 1189; // a chapter a day at the slowest
export type Order = "harmony" | "canonical" | "chronological" | "gospels";
const nivWords = (books: number[][]) => Math.round(books.flat().reduce((a, b) => a + b, 0) * 0.92);
/** What a plan covers, and the fewest and most days it can be divided over. */
export interface Scope { chapters: number; words: number; min: number; max: number }
const WHOLE: Scope = { chapters: 1189, words: nivWords(WORDS as number[][]), min: MIN_DAYS, max: MAX_DAYS };
const GOSPELS: Scope = { chapters: 89, words: nivWords((WORDS as number[][]).slice(39, 43)), min: 28, max: 89 };
export const scopeOf = (order: Order): Scope => (order === "gospels" ? GOSPELS : WHOLE);
/** Whether a book belongs to the plan. */
export const covers = (order: Order, b: number) => order !== "gospels" || (b >= 40 && b <= 43);
export const PLANS: { id: Order; name: string; about: string }[] = [
  { id: "canonical", name: "Canonical", about: "Genesis to Revelation, in the order your Bible has them." },
  { id: "chronological", name: "Chronological", about: "As it happened. Psalms sit beside David’s story, prophets beside their kings, and the four Gospels become one." },
  { id: "harmony", name: "Harmonized", about: "Old and New Testament together. Each New Testament book is read beside the part of the Old it speaks to, like Hebrews with Leviticus." },
  { id: "gospels", name: "Just the Gospels", about: "Matthew, Mark, Luke and John: the life of Jesus, four times over, in one to three months." },
];
export const orderOf = (p: { plan?: string | null } | null): Order => (PLANS.find((x) => x.id === p?.plan)?.id ?? "harmony");
/** A stretch of the plan: books of both Testaments paired (ot, nt), or a run of chapters in their own order (seq). */
export interface Seg { ot: number[]; nt: number[]; days: number; rationale: string; title?: string; seq?: number[][] }
export interface Season { title: string; with: string; note: string }
export function seasonOf(s: Seg): Season {
  if (s.title) return { title: s.title, with: "", note: s.rationale };
  const name = (b: number) => BOOK_NAMES[b - 1];
  return { title: `${name(s.ot[0])}${s.ot.length > 1 ? "–" + name(s.ot[s.ot.length - 1]) : ""}`, with: s.nt.map(name).join(" & "), note: s.rationale };
}
/** A day's passages in as few words as they need: "2 Samuel 8", "Psalms 8, 144". */
export function gathered(ps: Passage[]): { label: string; start_id: number }[] {
  const out: { b: number; label: string; start_id: number }[] = [];
  for (const p of ps) {
    const b = splitId(p.start_id).b, last = out[out.length - 1], where = p.label.slice(p.label.lastIndexOf(" ") + 1);
    if (last?.b === b) last.label = `${b === 19 ? last.label.replace(/^Psalm /, "Psalms ") : last.label}, ${where}`;
    else out.push({ b, label: p.label, start_id: p.start_id });
  }
  return out.map(({ label, start_id }) => ({ label: label.replace(/(\d)-(\d)/g, "$1–$2"), start_id }));
}
interface Unit { b: number; c: number; w: number; at: number }

const stream = (books: number[]): Unit[] => {
  const us = books.flatMap((b) => (WORDS as number[][])[b - 1].map((w, i) => ({ b, c: i + 1, w, at: 0 })));
  const total = us.reduce((a, u) => a + u.w, 0);
  let sum = 0;
  for (const u of us) { u.at = (sum + u.w / 2) / total; sum += u.w; }
  return us;
};
/** Both Testaments' chapters in the order they're written, each keeping its own order, moving along side by side. */
const units = (s: Seg) => [...stream(s.ot), ...stream(s.nt)].map((u, i) => ({ u, i })).sort((a, b) => a.u.at - b.u.at || a.i - b.i).map((x) => x.u);
const run = (s: Seg): Unit[] => s.seq!.flatMap(([b, a, z]) => Array.from({ length: z - a + 1 }, (_, i) => ({ b, c: a + i, w: (WORDS as number[][])[b - 1][a + i - 1], at: 0 })));
const laid = new Map<Order, { segs: Seg[]; units: Unit[][] }>();
function lay(order: Order) {
  let had = laid.get(order);
  if (!had) {
    const segs: Seg[] = order === "harmony" ? (SEGMENTS as Seg[])
      : ORDERS[order].map((s) => ({ ot: [], nt: [], days: 0, rationale: s.note, title: s.title, seq: s.seq }));
    laid.set(order, had = { segs, units: segs.map(order === "harmony" ? units : run) });
  }
  return had;
}

/** Days for each season, in proportion to its length, never more than it has chapters and never none. */
function share(n: number, SEG_UNITS: Unit[][]): number[] {
  const w = SEG_UNITS.map((us) => us.reduce((a, u) => a + u.w, 0));
  const out = SEG_UNITS.map(() => 1);
  for (let left = n - out.length; left > 0; left--) { // give each day to the season that is most crowded
    let best = -1;
    for (let i = 0; i < out.length; i++) if (out[i] < SEG_UNITS[i].length && (best < 0 || w[i] / out[i] > w[best] / out[best])) best = i;
    out[best]++;
  }
  return out;
}

/** Cut a run of chapters into `m` days as even in length as whole chapters allow. */
function cut(us: Unit[], m: number): Unit[][] {
  const n = us.length, pre = [0];
  for (const u of us) pre.push(pre[pre.length - 1] + u.w);
  const goal = pre[n] / m;
  let cost = new Array<number>(n + 1).fill(Infinity); cost[0] = 0;
  const from: Int32Array[] = [];
  for (let d = 1; d <= m; d++) {
    const next = new Array<number>(n + 1).fill(Infinity), f = new Int32Array(n + 1);
    for (let e = d; e <= n - (m - d); e++) for (let s = e - 1; s >= d - 1; s--) {
      const over = pre[e] - pre[s] - goal, c = over * over;
      if (cost[s] + c < next[e]) { next[e] = cost[s] + c; f[e] = s; }
      if (over > 0 && c > next[e]) break; // longer days only get worse
    }
    cost = next; from.push(f);
  }
  const days: Unit[][] = [];
  for (let d = m, e = n; d > 0; d--) { const s = from[d - 1][e]; days.unshift(us.slice(s, e)); e = s; }
  return days;
}

function passages(us: Unit[], day: number, sides: boolean): Passage[] {
  const runs: { b: number; c1: number; c2: number }[] = [];
  for (const u of sides ? [...us.filter((x) => x.b <= 39), ...us.filter((x) => x.b > 39)] : us) {
    const r = runs[runs.length - 1];
    if (r?.b === u.b && r.c2 === u.c - 1) r.c2 = u.c; else runs.push({ b: u.b, c1: u.c, c2: u.c });
  }
  return runs.map((r, i) => ({ day, passage_order: i + 1, start_id: vid(r.b, r.c1, 1), end_id: vid(r.b, r.c2, lastVerse(r.b, r.c2)),
    label: `${r.b === 19 && r.c1 === r.c2 ? "Psalm" : BOOK_NAMES[r.b - 1]} ${r.c1}${r.c2 > r.c1 ? `-${r.c2}` : ""}` }));
}

const memo = new Map<string, { days: Passage[][]; segments: Seg[] }>();
export function divide(n: number, order: Order = "harmony"): { days: Passage[][]; segments: Seg[] } {
  const { min, max } = scopeOf(order);
  n = Math.round(Math.min(max, Math.max(min, n)));
  const key = `${order}-${n}`, had = memo.get(key);
  if (had) return had;
  const { segs, units: SEG_UNITS } = lay(order), per = share(n, SEG_UNITS), days: Passage[][] = [];
  SEG_UNITS.forEach((us, i) => { for (const d of cut(us, per[i])) days.push(passages(d, days.length + 1, order === "harmony")); });
  const out = { days, segments: segs.map((s, i) => ({ ...s, days: per[i] })) };
  if (memo.size > 40) memo.clear();
  memo.set(key, out);
  return out;
}
