import type { Data } from "./record";
import type { Lineage } from "./lineage";
import { type generations, treeLens, rowHeight, spacing } from "./generations";

type Node = {x:number;y:number;id:number;sx:number;sy:number;r:number;score:number};
type Hit = {id:number;x:number;y:number;w:number;h:number};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const serif='"Source Serif 4 Variable", Georgia, serif';

export function paintTree(ctx:CanvasRenderingContext2D,db:Data,tree:ReturnType<typeof generations>,
  points:Node[],active:Node[],filter:Lineage|null,view:{x:number;y:number;zoom:number},
  w:number,h:number,power:number,selected:number,hover:number,hits:Hit[],sprite:HTMLImageElement,dark:boolean,stretch:number){
  const {people,links}=db;
  const {zoom}=view;
  const lens=treeLens(w,h,zoom,power,stretch);
  const paper=dark?"#141821":"#f8f5ee", ink=dark?"#f6ebd7":"#312d28";
  const panel=dark?"#222833":"#fffdf8", accent=dark?"#ecbb81":"#9a562b";
  const rule=dark?"#a8a097":"#92816a", muted=dark?"#b8ad97":"#806e58";
  const focus=hover>=0?hover:selected;
  const visible:Node[]=[];
  const tones:Record<string,string>=dark?
    {Levi:"#8ac1ac",Benjamin:"#a7bcea",Judah:"#e6b585",Ephraim:"#79bbc4",Manasseh:"#b9a1d5"}:
    {Levi:"#448370",Benjamin:"#596f9a",Judah:"#ae7142",Ephraim:"#387c8a",Manasseh:"#89729e"};
  let nearest=selected,min=Infinity;
  hits.length=0;
  ctx.globalAlpha=1;ctx.fillStyle=paper;ctx.fillRect(0,0,w,h);
  ctx.lineCap="round";ctx.lineJoin="round";
  const lines=new Set<number>();
  for(const p of active){
    const dx=(p.x-view.x)*zoom,dy=(p.y-view.y)*zoom;
    p.sx=w/2+lens.x(dx);p.sy=h/2+lens.y(dy);
    const dist=(p.sx-w/2)**2+(p.sy-h/2)**2;
    if(dist<min){nearest=p.id;min=dist;}
    if(p.sy< -90||p.sy>h+90)continue;
    lines.add(p.sy);
    if(p.sx< -180||p.sx>w+180)continue;
    // Use the smaller neighbour gap so expanding text never eats the next cell.
    const gx=lens.x(Math.abs(dx)+spacing*zoom)-lens.x(Math.abs(dx));
    const gy=lens.y(Math.abs(dy)+rowHeight*zoom)-lens.y(Math.abs(dy));
    p.r=Math.min(gx/152,gy/106,1.54);
    const person=people[p.id];
    p.score=(p.id===focus?100:0)+(person.portrait!=null?25:0)+Math.log2(person.verses.length+1);
    visible.push(p);
  }
  if(zoom>.15){
    ctx.globalAlpha=.11;ctx.strokeStyle=rule;ctx.lineWidth=1;
    ctx.setLineDash([1,6]);ctx.beginPath();
    for(const y of lines){ctx.moveTo(0,y);ctx.lineTo(w,y);}
    ctx.stroke();ctx.setLineDash([]);
  }
  // Give each parent's children a common horizontal rail. Move the turns
  // for longer jumps into the gutter between columns.
  const batches=new Map<number,number[]>();
  const direct=new Set<number>();
  for(const i of tree.edges){
    if(filter&&!filter.edges.has(i))continue;
    const {a,b,kind,status}=links[i],p=points[a],q=points[b];
    const lit=a===focus||b===focus;
    if(lit)direct.add(a===focus?b:a);
    if(p.sy>h||q.sy<0||Math.max(p.sx,q.sx)<-40||Math.min(p.sx,q.sx)>w+40)continue;
    // Do not cover a whole row with rails whose two ends are both offscreen.
    if(!lit&&Math.min(p.sx,q.sx)<-80&&Math.max(p.sx,q.sx)>w+80)continue;
    const style=status!=="cited"?2:kind==="parent"||kind==="lineage"?0:1;
    const gospel=(tree.spine.has(a)&&tree.spine.has(b))||(tree.branch.has(a)&&tree.branch.has(b));
    const batch=style+(lit?9:gospel?6:Math.abs(q.sx-p.sx)<w*.5?3:0);
    if(!batches.has(batch))batches.set(batch,[]);
    batches.get(batch)!.push(i);
  }
  for(const [key,indices] of [...batches].sort(([a],[b])=>a-b)){
    const lit=key>=9,major=key>=6;
    ctx.globalAlpha=lit?.96:major?.66:key<3?.16:zoom<.14?.23:.42;
    ctx.strokeStyle=major?accent:rule;
    ctx.lineWidth=lit?1.8:major?1.4:zoom<.14?.65:1;
    ctx.setLineDash(key%3===2?[4,4]:key%3===1?[1,4]:[]);
    ctx.beginPath();
    for(const i of indices){
      const {a,b}=links[i],p=points[a],q=points[b];
      const x=p.sx,y=p.sy,u=q.sx,v=q.sy;
      ctx.moveTo(x,y);
      if(Math.abs(x-u)<1&&tree.level[b]-tree.level[a]===1){ctx.lineTo(u,v);continue;}
      const turn=(from:number,to:number,my:number,span:number)=>{
        const s=Math.sign(to-from),r=Math.min(12,Math.abs(to-from)*.5,span*.22);
        ctx.lineTo(from,my-r);ctx.quadraticCurveTo(from,my,from+s*r,my);
        ctx.lineTo(to-s*r,my);ctx.quadraticCurveTo(to,my,to,my+r);
      };
      if(tree.level[b]-tree.level[a]>1){
        const gutter=w/2+lens.x((p.x-view.x+spacing/2)*zoom);
        const first=h/2+lens.y((p.y-view.y+rowHeight*.5)*zoom);
        const end=h/2+lens.y((q.y-view.y-rowHeight*.5)*zoom);
        turn(x,gutter,first,first-y);turn(gutter,u,end,v-end);
      }else turn(x,u,(y+v)/2+(a%5-2)*Math.min(2,(v-y)*.022),v-y);
      ctx.lineTo(u,v);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);ctx.globalAlpha=1;
  ctx.textAlign="center";ctx.textBaseline="middle";
  const occupied:Hit[]=[];
  const collision=(box:Hit)=>occupied.some(b=>Math.abs(box.x-b.x)<(box.w+b.w)/2+3&&Math.abs(box.y-b.y)<(box.h+b.h)/2+2);
  const disk=(x:number,y:number,r:number)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);};
  visible.sort((a,b)=>a.score-b.score);
  const labels:Node[]=[];
  for(const p of visible){
    const {sx:x,sy:y,id,r:k}=p;
    const person=people[id],tile=person.portrait;
    const lit=id===focus,close=direct.has(id);
    const tone=tones[person.group.replace("Tribe of ","")]??rule;
    const font=Math.max(11,Math.min(29,18*k));
    const tiny=k<(tile!=null?.38:.46);
    if(tiny){
      const r=lit?4.5:tile!=null?3.2:clamp(k*5,1,2.5);
      ctx.fillStyle=lit||tile!=null?accent:tree.spine.has(id)?muted:tone;
      ctx.globalAlpha=lit||tile!=null?1:.67;
      disk(x,y,r);ctx.fill();
      hits.push({id,x,y,w:Math.max(7,r*3),h:Math.max(7,r*3)});
      if(lit||tile!=null||k>.4&&close)labels.push(p);
      continue;
    }
    ctx.globalAlpha=1;
    ctx.font=(lit||tile!=null?"600 ":"400 ")+font+"px "+serif;
    const width=clamp(ctx.measureText(person.name).width+28*k,80*k,138*k);
    const height=36*k;
    const cy=tile!=null?y+24*k:y;
    const box={x,y,w:width,h:tile!=null?88*k:height,id};
    hits.push({...box,w:Math.max(width,32),h:Math.max(box.h,32)});occupied.push(box);
    ctx.beginPath();ctx.roundRect(x-width/2,cy-height/2,width,height,height/2);
    if(lit||tile!=null){
      ctx.shadowColor=dark?"#0006":"#63371922";ctx.shadowBlur=9*k;ctx.shadowOffsetY=3*k;
    }
    ctx.fillStyle=lit?(dark?"#e4b781":"#834823"):panel;ctx.fill();
    ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.shadowColor="transparent";
    ctx.strokeStyle=lit||close||tile!=null?accent:tone;
    ctx.lineWidth=lit?1.65:close?1.25:.85;ctx.globalAlpha=lit||close?1:.56;ctx.stroke();
    ctx.globalAlpha=1;
    if(close&&k>.6&&tile==null){
      disk(x,cy+(p.y<points[focus].y?1:-1)*height/2,2.25);ctx.fillStyle=accent;ctx.fill();
    }
    if(tile!=null){
      const r=k*24,center=y-18*k;
      disk(x,center,r+3*k);ctx.fillStyle=paper;ctx.fill();
      ctx.strokeStyle=accent;ctx.lineWidth=lit?2:1;ctx.stroke();
      disk(x,center,r);ctx.fillStyle=muted;ctx.fill();
      if(sprite.naturalWidth){
        const size=sprite.naturalWidth/4;
        ctx.save();ctx.clip();ctx.drawImage(sprite,tile%4*size,Math.floor(tile/4)*size,size,size,x-r,center-r,2*r,2*r);ctx.restore();
      }
    }
    ctx.fillStyle=lit?(dark?"#261e16":"#fffaf1"):ink;
    ctx.fillText(person.name,x,cy+1,width-14*k);
  }
  for(const {id,sx:x,sy:y} of labels.reverse()){
    const name=people[id].name;
    ctx.font="600 "+(id===focus?15:12)+"px "+serif;
    const width=ctx.measureText(name).width+10;
    const box={x:clamp(x+width/2+8,width/2,w-width/2),y,w:width,h:19,id};
    if(collision(box)||y<5||y>h-5)continue;
    hits.push(box);occupied.push(box);
    ctx.globalAlpha=.95;ctx.fillStyle=paper;ctx.beginPath();ctx.roundRect(box.x-width/2,y-9,width,18,6);ctx.fill();
    ctx.fillStyle=id===focus?accent:ink;ctx.fillText(name,box.x,y+1);
  }
  if(min>Math.max(w,h)**2*.34&&!visible.some(p=>p.sx>0&&p.sx<w&&p.sy>0&&p.sy<h)){
    const p=points[nearest];
    const index=Math.round(Math.atan2(p.sy-h/2,p.sx-w/2)*4/Math.PI);
    ctx.fillStyle=ink;ctx.font="16px "+serif;
    ctx.fillText(people[nearest].name+"  "+["→","↘","↓","↙","←","↖","↑","↗"][(index+8)%8],w/2,h/2);
    hits.push({x:w/2,y:h/2,w:180,h:44,id:nearest});
  }
  ctx.globalAlpha=1;
  return nearest;
}
