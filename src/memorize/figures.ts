// The picture hidden in each chapter: one star to a verse, strung along a single line. Four chapters have a figure of
// their own; any other chapter always gets the same one of these.
import { seeded } from "./text";

type P = [number, number];
export interface Figure { name: string; stars: P[]; line: P[]; art: P[][]; aspect: number; closed: boolean }

/** The chapters offered first, easiest first. Words are the NIV's. */
export const SUGGESTED = [
  { b: 19, c: 23, verses: 6, words: 120, level: 1, grade: "Easy", why: "Short, vivid, and probably half yours already." },
  { b: 19, c: 1, verses: 6, words: 121, level: 1, grade: "Easy", why: "One clear picture: a tree planted by the water." },
  { b: 46, c: 13, verses: 13, words: 263, level: 2, grade: "Easy to medium", why: "Its patterns repeat, so it almost learns itself." },
  { b: 45, c: 12, verses: 21, words: 437, level: 3, grade: "Medium", why: "Short, practical lines to live by. A real climb." },
];

const TAU = Math.PI * 2;
const curve = (f: (t: number) => P, n = 120): P[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
/** A smooth line through a few points. */
function spline(a: P[], closed = false, per = 16): P[] {
  const n = a.length, at = (i: number) => (closed ? a[(i + n) % n] : a[Math.max(0, Math.min(n - 1, i))]), out: P[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < per; k++) {
    const t = k / per, [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map((d) => .5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t ** 3)) as P);
  }
  out.push(closed ? a[0] : a[n - 1]);
  return out;
}
interface Shape { name: string; line: P[]; aspect: number; closed?: boolean; stars?: P[]; /** The picture itself, where it's more than the line. */ art?: P[][] }

const STAFF: Shape = { name: "The Shepherd’s Staff", aspect: .8, line: spline([[24, 38], [20, 22], [34, 6], [54, 8], [62, 26], [60, 48], [58, 72], [56, 98]]), stars: [[24, 38], [24, 13], [48, 5.5], [62, 27], [59.5, 60], [56, 98]] };
const TREE: Shape = { name: "The Tree by the Water", aspect: 1, line: [[50, 98], [50, 66], [18, 52], [26, 18], [66, 6], [84, 44], [50, 66]], stars: [[50, 98], [50, 66], [18, 52], [26, 18], [66, 6], [84, 44]],
  art: [spline([[50, 98], [48, 84], [50, 66], [46, 48]]), spline([[50, 70], [58, 58], [64, 44]]), spline([[18, 52], [12, 34], [26, 18], [44, 5], [66, 6], [86, 22], [84, 44], [68, 58], [50, 62], [34, 62]], true), spline([[8, 99], [22, 95], [36, 99], [50, 95], [64, 99], [78, 95], [92, 99]])] };
