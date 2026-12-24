import { describe, it, expect, vi } from "vitest";
vi.mock("../supabase", () => ({ sb: {} })); vi.mock("../idb", () => ({}));
import { toLine, hidden, partsOf, roundsFor } from "./text";
import { recited, lightUp, brightness, isDim, merge, blank, runNow, practised, STAY, type Memory } from "./state";
import { figureFor, SUGGESTED } from "./figures";

const LONG = "The gardener walked along the river in the cool of the morning, and he counted every seed that had fallen—not one was lost—for each of them, large or small, would become a tree in its own season, he said.";
const text = (l: ReturnType<typeof toLine>, a = 0, z = l.words.length) => l.words.slice(a, z).map((w, i, all) => w.raw + (w.tight || i === all.length - 1 ? "" : " ")).join("");

describe("words", () => {
  it("keeps the verse exactly, and finds each first letter", () => {
    const l = toLine(1, `“Élan!” he said—then 40 'small birds' flew.`);
    expect(text(l)).toBe(`“Élan!” he said—then 40 'small birds' flew.`);
    expect(l.words.map((w) => w.key).join("")).toBe("ehst4sbf");
    expect(l.words.filter((w) => w.auto).map((w) => w.raw)).toEqual(["40"]);
  });
  it("leaves out a superscription and keeps the text's own lines", () => {
    const t = "A song. The hills are green and the river is deep";
    const l = toLine(1, t, 8, [t.indexOf("and")]);
    expect(text(l)).toBe("The hills are green and the river is deep");
    expect(l.phrases.map(([a, z]) => text(l, a, z))).toEqual(["The hills are green", "and the river is deep"]);
  });
  it("cuts phrases a breath long that cover every word in order", () => {
    const l = toLine(1, LONG);
    expect(l.phrases.map(([a, z]) => text(l, a, z)).join("|").replace(/\|/g, "").replace(/\s/g, "")).toBe(LONG.replace(/\s/g, ""));
    for (const [a, z] of l.phrases) { expect(z - a).toBeLessThanOrEqual(10); expect(z - a).toBeGreaterThanOrEqual(2); }
    expect(l.phrases[0][0]).toBe(0); l.phrases.slice(1).forEach((p, i) => expect(p[0]).toBe(l.phrases[i][1]));
  });
});
describe("rounds", () => {
  const l = toLine(1, LONG);
  it("hides more each time, never bringing a word back", () => {
    const a = hidden(l.words, .4, 7), b = hidden(l.words, .7, 7);
    expect(a.size).toBe(Math.round(l.words.length * .4));
    expect([...a].every((i) => b.has(i))).toBe(true);
    expect(hidden(l.words, 1).size).toBe(l.words.length);
  });
  it("takes long verses in parts and always ends with the whole verse from the dark", () => {
    const p = partsOf(l);
    expect(p.length).toBe(2); expect(p[0][0]).toBe(0); expect(p[1]).toEqual([p[0][1], l.words.length]);
    for (const x of [l, toLine(2, "Rest here a while."), toLine(3, "The lamp is lit, the door is open, and the table is ready for you.")])
      expect(roundsFor(x).slice(-1)[0]).toEqual({ kind: "type", from: 0, to: x.words.length, share: 1 });
  });
});
describe("stars", () => {
  it("stay bright longer each time they're recited near their due time", () => {
    let s = lightUp(0);
    for (let l = 2; l < STAY.length; l++) { s = recited(s, 0, 20, s[1]); expect(s[0]).toBe(l); expect(s[1] - s[2]).toBe(STAY[l]); }
    expect(recited(s, 0, 20, s[1])[0]).toBe(STAY.length - 1);
  });
  it("don't level up from cramming, and are never due sooner for practising", () => {
    const s = recited([4, 10000, 0], 0, 20, 60);
    expect(s[0]).toBe(4); expect(s[1]).toBeGreaterThanOrEqual(10000);
  });
  it("come back soon after a shaky recital, at once after a lost one", () => {
    expect(recited([5, 100, 0], 4, 20, 100)).toEqual([5, 100 + STAY[1], 100]);
    expect(recited([5, 100, 0], 12, 20, 100)).toEqual([3, 100, 100]);
  });
  it("dim as they come due", () => {
    const s = lightUp(0);
    expect(brightness(s, 0)).toBe(1); expect(isDim(s, STAY[1] - 1)).toBe(false); expect(isDim(s, STAY[1])).toBe(true);
    expect(brightness(s, STAY[1] * 9)).toBeGreaterThan(.2); expect(brightness(null)).toBe(0);
  });
});
describe("two devices", () => {
  const m = (o: Partial<Memory>): Memory => ({ ...blank(), ...o });
  it("keep the later recital of each verse and everything either one learned", () => {
    const a = m({ t: 1, cur: "a", on: true, ch: { a: { v: [[2, 9, 5], null, null], s: "2026-12-02", f: 9 } } });
    const b = m({ t: 2, cur: "b", on: true, ch: { a: { v: [[1, 4, 2], [1, 8, 3], null], s: "2026-12-01", x: "2026-12-09" }, b: { v: [null], s: "2026-12-03" } } });
    const x = merge(a, b);
    expect(x.cur).toBe("b"); expect(x.ch.a).toEqual({ v: [[2, 9, 5], [1, 8, 3], null], s: "2026-12-01", x: "2026-12-09", f: 9 });
    expect(merge(b, a)).toEqual(x);
  });
  it("counts days in a row", () => {
    const x = m({ days: { last: "2026-12-22", run: 3 } });
    expect(runNow(x.days, "2026-12-23")).toBe(3); expect(runNow(x.days, "2026-12-24")).toBe(0);
    practised(x, "2026-12-23"); practised(x, "2026-12-23"); expect(x.days).toEqual({ last: "2026-12-23", run: 4 });
  });
});
describe("constellations", () => {
  it("give every verse a star of its own inside the sky", () => {
    for (const [b, c, n] of [...SUGGESTED.map((s) => [s.b, s.c, s.verses]), [19, 119, 176], [19, 117, 2], [43, 11, 57], [1, 1, 31], [45, 8, 39]]) {
      const f = figureFor(b, c, n);
      expect(f.stars.length).toBe(n);
      for (const [x, y] of f.stars) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(100); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(100); }
      let near = Infinity;
      f.stars.forEach((p, i) => f.stars.slice(i + 1).forEach((q) => { near = Math.min(near, Math.hypot((p[0] - q[0]) * f.aspect, p[1] - q[1])); }));
      expect(near).toBeGreaterThan(n > 100 ? .8 : n > 40 ? 1.6 : 4);
    }
  });
});
