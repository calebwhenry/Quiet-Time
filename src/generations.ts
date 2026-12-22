import type { Data } from "./record";
import type { Lineage } from "./lineage";
import { descentKinds } from "./lineage";

export const rowHeight = 148;
export const spacing = 166;
type Point = { x:number; y:number };

// Independent, monotone axes keep every generation perfectly horizontal. The
// linear term leaves an unbounded tail, so very wide families remain pannable.
export function treeLens(w:number,h:number,zoom:number,amount:number,stretch=1) {
  const axis=(span:number,strength:number)=>{
    const radius=Math.max(30,span*.22);
    const k=amount*strength, base=1-.63*amount;
    const project=(v:number)=>base*v+k*radius*Math.atan(v/radius);
    const inverse=(v:number)=>{
      let x=Math.abs(v)/base;
      for(let i=0;i<8;i++){
        const slope=base+k/(1+(x/radius)**2);
        x=Math.max(0,x-(project(x)-Math.abs(v))/slope);
      }
      return Math.sign(v)*x/zoom;
    };
    return {project,inverse};
  };
  const x=axis(w,1.67),y=axis(h,1.22);
  return {x:x.project,y:(dy:number)=>y.project(dy*stretch),inverse:(a:number,b:number)=>({x:x.inverse(a),y:y.inverse(b)/stretch})};
}

// Only the edges supply ancestry. The setting supplies a broad band for
// records without a continuous chain. Never join identities by display name.
function era(setting:string,first:number):[number,number] {
  if(setting.includes("before the Flood"))return [1,9];
  if(setting.includes("Patriarchs"))return [11,26];
  if(setting.includes("Egypt and Wilderness"))return [26,31];
  if(setting.includes("before Israel"))return [30,34];
  if(setting.includes("United Monarchy"))return [34,37];
  if(setting.includes("Divided Monarchy"))return [37,54];
  if(setting.includes("Exile and Return"))return [55,65];
  if(setting.includes("New Testament")||first>=40000000)return [76,77];
  return first<2000000?[10,25]:first<10000000?[26,35]:[36,60];
}

