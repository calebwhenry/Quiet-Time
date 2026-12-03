import { describe, it, expect, vi } from "vitest";
vi.mock("./supabase", () => ({ sb: {} }));
vi.mock("./store", () => ({ pullDocs: async () => {} }));
import { md } from "./assistant";

describe("assistant markdown", () => {
  it("renders paragraphs, emphasis and lists", () => {
    expect(md("A **bold** and *quiet* word.\n\n- one\n- two")).toBe("<p>A <strong>bold</strong> and <em>quiet</em> word.</p><ul><li>one</li><li>two</li></ul>");
  });
  it("escapes HTML from the model", () => {
    expect(md("<img src=x onerror=alert(1)>")).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
  });
});
