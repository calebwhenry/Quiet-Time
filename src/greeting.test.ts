import { expect, test } from "vitest";
import { greeting } from "./greeting";

test("local holidays, birthday priority and ordinary hours", () => {
  for (const [m, d, label] of [
    [12, 24, "Merry Christmas Eve"], [12, 25, "Merry Christmas"], [12, 31, "Happy New Year’s Eve"],
    [1, 1, "Happy New Year"], [4, 5, "Happy Easter"], [3, 29, "Blessed Palm Sunday"],
  ] as const) expect(greeting(null, new Date(2026, m - 1, d))).toBe(label);
  expect(greeting("1989-12-25", new Date(2026, 11, 25))).toBe("Happy Birthday");
  expect(greeting(null, new Date(2027, 2, 28))).toBe("Happy Easter");
  expect([3, 4, 12, 17].map(h => greeting(null, new Date(2026, 1, 2, h))))
    .toEqual(["Good evening", "Good morning", "Good afternoon", "Good evening"]);
});
