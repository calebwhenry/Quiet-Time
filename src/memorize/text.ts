// Words, phrases and rounds: how a verse is broken up to be learned. Pure functions, no page.

export interface Word {
  /** As printed, punctuation included. */
  raw: string;
  /** The letter that recalls it, lower case and without accents. */
  key: string;
  /** The rest of its letters, so typing the whole word is forgiven. */
  tail: string;
  /** Numbers in figures have no first letter: they fill themselves in. */
  auto: boolean;
  /** No space before the next word (an em dash joins them). */
  tight: boolean;
}
/** A verse ready to be learned: its words, and phrases as [from, to) word ranges. */
export interface Line { verse: number; words: Word[]; phrases: [number, number][] }

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Lines shorter than this read as one breath. */
const MAX_PHRASE = 9;
const JOINTS = new Set("and but or nor for so that which who whom whose where when while if because though although as than then until unless in into on upon with without from to by through of before after over under against among is are was were will shall".split(" "));

export function toLine(verse: number, text: string, start = 0, breaks: number[] = []): Line {
  const words: Word[] = [], at: number[] = [];
  // A word, any dashes glued to its end, and whether a space follows.
  for (const m of text.slice(start).matchAll(/([^\s—]+—*|—+)(\s*)/g)) {
    const p = plain(m[1]);
    if (!p) { // loose punctuation belongs to the word before it
      const last = words[words.length - 1];
      if (last) { last.raw += (last.tight ? "" : " ") + m[1]; last.tight = !m[2]; continue; }
    }
    words.push({ raw: m[1], key: p[0] ?? "", tail: p.slice(1), auto: !/^[a-z]/.test(p), tight: !m[2] });
    at.push(start + m.index!);
  }
  if (words.length) words[words.length - 1].tight = false;
  return { verse, words, phrases: phrasesOf(words, breaks.map((b) => at.findIndex((x) => x >= b)).filter((i) => i > 0)) };
}

/** Cut where the text itself pauses: its own lines first, then punctuation, then a joining word near the middle. */
function phrasesOf(words: Word[], lineAt: number[]): [number, number][] {
  const cuts = new Set(lineAt);
  words.forEach((w, i) => { if (i < words.length - 1 && /[,;:.!?—]["'”’)]*$/.test(w.raw)) cuts.add(i + 1); });
  const edges = [0, ...[...cuts].sort((a, b) => a - b), words.length];
  let parts: [number, number][] = [];
  const split = (a: number, z: number) => {
    if (z - a <= MAX_PHRASE) { parts.push([a, z]); return; }
    const mid = (a + z) / 2;
    let best = Math.round(mid), score = Infinity;
    for (let i = a + 3; i <= z - 3; i++) {
      const s = Math.abs(i - mid) + (JOINTS.has(plain(words[i].raw)) ? 0 : 4);
      if (s < score) { score = s; best = i; }
    }
    split(a, best); split(best, z);
  };
  for (let i = 1; i < edges.length; i++) if (edges[i] > edges[i - 1]) split(edges[i - 1], edges[i]);
  // A word or two alone is not a phrase: join it to a neighbour, but never across the text's own line.
  const own = new Set(lineAt);
  for (let i = 0; i < parts.length; i++) {
    const [a, z] = parts[i];
    if (z - a >= 3 || parts.length === 1) continue;
    const next = parts[i + 1], prev = parts[i - 1];
    if (next && !own.has(z) && next[1] - a <= MAX_PHRASE + 1) { parts.splice(i, 2, [a, next[1]]); i--; }
    else if (prev && !own.has(a) && z - prev[0] <= MAX_PHRASE + 1) { parts.splice(i - 1, 2, [prev[0], z]); i--; }
  }
  return parts;
}

export function seeded(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const SMALL = new Set("a an the and but or of to in on by for at as is it he me my i we us his her its be so no not you your they them him she with from that this was are were will shall".split(" "));
/**
 * Which words go dark when `share` of them are hidden. The telling words go first, spread out rather than side by
 * side, and a higher share always hides everything a lower one did.
 */
export function hidden(words: Word[], share: number, seed = 1): Set<number> {
  const r = seeded(seed), left = words.map((w, i) => ({ i, s: r() + (SMALL.has(plain(w.raw)) ? 0 : .8) })).filter((x) => !words[x.i].auto);
  const want = Math.round(left.length * share), out = new Set<number>();
  while (out.size < want) {
    let best = left[0], top = -Infinity;
    for (const x of left) { if (out.has(x.i)) continue; const s = x.s - (out.has(x.i - 1) ? .7 : 0) - (out.has(x.i + 1) ? .7 : 0); if (s > top) { top = s; best = x; } }
    out.add(best.i);
  }
  return out;
}

export type Round =
  | { kind: "meet" | "order"; from: number; to: number }
  | { kind: "type"; from: number; to: number; share: number };

/** Long verses are taken in parts of a few phrases each. */
export function partsOf(line: Line, max = 28): [number, number][] {
  const n = line.words.length;
  if (n <= max) return [[0, n]];
  const goal = n / Math.ceil(n / 24), out: [number, number][] = [];
  let a = 0;
  for (const [, z] of line.phrases) if (z - a >= goal - 3 && n - z >= 6) { out.push([a, z]); a = z; }
  out.push([a, n]);
  return out;
}
/** The way in: read it, trace it, piece it together, lose a few words, lose most, then say it from the dark. */
export function roundsFor(line: Line): Round[] {
  const n = line.words.length, parts = partsOf(line), out: Round[] = [{ kind: "meet", from: 0, to: n }];
  const type = (from: number, to: number, share: number) => out.push({ kind: "type", from, to, share });
  if (parts.length === 1) {
    type(0, n, 0);
    if (line.phrases.length >= 3) out.push({ kind: "order", from: 0, to: n });
    if (n > 12) type(0, n, .4);
    type(0, n, .7);
  } else {
    for (const [a, z] of parts) { type(a, z, 0); type(a, z, .5); type(a, z, 1); }
    out.push({ kind: "order", from: 0, to: n });
  }
  type(0, n, 1);
  return out;
}
