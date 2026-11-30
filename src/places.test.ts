import { describe, it, expect } from "vitest";
import { setPlacesForTest, findPlaces, eraFor, type Place } from "./places";

const P = (id: string, n: string, v: number[], f: string[] = []): Place => ({ id, n, x: 0, y: 0, t: "s", ty: "settlement", c: 3, z: 5, e: 1, v, f });
setPlacesForTest([
  P("bs", "Beth Shemesh", [6015010]),
  P("kj", "Kiriath Jearim", [6015010], ["Kiriath"]),
  P("jo", "Jordan", [1013010], ["Jordan River"]),
  P("jv", "Jordan Valley", [1013010], ["Jordan"]),
  P("on", "On", [1041045]),
]);
const names = (t: string, v: number) => findPlaces(t, v).map((h) => t.slice(h.start, h.end) + "→" + h.place.id);

describe("place names in verses", () => {
  it("matches NIV spacing and older hyphenated spellings", () => {
    expect(names("went down to Beth Shemesh and Kiriath Jearim", 6015010)).toEqual(["Beth Shemesh→bs", "Kiriath Jearim→kj"]);
    expect(names("to Beth-shemesh.", 6015010)).toEqual(["Beth-shemesh→bs"]);
  });
  it("only links places that belong to this verse", () => {
    expect(names("Beth Shemesh", 1001001)).toEqual([]);
  });
  it("prefers the place whose own name was matched", () => {
    expect(names("the whole plain of the Jordan", 1013010)).toEqual(["Jordan→jo"]);
    expect(names("the Jordan Valley", 1013010)).toEqual(["Jordan Valley→jv"]);
  });
  it("is case-sensitive on the first letter, so ordinary words are left alone", () => {
    expect(names("priest of On, and on the way", 1041045)).toEqual(["On→on"]);
  });
  it("assigns chapters to eras", () => {
    expect(eraFor(1, 12)).toBe("patriarchs");
    expect(eraFor(12, 25)).toBe("exile");
    expect(eraFor(44, 13)).toBe("apostolic");
  });
});
