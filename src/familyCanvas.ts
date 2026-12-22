import { generations, treeLens } from "./generations";
import { paintTree } from "./treePainter";
import { h } from "./ui";
import type { Data } from "./record";
import type { Lineage } from "./lineage";

type Point = { x:number; y:number };
type View = Point & { zoom:number };
type Hit = Point & { w:number; h:number; id:number };
const clamp = (v:number,min:number,max:number) => Math.min(max,Math.max(min,v));
const smooth = (x:number) => { const t=clamp(x,0,1); return t*t*(3-2*t); };
const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y);
const mid = (a:Point,b:Point) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

// A radial mapping with strictly positive derivative. It fades to the identity
// in the overview so even the outermost records are inside the viewport.
export function lens(width:number,height:number,zoom:number,amount=1) {
  const radius=Math.min(width,height)*.36;
  const power=1.85*amount*smooth((zoom-.085)/.22);
  const scale=(r2:number)=>1+power/(1+r2/(radius*radius));
  function inverse(dx:number,dy:number) {
    const d=Math.hypot(dx,dy);
    if (!d || !power) return {x:dx/zoom,y:dy/zoom};
    let lo=0,hi=d;
    for(let i=0;i<24;i++) {
      const r=(lo+hi)/2;
      if (r*scale(r*r)<d) lo=r; else hi=r;
    }
    const factor=(lo+hi)/(2*d*zoom);
    return {x:dx*factor,y:dy*factor};
  }
  return {scale,inverse};
}

