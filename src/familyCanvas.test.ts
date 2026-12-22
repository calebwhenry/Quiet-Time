import { describe, expect, it } from "vitest";
import { lens } from "./familyCanvas";

describe("family map lens", () => {
  for (const [w,h] of [[1440,900],[820,1180],[390,844],[320,650]]) {
    it("keeps pointer and pinch anchors at "+w+"×"+h, () => {
      for (const z of [.02,.13,.35,.64,1.8,3.5]) {
        const l=lens(w,h,z);
        let previous=-1;
        for (let x=0; x<w; x+=24) {
          const v=l.inverse(x,-h/3);
          const k=z*l.scale((v.x*v.x+v.y*v.y)*z*z);
          expect(v.x*k).toBeCloseTo(x,3);
          expect(v.y*k).toBeCloseTo(-h/3,3);
          expect(v.x).toBeGreaterThan(previous);
          previous=v.x;
        }
      }
    });
  }

  it("magnifies the center and preserves the overview", () => {
    const on=lens(900,700,1);
    expect(on.scale(0)).toBeGreaterThan(on.scale(400*400));
    expect(lens(900,700,.03).scale(0)).toBe(1);
    expect(lens(900,700,1,0).scale(0)).toBe(1);
  });
});
