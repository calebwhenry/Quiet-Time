import { describe, it, expect } from "vitest";
import { divide, MIN_DAYS, MAX_DAYS } from "./retime";
import { verseIdsInRange, splitId } from "./books";
import SEGMENTS from "./data/segments.json";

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
  it("is quick enough to follow a slider", () => {
    const t = performance.now();
    for (let n = 100; n < 1100; n += 25) divide(n);
    expect((performance.now() - t) / 40).toBeLessThan(25);
  });
});
