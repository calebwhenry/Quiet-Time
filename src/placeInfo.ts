// What a place was known for, who was worshipped there, how it looks today and how it may have looked.
// Text is hand-written (tools/places); pictures load from Wikimedia Commons with their credits.
import { h } from "./ui";
import { ERA_IDS, type EraId } from "./places";

/** [Commons path, width, height, author, licence, placeholder colour] */
type Photo = [string, number, number, string, string, string];
/** [Commons path, width, height, artist, licence, caption, kind: r reconstruction · m model · p painting · o object] */
type Art = [string, number, number, string, string, string, string];
interface God { n: string; k: string; t: string; v: number[]; i?: number }
/** [id, name, god ids, one line about worship there] */
type Culture = [string, string, string[], string];
export interface PlaceNote {
  k: string; t?: string;
  p?: [number, string][];            // its own photos: [photo, caption]
  n?: [[number, string], string, number]; // else a photo from nearby: [photo, place, km]
  a?: number[];                      // art
  g?: string;                        // culture per era, one character each
  l?: string[];                      // gods to put first here ("+x" adds one, "@c" limits it to a culture)
  ch?: 1;                            // had a church in the apostles' day
}
export interface InfoData { cultures: Culture[]; gods: Record<string, God>; photos: Photo[]; art: Art[]; places: Record<string, PlaceNote> }

