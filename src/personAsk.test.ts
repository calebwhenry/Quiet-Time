import { describe, expect, it } from "vitest";
import { personBrief, withProfile } from "./personAsk";

const saul = { name: "Saul", bio: "First king of Israel", aliases: ["Shaul"], group: "Tribe of Benjamin", setting: "United Monarchy", sex: "Male",
  events: [["Anointed by Samuel", [9010001]]] as [string, number[]][], verses: [9009002, 9009003, 9031006] };

describe("asking about a person", () => {
  it("tells the assistant which person is open", () => {
    const b = personBrief(saul, [{ name: "Jonathan", label: "Child", status: "Cited", ref: 9014001 }], 2, 9009002);
    for (const s of ["Name: Saul", "First king of Israel", "Shaul", "Tribe of Benjamin", "1 Samuel 10:1", "Child: Jonathan (Cited, 1 Samuel 14:1)", "2 other people", "clicking the name in 1 Samuel 9:2"]) expect(b).toContain(s);
  });
  it("stays within the assistant's message limit for the biggest families", () => {
    const kin = Array.from({ length: 400 }, (_, i) => ({ name: "A long family name " + i, label: "Descendant", status: "Check context", ref: 9014001 }));
    const b = personBrief({ ...saul, verses: Array(900).fill(0).map((_, i) => 9009001 + i % 20) }, kin, 0);
    expect(withProfile("Who was he?", "Saul", b, 0).length).toBeLessThan(7000);
  });
  it("sends the profile first, then plain follow-ups, and repeats it before it is forgotten", () => {
    expect(withProfile("Why?", "Saul", "BRIEF", 0)).toContain("BRIEF");
    expect(withProfile("Why?", "Saul", "BRIEF", 3)).toBe("Why?");
    expect(withProfile("Why?", "Saul", "BRIEF", 8)).toContain("BRIEF");
  });
});
