import { describe, expect, it } from "vitest";
import { isolateLineage } from "./lineage";
import type { Data } from "./record";
const graph = (rows:[number,number,string][]) => ({
  people:Array.from({length:10},(_,i)=>({key:String(i),name:String(i),bio:"",aliases:[],group:"",verses:[1001001],sex:"Male"})),
  links:rows.map(([a,b,kind])=>({a,b,kind,refs:[1001001],note:"",status:"cited" as const})),
}) satisfies Pick<Data,"people"|"links">;
describe("isolated lineage",()=>{
  it("walks up and down without turning toward collateral relatives",()=>{
    const db=graph([[0,1,"parent"],[1,2,"parent"],[1,3,"parent"],[2,4,"parent"],[5,4,"parent"],[4,6,"lineage"],[2,5,"partner"],[2,3,"sibling"],[6,7,"household"],[7,8,"adoption"]]);
    const result=isolateLineage(db,2);
    expect([...result.ancestors].sort()).toEqual([0,1]);
    expect([...result.descendants].sort()).toEqual([4,6,7,8]);
    expect([...result.ids].sort()).toEqual([0,1,2,4,6,7,8]);
    expect([...result.edges].sort()).toEqual([0,1,3,5,8,9]);
  });
  it("terminates even when source data has a cycle; keeps a lone root",()=>{
    expect(isolateLineage(graph([[1,2,"parent"],[2,1,"ancestor"]]),1).ids.size).toBe(2);
    expect([...isolateLineage(graph([]),9).ids]).toEqual([9]);
  });
});