let dataP: Promise<InfoData | null> | null = null;
export function loadInfo(): Promise<InfoData | null> {
  dataP ??= fetch(new URL("./map/info.json", document.baseURI).href)
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .catch(() => { dataP = null; return null; });
  return dataP;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export interface Worship { culture: string; line: string; gods: string[] }
/** Who was worshipped at a place in an era; null when the map has no good answer. */
export function worshipAt(d: InfoData, note: PlaceNote, era: EraId): Worship | null {
  const ch = note.g?.[ERA_IDS.indexOf(era)];
  if (!ch || ch === "-") return null;
  const c = d.cultures[B64.indexOf(ch)];
  if (!c) return null;
  const first: string[] = [];
  for (const l of note.l ?? []) {
    const [, add, id, only] = /^(\+?)([\w-]+)(?:@([\w-]+))?$/.exec(l) ?? [];
    if (!id || !d.gods[id] || (only && only !== c[0])) continue;
    if (add ? !JEWISH.has(c[0]) || only : c[2].includes(id)) first.push(id);
  }
  const gods = [...first, ...c[2].filter((g) => !first.includes(g))];
  if (note.ch && era === "apostolic" && !gods.includes("christ")) gods.unshift("christ");
  return { culture: c[1], line: c[3], gods };
}
const JEWISH = new Set(["israel-early", "israel-desert", "israel-united", "judah-exile", "jews", "jews-church", "samaritans"]);

// Wikimedia only serves a fixed set of thumbnail widths, and never wider than the original.
const WIDTHS = [330, 500, 960, 1280, 1920];
const enc = (name: string) => encodeURIComponent(name).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
export function commonsImage(path: string, width: number, want: number): string {
  const cut = path.lastIndexOf("/") + 1, dir = path.slice(0, cut), name = enc(path.slice(cut));
  const base = "https://upload.wikimedia.org/wikipedia/commons/";
  const w = WIDTHS.find((x) => x >= want) ?? 1920;
  const fit = w < width ? w : [...WIDTHS].reverse().find((x) => x < width);
  // Small originals are light enough to load as they are.
  if (width <= 1000 && want >= width * 0.7 || !fit) return base + dir + name;
  return `${base}thumb/${dir}${name}/${fit}px-${name}`;
}
export const commonsPage = (path: string) => `https://commons.wikimedia.org/wiki/File:${enc(path.slice(path.lastIndexOf("/") + 1))}`;

const KIND: Record<string, string> = { r: "Reconstruction", m: "Model", p: "Painting", o: "From the time" };
interface Pic { path: string; w: number; h: number; who: string; lic: string; caption: string; tag: string; col?: string }
const artPic = (a: Art): Pic => ({ path: a[0], w: a[1], h: a[2], who: a[3], lic: a[4], caption: a[5], tag: KIND[a[6]] ?? "Then" });
const photoPic = (p: Photo, caption: string, tag = "Today"): Pic => ({ path: p[0], w: p[1], h: p[2], who: p[3], lic: p[4], caption, tag, col: p[5] });

function img(pic: Pic, want: number, onFail?: () => void): HTMLImageElement {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const el = h("img", { alt: pic.caption, decoding: "async", referrerpolicy: "no-referrer", draggable: "false" });
  if (pic.col) el.style.backgroundColor = pic.col;
  el.addEventListener("load", () => el.classList.add("in"), { once: true });
  let tried = false;
  el.addEventListener("error", () => {
    const orig = commonsImage(pic.path, 1, 9999);
    if (!tried && navigator.onLine && pic.w < 4000 && el.src !== orig) { tried = true; el.src = orig; } else onFail?.();
  });
  el.src = commonsImage(pic.path, pic.w, want * dpr);
  return el;
}

// ---------------------------------------------------------------- lightbox
export const lightboxOpen = () => !!document.querySelector("dialog.pi-box[open]");
function lightbox(pics: Pic[], start: number) {
  let i = start;
  const stage = h("div", { class: "pi-stage" });
  const cap = h("div", { class: "pi-cap" });
  const nav = (d: number) => { i = (i + d + pics.length) % pics.length; show(); };
  const prev = h("button", { class: "pi-nav prev", "aria-label": "Previous picture", onclick: () => nav(-1) }, "‹");
  const next = h("button", { class: "pi-nav next", "aria-label": "Next picture", onclick: () => nav(1) }, "›");
  const box = h("dialog", { class: "pi-box", "aria-label": "Picture" }, stage, cap,
    pics.length > 1 ? prev : null, pics.length > 1 ? next : null,
    h("button", { class: "pi-x", "aria-label": "Close picture", onclick: () => box.close() }, "×"));
  function show() {
    const p = pics[i];
    const el = img(p, Math.min(innerWidth, 1400), () => stage.replaceChildren(h("p", { class: "pi-off" }, "This picture needs a connection.")));
    stage.replaceChildren(el);
    cap.replaceChildren(
      h("p", { class: "pi-capt" }, h("span", { class: "pi-tag" }, p.tag), p.caption),
      h("p", { class: "pi-credit" }, p.who ? `${p.who} · ` : "", `${p.lic} · `, h("a", { href: commonsPage(p.path), target: "_blank", rel: "noopener" }, "Wikimedia Commons"),
        pics.length > 1 ? `  ·  ${i + 1} of ${pics.length}` : ""));
  }
  box.addEventListener("click", (e) => { if (e.target === box || e.target === stage) box.close(); });
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") nav(-1); else if (e.key === "ArrowRight") nav(1); else return;
    e.preventDefault(); e.stopPropagation();
  });
  let sx: number | null = null;
  stage.addEventListener("pointerdown", (e) => (sx = e.clientX));
  stage.addEventListener("pointerup", (e) => { if (sx != null && pics.length > 1 && Math.abs(e.clientX - sx) > 50) nav(e.clientX < sx ? 1 : -1); sx = null; });
  box.addEventListener("close", () => box.remove());
  document.body.append(box);
  show();
  box.showModal();
}

// ---------------------------------------------------------------- the card's sections
export interface InfoView { hero: HTMLElement; story: HTMLElement; setEra(id: EraId): void }

