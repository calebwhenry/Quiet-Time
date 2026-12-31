import { describe, it, expect } from "vitest";
import { divide, gathered, orderOf, PLANS, scopeOf, seasonOf, MIN_DAYS, MAX_DAYS } from "./retime";
import { CHAPTERS, verseIdsInRange, splitId } from "./books";
import SEGMENTS from "./data/segments.json";
import ORDERS from "./data/orders.json";

describe("the challenge at any length", () => {
  it.each([MIN_DAYS, 91, 183, 300, 366, 548, 730, 1000, 1095, MAX_DAYS])("%i days cover every verse once, books unbroken and in order", (n) => {
    const { days, segments } = divide(n);
    expect(days.length).toBe(n);
    expect(segments.reduce((a, s) => a + s.days, 0)).toBe(n);
    expect(days.every((d) => d.length > 0)).toBe(true);
    const ids = days.flat().flatMap((p) => verseIdsInRange(p.start_id, p.end_id));
    expect(ids.length).toBe(31086);
    expect(new Set(ids).size).toBe(31086);
    for (const [part, books] of [[ids.filter((i) => i < 40000000), SEGMENTS.flatMap((s) => s.ot)], [ids.filter((i) => i > 40000000), SEGMENTS.flatMap((s) => s.nt)]] as const) {
      const seen: number[] = [];
      let prev = 0;
      for (const id of part) { const { b } = splitId(id); if (b !== seen[seen.length - 1]) { seen.push(b); prev = 0; } expect(id > prev).toBe(true); prev = id; }
      expect(seen).toEqual(books); // each book once, start to finish
    }
  });
  it.each(["canonical", "chronological"] as const)("%s: every chapter once and whole, in its order, at any length", (order) => {
    const want = ORDERS[order].flatMap((s) => s.seq.flatMap(([b, a, z]) => Array.from({ length: z - a + 1 }, (_, i) => b * 1000 + a + i)));
    expect(new Set(want).size).toBe(1189);
    if (order === "canonical") expect(want).toEqual([...want].sort((a, b) => a - b));
    for (const n of [MIN_DAYS, 91, 183, 365, 548, 1096, MAX_DAYS]) {
      const { days, segments } = divide(n, order);
      expect(days.length).toBe(n);
      expect(segments.reduce((a, s) => a + s.days, 0)).toBe(n);
      const got = days.flat().flatMap((p) => { const a = splitId(p.start_id), z = splitId(p.end_id); expect(a.v).toBe(1); return Array.from({ length: z.c - a.c + 1 }, (_, i) => a.b * 1000 + a.c + i); });
      expect(got).toEqual(want);
      expect(new Set(days.flat().flatMap((p) => verseIdsInRange(p.start_id, p.end_id))).size).toBe(31086);
    }
  });
  it("just the Gospels: their 89 chapters once and in order, from four weeks to a chapter a day", () => {
    const want = [40, 41, 42, 43].flatMap((b) => CHAPTERS[b - 1].map((_, i) => b * 1000 + i + 1));
    expect(want.length).toBe(scopeOf("gospels").chapters);
    for (let n = 28; n <= 89; n++) {
      const { days, segments } = divide(n, "gospels");
      expect(days.length).toBe(n);
      expect(segments.map((s) => s.title)).toEqual(["Matthew", "Mark", "Luke", "John"]);
      expect(segments.reduce((a, s) => a + s.days, 0)).toBe(n);
      expect(days.flat().flatMap((p) => { const a = splitId(p.start_id), z = splitId(p.end_id); expect(a.v).toBe(1); return Array.from({ length: z.c - a.c + 1 }, (_, i) => a.b * 1000 + a.c + i); })).toEqual(want);
    }
    expect(divide(365, "gospels").days.length).toBe(89); // never a day with nothing in it
    expect(orderOf({ plan: "gospels" })).toBe("gospels"); expect(orderOf({ plan: null })).toBe("harmony");
  });
  it("tells the same days together", () => {
    const at = (b: number, c: number) => ORDERS.chronological.flatMap((s) => s.seq.flatMap(([x, a, z]) => Array.from({ length: z - a + 1 }, (_, i) => `${x}/${a + i}`))).indexOf(`${b}/${c}`);
    const near = (a: [number, number], b: [number, number]) => { const d = at(...b) - at(...a); expect(d).toBeGreaterThan(0); expect(d).toBeLessThan(6); };
    near([10, 12], [19, 51]); near([9, 19], [19, 59]); near([10, 22], [19, 18]); near([12, 18], [23, 36]); near([11, 8], [14, 5]); near([40, 28], [43, 20]); near([12, 24], [24, 24]);
  });
  it("names seasons and gathers a day's passages", () => {
    expect(PLANS.map((p) => p.id)).toEqual(["canonical", "chronological", "harmony", "gospels"]);
    expect(seasonOf(divide(365).segments[0])).toMatchObject({ title: "Genesis", with: "John & Galatians" });
    const p = (label: string, start_id: number) => ({ day: 1, passage_order: 1, start_id, end_id: start_id, label });
    expect(gathered([p("1 Samuel 17", 9017001), p("Psalm 8", 19008001), p("Psalm 144", 19144001)]).map((x) => x.label)).toEqual(["1 Samuel 17", "Psalms 8, 144"]);
  });
  it("is quick enough to follow a slider", () => {
    const t = performance.now();
    for (let n = 100; n < 1100; n += 25) divide(n);
    expect((performance.now() - t) / 40).toBeLessThan(25);
    const u = performance.now();
    for (let n = 100; n < 1100; n += 25) { divide(n, "canonical"); divide(n, "chronological"); }
    expect((performance.now() - u) / 80).toBeLessThan(40);
  });
});
