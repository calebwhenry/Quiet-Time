import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const kv = new Map<string, any>(), invoke = vi.fn();
vi.mock("./idb", () => ({
  get: async (_: string, k: string) => kv.get(k), put: async (_: string, v: any, k: string) => void kv.set(k, v), del: async (_: string, k: string) => void kv.delete(k),
  getAllKeys: async () => [...kv.keys()], count: async () => 0, clear: async () => {}, putMany: async () => {},
  update: async (_: string, k: string, fn: (c: any) => any) => { const v = fn(kv.get(k)); if (v !== undefined) kv.set(k, v); return v; },
}));
vi.mock("./supabase", () => ({ sb: { functions: { invoke: (...a: any[]) => invoke(...a) } } }));
import { showLayout, titlesBefore } from "./layout";
import { asVersion, dropVersion, keepVersion, KEEPABLE, loadBook, loadText, shelf } from "./versions";

const rec = (b: number, days = 0) => ({ verses: [{ id: b * 1_000_000 + 1001, text: "Made-up words." }], layout: { [`${b}/1`]: [[1, 0, "h", "A title"]] }, copyright: "©", reads: [], fetched_at: new Date(Date.now() - days * 86_400_000).toISOString() });
beforeAll(() => { vi.stubGlobal("navigator", { onLine: true }); vi.stubGlobal("window", { dispatchEvent: () => true }); });
afterAll(() => { showLayout("niv84"); vi.unstubAllGlobals(); });
beforeEach(() => { kv.clear(); invoke.mockReset(); invoke.mockImplementation(async (_: string, { body }: any) => ({ data: rec(body.book), error: null })); });

describe("Bible versions", () => {
  it("reads anything unknown as the NIV 1984", () => { expect([asVersion(null), asVersion("xyz"), asVersion("nasb95"), asVersion("kjv")]).toEqual(["niv84", "niv84", "nasb95", "kjv"]); });
  it("asks once, then opens from this device, with its own titles", async () => {
    await loadBook("niv11", 1); await loadBook("niv11", 1);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(titlesBefore(1001001)).toEqual([]); showLayout("niv11"); expect(titlesBefore(1001001)[0][3]).toBe("A title");
  });
  it("reads the ESV a chapter at a time and keeps none of it", async () => {
    expect(KEEPABLE.map((v) => v.id)).not.toContain("esv");
    await loadText("esv", 1, 1); await loadText("esv", 1, 1);
    expect(invoke.mock.calls.map((c) => c[1].body)).toEqual([{ version: "esv", book: 1, chapter: 1 }]);
    showLayout("esv"); expect(titlesBefore(1001001)[0][3]).toBe("A title");
    await loadText("esv", 2, 1); expect(titlesBefore(1001001)).toEqual([]);
    await keepVersion("esv"); expect(kv.size).toBe(0);
  });
  it("keeps a psalm's title and sets its superscription apart", async () => {
    kv.set("bible:nasb95:19", { ...rec(19), layout: { "19/3": [[1, 0, "h", "PSALM 3"], [1, 0, "h", "A title"], [1, 0, "h", "Of someone"], [1, 0, "l", 1]] } });
    await loadBook("nasb95", 19); showLayout("nasb95");
    expect(titlesBefore(19003001).map((m) => [m[2], m[3]])).toEqual([["h", "A title"], ["d", "Of someone"]]);
  });
  it("never shows a copy older than 30 days", async () => {
    kv.set("bible:nasb95:2", rec(2, 31)); invoke.mockResolvedValue({ data: null, error: new Error("down") });
    await expect(loadBook("nasb95", 2)).rejects.toThrow("NASB 1995"); expect(kv.has("bible:nasb95:2")).toBe(false);
  });
  it("still opens a copy that is only due for a refresh", async () => {
    kv.set("bible:nasb95:3", rec(3, 20)); invoke.mockResolvedValue({ data: null, error: new Error("down") });
    expect((await loadBook("nasb95", 3)).verses).toHaveLength(1);
  });
  it("keeps all 66 books, then lets them go", async () => {
    await keepVersion("niv11");
    expect(await shelf("niv11")).toEqual({ kept: true, books: 66, working: false, problem: "" });
    await dropVersion("niv11");
    expect(await shelf("niv11")).toMatchObject({ kept: false, books: 0 });
  });
  it("says when a download stops, and picks up where it left off", async () => {
    let n = 0; invoke.mockImplementation(async (_: string, { body }: any) => (++n > 10 ? { data: null, error: { context: { json: async () => ({ error: "Not set up yet." }) } } } : { data: rec(body.book), error: null }));
    await keepVersion("nasb95");
    const s = await shelf("nasb95"); expect(s.problem).toBe("Not set up yet."); expect(s.books).toBeGreaterThan(5); expect(s.books).toBeLessThan(66);
    invoke.mockClear(); invoke.mockImplementation(async (_: string, { body }: any) => ({ data: rec(body.book), error: null }));
    await keepVersion("nasb95"); expect((await shelf("nasb95")).books).toBe(66); expect(invoke).toHaveBeenCalledTimes(66 - s.books);
  });
});