export function generations(db:Data){
  const {people,links}=db;
  const parents=people.map(()=>[] as number[]),children=people.map(()=>[] as number[]);
  const peers=people.map(()=>[] as number[]);
  const edges:number[]=[];
  links.forEach(({a,b,kind},i)=>{
    if(descentKinds.has(kind)){
      parents[b].push(a); children[a].push(b); edges.push(i);
    }else if(["partner","co-parent","sibling","half-sibling"].includes(kind)){
      peers[a].push(b); peers[b].push(a);
    }
  });
  const ids=people.map((_,i)=>i);
  const degree=parents.map(p=>p.length), order=ids.filter(i=>!degree[i]);
  const low=ids.map(()=>0);
  for(const i of order)for(const j of children[i]){
    low[j]=Math.max(low[j],low[i]+1);
    if(!--degree[j])order.push(j);
  }
  if(order.length!==ids.length)throw Error("Cycle in directional genealogy");
  const spine=new Set(db.luke.map(([id])=>id));
  const last=Math.max(...low);
  const high=ids.map(()=>last);
  const reverse=[...order].reverse();
  // The longest paths through the shared Gospel anchors reserve enough
  // room for both sequences, even where one account omits generations.
  for(const i of reverse){
    for(const j of children[i])high[i]=Math.min(high[i],high[j]-1);
  }
  const level=low.slice();
  const placed=new Set<number>();
  for(const i of order)if(low[i]===high[i])placed.add(i);
  for(const [id] of db.luke){level[id]=low[id];placed.add(id);}
  // Position people between known adjacent generations where possible.
  // Wives, siblings and co-parents help align branches with different lengths.
  const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  for(let step=0;step<last;step++){
    const additions:number[]=[];
    for(const i of order){
      if(placed.has(i))continue;
      const near=[...parents[i].filter(j=>placed.has(j)).map(j=>level[j]+1),
        ...children[i].filter(j=>placed.has(j)).map(j=>level[j]-1),
        ...peers[i].filter(j=>placed.has(j)).map(j=>level[j])];
      if(!near.length)continue;
      level[i]=Math.max(low[i],Math.min(high[i],median(near)));
      additions.push(i);
    }
    if(!additions.length)break;
    for(const i of additions)placed.add(i);
  }
  const connected=new Set(placed);
  // Keep disconnected households together and distribute them across the
  // appropriate band in reference order, without creating synthetic edges.
  const groups:number[][]=[];
  for(const i of ids)if(!placed.has(i)){
    const group=[i]; placed.add(i);
    for(const j of group)for(const k of [...peers[j],...parents[j],...children[j]]){
      if(!placed.has(k)){placed.add(k);group.push(k);}
    }
    groups.push(group);
  }
  const first=(g:number[])=>Math.min(...g.map(i=>people[i].verses[0]));
  groups.sort((a,b)=>first(a)-first(b));
  const loads=Array(last+1).fill(0);
  for(const i of connected)loads[level[i]]++;
  for(const g of groups){
    const [a,b]=era(people[g[0]].setting??"",first(g));
    const depth=Math.max(...g.map(i=>low[i]));
    const end=Math.min(last-depth,Math.max(a,b-depth));
    let start=Math.min(a,end);
    for(let n=start+1;n<=end;n++)if(loads[n]<loads[start])start=n;
    for(const i of g){level[i]=start+low[i]; loads[level[i]]++;}
  }
  for(const i of order)for(const j of parents[i])level[i]=Math.max(level[i],level[j]+1);
  const rows=Array.from({length:last+1},()=>[] as number[]);
  for(const i of ids)rows[level[i]].push(i);
  const rank=ids.map(i=>people[i].verses[0]);
  const x=ids.map(()=>0);
  const branch=new Set(db.matthew.map(([i])=>i));
  // Alternate downward and upward ordering sweeps. Pack the disconnected
  // families along the margins, keeping the Luke sequence down the middle.
  const arrange=(row:number[],down:boolean)=>{
    const score=new Map<number,number>();
    for(const i of row){
      const adj=down?parents[i]:children[i];
      const xs=adj.map(j=>x[j]);
      if(!xs.length)for(const j of peers[i])xs.push(x[j]);
      score.set(i,spine.has(i)?0:branch.has(i)?1:(xs.length?median(xs)*.78+x[i]*.22:x[i]));
    }
    row.sort((a,b)=>score.get(a)!-score.get(b)!||rank[a]-rank[b]||a-b);
    const center=row.findIndex(i=>spine.has(i));
    const offset=center>=0?Math.floor((row.length-1)/2):(row.length-1)/2;
    if(center>=0)row.splice(offset,0,row.splice(center,1)[0]);
    row.forEach((i,n)=>{x[i]=n-offset;});
  };
  const central=rows.map(row=>row.filter(i=>connected.has(i)));
  for(const row of central)row.sort((a,b)=>rank[a]-rank[b]).forEach((i,n)=>x[i]=n-(row.length-1)/2);
  for(let n=0;n<6;n++){
    for(const row of central)arrange(row,true);
    for(let j=central.length-1;j>=0;j--)arrange(central[j],false);
  }
  // Keep the central household legible where several clans share a row.
  // Sort the nearest partners and children around the anchor, preserving
  // the order of the other branches. Use an integer grid for jump gutters.
  for(const row of central){
    const anchor=row.find(i=>spine.has(i));
    const offset=Math.floor((row.length-1)/2);
    if(anchor!=null){
      const priority=(i:number)=>{
        if(i===anchor)return 0;
        if(people[i].portrait!=null)return 1;
        if(branch.has(i))return 2;
        if(parents[i].some(j=>spine.has(j))||children[i].some(j=>spine.has(j)))return 3;
        return 4;
      };
      const near=row.filter(i=>priority(i)<4).sort((a,b)=>priority(a)-priority(b)||Math.abs(x[a])-Math.abs(x[b]));
      const slots=row.map((_,i)=>i).sort((a,b)=>Math.abs(a-offset)-Math.abs(b-offset));
      const reserved=new Map(near.map((i,n)=>[slots[n],i]));
      const others=row.filter(i=>priority(i)===4);
      let cursor=0;
      for(let i=0;i<row.length;i++)row[i]=reserved.get(i)??others[cursor++];
    }
    row.forEach((i,n)=>x[i]=n-offset);
  }
  const margins=rows.map(()=>[0,0]);
  for(const g of groups){
    const y=level[g[0]],side=margins[y][0]>margins[y][1]?1:0;
    for(const i of g){
      const j=level[i],near=central[j];
      const edge=near.length?x[near[side?near.length-1:0]]:0;
      x[i]=edge+(side?1:-1)*(2+margins[j][side]++);
    }
  }
  for(const row of rows)row.sort((a,b)=>x[a]-x[b]);
  function positions(filter:Lineage|null){
    const points:Point[]=level.map((n,i)=>({x:x[i]*spacing,y:n*rowHeight}));
    if(filter)for(const row of rows){
      const members=row.filter(i=>filter.ids.has(i));
      const anchor=members.findIndex(i=>spine.has(i));
      const center=anchor<0?Math.floor((members.length-1)/2):anchor;
      members.forEach((i,n)=>points[i].x=(n-center)*spacing);
    }
    return points;
  }
  return {positions,edges,level,spine,branch};
}