export function familyCanvas(host:HTMLElement, db:Data, initial:number, pick:(id:number)=>void, hide:()=>void) {
  const {people,layout,links,regions}=db;
  const canvas=h("canvas",{tabindex:0,role:"application","aria-label":"Family map. Arrow keys move, plus and minus zoom, zero shows all, Enter opens the nearest person. You can also search for a name."});
  const ctx=canvas.getContext("2d")!;
  const sprite=new Image();
  const neighbours=people.map(()=>new Set<number>());
  for(const {a,b} of links) { neighbours[a].add(b); neighbours[b].add(a); }
  const weight=people.map((p,i)=>Math.log2(p.verses.length+1)*.9 + Math.min(3,neighbours[i].size*.24)+(p.portrait!=null?10:0));
  const points=layout.map(([x,y,z],id)=>({x,y,z,id,sx:0,sy:0,r:0,importance:0,score:0,emphasis:0}));
  const xs=points.map(p=>p.x), ys=points.map(p=>p.y);
  let left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  let center={x:(left+right)/2,y:(top+bottom)/2};
  const regionTop=regions.map((_,z)=>Math.min(...points.filter(p=>p.z===z).map(p=>p.y)));
  const byTribe:Record<string,number>={Judah:0,Levi:2,Benjamin:3,Manasseh:5,Asher:4,Reuben:1,Ephraim:6};
  const tint=people.map((p,i)=>points[i].z || (byTribe[p.group.replace("Tribe of ","")]??0));
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let w=0,ht=0,dpr=1,fit=.02,selected=initial,hover=-1,nearest=initial;
  let amount=1,desired=1,all=false,frame=0,last=0,dead=false;
  let view:View={x:points[initial].x,y:points[initial].y,zoom:.6};
  let flight:{from:View;to:View;start:number;ms:number;arc:number}|null=null;
  let wheel:{at:Point;target:number}|null=null;
  let vx=0,vy=0;
  const hits:Hit[]=[];
  const hands=new Map<number,Point>();
  let tap:Point|null=null, movedAt=0;
  const fades=new Float32Array(points.length);
  let fresh=true;
  const control=(text:string,title:string,action:()=>void)=>h("button",{type:"button",title,"aria-label":title,onclick:action},text);
  const overview=control("View all","View all "+people.length.toLocaleString()+" records",()=>go(overviewView(),true));
  const refocus=control("◎","Return to selected person",()=>focus(selected));
  const changeLens=control("Lens","Toggle center magnification",()=>{
    stop(); desired=desired?0:1;changeLens.setAttribute("aria-pressed",String(!!desired)); request();
  });
  changeLens.setAttribute("aria-pressed","true");
  const zoomLabel=h("output",{"aria-label":"Map zoom"});
  const tools=h("div",{class:"gr-tools"},overview,refocus,changeLens,
    control("−","Zoom out",()=>zoomBy(.68)),zoomLabel,control("+","Zoom in",()=>zoomBy(1.47)));
  const mini=h("canvas",{class:"gr-mini",width:300,height:214,title:"Jump to a region", "aria-hidden":"true"});
  const mapCtx=mini.getContext("2d")!;
  let miniScale=Math.min(272/(right-left),186/(bottom-top));
  let filter:Lineage|null=null;
  let tree:ReturnType<typeof generations>|undefined;
  let vertical=false;
  let previous:{view:View;selected:number;all:boolean;filter:Lineage|null}|undefined;
  let active=points;
  const count=h("span",{class:"gr-count"},people.length.toLocaleString()+" records");
  host.append(canvas,tools,count,mini);
  mini.onclick=e=>{
    const rect=mini.getBoundingClientRect();
    go({x:center.x+((e.clientX-rect.left)*300/rect.width-150)/miniScale,
      y:center.y+((e.clientY-rect.top)*214/rect.height-107)/miniScale,zoom:Math.max(view.zoom,.28)});
  };
  function locator(colors:string[],ink:string) {
    mini.hidden=w<700||ht<485||view.zoom<.12;
    if(mini.hidden)return;
    mapCtx.clearRect(0,0,300,214);
    mapCtx.globalAlpha=.46;
    for(const p of active){
      mapCtx.fillStyle=colors[p.z];
      mapCtx.fillRect(150+(p.x-center.x)*miniScale,107+(p.y-center.y)*miniScale,2,2);
    }
    const corner=offset({x:w,y:ht});
    const a=Math.max(5,corner.x*miniScale), b=Math.max(4,corner.y*miniScale);
    mapCtx.globalAlpha=1;mapCtx.strokeStyle=ink;mapCtx.lineWidth=2.5;
    mapCtx.strokeRect(150+(view.x-center.x)*miniScale-a,107+(view.y-center.y)*miniScale-b,2*a,2*b);
  }

  function overviewView(){return {...center,zoom:fit};}
  function resize(){
    if(!host.isConnected){destroy();return;}
    const width=host.clientWidth,height=host.clientHeight;
    if (!width || !height) return;
    const first=!w;
    w=width;ht=height;
    dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(6200000/(w*ht)));
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(ht*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    fit=Math.max(.002,Math.min(.85,(w-42)/Math.max(130,right-left),Math.max(28,ht-(vertical?132:82))/Math.max(130,bottom-top)));
    if (all) { view=overviewView(); flight=null; }
    if(first) view.zoom=normal();
    fresh=true;request();
  }
  function normal(){return Math.max(fit,vertical?clamp(w/1670,.54,.72):clamp(Math.min(w,ht)/1140,.32,.65));}
  function stop(){flight=null;wheel=null;vx=vy=0;all=false;}
  function request(){if(!frame&&!dead) frame=requestAnimationFrame(tick);}
  function go(to:View,overviewMode=false){
    stop();all=overviewMode;
    const apart=distance(view,to)*Math.min(view.zoom,to.zoom)/Math.max(1,Math.min(w,ht));
    const arc=overviewMode||view.zoom<.12?0:Math.max(0,Math.log(apart/1.2));
    if(reduced.matches){view=to;fresh=true;}
    else flight={from:{...view},to,start:performance.now(),ms:clamp(320+apart*70,350,920),arc};
    request();
  }
  function arrange(){
    const positions=vertical?tree!.positions(filter):null;
    points.forEach((p,i)=>{
      p.x=positions?.[i].x??layout[i][0];p.y=positions?.[i].y??layout[i][1];
    });
    const visibleIds=filter?.ids;
    active=visibleIds?points.filter(p=>visibleIds.has(p.id)):points;
    const xx=active.map(p=>p.x),yy=active.map(p=>p.y);
    left=Math.min(...xx);right=Math.max(...xx);top=Math.min(...yy);bottom=Math.max(...yy);
    center={x:(left+right)/2,y:(top+bottom)/2};
    miniScale=Math.min(272/Math.max(1,right-left),186/Math.max(1,bottom-top));
    nearest=selected; hover=-1; hits.length=0; fades.fill(0);
    hands.clear();tap=null;stop();resize();
  }
  function setTree(on:boolean){
    if(vertical===on)return;
    const restore=previous;
    previous={view:{...view},selected,all,filter};
    vertical=on;
    if(on)tree??=generations(db);
    arrange();
    canvas.setAttribute("aria-label",(on?"Generational tree":"Family map")+". Arrow keys move, plus and minus zoom, zero fits the view, Enter opens the nearest person.");
    if(restore&&restore.selected===selected&&restore.filter===filter){
      all=restore.all;view=all?overviewView():{...restore.view,zoom:Math.max(restore.view.zoom,fit)};
    }else if(previous.all){
      all=true;view=overviewView();
    }else view={x:points[selected].x,y:points[selected].y,zoom:normal()};
    request();
  }
  function setLineage(next:Lineage|null){
    filter=next;selected=next?.root??selected;arrange();
    overview.textContent=next?"Fit lineage":"View all";
    overview.setAttribute("aria-label",next?"Fit isolated lineage":"View all "+people.length.toLocaleString()+" records");
    count.textContent=active.length.toLocaleString()+" records";
    go(overviewView(),true);
  }
  function focus(id:number) {
    selected=id; hover=-1;
    go({x:points[id].x,y:points[id].y,zoom:clamp(view.zoom,normal(),1.1)});
  }
  // Tall displays can use their full height at fit without clipping the
  // widest row. Ease back to natural proportions as labels come into view.
  function stretch(zoom:number){
    const extra=Math.max(0,Math.min(.12,(ht-132)/Math.max(130,bottom-top))-fit);
    return 1+extra*(1-smooth((zoom-fit)/.3))/zoom;
  }
  function offset(p:Point,zoom=view.zoom){
    const power=amount*smooth((zoom-fit)/.08);
    const projection=vertical?treeLens(w,ht,zoom,power,stretch(zoom)):lens(w,ht,zoom,power);
    return projection.inverse(p.x-w/2,p.y-ht/2);
  }
  // Hold the grabbed world point under the pointer (or pinch midpoint)
  // through both the zoom and the nonlinear lens.
  function anchor(before:Point,after:Point,zoom:number) {
    const a=offset(before),b=offset(after,zoom);
    view.x+=a.x-b.x;view.y+=a.y-b.y;view.zoom=zoom;
    if (zoom<=fit+.00001) {view=overviewView();all=true;}
    else all=false;
  }
  function zoomBy(factor:number,at={x:w/2,y:ht/2}){
    const target=clamp((wheel?.target??view.zoom)*factor,fit,3.5);
    stop();
    if(reduced.matches)anchor(at,at,target);
    else wheel={at,target};
    request();
  }
  function tick(now:number) {
    frame=0;
    if(!host.isConnected){destroy();return;}
    const dt=clamp(now-last,1,40);last=now;
    if(flight){
      const {from,to,start,ms,arc}=flight;
      const t=smooth((now-start)/ms),a=Math.log(from.zoom),b=Math.log(to.zoom);
      const zoom=Math.max(Math.min(fit,from.zoom),Math.exp(a+(b-a)*t-4*t*(1-t)*arc));
      // Pan most of the distance while the camera is high.
      const s=t*to.zoom/((1-t)*from.zoom+t*to.zoom);
      view={x:from.x+(to.x-from.x)*s,y:from.y+(to.y-from.y)*s,zoom};
      if(t>=1){view=to;flight=null;}
    } else if(wheel) {
      const {at,target}=wheel;
      const done=Math.abs(Math.log(target/view.zoom))<.003;
      anchor(at,at,done?target:view.zoom*Math.pow(target/view.zoom,1-Math.exp(-dt/70)));
      if(done)wheel=null;
    } else if(!hands.size && (vx||vy)){
      view.x+=vx*dt;view.y+=vy*dt;
      vx*=Math.exp(-dt/170);vy*=Math.exp(-dt/170);
      if(Math.hypot(vx,vy)*view.zoom<.01)vx=vy=0;
    }
    if(amount!==desired){
      amount+=(desired-amount)*(1-Math.exp(-dt/80));
      if(reduced.matches||Math.abs(desired-amount)<.005)amount=desired;
    }
    if(!flight){
      view.x=clamp(view.x,left,right);
      view.y=clamp(view.y,top,bottom);
    }
    const fading=paint(dt);
    if(fading||wheel||flight||(!hands.size&&(vx||vy))||amount!==desired)request();
  }

  function paint(dt:number) {
    const dark=document.documentElement.dataset.theme==="dark";
    const paper=dark?"#111520":"#f8f5ef",ink=dark?"#f2ece0":"#252330",gold=dark?"#f2bb7e":"#a76430";
    const colors=dark?["#dda26d","#c6b070","#87b6aa","#9baede","#c69b99","#a997ce","#7cb6c2"]:
      ["#b77944","#af8741","#538375","#687ea6","#b46c62","#8c739f","#388493"];
    if(vertical){
      nearest=paintTree(ctx,db,tree!,points,active,filter,view,w,ht,amount*smooth((view.zoom-fit)/.08),selected,hover,hits,sprite,dark,stretch(view.zoom));
      finish(colors,ink);
      return false;
    }
    const {zoom}=view, {scale}=lens(w,ht,zoom,amount*smooth((zoom-fit)/.08));
    const overviewAlpha=1-smooth((zoom-fit)/.067);
    ctx.globalAlpha=1;ctx.fillStyle=paper;ctx.fillRect(0,0,w,ht);
    const visible:typeof points=[];
    const overviewMode=zoom<.115;
    let best=Infinity;
    for(const p of active){
      const dx=(p.x-view.x)*zoom,dy=(p.y-view.y)*zoom,d2=dx*dx+dy*dy,s=scale(d2);
      p.sx=w/2+dx*s;p.sy=ht/2+dy*s;
      if(d2<best){nearest=p.id;best=d2;}
      const dist=Math.sqrt(d2)*s;
      const near=1/(1+(dist/(.38*Math.min(w,ht)))**2);
      p.emphasis=near*amount;
      p.importance=clamp(zoom*(.61+1.6*p.emphasis)+.38*near*smooth((zoom-.08)/.09)*(1-smooth((zoom-.18)/.19)),0,1.6);
      p.score=weight[p.id]+p.emphasis*15+(p.id===selected?24:neighbours[selected].has(p.id)?4:0)+(p.id===hover?40:0);
      const major=people[p.id].portrait!=null;
      p.r=clamp((major?27:4.7)*p.importance+(major?3.4:1.45)+(p.id===selected?4:0),w<500?1:1.55,major?45:12);
      if(overviewMode)p.r*=.45+.55*smooth(zoom/.115);
      if(p.sx>=-160&&p.sx<=w+160&&p.sy>=-70&&p.sy<=ht+85)visible.push(p);
    }

    // A light wash locates disconnected families without implying a relationship.
    if(!filter&&overviewAlpha>.001){
      for(const [z,[,x,y,n]] of regions.entries()){
        const a=w/2+(x-view.x)*zoom,b=ht/2+(y-view.y)*zoom,r=Math.sqrt(n)*125*zoom;
        const g=ctx.createRadialGradient(a,b,0,a,b,r);
        g.addColorStop(0,colors[z]);g.addColorStop(1,paper);
        ctx.globalAlpha=.15*overviewAlpha;ctx.fillStyle=g;ctx.fillRect(a-r,b-r,2*r,2*r);
      }
    }
    const highlighted=hover<0?selected:hover;
    ctx.lineCap="round";
    const batches=new Map<number,number[]>();
    for(let i=0;i<links.length;i++){
      if(filter&&!filter.edges.has(i))continue;
      const {a,b,kind,status}=links[i],p=points[a],q=points[b];
      if(Math.max(p.sx,q.sx)<0||Math.min(p.sx,q.sx)>w||Math.max(p.sy,q.sy)<0||Math.min(p.sy,q.sy)>ht)continue;
      const lit=(a===highlighted||b===highlighted)&&zoom>.09;
      if(!lit && (kind.includes("sibling")||kind==="co-parent"))continue;
      const type=status!=="cited"?2:kind==="parent"||kind==="lineage"?0:1;
      const key=(overviewMode?p.z:tint[a])*3+type+(lit?100:0);
      if(!batches.has(key))batches.set(key,[]);
      batches.get(key)!.push(i);
    }
    for(const [key,ids] of [...batches].sort(([a],[b])=>a-b)){
      const lit=key>=100,type=(key%100)%3;
      ctx.strokeStyle=lit?gold:colors[Math.floor(key%100/3)];
      ctx.globalAlpha=lit?.86:type===2?.29:.48;
      ctx.lineWidth=lit?1.75:clamp(zoom*1.7,.65,1.35);
      ctx.setLineDash(type===2?[4,4]:type===1?[1,4]:[]);
      ctx.beginPath();
      for(const i of ids){
        const {a,b}=links[i],p=points[a],q=points[b];
        const dx=q.sx-p.sx,dy=q.sy-p.sy;
        const k=Math.min(42,Math.hypot(dx,dy)*.14)/(Math.hypot(dx,dy)||1);
        ctx.moveTo(p.sx,p.sy);
        ctx.quadraticCurveTo((p.sx+q.sx)/2-k*dy,(p.sy+q.sy)/2+k*dx,q.sx,q.sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.textAlign="center";ctx.textBaseline="middle";ctx.lineJoin="round";
    hits.length=0;
    const occupied:Hit[]=[];
    const collides=(box:Hit)=>occupied.some(b=>Math.abs(box.x-b.x)<(box.w+b.w)/2+3&&Math.abs(box.y-b.y)<(box.h+b.h)/2+3);
    let fading=false;
    if(!filter&&overviewAlpha>.01){
      for(const [id,[name,x]] of regions.entries()){
        const a=w/2+(x-view.x)*zoom,b=ht/2+(regionTop[id]-view.y)*zoom-15;
        const font=w<540?11:clamp(w/85,13,19);
        ctx.font="600 "+font+"px Georgia,serif";
        const bw=ctx.measureText(name).width+15;
        const box={x:a,y:b,w:bw,h:font+8,id:-id-1};
        if(collides(box))continue;
        occupied.push(box);if(overviewAlpha>.3)hits.push(box);
        ctx.globalAlpha=overviewAlpha*.94;ctx.fillStyle=paper;
        ctx.beginPath();ctx.roundRect(a-bw/2,b-box.h/2,bw,box.h,6);ctx.fill();
        ctx.fillStyle=ink;ctx.fillText(name,a,b);
      }
    }
    visible.sort((a,b)=>b.score-a.score);
    for(const p of visible) {
      const {id,sx:x,sy:y,r}=p;
      const focus=id===highlighted,major=people[id].portrait!=null;
      const box={x,y,w:2*r,h:2*r,id};
      if(major||focus)occupied.push(box);
      hits.push({...box,w:Math.max(overviewMode?7:23,2*r),h:Math.max(overviewMode?7:23,2*r)});
      const tile=people[id].portrait;
      ctx.globalAlpha=focus||major?1:.75;
      ctx.fillStyle=focus?gold:colors[overviewMode?p.z:tint[id]];
      if(r<2.8&&!focus){
        ctx.fillRect(x-r,y-r,2*r,2*r);
        continue;
      }
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
      ctx.lineWidth=major?2.6:1.5;ctx.strokeStyle=paper;ctx.stroke();
      if(tile!=null&&sprite.naturalWidth&&r>6){
        const size=sprite.naturalWidth/4;
        ctx.save();ctx.clip();ctx.drawImage(sprite,tile%4*size,Math.floor(tile/4)*size,size,size,x-r,y-r,2*r,2*r);ctx.restore();
      }
      if(focus||major&&r>10){
        ctx.lineWidth=focus?1.9:.9;ctx.strokeStyle=focus?gold:colors[p.z];
        ctx.beginPath();ctx.arc(x,y,r+(focus?4:2),0,2*Math.PI);ctx.stroke();
      }
    }
    for(const p of visible){
      const {id,sx:x,sy:y,r}=p,person=people[id];
      const focus=id===highlighted,major=person.portrait!=null;
      const raw=(major?12:8.5)+p.importance*(major?12:10)+(focus?3:0);
      const font=clamp(Math.round(raw),11,major?36:27);
      const alpha=focus?1:major?smooth((zoom-.035)/.11):smooth((raw-10.5)/2.4);
      if(!alpha&&!fades[id])continue;
      ctx.font=(major||focus?"600 ":"400 ")+font+'px "Source Serif 4 Variable",Georgia,serif';
      const label=person.name;
      const ly=y+r+font/2+(focus?10:6);
      const box={x,y:ly,w:ctx.measureText(label).width+7,h:font+4,id};
      const show=alpha>0&&!collides(box)&&ly>0&&ly<ht&&x>0&&x<w;
      if(show){occupied.push(box);hits.push(box);}
      const target=show?alpha:0;
      fades[id]=fresh||reduced.matches?target:fades[id]+(target-fades[id])*(1-Math.exp(-dt/55));
      if(Math.abs(fades[id]-target)>.015)fading=true;
      if(fades[id]<=.02)continue;
      const margin=Math.min(x,w-x,ly,ht-ly);
      ctx.globalAlpha=fades[id]*(.3+.7*smooth(margin/40));ctx.lineWidth=5;ctx.strokeStyle=paper;ctx.strokeText(label,x,ly);
      ctx.fillStyle=focus?gold:ink;ctx.fillText(label,x,ly);
    }
    fresh=false;
    if(best>Math.max(w,ht)**2*.34 && !visible.some(p=>p.sx>0&&p.sx<w&&p.sy>0&&p.sy<ht)) {
      const p=points[nearest];
      const angle=Math.atan2(p.sy-ht/2,p.sx-w/2);
      const arrow=["→","↘","↓","↙","←","↖","↑","↗"][(Math.round(angle*4/Math.PI)+8)%8];
      ctx.globalAlpha=.85;ctx.fillStyle=ink;ctx.font="16px Georgia,serif";
      ctx.fillText(people[nearest].name+"  "+arrow,w/2,ht/2);
      hits.push({x:w/2,y:ht/2,w:170,h:44,id:nearest});
    }
    finish(colors,ink);
    return fading;
  }
  function finish(colors:string[],ink:string){
    locator(colors,ink);
    const percent=Math.max(1,Math.round(view.zoom*100))+"%";
    if(zoomLabel.textContent!==percent)zoomLabel.textContent=percent;
    if(overview.getAttribute("aria-pressed")!==String(all))overview.setAttribute("aria-pressed",String(all));
  }
  function coords(e:MouseEvent){
    const box=canvas.getBoundingClientRect();
    return {x:e.clientX-box.left,y:e.clientY-box.top};
  }
  function hit(p:Point){
    let best:Hit|undefined,d=Infinity;
    for(const h of hits) {
      if(Math.abs(p.x-h.x)>h.w/2||Math.abs(p.y-h.y)>h.h/2)continue;
      if(h.id<0)return h;
      const dist=distance(p,h);
      if(dist<d){best=h;d=dist;}
    }
    return best;
  }
  function activate(p:Point){
    const target=hit(p);
    if(!target){hide();return;}
    if(target.id>=0){pick(target.id);return;}
    const [,x,y,n]=regions[-target.id-1];
    go({x,y,zoom:clamp(Math.min(w,ht)/Math.sqrt(n)/95,.21,.6)});
  }
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();
    if(hands.size)return;
    const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?ht:1);
    hover=-1;
    zoomBy(Math.exp(-clamp(dy*(e.ctrlKey?.009:.0027),-.75,.75)),coords(e));
  },{passive:false});
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    stop();hover=-1;
    canvas.setPointerCapture(e.pointerId);
    const p=coords(e);
    hands.set(e.pointerId,p);
    tap=hands.size===1?p:null;
    movedAt=e.timeStamp;
    canvas.style.cursor="grabbing";
    request();
  };
  canvas.onpointermove=e=>{
    const p=coords(e),prev=hands.get(e.pointerId);
    if(!prev){
      if(hands.size||e.pointerType!=="mouse")return;
      const target=hit(p),next=target?.id??-1;
      canvas.style.cursor=target?"pointer":"grab";
      if(hover!==next){hover=next;request();}
      return;
    }
    if(tap&&distance(tap,p)<5)return;
    tap=null;
    if(hands.size===1){
      const dt=clamp(e.timeStamp-movedAt,8,50);
      const x=view.x,y=view.y;
      anchor(prev,p,view.zoom);
      vx=.48*vx+.52*(view.x-x)/dt;vy=.48*vy+.52*(view.y-y)/dt;
    }else if(hands.size===2){
      const other=[...hands.entries()].find(([id])=>id!==e.pointerId)![1];
      const ratio=distance(p,other)/Math.max(1,distance(prev,other));
      anchor(mid(prev,other),mid(p,other),clamp(view.zoom*ratio,fit,3.5));
      vx=vy=0;
    }
    hands.set(e.pointerId,p);movedAt=e.timeStamp;request();
  };
  function release(e:PointerEvent){
    if(!hands.delete(e.pointerId))return;
    const p=coords(e);
    if(tap&&e.type==="pointerup"&&distance(tap,p)<5)activate(p);
    if(tap||reduced.matches||e.type!=="pointerup"||e.timeStamp-movedAt>65)vx=vy=0;
    tap=null;canvas.style.cursor=hands.size?"grabbing":"grab";
    request();
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release;
  canvas.onpointerleave=()=>{hover=-1;request();};
  canvas.onkeydown=e=>{
    const step=95/view.zoom;
    switch(e.key){
      case "0": overview.click();break;
      case "+": case "=": zoomBy(1.45);break;
      case "-":zoomBy(1/1.45);break;
      case "ArrowLeft":go({...view,x:view.x-step});break;
      case "ArrowRight":go({...view,x:view.x+step});break;
      case "ArrowUp":go({...view,y:view.y-step});break;
      case "ArrowDown":go({...view,y:view.y+step});break;
      case "Enter":pick(nearest);break;
      default:return;
    }
    e.preventDefault();
  };
  const sizeObserver=new ResizeObserver(resize);
  const themeObserver=new MutationObserver(request);
  const removeObserver=new MutationObserver(()=>{if(!host.isConnected)destroy();});
  function destroy(){
    dead=true;cancelAnimationFrame(frame);
    sizeObserver.disconnect();themeObserver.disconnect();removeObserver.disconnect();
    sprite.onload=null;hands.clear();
  }
  sizeObserver.observe(host);
  themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
  removeObserver.observe(document.body,{childList:true,subtree:true});
  sprite.onload=request;
  sprite.src=new URL("./people/portraits.webp",document.baseURI).href;
  resize();
  return {focus,canvas,setLineage,setTree};
}
