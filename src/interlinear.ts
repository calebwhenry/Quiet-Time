// Hebrew/Greek behind the NIV: word links, the interlinear view of the active verse, and the word card.
// Data (static, no NIV text): tools/build_interlinear.py → public/il/. Sources: MACULA Hebrew & Greek and
// Clear Bible's BSB word alignments (Clear Bible, CC BY 4.0); STEPBible.org brief lexicons (Tyndale House, CC BY 4.0).
import "./interlinear.css";
import { h } from "./ui";
import { BOOK_NAMES, splitId, formatId } from "./books";
import { getVersesByIds, type Plan } from "./store";
import { findPlaces } from "./places";
import { findPeople, linkPerson } from "./people";

/** [text, transliteration, lexicon key, morphology code, after ("+" = joined to next morpheme), gloss] */
export type Morph = [string, string, string, string, string, string];
export interface ILVerse { n: number; m: Morph[]; k: number[] }
export interface ILGroup { o: [number, number, string][] }
export interface ILChapter { lang: "he" | "el"; v: Record<string, ILVerse>; d: ILGroup[] }
export interface LexEntry {
  l: string; p: string; s: string; g: string; d: string; c: number;
  r?: [string, number][]; o?: number[]; x?: [string, string, number][];
}

// ---------- tokens (must match TOKEN in tools/align_interlinear.py) ----------
const TOKEN = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
export interface Tok { s: number; e: number; w: string }
export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(TOKEN)) out.push({ s: m.index!, e: m.index! + m[0].length, w: m[0] });
  return out;
}

// ---------- data ----------
const url = (p: string) => new URL(`./il/${p}`, document.baseURI).href;
const chapters = new Map<string, Promise<ILChapter | null>>();
const lexFiles = new Map<string, Promise<Record<string, LexEntry>>>();
let morphP: Promise<Record<string, string>> | null = null;

async function getJSON<T>(p: string): Promise<T> {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`${p}: ${r.status}`);
  return r.json();
}
export function loadChapter(b: number, c: number): Promise<ILChapter | null> {
  const k = `${b}/${c}`;
  let p = chapters.get(k);
  if (!p) {
    p = getJSON<ILChapter>(`${k}.json`).catch(() => { chapters.delete(k); return null; });
    chapters.set(k, p);
  }
  return p;
}
const bucketOf = (key: string) => { const m = /^([GH])(\d{4})/.exec(key); return m ? `${m[1]}${Math.floor(Number(m[2]) / 100)}` : "x"; };
export async function lexEntry(key: string): Promise<LexEntry | null> {
  const b = bucketOf(key);
  let p = lexFiles.get(b);
  if (!p) { p = getJSON<Record<string, LexEntry>>(`lex/${b}.json`).catch(() => { lexFiles.delete(b); return {}; }); lexFiles.set(b, p); }
  return (await p)[key] ?? null;
}
export async function morphDesc(code: string): Promise<string> {
  morphP ??= getJSON<Record<string, string>>("morph.json").catch(() => { morphP = null; return {}; });
  return (await morphP)[code] ?? "";
}
let fontsP: Promise<unknown> | null = null;
export function loadFonts() {
  fontsP ??= Promise.all([import("@fontsource-variable/noto-serif-hebrew"), import("@fontsource/gentium-plus/greek-ext-400.css"), import("@fontsource/gentium-plus/greek-400.css")]).catch(() => {});
  return fontsP;
}

export const dirOf = (lang: string) => (lang === "he" ? "rtl" : "ltr");
const strongLabel = (key: string) => (/^[GH]\d/.test(key) ? key.replace(/^([GH])0*(\d+)([a-zA-Z]?)$/, "$1$2$3") : "");

// ---------- links ----------
export interface Links { e2m: Map<number, number[]>; m2e: Map<number, number[]> }
/** Links for a verse, or null when the verse text doesn't match what the links were computed from. */
export function linksFor(v: ILVerse | undefined, tokCount: number): Links | null {
  if (!v || v.n !== tokCount) return null;
  const e2m = new Map<number, number[]>(), m2e = new Map<number, number[]>();
  for (let i = 0; i < v.k.length; i += 3) {
    const e = v.k[i], m = v.k[i + 1];
    (e2m.get(e) ?? e2m.set(e, []).get(e)!).push(m);
    (m2e.get(m) ?? m2e.set(m, []).get(m)!).push(e);
  }
  return { e2m, m2e };
}

