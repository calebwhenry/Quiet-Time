import { describe, expect, it } from "vitest";
import { findPeople, type NameIndex } from "./people";

describe("verse-local identities", () => {
  const index: NameIndex = {
    1011026: [["Abram", [1]]],
    1025026: [["Jacob", [2]]],
    40001016: [["Jacob", [3]], ["Mary",[4,5]]],
    40001001: [["Jesus",[6]],["Jesus Christ",[6]]],
  };
  it("distinguishes namesakes and preserves ambiguous candidates", () => {
    expect(findPeople("Jacob",1025026,index)[0].ids).toEqual([2]);
    expect(findPeople("Jacob",40001016,index)[0].ids).toEqual([3]);
    expect(findPeople("Mary",40001016,index)[0].ids).toEqual([4,5]);
    expect(findPeople("Jacob",1011026,index)).toEqual([]);
  });
  it("keeps text offsets and ignores embedded names", () => {
    expect(findPeople("XJacob Jacob’s Jacobson",1025026,index)).toEqual([{start:7,end:12,ids:[2]}]);
    expect(findPeople("Jesus Christ",40001001,index)).toEqual([{start:0,end:12,ids:[6]}]);
  });
});