export function placeInfoView(id: string, era: EraId, eraName: (id: EraId) => string, refBtn: (v: number, long?: boolean) => HTMLElement): InfoView {
  const hero = h("div", { class: "pi-hero", hidden: true });
  const story = h("div", { class: "pi-story" });
  const worship = h("section", { class: "pi-sec pi-worship", hidden: true });
  let d: InfoData | null = null;
  let cur = era;
  let openGod: string | null = null;

  function renderWorship() {
    const note = d?.places[id];
    const w = d && note ? worshipAt(d, note, cur) : null;
    worship.hidden = !w;
    if (!w || !d) return;
    const detail = h("div", { class: "pi-god", hidden: true });
    const tiles = w.gods.map((g) => {
      const god = d!.gods[g];
      const face = h("span", { class: `pi-face g-${g}`, "aria-hidden": "true" }, h("b", {}, god.n.replace(/^The /, "")[0]));
      if (god.i != null) {
        const pic = img(artPic(d!.art[god.i]), 60, () => pic.remove());
        face.append(pic);
      }
      const b = h("button", { class: "pi-tile", type: "button", "aria-expanded": "false" }, face, h("span", { class: "pi-gn" }, god.n), h("span", { class: "pi-gk" }, god.k));
      b.addEventListener("click", () => {
        openGod = openGod === g ? null : g;
        sync();
      });
      return [g, b] as const;
    });
    function sync() {
      for (const [g, b] of tiles) { b.classList.toggle("on", g === openGod); b.setAttribute("aria-expanded", String(g === openGod)); }
      const god = openGod ? d!.gods[openGod] : null;
      detail.hidden = !god;
      if (!god) return;
      const pic = god.i != null ? artPic(d!.art[god.i]) : null;
      const pb = pic && h("button", { class: "pi-gpic", type: "button", "aria-label": `Enlarge: ${pic.caption}`, onclick: () => lightbox([pic], 0) });
      if (pic && pb) pb.append(img(pic, 120, () => pb.remove()));
      detail.replaceChildren(h("div", { class: "pi-gtext" }, h("h4", {}, god.n), h("p", {}, god.t)), ...(pb ? [pb] : []),
        ...(god.v.length ? [h("div", { class: "refs pi-refs" }, ...god.v.map((v) => refBtn(v, true)))] : []));
    }
    if (openGod && !w.gods.includes(openGod)) openGod = null;
    worship.replaceChildren(
      h("h3", {}, "Worshipped here", h("span", {}, eraName(cur))),
      h("p", { class: "pi-culture" }, h("b", {}, w.culture + ". "), w.line),
      h("div", { class: "pi-tiles" }, ...tiles.map((t) => t[1])), detail);
    sync();
  }

  function strip(title: string, pics: Pic[]): HTMLElement {
    const row = h("div", { class: "pi-strip" });
    const sec = h("section", { class: "pi-sec" }, h("h3", {}, title), row);
    const live = [...pics];
    pics.forEach((p) => {
      const ratio = Math.min(Math.max(p.w / p.h, 0.72), 1.7);
      const b = h("button", { class: "pi-shot", type: "button", "aria-label": `Enlarge: ${p.caption}`, onclick: () => lightbox(live, live.indexOf(p)) });
      b.style.setProperty("--r", String(ratio));
      b.append(img(p, 210, () => { b.remove(); live.splice(live.indexOf(p), 1); if (!live.length) sec.remove(); }), h("span", { class: "pi-sc" }, p.caption));
      row.append(b);
    });
    // A plain mouse wheel should still scroll the card, so only sideways movement moves the strip.
    return sec;
  }

  loadInfo().then((data) => {
    const note = data?.places[id];
    if (!data || !note) return;
    d = data;
    const today = (note.p ?? []).map(([i, c]) => photoPic(data.photos[i], c));
    const then = (note.a ?? []).map((i) => artPic(data.art[i]));
    const nearby = note.n ? photoPic(data.photos[note.n[0][0]], `${note.n[0][1]}, ${note.n[2] ? `about ${Math.max(1, Math.round(note.n[2] * 0.621))} mi` : "less than a mile"} away`, "Nearby") : null;
    const lead = today[0] ?? then[0] ?? nearby;
    if (lead) {
      const set = lead === nearby ? [lead] : [...today, ...then];
      const b = h("button", { class: "pi-heroimg", type: "button", "aria-label": `Enlarge: ${lead.caption}`, onclick: () => lightbox(set, 0) });
      b.append(img(lead, 340, () => { hero.hidden = true; }), h("span", { class: "pi-hc" }, h("span", { class: "pi-tag" }, lead.tag), lead.caption));
      hero.replaceChildren(b);
      hero.hidden = false;
    }
    const kids: HTMLElement[] = [h("p", { class: "pi-known" }, note.k)];
    if (note.t) kids.push(h("p", { class: "pi-today" }, h("b", {}, "Today "), note.t));
    renderWorship();
    kids.push(worship);
    if (then.length && lead !== then[0]) kids.push(strip("As it may have looked", then));
    else if (then.length > 1) kids.push(strip("As it may have looked", then.slice(1)));
    if (today.length > 1) kids.push(strip("The place today", today.slice(1)));
    story.replaceChildren(...kids);
  });

  return { hero, story, setEra(e) { cur = e; renderWorship(); } };
}