/** The "different original word" marks for one verse: token index → group info. */
export function diffMarks(ch: ILChapter | null, verseId: number): Map<number, { g: number; key: string }> {
  const out = new Map<number, { g: number; key: string }>();
  ch?.d.forEach((grp, g) => { for (const [v, k, key] of grp.o) if (v === verseId) out.set(k, { g, key }); });
  return out;
}

// ---------- verse rendering ----------
/** Verse text as nodes with word spans: every word (full) or only marked words (marks). */
export function wordNodes(text: string, verseId: number, toks: Tok[], marks: Map<number, { g: number; key: string }>, all: boolean, linked?: Links | null): Node[] {
  const places = findPlaces(text, verseId);
  const people = findPeople(text, verseId);
  const out: Node[] = [];
  let pos = 0;
  toks.forEach((t, i) => {
    const pl = places.find((p) => t.s >= p.start && t.e <= p.end);
    const mk = marks.get(i);
    const person = people.find(p => t.s >= p.start && t.s < p.end);
    if (!all && !pl && !mk && !person) return;
    if (t.s > pos) out.push(document.createTextNode(text.slice(pos, t.s)));
    const sp = document.createElement("span");
    sp.textContent = t.w;
    sp.dataset.i = String(i);
    sp.className = "w";
    if (linked?.e2m.has(i)) sp.classList.add("lk");
    if (mk) { sp.classList.add("dw"); sp.dataset.g = String(mk.g); sp.dataset.key = mk.key; }
    if (pl) { sp.classList.add("place"); sp.dataset.place = pl.place.id; sp.setAttribute("role", "link"); }
    if (person) linkPerson(sp, person, verseId);
    out.push(sp);
    pos = t.e;
  });
  if (pos < text.length) out.push(document.createTextNode(text.slice(pos)));
  return out;
}

interface OWord { ms: number[]; text: string; tl: string }
function originalWords(v: ILVerse): OWord[] {
  const out: OWord[] = [];
  let cur: OWord | null = null;
  v.m.forEach((m, i) => {
    cur ??= { ms: [], text: "", tl: "" };
    cur.ms.push(i);
    if (m[4] !== "+") { out.push(cur); cur = null; }
  });
  if (cur) out.push(cur);
  return out;
}
const SHOWN_AFTER = /^[־׃׀,.;·’:!?]+/;

/** Assign each original word to an English line, keeping the original order (non-decreasing lines). */
export function assignLines(targets: (number | null)[], nLines: number): number[] {
  const n = targets.length;
  if (!n) return [];
  const INF = 1e9;
  const dp: number[][] = [], from: number[][] = [];
  for (let w = 0; w < n; w++) {
    dp.push(new Array(nLines).fill(INF)); from.push(new Array(nLines).fill(0));
    let best = INF, bestL = 0;
    for (let l = 0; l < nLines; l++) {
      if (w > 0 && dp[w - 1][l] < best) { best = dp[w - 1][l]; bestL = l; }
      const cost = targets[w] == null ? 0 : Math.abs(l - targets[w]!);
      dp[w][l] = (w === 0 ? 0 : best) + cost;
      from[w][l] = bestL;
    }
  }
  let l = dp[n - 1].indexOf(Math.min(...dp[n - 1]));
  const out = new Array(n).fill(0);
  for (let w = n - 1; w >= 0; w--) { out[w] = l; l = from[w][l]; }
  return out;
}

export interface ILHandlers { onWord(verseId: number, mi: number): void }

/**
 * The active verse as interlinear lines: each line of English, then the Hebrew/Greek behind it.
 * `vt` must already contain the verse's word spans (from wordNodes(..., all=true)) and be laid out.
 */