const HEART: Shape = { name: "The Heart", aspect: 1.1, closed: true, line: curve((t) => { const a = t * TAU; return [50 + 2.94 * 16 * Math.sin(a) ** 3, 40 - 2.75 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; }) };
const FLAME: Shape = { name: "The Living Flame", aspect: .82, line: spline([[46, 98], [20, 88], [10, 64], [24, 42], [36, 24], [38, 2], [60, 20], [66, 38], [78, 32], [90, 60], [82, 86], [60, 96], [44, 84], [42, 68], [54, 50]]) };

const RIVER: Shape = { name: "The River", aspect: 1.9, line: curve((t) => [t * 100, 50 + 34 * Math.sin(t * TAU * 1.6) * (.55 + .45 * t) + 12 * (t - .5)]) };
const PEAKS: Shape = { name: "The Mountains", aspect: 1.9, line: [[0, 92], [18, 44], [27, 60], [48, 6], [66, 58], [76, 36], [100, 92]] };
const CROWN: Shape = { name: "The Crown", aspect: 1.5, closed: true, line: [[8, 92], [2, 26], [27, 58], [50, 6], [73, 58], [98, 26], [92, 92], [8, 92]] };
const FISH: Shape = { name: "The Fish", aspect: 2, line: spline([[100, 14], [74, 62], [44, 88], [16, 72], [2, 50], [16, 28], [44, 12], [74, 38], [100, 88]]) };
const VINE: Shape = { name: "The Vine", aspect: 1.2, line: curve((t) => { const a = -Math.PI / 2 + t * TAU * 2.4, r = 49 - 38 * t; return [50 + r * Math.cos(a), 50 + r * Math.sin(a)]; }, 220) };
const MORNING: Shape = { name: "The Morning Star", aspect: 1.05, closed: true, line: Array.from({ length: 11 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 21 : 49; return [50 + r * Math.cos(a), 52 + r * Math.sin(a)] as P; }) };
/** Long chapters need a long line. */
const PATH: Shape = { name: "The Long Road", aspect: 1.7, line: curve((t) => { const rows = 7, y = t * rows, k = Math.floor(Math.min(y, rows - 1e-6)), f = y - k; const e = f; return [(k % 2 ? 1 - e : e) * 96 + 2, 4 + (92 * y) / rows + 3 * Math.sin(f * Math.PI * 4)]; }, 600) };

const own: Record<string, Shape> = { "19/23": STAFF, "19/1": TREE, "46/13": HEART, "45/12": FLAME,
  // Chapters with a picture already in them.
  "43/15": VINE, "19/121": PEAKS, "19/46": RIVER, "66/22": RIVER, "19/139": MORNING, "66/4": CROWN, "43/21": FISH };
const others = [RIVER, PEAKS, CROWN, FISH, VINE, MORNING];

/** `n` points evenly spaced along a line, measured as it's drawn. */
function along(line: P[], n: number, aspect: number, closed: boolean): P[] {
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * aspect, line[i][1] - line[i - 1][1]));
  const total = d[d.length - 1];
  return Array.from({ length: n }, (_, k) => {
    const want = n === 1 ? total / 2 : (total * k) / (closed ? n : n - 1);
    let i = 1; while (i < d.length - 1 && d[i] < want) i++;
    const f = (want - d[i - 1]) / Math.max(1e-9, d[i] - d[i - 1]);
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f];
  });
}
const inside = (v: number) => Math.min(100, Math.max(0, v));
export function figureFor(b: number, c: number, n: number): Figure {
  const s = own[`${b}/${c}`] ?? (n > 48 ? PATH : others[Math.floor(seeded(b * 151 + c)() * others.length)]);
  const stars = s.stars?.length === n ? s.stars : along(s.line, n, s.aspect, !!s.closed);
  return { name: s.name, aspect: s.aspect, closed: !!s.closed, line: s.line, art: s.art ?? [s.line], stars: stars.map(([x, y]) => [inside(x), inside(y)]) };
}

/** A small drawing of a figure, `lit` stars bright. */
export function miniature(f: Figure, lit: number, dim: Set<number> = new Set()): string {
  const w = 100 * f.aspect, p = f.stars.map(([x, y]) => [x * f.aspect, y]), r = f.stars.length > 60 ? 1.1 : f.stars.length > 25 ? 1.7 : 2.6;
  const seg = p.slice(1).map((q, i) => `<line x1="${p[i][0].toFixed(1)}" y1="${p[i][1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}" class="${i + 1 < lit ? "on" : ""}"/>`).join("");
  return `<svg viewBox="-6 -6 ${(w + 12).toFixed(0)} 112" aria-hidden="true">${seg}${f.closed && lit >= p.length ? `<line x1="${p[p.length - 1][0]}" y1="${p[p.length - 1][1]}" x2="${p[0][0]}" y2="${p[0][1]}" class="on"/>` : ""}${p.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i < lit ? r * 1.25 : r * .8}" class="${i < lit ? (dim.has(i) ? "dim" : "on") : ""}"/>`).join("")}</svg>`;
}
