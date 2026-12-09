import { describe, it, expect } from "vitest";
import { onSpace, onEnter, onTab, onBackspace, type Edit } from "./bullets";

const apply = (v: string, ed: Edit | null) => (ed ? v.slice(0, ed.from) + ed.text + v.slice(ed.to) : v);

describe("notebook bullets", () => {
  it("turns '- ' at the start of a line into a bullet", () => {
    const v = "Intro\n- ";
    const ed = onSpace(v, v.length)!;
    expect(apply(v, ed)).toBe("Intro\n• ");
    expect(ed.caret).toBe("Intro\n• ".length);
    expect(onSpace("a - ", 4)).toBeNull();
  });
  it("continues the list on Enter and ends it on an empty bullet", () => {
    let v = "• one";
    let ed = onEnter(v, v.length, v.length)!;
    v = apply(v, ed);
    expect(v).toBe("• one\n• ");
    ed = onEnter(v, v.length, v.length)!;
    expect(apply(v, ed)).toBe("• one\n");
    expect(onEnter("plain", 5, 5)).toBeNull();
  });
  it("nests with Tab and un-nests with Shift+Tab, changing the marker", () => {
    let v = "• one\n• two";
    v = apply(v, onTab(v, v.length, false));
    expect(v).toBe("• one\n    ◦ two");
    v = apply(v, onTab(v, v.length, false));
    expect(v).toBe("• one\n        ▪ two");
    v = apply(v, onTab(v, v.length, true));
    expect(v).toBe("• one\n    ◦ two");
    expect(onTab("plain line", 3, false)).toBeNull();
  });
  it("Enter on an empty nested bullet steps out a level", () => {
    const v = "• a\n    ◦ ";
    expect(apply(v, onEnter(v, v.length, v.length))).toBe("• a\n• ");
  });
  it("Backspace right after the marker removes the bullet", () => {
    const v = "• word";
    expect(apply(v, onBackspace(v, 2, 2))).toBe("word");
    const w = "• a\n    ◦ b";
    expect(apply(w, onBackspace(w, w.length - 1, w.length - 1))).toBe("• a\n• b");
  });
});

import { onShiftEnter, parseCont, listAttr } from "./bullets";
describe("bullet continuation lines", () => {
  it("Shift+Enter keeps the line inside the bullet", () => {
    const v = "    ◦ first part";
    const ed = onShiftEnter(v, v.length, v.length)!;
    expect(ed.text).toBe("\n      ");
    const next = v + ed.text + "more";
    expect(parseCont(next.split("\n")[1])).toEqual({ level: 1, rest: "more", prefix: 6 });
    expect(listAttr(next.split("\n")[1])).toBe("c1");
    expect(listAttr(v)).toBe("b1");
    expect(listAttr("plain")).toBe("");
  });
  it("Enter on a continuation starts the next bullet; Backspace joins it back", () => {
    const v = "• one\n  two";
    expect(onEnter(v, v.length, v.length)!.text).toBe("\n• ");
    const bs = onBackspace(v, 8, 8)!;
    expect(v.slice(0, bs.from) + bs.text + v.slice(bs.to)).toBe("• one two");
  });
});