export function layoutInterlinear(vt: HTMLElement, v: ILVerse | undefined, lang: string, links: Links | null, verseId: number, handlers: ILHandlers) {
  // Flatten any previous layout back to a single run of English.
  const prev = vt.querySelectorAll(".il-en");
  if (prev.length) { const nodes: Node[] = []; prev.forEach((e) => nodes.push(...e.childNodes)); vt.replaceChildren(...nodes); }
  vt.classList.add("il-flat");
  // Group English nodes by visual line.
  const lines: Node[][] = [];
  let lastTop = -Infinity;
  for (const node of [...vt.childNodes]) {
    if (node instanceof HTMLElement) {
      const top = node.offsetTop;
      if (top > lastTop + 4) { lines.push([]); lastTop = top; }
    } else if (!lines.length) lines.push([]);
    lines[lines.length - 1].push(node);
  }
  vt.classList.remove("il-flat");
  const words = v ? originalWords(v) : [];
  const lineOfTok = new Map<number, number>();
  lines.forEach((ns, li) => ns.forEach((n) => { if (n instanceof HTMLElement && n.dataset.i) lineOfTok.set(Number(n.dataset.i), li); }));
  const targets = words.map((w) => {
    const ls = w.ms.flatMap((m) => links?.m2e.get(m) ?? []).map((e) => lineOfTok.get(e)).filter((x): x is number => x != null).sort((a, b) => a - b);
    return ls.length ? ls[Math.floor((ls.length - 1) / 2)] : null;
  });
  const at = assignLines(targets, Math.max(1, lines.length));
  const rows = lines.map((ns) => {
    const src = h("div", { class: "il-src", dir: dirOf(lang), lang: lang === "he" ? "he" : "grc" });
    return { el: h("div", { class: "il-line" }, h("div", { class: "il-en" }, ...ns), src), src };
  });
  if (!rows.length) rows.push({ el: h("div", { class: "il-line" }), src: h("div", { class: "il-src", dir: dirOf(lang) }) });
  words.forEach((w, wi) => {
    const t = h("span", { class: "ow-t" });
    const tl = h("span", { class: "ow-tl" });
    w.ms.forEach((mi, j) => {
      const m = v!.m[mi];
      const linked = links?.m2e.has(mi) ? " lk" : "";
      t.append(h("span", { class: "om" + linked, "data-m": String(mi), title: m[5] || "" }, m[0]));
      tl.append(h("span", { class: "om-tl", "data-m": String(mi) }, (j && lang === "he" ? "" : "") + m[1]));
      const after = m[4] !== "+" ? (SHOWN_AFTER.exec(m[4])?.[0] ?? "") : "";
      if (after) t.append(h("span", { class: "ow-p" }, after));
    });
    const main = w.ms.reduce((a, b) => (v!.m[b][0].length > v!.m[a][0].length ? b : a), w.ms[0]);
    const el = h("button", { class: "ow", type: "button", "data-main": String(main), "aria-label": `${w.ms.map((m) => v!.m[m][0]).join("")}, ${w.ms.map((m) => v!.m[m][5]).filter(Boolean).join(" ")} — open word study` }, t, tl);
    rows[Math.min(at[wi], rows.length - 1)].src.append(el);
  });
  vt.replaceChildren(...rows.map((r) => r.el));
  if (!words.length) vt.append(h("div", { class: "il-none muted small" }, "No Hebrew/Greek is available for this verse."));
  else if (!links) vt.append(h("div", { class: "il-none muted small" }, "Word links are unavailable for this verse."));
  wireHover(vt, links);
  vt.onclick = (e) => {
    const t = e.target as HTMLElement;
    const om = t.closest<HTMLElement>(".om");
    const ow = t.closest<HTMLElement>(".ow");
    if (om || ow) {
      e.stopPropagation();
      handlers.onWord(verseId, Number(om?.dataset.m ?? ow!.dataset.main));
    }
  };
}

