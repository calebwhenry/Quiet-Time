// Generate stable coordinates offline. No force simulation runs in the reader.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
const file = "public/people/record.json.gz";
const db = JSON.parse(gunzipSync(readFileSync(file)));
const { people, links } = db;
const neighbours = people.map(() => []);
for (const {a,b} of links) {
  neighbours[a].push(b);
  neighbours[b].push(a);
}
const seen = new Set(), sets = [];
for (let i=0; i<people.length; ++i) {
  if (seen.has(i)) continue;
  const ids = [i];
  seen.add(i);
  for (const j of ids) for (const k of neighbours[j]) {
    if (!seen.has(k)) { ids.push(k); seen.add(k); }
  }
  sets.push(ids);
}
sets.sort((a,b)=>b.length-a.length);
let seed=4731;
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
const nodes = people.map((person,id)=>({id,x:0,y:0,vx:0,vy:0,zone:0,
  size:person.portrait!=null ? 1.55 : neighbours[id].length>10 ? 1.26 : 1}));
const zones=[
  ["Family lines",0,0,0],["Pentateuch",5,-42,-20],["Joshua – Kings",12,-6,-46],
  ["Chronicles",14,49,-19],["Ezra – Esther",17,44,32],
  ["Job – Malachi",39,-3,43],["New Testament",66,-45,16]
];
const groups=zones.map(()=>[]);
for (const ids of sets) {
  const book=Math.min(...ids.map(i=>Math.floor(people[i].verses[0]/1000000)));
  const z=ids===sets[0]?0:zones.findIndex(zone=>book<=zone[1]);
  const angle=random()*2*Math.PI, r=random()*12;
  for (const i of ids) {
    const n=nodes[i];
    n.zone=z;
    n.x=r*Math.cos(angle)+random()*2;
    n.y=r*Math.sin(angle)+random()*2;
    groups[z].push(n);
  }
}
// Parent links pull downward. Limit the attraction of sibling cliques so they
// don't swallow their parents. Separate very close nodes even after cooling.
for (const [z,group] of groups.entries()) {
  const edges=links.filter(e=>nodes[e.a].zone===z);
  const size=Math.sqrt(group.length);
  const ticks=z===0?2800:900;
  for(let t=0;t<ticks;t++) {
    const grid=new Map();
    const cooling=Math.min(1,(ticks-t)/240);
    for(const n of group){
      const cell=Math.floor(n.x/4)*1024+Math.floor(n.y/4);
      n.vx-=n.x*.013/size*cooling;
      n.vy-=n.y*.016/size*cooling;
      for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++){
        const list=grid.get(cell+i*1024+j);
        if(!list) continue;
        for(const m of list){
          const dx=n.x-m.x,dy=n.y-m.y,d2=dx*dx+dy*dy;
          if(d2>16) continue;
          const d=Math.sqrt(d2)||.0001;
          const gap=(n.size+m.size)*.5;
          const f=(.22*Math.max(gap-d,0)+.022*cooling*(4-d)/(d2+.35))/d;
          n.vx+=dx*f; n.vy+=dy*f; m.vx-=dx*f; m.vy-=dy*f;
        }
      }
      if(!grid.has(cell))grid.set(cell,[]);
      grid.get(cell).push(n);
    }
    for(const {a,b,kind,status} of edges) {
      const n=nodes[a],m=nodes[b],dx=m.x-n.x,dy=m.y-n.y;
      const down=["parent","lineage","ancestor","household","adoption"].includes(kind);
      const sibling=kind.includes("sibling");
      const force=cooling*(sibling ? .009/Math.sqrt(neighbours[a].length) : status==="cited"?.097:.052);
      const fx=force*dx, fy=force*(dy-(down?1.45:0));
      n.vx+=fx; n.vy+=fy; m.vx-=fx; m.vy-=fy;
    }
    for(const n of group){
      n.x+=Math.max(-.65,Math.min(.65,n.vx)); n.y+=Math.max(-.65,Math.min(.65,n.vy));
      n.vx*=.64; n.vy*=.64;
    }
  }
  const [, ,cx,cy]=zones[z];
  for(const n of group){ n.x+=cx; n.y+=cy; }
}
db.layout=nodes.map(n=>[Math.round(n.x*125),Math.round(n.y*100),n.zone]);
db.regions=zones.map(([name,,x,y],i)=>[name,x*125,y*100,groups[i].length]);
writeFileSync(file,gzipSync(JSON.stringify(db),{level:9,mtime:0}));
