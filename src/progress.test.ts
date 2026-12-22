import { describe, it, expect } from "vitest";
import { assessDays, paceOf } from "./progress";
import type { TxRec } from "./store";

const plan = { days: [
  [{ day: 1, passage_order: 1, start_id: 1001001, end_id: 1001003, label: "" }, { day: 1, passage_order: 2, start_id: 43001001, end_id: 43001002, label: "" }],
  [{ day: 2, passage_order: 1, start_id: 1001004, end_id: 1001005, label: "" }],
] };
const tx = (m: Record<number, TxRec["status"]>) => new Map(Object.entries(m).map(([k, status]) => [Number(k), { verse_id: Number(k), typed: "x", status, revision: 1 }]));
const states = (m: Record<number, TxRec["status"]>, wrong: number[] = []) => assessDays(plan, tx(m), new Set(wrong));
const all = { 1001001: "complete", 1001002: "complete", 1001003: "complete", 43001001: "complete", 43001002: "complete" } as const;

describe("day states", () => {
  it("done, begun and empty", () => {
    expect(states(all).map((d) => d.state)).toEqual(["done", "empty"]);
    expect(states({ 1001001: "complete" })[0]).toMatchObject({ state: "part", written: false, share: .2 });
    expect(states({ 1001001: "complete", 1001002: "draft" })[0].state).toBe("part"); // mid-verse is not a mistake
  });
  it("a mistake is flagged but the day still counts as written", () => {
    expect(states({ ...all, 1001002: "draft" }, [1001002])[0]).toMatchObject({ state: "warn", written: true, problems: [1001002] });
  });
  it("a skipped verse is flagged", () => {
    const { 1001002: _, ...skip } = all;
    expect(states(skip)[0]).toMatchObject({ state: "warn", problems: [1001002] });
  });
  it("starting with the New Testament passage is not a mistake", () => {
    expect(states({ 43001001: "complete" })[0].state).toBe("part");
  });
});

const year = (n: number, share = 0) => Array.from({ length: 365 }, (_, i) => ({ written: i < n, share: i < n ? 1 : i === n ? share : 0 }));
describe("pace", () => {
  it("is on schedule with today's reading open or done, and ends on the last day", () => {
    for (const [n, s] of [[27, 0], [27, .5], [28, 0]]) expect(paceOf(year(n, s), 28)).toMatchObject({ diff: 0, finish: 365 });
  });
  it("counts days ahead and behind", () => {
    expect(paceOf(year(31), 28)).toMatchObject({ diff: 3, next: 32 });
    expect(paceOf(year(31), 28).finish).toBeLessThan(365);
    expect(paceOf(year(25), 28)).toMatchObject({ diff: -2, next: 26 });
    expect(paceOf(year(25), 28).finish).toBeGreaterThan(365);
  });
  it("twice the pace takes half the time", () => expect(paceOf(year(60), 30).finish).toBe(183));
  it("handles the edges", () => {
    expect(paceOf(year(0), 1)).toMatchObject({ diff: 0, next: 1, finish: null });
    expect(paceOf(year(0), 10).diff).toBe(-9);
    expect(paceOf(year(365), 300)).toMatchObject({ next: null, finish: null, diff: 65 });
    expect(paceOf(year(2), -3)).toMatchObject({ diff: 2 });
    expect(paceOf(year(360), 400)).toMatchObject({ diff: -5 });
    expect(paceOf(year(360), 400).finish).toBeGreaterThan(400);
  });
});
