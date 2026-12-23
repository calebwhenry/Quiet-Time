// The challenge at any length: the same reading order and the same pairing of Old and New Testament books as the
// one-year plan, divided over however many days someone chooses.
import SEGMENTS from "./data/segments.json";
import WORDS from "./data/words.json"; // words in each chapter (KJV counts; the NIV runs about 8% shorter)
import { BOOK_NAMES, vid, lastVerse } from "./books";
import type { Passage } from "./store";

export const MIN_DAYS = 60, MAX_DAYS = 1189; // a chapter a day at the slowest
export const CHAPTERS_TOTAL = 1189;
export const NIV_WORDS = Math.round((WORDS as number[][]).flat().reduce((a, b) => a + b, 0) * 0.92);
interface Seg { ot: number[]; nt: number[]; days: number; rationale: string }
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
const SEG_UNITS = (SEGMENTS as Seg[]).map(units);

/** Days for each season, in proportion to its length, never more than it has chapters and never none. */
function share(n: number): number[] {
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

function passages(us: Unit[], day: number): Passage[] {
  const runs: { b: number; c1: number; c2: number }[] = [];
  for (const u of [...us.filter((x) => x.b <= 39), ...us.filter((x) => x.b > 39)]) {
    const r = runs[runs.length - 1];
    if (r?.b === u.b) r.c2 = u.c; else runs.push({ b: u.b, c1: u.c, c2: u.c });
  }
  return runs.map((r, i) => ({ day, passage_order: i + 1, start_id: vid(r.b, r.c1, 1), end_id: vid(r.b, r.c2, lastVerse(r.b, r.c2)),
    label: `${BOOK_NAMES[r.b - 1]} ${r.c1}${r.c2 > r.c1 ? `-${r.c2}` : ""}` }));
}

const memo = new Map<number, { days: Passage[][]; segments: Seg[] }>();
export function divide(n: number): { days: Passage[][]; segments: Seg[] } {
  n = Math.round(Math.min(MAX_DAYS, Math.max(MIN_DAYS, n)));
  const had = memo.get(n);
  if (had) return had;
  const per = share(n), days: Passage[][] = [];
  SEG_UNITS.forEach((us, i) => { for (const d of cut(us, per[i])) days.push(passages(d, days.length + 1)); });
  const out = { days, segments: (SEGMENTS as Seg[]).map((s, i) => ({ ...s, days: per[i] })) };
  if (memo.size > 40) memo.clear();
  memo.set(n, out);
  return out;
}
