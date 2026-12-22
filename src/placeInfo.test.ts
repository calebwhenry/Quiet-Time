import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { commonsImage, commonsPage, worshipAt, type InfoData } from "./placeInfo";
import { ERA_IDS } from "./places";

const d: InfoData = JSON.parse(readFileSync("public/map/info.json", "utf8"));
const places: { id: string; n: string }[] = JSON.parse(readFileSync("public/map/places.json", "utf8")).places;
const id = (n: string) => places.find((p) => p.n === n)!.id;

describe("place notes", () => {
  it("covers every place on the map", () => {
    for (const p of places) expect(d.places[p.id]?.k.length, p.n).toBeGreaterThan(12);
    expect(Object.keys(d.places).length).toBe(places.length);
  });
  it("only points at pictures and gods that exist, each with a credit", () => {
    for (const n of Object.values(d.places)) {
      for (const [i] of [...(n.p ?? []), ...(n.n ? [n.n[0]] : [])]) expect(d.photos[i]).toBeTruthy();
      for (const i of n.a ?? []) expect(d.art[i]).toBeTruthy();
      expect(n.g?.length ?? 11).toBe(ERA_IDS.length);
    }
    for (const p of [...d.photos, ...d.art]) { expect(p[4]).toBeTruthy(); expect(p[1]).toBeGreaterThan(300); }
    for (const c of d.cultures) for (const g of c[2]) expect(d.gods[g], g).toBeTruthy();
  });
  it("follows the era", () => {
    const at = (n: string, e: (typeof ERA_IDS)[number]) => worshipAt(d, d.places[id(n)], e);
    expect(at("Jerusalem", "patriarchs")!.gods).toContain("baal");
    expect(at("Jerusalem", "persian")!.gods).toEqual(["yhwh"]);
    expect(at("Ephesus", "apostolic")!.gods.slice(0, 2)).toEqual(["christ", "artemis"]);
    expect(at("Bethel", "divided")!.gods[0]).toBe("calf");
    expect(at("Topheth", "divided")!.gods).toContain("milcom");
    expect(at("Topheth", "persian")!.gods).not.toContain("milcom");
    expect(at("Great Sea", "jesus")).toBeNull();
  });
});

describe("Commons links", () => {
  it("uses standard thumbnail widths, never wider than the original", () => {
    expect(commonsImage("9/95/A_(b)'s.jpg", 4000, 400)).toBe("https://upload.wikimedia.org/wikipedia/commons/thumb/9/95/A_%28b%29%27s.jpg/500px-A_%28b%29%27s.jpg");
    expect(commonsImage("9/95/A.jpg", 1100, 1900)).toContain("/960px-");
    expect(commonsImage("9/95/A.jpg", 768, 680)).toBe("https://upload.wikimedia.org/wikipedia/commons/9/95/A.jpg");
    expect(commonsPage("9/95/A_b.jpg")).toBe("https://commons.wikimedia.org/wiki/File:A_b.jpg");
  });
});
