import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setLayoutForTest, startsParagraph, titlesBefore } from "./layout";
import { lessonId, toLesson } from "./lessons";

beforeAll(() => setLayoutForTest({ "1/1": [[1, 0, "h", "A Title"], [1, 0, "p", 0], [2, 0, "p", 0], [3, 6, "p", 0], [3, 12, "l", 1]], "19/3": [[1, 0, "d", ""], [1, 9, "p", 0]] }));
afterAll(() => setLayoutForTest(null));

describe("paragraphs and titles", () => {
  it("knows which verses open with a title or a new paragraph", () => {
    expect(titlesBefore(1001001).map((m) => m[3])).toEqual(["A Title"]);
    expect(titlesBefore(19003001)).toEqual([]); // the superscription is already in the verse
    expect([1001001, 1001002, 1001003].map(startsParagraph)).toEqual([true, true, false]);
  });
});
describe("old sermon drafts", () => {
  const s: any = { id: "0f3a9c11-1111-4222-8333-444455556666", kind: "sermons", title: "Hope", body: "Text", refs: [{ s: 1, e: 2 }], tags: [], note_ids: ["n1", "gone"], created_at: "2026-12-01T10:00:00Z" };
  it("become the same My lesson page on every device, with nothing lost", () => {
    const a = toLesson(s, (id) => (id === "n1" ? "A note" : undefined)), b = toLesson(s, () => undefined);
    expect(a.id).toBe(b.id); expect(a.id).not.toBe(s.id); expect(lessonId(a.id)).toBe(s.id);
    expect(a.id).toMatch(/^[0-9a-f]{8}-/);
    expect([a.kind, a.title, a.meta?.mode]).toEqual(["notebook", "Hope", "own"]);
    expect(a.body).toContain("Text"); expect(a.body).toContain("• A note"); expect(a.refs).toEqual(s.refs);
  });
});