function wireHover(vt: HTMLElement, links: Links | null) {
  let lit: Element[] = [];
  const clear = () => { lit.forEach((e) => e.classList.remove("il-hl")); lit = []; };
  const light = (toks: Set<number>, ms: Set<number>) => {
    clear();
    for (const t of toks) vt.querySelectorAll(`.w[data-i="${t}"]`).forEach((e) => lit.push(e));
    for (const m of ms) vt.querySelectorAll(`.om[data-m="${m}"], .om-tl[data-m="${m}"]`).forEach((e) => lit.push(e));
    lit.forEach((e) => e.classList.add("il-hl"));
  };
  const fromTok = (t: number) => {
    const ms = new Set(links?.e2m.get(t) ?? []);
    const toks = new Set<number>([t]);
    for (const m of ms) for (const e of links?.m2e.get(m) ?? []) toks.add(e);
    return [toks, ms] as const;
  };
  const fromMorphs = (start: number[]) => {
    const ms = new Set(start);
    const toks = new Set<number>();
    for (const m of start) for (const e of links?.m2e.get(m) ?? []) toks.add(e);
    for (const t of toks) for (const m of links?.e2m.get(t) ?? []) ms.add(m);
    return [toks, ms] as const;
  };
  vt.onpointerover = (e) => {
    const t = e.target as HTMLElement;
    const w = t.closest<HTMLElement>(".w");
    if (w && links?.e2m.has(Number(w.dataset.i))) { const [a, b] = fromTok(Number(w.dataset.i)); light(a, b); return; }
    const om = t.closest<HTMLElement>(".om, .om-tl");
    if (om) { const [a, b] = fromMorphs([Number(om.dataset.m)]); light(a, b); return; }
    const ow = t.closest<HTMLElement>(".ow");
    if (ow) { const [a, b] = fromMorphs([...ow.querySelectorAll<HTMLElement>(".om")].map((x) => Number(x.dataset.m))); light(a, b); return; }
    clear();
  };
  vt.onpointerleave = clear;
}

// ---------- "different word" tooltip ----------
let tip: HTMLElement | null = null;
export async function showDiffTip(el: HTMLElement, ch: ILChapter, verseId: number) {
  const g = ch.d[Number(el.dataset.g)];
  const key = el.dataset.key!;
  if (!g) return;
  const byKey = new Map<string, number[]>();
  for (const [v, , k] of g.o) { const l = byKey.get(k) ?? []; if (!l.includes(v % 1000)) l.push(v % 1000); byKey.set(k, l); }
  loadFonts();
  const ents = await Promise.all([...byKey.keys()].map(async (k) => [k, await lexEntry(k)] as const));
  if (!el.matches(":hover") && document.activeElement !== el && !el.classList.contains("tip-pin")) return;
  hideDiffTip();
  const word = el.textContent ?? "";
  const lang = key.startsWith("H") ? "he" : "grc";
  const fmt = (k: string, e: LexEntry | null) => h("span", { class: "dt-w" }, h("span", { class: "dt-l", lang, dir: lang === "he" ? "rtl" : "ltr" }, e?.l ?? ""), " ", h("em", {}, e?.p ?? ""));
  const here = ents.find(([k]) => k === key);
  const others = ents.filter(([k]) => k !== key);
  tip = h("div", { class: "dw-tip", role: "tooltip" },
    h("div", { class: "dt-h" }, `“${word}” in the original`),
    h("div", {}, h("span", { class: "muted" }, "Here: "), here ? fmt(key, here[1]) : ""),
    ...others.map(([k, e]) => h("div", {}, h("span", { class: "muted" }, `v. ${byKey.get(k)!.filter((v) => v !== verseId % 1000).join(", ") || verseId % 1000}: `), fmt(k, e))));
  document.body.append(tip);
  const r = el.getBoundingClientRect(), tr = tip.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2));
  const top = r.top - tr.height - 8 > 8 ? r.top - tr.height - 8 : r.bottom + 8;
  tip.style.left = `${left}px`; tip.style.top = `${top}px`;
}
export function hideDiffTip() { tip?.remove(); tip = null; }

// ---------- word card ----------
export interface CardOpts {
  key: string; plan?: Plan; onClose?: () => void;
  here?: { verseId: number; morph: Morph; english: string };
}
let openCard: { el: HTMLElement; close(): void } | null = null;

