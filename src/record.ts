import "./record.css";
import { familyCanvas } from "./familyCanvas";
import { isolateLineage, type Lineage } from "./lineage";
import { h } from "./ui";
import { personAsk, personBrief } from "./personAsk";
import { formatId, BOOK_NAMES, splitId } from "./books";
import { getVersesByIds } from "./store";
import { readPeople } from "./people";
import { eraForVerse, openMapOverlay } from "./places";

interface Person {
  key: string; name: string; bio: string; aliases: string[]; group: string;
  setting?: string; events?: [string,number[]][]; verses: number[]; portrait?: number; sex: string; collective?: boolean;
}
interface Link {
  a: number; b: number; kind: string; refs: number[]; note: string;
  status: "cited" | "context" | "disputed" | "inferred";
}
type Chain = [number, number][];
export interface Data {
  layout: [number,number,number][];
  regions: [string,number,number,number][];
  people: Person[]; links: Link[]; matthew: Chain; luke: Chain }
type Relative = { id: number; link: Link; label: string; lane: number };
const title = "Genealogical Record";
let data: Promise<Data> | undefined;
function button(name: string, click: () => void, cls = "") {
  return h("button", { type: "button", class: cls, onclick: click }, name);
}
function portrait(p: Person) {
  const n = p.portrait;
  return n == null ? h("span", { class: "gr-seal", "aria-hidden": true }, p.name[0].toUpperCase()) :
    h("span", { class: "gr-seal gr-face", "aria-hidden": true, style:
      "background-image:url('./people/portraits.webp');background-position:" + n%4*100/3 + "% " + Math.floor(n/4)*100/3 + "%" });
}
function relative(i: number, link: Link): Relative {
  const from = link.a === i;
  const id = from ? link.b : link.a;
  const direction: Record<string, string[]> = {
    parent: ["Parent","Child"], ancestor: ["Ancestor","Descendant"], lineage: ["Forebear","Descendant"],
    adoption: ["Adoptive parent","Adopted child"], household: ["Raised by","Raised"],
    grandparent: ["Grandparent","Grandchild"], uncle: ["Uncle","Nephew"],
  };
  const pair = direction[link.kind];
  const label = pair ? pair[+from] : link.kind.charAt(0).toUpperCase() + link.kind.slice(1);
  const lane = pair ? (from ? 2 : 0) : ["partner","co-parent"].includes(link.kind) ? 3 : 1;
  return { id, link, label, lane };
}
const statusText = { cited: "Cited", disputed: "Disputed", inferred: "Inferred", context: "Check context" };
const clean = (s: string) => s.toLowerCase().replace(/[- ’']/g, "");

export function recordPage(root: HTMLElement, params: URLSearchParams, header: HTMLElement) {
  const host = h("main", { class: "gr", "aria-label": title });
  root.classList.add("fill-root");
  root.replaceChildren(header, host);
  void mount(host, [], params.get("id"),undefined,undefined,undefined,params.get("view")==="tree");
}

export function recordDrawer(ids: number[], verse: number, place?: string) {
  const panel = h("dialog", { class: "gr-drawer", "aria-label": title });
  const close = () => panel.close();
  const host = h("section", { class: "gr" });
  panel.append(host);
  document.body.append(panel);
  const abort = new AbortController();
  window.addEventListener("hashchange", close, { signal: abort.signal });
  panel.addEventListener("close", () => { abort.abort(); panel.remove(); }, { once: true });
  panel.addEventListener("click", e => { if (e.target === panel) close(); });
  panel.showModal();
  void mount(host, ids, null, close, verse, place);
}

async function mount(host: HTMLElement, ids: number[], key: string | null, close?: () => void, verse?: number, place?: string, startTree=false) {
  const dismiss = close ? button("×",close,"gr-dismiss") : null;
  dismiss?.setAttribute("aria-label","Close family tree");
  host.replaceChildren(h("div", { class: "gr-bar" }, "Opening record…", dismiss));
  let db: Data;
  try { db = await (data ??= readPeople<Data>("record")); }
  catch {
    data = undefined;
    host.replaceChildren(h("div",{class:"gr-bar"},"Record unavailable.",
      button("Try again", () => void mount(host, ids, key, close, verse, place, startTree)), dismiss));
    return;
  }
  if (!host.isConnected) return;
  const { people, links } = db;
  const parents = new Map<number,number[]>();
  for (const l of links) if (l.kind==="parent" && l.status==="cited") {
    const list=parents.get(l.b) ?? [];
    list.push(l.a);
    parents.set(l.b,list);
  }
  function otherParent(r: Relative) {
    if (r.link.kind!=="parent" || r.lane!==2 || r.link.status!=="cited") return;
    return parents.get(r.id)?.find(id=>id!==current);
  }
  let current = ids[0] ?? people.findIndex(p => p.key === key);
  if (!people[current]) current = people.findIndex(p => p.portrait === 7);
  const history: number[] = [];
  let lineage: Lineage|null=null;
  const search = h("input", { type:"search", placeholder:"Find a person…", "aria-label":"Find a person", autocomplete:"off" });
  const results = h("div", { class:"gr-results", hidden:true });
  const back = button("←", () => select(history.pop()!, false), "gr-back");
  back.setAttribute("aria-label","Previous person");
  const full = h("a", { class:"gr-full", title:"Open full record", "aria-label":"Open full record" }, "↗");
  const graph = h("div", { class:"gr-graph" });
  const bio = h("aside", { class:"gr-bio", hidden:true, "aria-label":"Person details" });
  const pane = h("div",{class:"gr-pane"},graph,bio);
  const source = h("details", { class:"gr-source" },h("summary",{},"Sources & key"),
    h("div",{},h("p",{},"Solid lines show cited family lines. Dotted lines mark other cited kin. Dashes indicate inferences or links to review. Select a person to highlight their connections, including siblings. Separate families are grouped by their earliest indexed passage. Position and proximity do not establish kinship."),
      h("p",{},"Tree rows approximate generations. Lines show descent, adoption and household links. Warm lines trace the Gospel lists. Select a person to highlight their direct connections. Disconnected families are placed by broad historical setting. A shared row does not establish a date or relationship."),
      h("p",{},"“Check context” means STEP lists the relationship and the passage contains family language. It may not establish this exact link. Inferences use shared parents. A lineage may skip generations."),
      h("p",{},"Isolate lineage follows parent, forebear, adoption and household links in each direction separately. It includes disputed or contextual paths as marked; counts are indexed records, not verified biological ancestry. Partners and collateral relatives are excluded."),
      h("p",{},"Names, brief descriptions and family metadata adapted from ",
        h("a",{href:"https://github.com/STEPBible/STEPBible-Data/tree/master/Proper%20Nouns",target:"_blank",rel:"noopener"},"STEPBible.org, Tyndale House Cambridge")," · ",
        h("a",{href:"https://creativecommons.org/licenses/by/4.0/",target:"_blank",rel:"noopener"},"CC BY 4.0"),
        ". We filtered and reindexed occurrences, added citations and separated Gospel traditions. Translation and identity choices vary. Portraits are AI illustrations.")));
  const bar = h("div",{class:"gr-bar"},back,h("h1",{},title),
    h("div",{class:"gr-find"},search,results),close ? full : null,dismiss);
  const trail = h("div",{class:"gr-trail"});
  const mode = h("div",{class:"gr-modes",role:"group","aria-label":"Genealogy view"});
  const mapView=button("Map",()=>switchView(false));
  const treeView=button("Tree",()=>switchView(true));
  mode.append(mapView,treeView);
  const navigation=h("div",{class:"gr-navigation"},mode,trail);
  const lineageBar=h("div",{class:"gr-lineage-status",hidden:true,role:"status"});
  const lineageName=h("span",{});
  const reset=button("Show everyone",()=>clearLineage(),"gr-reset");
  lineageBar.append(lineageName,reset);
  const map = place && verse ? button("View place on map", () => { close?.(); void openMapOverlay({place,verse,era:eraForVerse(verse)}); }) : null;
  const foot = h("div",{class:"gr-foot"},h("span",{}, "━  Cited　┈  Kin　╌  Check link"), map,
    h("span",{class:"gr-tree-key"},"Approximate generations"),
    h("span",{class:"gr-help"},matchMedia("(pointer: coarse)").matches ? "Drag to move · Pinch to zoom" : "Drag to move · Scroll to zoom"),source);
  host.replaceChildren(bar,navigation,lineageBar,pane,foot);
  function hideBio() {
    bio.hidden=true;
    pane.classList.remove("gr-open");
  }
  const atlas=familyCanvas(graph,db,current,id=>select(id),hideBio);
  function updateFullLink(){
    full.href="#/people?id="+encodeURIComponent(people[current].key)+(graph.classList.contains("gr-tree")?"&view=tree":"");
  }
  function switchView(tree:boolean){
    atlas.setTree(tree);
    mapView.setAttribute("aria-pressed",String(!tree));
    treeView.setAttribute("aria-pressed",String(tree));
    graph.classList.toggle("gr-tree",tree);
    updateFullLink();
  }
  switchView(startTree);
  function clearLineage() {
    lineage=null; lineageBar.hidden=true; atlas.setLineage(null);
    if(!bio.hidden)showPerson();
  }
  function toggleLineage() {
    if(lineage?.root===current){clearLineage();return;}
    lineage=isolateLineage(db,current);
    const reachesAdam=[...lineage.ancestors].some(i=>people[i].key.startsWith("Adam@Gen."));
    const a=lineage.ancestors.size,d=lineage.descendants.size;
    lineageName.replaceChildren(h("strong",{},people[current].name+"’s lineage"),
      h("small",{},a.toLocaleString()+" ancestors · "+d.toLocaleString()+" descendants"+
      (reachesAdam?" · reaches Adam in indexed links":"")));
    lineageBar.hidden=false;
    atlas.setLineage(lineage);
    showPerson();
    atlas.canvas.focus({preventScroll:true});
  }
  const rank = people.map((_,i)=>i).sort((a,b)=>people[b].verses.length-people[a].verses.length);
  function select(id: number, push = true) {
    if (push && id !== current) history.push(current);
    if(lineage&&!lineage.ids.has(id))clearLineage();
    current = id;
    search.value = "";
    results.hidden = true;
    source.open = false;
    showPerson();
    atlas.focus(id);
    atlas.canvas.focus({preventScroll:true});
  }
  function choices(list?: number[]) {
    const q = clean(search.value);
    const candidates = list ?? rank.filter(i => [people[i].name,...people[i].aliases].some(s=>clean(s).includes(q)))
      .sort((a,b) => Number(clean(people[b].name)===q)-Number(clean(people[a].name)===q));
    results.hidden = false;
    results.replaceChildren(h("strong",{},list ? "Which person?" : candidates.length ? q ? "People" : "Explore" : "No matching name"));
    for (const i of candidates.slice(0,60)) {
      const p = people[i];
      results.append(h("button",{onclick:()=> select(i)},portrait(p),
        h("span",{},p.name,h("small",{},formatId(p.verses[0])+" · "+p.bio))));
    }
    results.scrollTop = 0;
  }
  search.onfocus = search.oninput = () => choices();
  search.onclick = () => { if (results.hidden) choices(); };
  search.onkeydown = e => {
    const first = results.querySelector("button");
    if (e.key==="Enter" && !results.hidden) { e.preventDefault(); first?.click(); }
    if (e.key==="ArrowDown") { e.preventDefault(); if (results.hidden) choices(); results.querySelector("button")?.focus(); }
  };
  host.addEventListener("keydown",e=>{
    if (e.key==="Escape" && (!results.hidden || source.open)) {
      e.preventDefault(); results.hidden=true; source.open=false;
    } else if (e.key==="Escape" && !bio.hidden && !close) {
      hideBio(); atlas.canvas.focus();
    }
  });
  // A new question grows the profile on small screens and brings its answer into view.
  // As the answer grows, the question settles near the top, unless the reader scrolls.
  let follow=true;
  for(const t of ["wheel","touchmove"])bio.addEventListener(t,()=>{follow=false;},{passive:true});
  bio.addEventListener("gr-asked",e=>{
    const {mine,fresh}=(e as CustomEvent<{mine:HTMLElement;fresh:boolean}>).detail, scroll=mine.closest(".gr-scroll");
    if(fresh){follow=true;bio.classList.add("gr-asking");}
    if(follow)requestAnimationFrame(()=>{ if(scroll)scroll.scrollTop+=mine.getBoundingClientRect().top-scroll.getBoundingClientRect().top-48; });
  });
  // Phones and tablets: keep the question box above the on-screen keyboard.
  const vv=window.visualViewport;
  const lift=()=>{
    if(!host.isConnected){vv?.removeEventListener("resize",lift);vv?.removeEventListener("scroll",lift);return;}
    const typing=bio.contains(document.activeElement)&&document.activeElement!.matches("textarea");
    const hidden=vv&&typing&&vv.scale<1.05?host.getBoundingClientRect().bottom-(vv.offsetTop+vv.height):0;
    lifted=hidden>60?Math.round(hidden):0;
    host.style.setProperty("--lift",lifted+"px");
    host.classList.toggle("gr-typing",lifted>0);
  };
  let lifted=0;
  vv?.addEventListener("resize",lift);
  vv?.addEventListener("scroll",lift);
  bio.addEventListener("focusout",()=>setTimeout(lift,60));
  host.addEventListener("pointerdown",e=>{
    const t = e.target as Element;
    if (!t.closest(".gr-find")) results.hidden=true;
    if (!t.closest(".gr-source")) source.open=false;
  });
  host.addEventListener("focusout",e=>{
    if (e.relatedTarget && !(e.relatedTarget as Element).closest(".gr-find")) results.hidden=true;
  });

  // Each preview belongs to one reference. Late responses only update that element.
  function reference(v: number) {
    const row = h("details",{class:"gr-ref"},h("summary",{},formatId(v)));
    row.ontoggle = async () => {
      if (!row.open || row.childElementCount>1) return;
      const line = h("p",{},"Loading…");
      row.append(line,h("a",{href:"#/study?p=bible&r="+v,onclick:close},"Read chapter ↗"));
      const verses = await getVersesByIds([v]).catch(() => null);
      line.textContent = verses?.get(v)?.text ?? "Verse unavailable. Check your connection.";
    };
    return row;
  }
  function details(p: Person, family: Relative[]) {
    const body = h("div",{class:"gr-body"});
    const tabs = h("div",{class:"gr-tabs"});
    const sections = {
      Profile: () => {
        const facts = h("dl",{class:"gr-facts"});
        function fact(label:string,...value:(string|Node)[]){
          facts.append(h("dt",{},label),h("dd",{},...value));
        }
        if(p.setting)fact("Historical setting",p.setting);
        if(p.group)fact("Tribe / affiliation",p.group);
        const books=[...new Set(p.verses.map(v=>splitId(v).b))];
        fact("Books",books.map(b=>BOOK_NAMES[b-1]).join(", "));
        fact("First indexed passage",reference(p.verses[0]));
        if(p.verses.length>1)fact("Last indexed passage",reference(p.verses[p.verses.length-1]));
        body.append(facts);
        const namesakes=people.filter(q=>q!==p&&clean(q.name)===clean(p.name));
        if(namesakes.length)body.append(h("p",{class:"gr-warning"},"There are "+(namesakes.length+1)+" separate records with this name. Use the setting and passages to distinguish them."));
        if(p.events?.length){
          body.append(h("h3",{},"Life & significance"));
          for(const [summary,refs] of p.events)body.append(h("article",{class:"gr-event"},h("p",{},summary),h("div",{class:"gr-cites"},...refs.map(reference))));
        }else{
          body.append(h("h3",{},"Where to read"),
            h("p",{class:"gr-warning"},p.verses.length<=3?"The index contains only a few passages for this identity. Further biographical details may not be recorded.":"These indexed passages are a starting point for studying this person. A fuller narrative has not yet been annotated."));
          const keyRefs=[...new Set([...p.verses.slice(0,4),...p.verses.slice(-2)])];
          body.append(h("div",{class:"gr-cites"},...keyRefs.map(reference)));
        }
        body.append(h("h3",{},"Family at a glance"));
        const groups = new Map<string,Relative[]>();
        for(const r of family){
          if(!groups.has(r.label))groups.set(r.label,[]);
          groups.get(r.label)!.push(r);
        }
        if(!family.length)body.append(h("p",{class:"gr-warning"},"No family connection with a supporting passage is indexed. This does not mean the person had no family."));
        for(const [label,items] of groups){
          const group=h("div",{class:"gr-family-summary"},h("strong",{},label+(items.length>1?" · "+items.length:"")));
          for(const r of items.slice(0,6)){
            group.append(h("div",{class:"gr-family-summary-row"},button(people[r.id].name,()=>select(r.id)),
              h("small",{},statusText[r.link.status]),reference(r.link.refs[0])));
          }
          if(items.length>6)group.append(h("small",{},(items.length-6)+" more in Family"));
          body.append(group);
        }
      },
      Family: () => {
        if (!family.length) body.append(h("p",{},"No family link with a supporting passage is indexed yet."));
        for (const r of family) {
          const {link:l} = r;
          const co = otherParent(r);
          const item = h("div",{class:"gr-row "+l.status},
            h("button",{onclick:()=>select(r.id)},h("span",{},people[r.id].name),h("small",{},r.label+" ↗")),
            co != null ? h("small",{class:"gr-branch"},"With "+people[co].name) : null,
            h("small",{},statusText[l.status]+(l.note ? " · "+l.note : "")),
            h("div",{class:"gr-cites"},...l.refs.map(reference)));
          body.append(item);
        }
      },
      ["Verses · "+p.verses.length]: () => {
        const books = new Map<number,number[]>();
        for (const v of p.verses) {
          const {b} = splitId(v);
          const refs=books.get(b) ?? [];
          refs.push(v);
          books.set(b,refs);
        }
        for (const [b,refs] of books) {
          const group=h("details",{class:"gr-book",open:!body.children.length},
            h("summary",{},BOOK_NAMES[b-1]+" · "+refs.length));
          group.ontoggle=()=> {
            if (group.open && group.children.length===1) group.append(...refs.map(reference));
          };
          body.append(group);
        }
      },
      "Gospels": () => {
        body.append(h("p",{},"Matthew traces the line through Solomon and Jacob. Luke traces it through Nathan and Heli. The lists below follow each account toward Jesus."));
        const cols = h("div",{class:"gr-cols"});
        for (const [heading,chain] of [["Matthew 1",db.matthew],["Luke 3",[...db.luke].reverse()]] as const) {
          const col = h("div",{},h("strong",{},heading));
          for (const [id,v] of chain) col.append(h("button",{class:id===current?"here":"",onclick:()=>select(id)},people[id].name,h("small",{},"v. "+v%1000)));
          cols.append(col);
        }
        body.append(cols);
      },
    };
    for (const [label,render] of Object.entries(sections)) {
      const tab=button(label,()=>{
        for (const b of tabs.children) b.setAttribute("aria-pressed",String(tab===b));
        body.replaceChildren(); render();
      });
      tabs.append(tab);
    }
    const exit=button("×",()=>{hideBio();atlas.canvas.focus();},"gr-hide");
    exit.setAttribute("aria-label","Close person details");
    const isolate=button(lineage?.root===current?"Show everyone":"Isolate lineage",toggleLineage,"gr-isolate");
    isolate.setAttribute("aria-pressed",String(lineage?.root===current));
    const opened=verse&&ids.includes(current)?verse:undefined;
    const ask=personAsk(p.key,p.name,()=>personBrief(p,
      family.map(r=>({name:people[r.id].name,label:r.label,status:statusText[r.link.status],ref:r.link.refs[0]})),
      people.filter(q=>q!==p&&clean(q.name)===clean(p.name)).length,opened),opened);
    bio.classList.toggle("gr-asking",ask.started());
    const scroll=h("div",{class:"gr-scroll"},exit,h("div",{class:"gr-heading"},portrait(p),h("div",{},
      h("small",{},p.group || (p.sex==="Group" ? "Household or group" : formatId(p.verses[0]))),
      h("h2",{},p.name))), isolate, h("p",{},p.bio),
      ...(p.aliases.length ? [h("small",{},"Also indexed as "+p.aliases.join(", "))] : []),
      ...(p.collective ? [h("p",{class:"gr-warning"},"Some occurrences refer to the tribe or nation that bears this name.")] : []),
      ...(verse && ids.includes(current) ? [reference(verse)] : []),tabs,body,ask.log);
    bio.replaceChildren(scroll);
    if(ask.bar)bio.append(ask.bar);
    tabs.querySelector("button")!.click();
    scroll.scrollTop=0;
  }

  function showPerson() {
    back.disabled=!history.length;
    updateFullLink();
    const family=links.filter(l=>l.a===current||l.b===current).map(l=>relative(current,l))
      .sort((a,b)=>a.lane-b.lane || Number(b.link.status==="cited")-Number(a.link.status==="cited") ||
        Number(people[b.id].portrait!=null)-Number(people[a.id].portrait!=null) || a.link.refs[0]-b.link.refs[0]);
    bio.hidden=false;
    pane.classList.add("gr-open");
    details(people[current],family);
    for (const link of trail.querySelectorAll("button")) link.classList.toggle("here",Number(link.dataset.id)===current);
  }
  for (const n of [0,3,7,11,12,15]) {
    const i=people.findIndex(person=>person.portrait===n);
    const link=button(people[i].name,()=>select(i),i===current?"here":"");
    link.dataset.id=String(i);
    trail.append(link);
  }
  back.disabled=true;
  if(ids.length===1||key)showPerson();
  if(ids.length>1)choices(ids);
  dismiss?.focus();
}
