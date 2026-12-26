import { describe, it, expect } from "vitest";
import { seconds, times, until, verseOf } from "../supabase/functions/bible-audio/times";
describe("when each verse is read", () => {
  it("reads any way of writing a time", () => { expect([12.3, "12.3", "00:12.3", "00:01:12.300", "00:00:12,5"].map(seconds)).toEqual([12.3, 12.3, 12.3, 72.3, 12.5]); expect(seconds("x")).toBeNaN(); });
  it("knows verses from what's read before them", () => { expect(["GEN.1.3", "GEN.1.3-GEN.1.4", "GEN.1", "PSA.3.0", "7", "GEN.1.s1"].map(verseOf)).toEqual([3, 3, 0, 0, 7, 0]); });
  it("puts them in order and closes the last one", () => {
    expect(times([{ verseId: "GEN.1.2", start: "5.1", end: "9" }, { verseId: "GEN.1.1", start: "2", end: null }])).toEqual([[1, 2, 5.1], [2, 5.1, 9]]);
    expect(times([{ verseId: "GEN.1.1", start: 2000, end: 9_000_000 }, { verseId: "GEN.1.2", start: 9_000_000, end: 9_100_000 }])[0]).toEqual([1, 2, 9000]);
    expect(times(undefined)).toEqual([]);
  });
  it("knows how long a link lasts", () => { const now = 1_800_000_000_000; expect([until(1_800_000_600, now), until(1_800_000_600_000, now), until(0, now)]).toEqual([1_800_000_600_000, 1_800_000_600_000, now + 3_600_000]); });
});