export async function openWordCard(opts: CardOpts) {
  openCard?.close();
  loadFonts();
  const body = h("div", { class: "wc-body" });
  const back = h("button", { class: "ghost small wc-back", hidden: true, onclick: () => goBack() }, "‹ Back");
  const closeBtn = h("button", { class: "ghost small wc-close", "aria-label": "Close", onclick: () => close() }, "✕");
  const panel = h("div", { class: "wc", role: "dialog", "aria-modal": "true", "aria-label": "Word study", tabindex: "-1" },
    h("div", { class: "wc-top" }, back, h("span", { class: "grow" }), closeBtn), body,
    h("p", { class: "wc-credit" }, "Lexicon: STEPBible.org (Tyndale House) brief lexicons · Hebrew & Greek text: MACULA, Clear Bible · CC BY 4.0. NIV word links are computed and may occasionally be off."));
  const scrim = h("div", { class: "wc-scrim", onclick: (e: Event) => { if (e.target === scrim) close(); } }, panel);
  const history: CardOpts[] = [];
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
  function close() {
    document.removeEventListener("keydown", onKey, true);
    scrim.classList.add("out");
    setTimeout(() => scrim.remove(), 160);
    openCard = null;
    opts.onClose?.();
  }
  function goBack() { const prev = history.pop(); if (prev) show(prev, false); }
  async function show(o: CardOpts, push = true) {
    if (push && body.childElementCount) history.push(cur);
    cur = o;
    back.hidden = !history.length;
    body.replaceChildren(h("p", { class: "muted" }, "Loading…"));
    const e = await lexEntry(o.key);
    if (cur !== o) return;
    body.replaceChildren(...await cardContent(o, e, (k) => show({ key: k, plan: o.plan })));
    panel.scrollTop = 0;
  }
  let cur: CardOpts = opts;
  document.addEventListener("keydown", onKey, true);
  document.body.append(scrim);
  openCard = { el: scrim, close };
  await show(opts, false);
  panel.focus({ preventScroll: true });
}

async function cardContent(o: CardOpts, e: LexEntry | null, open: (key: string) => void): Promise<Node[]> {
  const heb = o.key.startsWith("H") || o.key.startsWith("SFX");
  const lang = heb ? "he" : "grc";
  const out: Node[] = [];
  const lemma = e?.l || o.here?.morph[0] || "";
  const speak = speakButton(lemma, heb ? "he" : "el");
  out.push(h("header", { class: "wc-head" },
    h("div", { class: "wc-lemma", lang, dir: heb ? "rtl" : "ltr" }, lemma),
    h("div", { class: "wc-pron" }, e?.p ? h("span", {}, e.p) : null, speak),
    h("div", { class: "wc-meta" },
      [e?.g, posName(e?.s ?? ""), strongLabel(o.key) ? `Strong’s ${strongLabel(o.key)}` : "", heb ? "Hebrew" : "Greek"].filter(Boolean).join(" · "))));
  if (o.here) {
    const m = o.here.morph;
    const parse = await morphDesc(m[3]);
    out.push(section("In this verse",
      h("div", { class: "wc-here" },
        h("span", { class: "wc-form", lang, dir: heb ? "rtl" : "ltr" }, m[0]), h("em", {}, m[1]),
        o.here.english ? h("span", {}, "→ NIV “", h("strong", {}, o.here.english), "”") : h("span", { class: "muted" }, "(no single NIV word)")),
      parse ? h("p", { class: "wc-parse" }, parse) : null,
      h("p", { class: "muted small" }, formatId(o.here.verseId))));
  }
  if (e?.d) out.push(section("Meaning", h("div", { class: "wc-def", html: e.d })));
  if (e?.r?.length) {
    const total = e.r.reduce((s, [, n]) => s + n, 0);
    out.push(section("How the NIV renders it",
      h("div", { class: "wc-chips" }, ...e.r.map(([w, n]) => h("span", { class: "chip" }, w, h("span", { class: "n" }, String(n))))),
      h("p", { class: "muted small" }, `Among ${total.toLocaleString()} linked occurrences.`)));
  }
  if (e?.x?.length) {
    out.push(section(heb ? "In the Septuagint (Greek OT)" : "Behind it in the Hebrew Bible",
      h("div", { class: "wc-chips" }, ...e.x.map(([k, l, n]) =>
        h("button", { class: "chip link", type: "button", onclick: () => open(k) },
          h("span", { lang: k.startsWith("H") ? "he" : "grc" }, l), h("span", { class: "n" }, String(n))))),
      h("p", { class: "muted small" }, heb ? "Greek words the Septuagint most often uses for it — the bridge to the New Testament’s vocabulary." : "Hebrew words this Greek word most often translates in the Septuagint.")));
  }
  out.push(await occurrences(o, e));
  return out;
}

