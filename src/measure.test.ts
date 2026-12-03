import { describe, it, expect } from "vitest";
import { miles, travelText, fmtMiles } from "./measure";

describe("map measuring", () => {
  it("measures great-circle miles", () => {
    // Jerusalem to Bethlehem is about 5.5 miles as the crow flies.
    const d = miles({ lon: 35.2304, lat: 31.7767 }, { lon: 35.2027, lat: 31.7054 });
    expect(d).toBeGreaterThan(5); expect(d).toBeLessThan(6);
  });
  it("formats travel time in minutes, hours, days and months", () => {
    const walk = { mpd: 20, hpd: 8, f: 1.25 };
    expect(travelText(0.3, walk)).toBe("10 min");
    expect(travelText(6, walk)).toBe("3 hrs");
    expect(travelText(16, walk)).toBe("1 day");
    expect(travelText(50, walk)).toBe("3 days");
    expect(travelText(900, { mpd: 7.5, hpd: 7, f: 1.0 })).toBe("4 months");
    expect(fmtMiles(5.46)).toBe("5.5 mi");
  });
});
