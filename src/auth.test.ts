import { describe, it, expect, vi } from "vitest";
vi.mock("./auth.css", () => ({})); vi.mock("./hero", () => ({})); vi.mock("./supabase", () => ({ sb: {} }));
import { birthdayOf, ageOn } from "./auth";
describe("birthdays", () => {
  const now = new Date(2026, 11, 23);
  it("reads real dates only", () => {
    expect(birthdayOf("2004", "2", "29", now)).toBe("2004-02-29");
    for (const [y, m, d] of [["2003", "2", "29"], ["04", "2", "3"], ["2030", "1", "1"], ["1899", "1", "1"], ["2000", "", "1"], ["2000", "4", "31"], ["2000", "4", "0"]]) expect(birthdayOf(y, m, d, now)).toBeNull();
  });
  it("counts birthdays that have come round", () => {
    expect(ageOn("2013-12-23", now)).toBe(13); expect(ageOn("2013-12-24", now)).toBe(12); expect(ageOn("2004-02-29", now)).toBe(22);
  });
});