function section(title: string, ...kids: (Node | null)[]) {
  return h("section", { class: "wc-sec" }, h("h3", {}, title), ...kids);
}
const POS: Record<string, string> = { V: "verb", N: "noun", A: "adjective", "N-M": "noun, masculine", "N-F": "noun, feminine", "N-N": "noun, neuter",
  "N-M/F": "noun", Adv: "adverb", ADV: "adverb", Prep: "preposition", PREP: "preposition", Conj: "conjunction", CONJ: "conjunction", Prt: "particle" };
const posName = (s: string) => POS[s] ?? POS[s.split("-")[0]] ?? s.toLowerCase();

function speakButton(text: string, lang: "he" | "el"): HTMLElement | null {
  const synth = window.speechSynthesis;
  if (!synth || !text) return null;
  const voice = () => synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
  const b = h("button", { class: "ghost small wc-say", type: "button", title: "Hear it (modern pronunciation)", hidden: !voice(),
    onclick: () => { synth.cancel(); const u = new SpeechSynthesisUtterance(text.replace(/[֑-֯]/g, "")); u.lang = voice()!.lang; u.voice = voice()!; u.rate = 0.8; synth.speak(u); } }, "▶ Hear");
  if (!voice()) synth.addEventListener?.("voiceschanged", () => { b.hidden = !voice(); }, { once: true });
  return b;
}

async function occurrences(o: CardOpts, e: LexEntry | null): Promise<Node> {
  if (!e) return h("div");
  const sec = section(`Where it appears · ${e.c.toLocaleString()}×`);
  if (!e.o) { sec.append(h("p", { class: "muted small" }, "This word is too common to list every place it appears.")); return sec; }
  const occ: { v: number; k: number; n: number }[] = [];
  let v = 0;
  for (let i = 0; i < e.o.length; i += 3) { v += e.o[i]; occ.push({ v, k: e.o[i + 1], n: e.o[i + 2] }); }
  const verses = [...new Set(occ.map((x) => x.v))];
  const byBook = new Map<number, number>();
  for (const id of verses) { const b = splitId(id).b; byBook.set(b, (byBook.get(b) ?? 0) + 1); }
  sec.append(h("p", { class: "muted small" }, `In ${verses.length.toLocaleString()} verse${verses.length === 1 ? "" : "s"} across ${byBook.size} book${byBook.size === 1 ? "" : "s"}.`),
    h("div", { class: "wc-books" }, ...[...byBook].map(([b, n]) => h("span", { class: "chip quiet" }, BOOK_NAMES[b - 1], h("span", { class: "n" }, String(n))))));
  const list = h("ol", { class: "wc-occ" });
  const more = h("button", { class: "small", type: "button" }, "Show more");
  sec.append(list, more);
  let shown = 0;
  const page = async () => {
    const slice = verses.slice(shown, shown + 25);
    shown += slice.length;
    more.hidden = shown >= verses.length;
    const texts = await getVersesByIds(slice);
    for (const id of slice) {
      const t = texts.get(id)?.text.replace(/--/g, "—");
      const hits = occ.filter((x) => x.v === id && x.k >= 0);
      const line = h("span", { class: "wc-vt" });
      if (t) {
        const toks = tokenize(t);
        const bold = new Set<number>();
        for (const x of hits) for (let j = 0; j < x.n; j++) bold.add(x.k + j);
        let pos = 0;
        toks.forEach((tk, i) => {
          if (!bold.has(i)) return;
          line.append(t.slice(pos, tk.s), h("strong", {}, tk.w));
          pos = tk.e;
        });
        line.append(t.slice(pos));
      } else line.append(h("span", { class: "muted" }, "(text not available offline)"));
      const day = o.plan ? dayOf(o.plan, id) : 0;
      list.append(h("li", { class: id === o.here?.verseId ? "cur" : "" },
        day ? h("a", { class: "wc-ref", href: `#/day/${day}?v=${id}`, title: `Day ${day} of your plan` }, formatId(id)) : h("span", { class: "wc-ref" }, formatId(id)),
        " ", line));
    }
  };
  more.onclick = () => page();
  page().catch(() => {});
  return sec;
}

function dayOf(plan: Plan, id: number): number {
  for (let d = 0; d < plan.days.length; d++) for (const p of plan.days[d] ?? []) if (id >= p.start_id && id <= p.end_id) return d + 1;
  return 0;
}
