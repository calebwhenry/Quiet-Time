import { describe, expect, it } from "vitest";
import { generations, treeLens } from "./generations";
import { isolateLineage } from "./lineage";
import type { Data } from "./record";

describe("vertical family tree",()=>{
  it("preserves horizontal rows and pointer anchors at every scale",()=>{
    for(const [w,h] of [[1440,900],[820,1180],[390,844],[320,650]]){
      for(const z of [.02,.12,.65,1.8,3.5])for(const k of [0,.4,1]){
        const lens=treeLens(w,h,z,k,z<.1?2:1);
        let prev=-Infinity;
        for(let x=-w/2;x<=w/2;x+=26){
          const p=lens.inverse(x,h*.37);
          expect(p.x).toBeGreaterThan(prev);
          expect(lens.x(p.x*z)).toBeCloseTo(x,4);
          expect(lens.y(p.y*z)).toBeCloseTo(h*.37,4);
          prev=p.x;
        }
      }
    }
  });

  it("orders both family paths, preserves namesakes and compacts a filtered row",()=>{
    const people=["Adam","Seth","Joseph","Joseph","Jesus","Other","Other"].map((name,i)=>({
      name,key:String(i),aliases:[],group:"",sex:"Male",bio:"",verses:[1001001],
    }));
    const db:Data={people,layout:[],regions:[],luke:[[4,1],[2,1],[1,1],[0,1]],matthew:[[1,1],[3,1],[4,1]],
      links:[[0,1],[1,2],[1,3],[2,4],[3,4],[1,5]].map(([a,b])=>({
        a,b,kind:b===4?"household":"parent",refs:[1001001],status:"cited",note:"",
      }))};
    const g=generations(db);
    const points=g.positions(null);
    expect(new Set(points.map(p=>p.x+","+p.y)).size).toBe(people.length);
    for(const {a,b} of db.links)expect(points[b].y).toBeGreaterThan(points[a].y);
    expect(points[2].y).toBe(points[3].y);
    expect(points[2].x).not.toBe(points[3].x);
    const family=isolateLineage(db,2);
    const compact=g.positions(family);
    expect([...family.ids].every(i=>compact[i].x===0)).toBe(true);
  });
});
