// Bible and Notebook. Each opens full screen; opening the other while one is open splits the screen between them.
import "./study.css";
import { h, fmtDate, stripDeadKey, ask } from "./ui";
import { topbar } from "./home";
import { BOOK_NAMES, CHAPTERS, vid, splitId, lastVerse, numberIn, verseIdsInRange, parseRefs, findRefs, type Ref } from "./books";
import { getVerses, allDocs, saveDoc, newDoc, type DocRec, type Plan } from "./store";
import { loadNames } from "./people";
import { asVersion, loadText, readingVersion, setReadingVersion, versionInfo, VERSIONS } from "./versions";
import { showLayout, loadLayout, beforeVerse, breakVerse, isPoetry } from "./layout";
import { loadPlaces, linkedText, openMapOverlay, openMapDocked, eraForVerse } from "./places";
import { loadChapter, tokenize, linksFor, diffMarks, wordNodes, layoutInterlinear, openWordCard, showDiffTip, hideDiffTip, loadFonts, type ILChapter } from "./interlinear";
import { refsText } from "./notes";
import { setAssistantContext, suggestTags } from "./assistant";
import { onSpace, onEnter, onTab, onBackspace, onShiftEnter } from "./bullets";
import * as rt from "./richtext";
import { isPhone } from "./mobile";
import * as R from "./recorder";
import { notebookAudio } from "./recordingUi";
import { openQuickAsk } from "./quickask";

type Pane = "bible" | "notebook";
const ORDER: Pane[] = ["bible", "notebook"];

function openPanes(hash = location.hash): Pane[] {
  const [path, qs] = hash.replace(/^#/, "").split("?");
  if (path !== "/study") return [];
  return ORDER.filter((p) => (new URLSearchParams(qs).get("p") ?? "").split(",").includes(p));
}
/** Where a Bible/Notebook link goes: full screen from elsewhere, split if the other one is already open. */
export function studyHref(which: Pane): string {
  const open = openPanes();
  const next = open.includes(which) ? open : ORDER.filter((p) => p === which || open.includes(p));
  return `#/study?p=${next.join(",")}`;
}
export const isStudyOpen = (which: Pane) => openPanes().includes(which);

export async function studyPage(root: HTMLElement, params: URLSearchParams, plan: Plan | null) {
  let panes = ORDER.filter((p) => (params.get("p") ?? "bible").split(",").includes(p));
  if (!panes.length) panes = ["bible"];
  // Phones show one at a time (the tab bar switches between them).
  if (isPhone() && panes.length > 1) panes = [((params.get("p") ?? "bible").split(",")[0] as Pane) === "notebook" ? "notebook" : "bible"];
  root.classList.add("fill-root");
  const close = (p: Pane) => { location.hash = `#/study?p=${panes.filter((x) => x !== p).join(",")}`; };
  const both = panes.length === 2;

  // The map, when a place is clicked in the Bible: it takes the right-hand side (in place of the notebook, if open).
  let map: { el: HTMLElement; handle: { select(id: string | null, fly?: boolean): void; setEra(id: any): void; destroy(): void } | null } | null = null;
  let mapOpening: Promise<void> | null = null;
  let pendingPlace: { place: string; verse: number } | null = null;
  async function showPlace(place: string, verse: number) {
    const era = eraForVerse(verse);
    if (window.innerWidth < 760 || !panes.includes("bible")) { openMapOverlay({ place, era, verse }); return; }
    if (mapOpening) { pendingPlace = { place, verse }; return; }
    if (map?.handle) { map.handle.setEra(era); map.handle.select(place); return; }
    const host = h("div", { class: "map-dock" });
    map = { el: h("section", { class: "study-pane map-pane", "aria-label": "Map" }, host), handle: null };
    layout();
    mapOpening = (async () => {
      const handle = await openMapDocked(host, { place, verse, era }, closeMap);
      if (map) map.handle = handle; else handle.destroy();
    })();
    try { await mapOpening; } finally { mapOpening = null; }
    if (pendingPlace && map?.handle) { const q = pendingPlace; pendingPlace = null; showPlace(q.place, q.verse); }
  }
  function closeMap() {
    if (!map) return;
    map.handle?.destroy();
    map = null;
    layout();
  }
  window.addEventListener("hashchange", () => { map?.handle?.destroy(); map = null; hideDiffTip(); }, { once: true });

  const els: Partial<Record<Pane, HTMLElement>> = {};
  let bible: Awaited<ReturnType<typeof biblePane>> | null = null;
  if (panes.includes("bible")) {
    bible = await biblePane(plan, both ? () => close("bible") : null, showPlace);
    els.bible = bible.el;
    // Opened at a passage (e.g. today's reading from the home page on a phone).
    const r = Number(params.get("r"));
    if (r) { const { b, c } = splitId(r); bible.goto({ s: r, e: vid(b, c, lastVerse(b, c)) }); }
  }
  // With the Bible beside it, a reference typed in the notebook turns the Bible to that passage.
  if (panes.includes("notebook")) els.notebook = await notebookPane(both ? () => close("notebook") : null, bible ? (r) => bible!.goto(r) : null);

  const main = h("main", { class: "study" });
  let ratio = Number(localStorage.getItem("qt-study-split")) || 0.5;
  const applyRatio = () => main.style.setProperty("--split", `${Math.round(ratio * 1000) / 10}%`);
  const grip = h("div", { class: "study-grip", role: "separator", "aria-orientation": "vertical", "aria-label": "Resize", tabindex: "0" });
  grip.addEventListener("pointerdown", (e) => {
    grip.setPointerCapture(e.pointerId);
    const r = main.getBoundingClientRect();
    const move = (ev: PointerEvent) => { ratio = Math.min(0.75, Math.max(0.25, (ev.clientX - r.left) / r.width)); applyRatio(); };
    const up = () => { grip.removeEventListener("pointermove", move); localStorage.setItem("qt-study-split", String(ratio)); };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up, { once: true });
  });
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    ratio = Math.min(0.75, Math.max(0.25, ratio + (e.key === "ArrowLeft" ? -0.05 : 0.05)));
    applyRatio(); localStorage.setItem("qt-study-split", String(ratio));
  });
  // Phones: one pane at a time, switched with a segmented control.
  const seg = h("div", { class: "study-seg", role: "tablist" }, ...ORDER.map((p) =>
    h("button", { type: "button", role: "tab", "data-p": p, onclick: () => showTab(p) }, p === "bible" ? "Bible" : "Notebook")));
  const showTab = (p: Pane) => {
    localStorage.setItem("qt-study-tab", p);
    main.dataset.show = p;
    seg.querySelectorAll<HTMLElement>("[role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.p === p)));
  };
  showTab((localStorage.getItem("qt-study-tab") as Pane) || "bible");
  applyRatio();

  function layout() {
    const left = els.bible ?? els.notebook!;
    const right = map?.el ?? (els.bible ? els.notebook : undefined);
    main.className = `study ${right ? "is-split" : "single"}${map ? " has-map" : ""}`;
    const kids: HTMLElement[] = [];
    if (right && !map && both) kids.push(seg);
    kids.push(left);
    if (right) kids.push(grip, right);
    main.replaceChildren(...kids);
  }
  layout();
  root.replaceChildren(topbar(), main);
}

// ---------------------------------------------------------------- Bible
const POS_KEY = "qt-bible-pos";
const chapterKey = (b: number, c: number) => b * 1000 + c;

function startPos(plan: Plan | null): { b: number; c: number } {
  const saved = Number(localStorage.getItem(POS_KEY));
  if (saved) { const b = Math.floor(saved / 1000), c = saved % 1000; if (CHAPTERS[b - 1]?.[c - 1]) return { b, c }; }
  const first = plan?.days[0]?.[0]?.start_id;
  return first ? { b: splitId(first).b, c: splitId(first).c } : { b: 1, c: 1 };
}
const step = (b: number, c: number, d: 1 | -1): { b: number; c: number } | null => {
  c += d;
  if (c < 1) { if (b === 1) return null; b -= 1; c = CHAPTERS[b - 1].length; }
  else if (c > CHAPTERS[b - 1].length) { if (b === 66) return null; b += 1; c = 1; }
  return { b, c };
};
const label = (p: { b: number; c: number }) => `${BOOK_NAMES[p.b - 1]} ${p.c}`;
const ARROW = (d: "l" | "r") => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="${d === "l" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

async function biblePane(plan: Plan | null, onClose: (() => void) | null, onPlace: (place: string, verse: number) => void): Promise<{ el: HTMLElement; goto(r: Ref): Promise<void> }> {
  let pos = startPos(plan);
  // Hebrew/Greek: shared with the workspace's toggle. The chosen verse (click one) shows the original beneath it.
  let version = readingVersion();
  showLayout(version);
  const wantIl = () => version === "niv84" && localStorage.getItem("qt-il") === "1"; // matched to the NIV 1984 only
  let ilOn = wantIl();
  let ilVerse = 0;
  let ilData: ILChapter | null = null;
  const verseText = new Map<number, string>();
  const ilBtn = h("button", { class: "ghost small toggle il-btn bb-il", type: "button", "aria-pressed": String(ilOn),
    title: "Show the Hebrew/Greek beneath a verse (click a verse to choose it)", onclick: () => setIl(!ilOn) },
    h("span", { class: "lbl-l" }, "Hebrew/Greek"), h("span", { class: "lbl-s", "aria-hidden": "true" }, "Heb/Gk"));
  const bookSel = h("select", { class: "bb-book", "aria-label": "Book" },
    h("optgroup", { label: "Old Testament" }, ...BOOK_NAMES.slice(0, 39).map((n, i) => h("option", { value: String(i + 1) }, n))),
    h("optgroup", { label: "New Testament" }, ...BOOK_NAMES.slice(39).map((n, i) => h("option", { value: String(i + 40) }, n))));
  const verSel = h("select", { class: "bb-ver", "aria-label": "Bible version", title: "Bible version" }, ...VERSIONS.map((v) => h("option", { value: v.id }, v.short))) as HTMLSelectElement;
  verSel.value = version;
  verSel.addEventListener("change", () => {
    version = asVersion(verSel.value); setReadingVersion(version); showLayout(version);
    ilOn = wantIl(); ilBtn.hidden = version !== "niv84"; ilBtn.setAttribute("aria-pressed", String(ilOn));
    show(pos);
  });
  ilBtn.hidden = version !== "niv84";
  const rights = h("p", { class: "bb-rights" });
  const chapSel = h("select", { class: "bb-chap", "aria-label": "Chapter" });
  const prevBtn = h("button", { class: "bb-arrow", type: "button", "aria-label": "Previous chapter", title: "Previous chapter (←)", html: ARROW("l"), onclick: () => go(-1) });
  const nextBtn = h("button", { class: "bb-arrow", type: "button", "aria-label": "Next chapter", title: "Next chapter (→)", html: ARROW("r"), onclick: () => go(1) });
  const title = h("h1", { class: "bb-title" });
  const text = h("div", { class: "bb-text", lang: "en" });
  const footPrev = h("button", { class: "bb-foot prev", type: "button", onclick: () => go(-1) });
  const footNext = h("button", { class: "bb-foot next", type: "button", onclick: () => go(1) });
  const scroller = h("div", { class: "bb-scroll" }, h("article", { class: "bb-page" }, title, text, rights, h("nav", { class: "bb-foot-nav", "aria-label": "Chapters" }, footPrev, footNext)));
  // On touch screens, a sideways swipe turns the chapter.
  let sx = 0, sy = 0, st = 0;
  scroller.addEventListener("touchstart", (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  scroller.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st < 600 && Math.abs(dx) > 70 && Math.abs(dx) > 2.2 * Math.abs(dy) && !getSelection()?.toString()) go(dx < 0 ? 1 : -1);
  }, { passive: true });
  const pane = h("section", { class: "study-pane bible-pane", "data-pane": "bible", "aria-label": "Bible" },
    h("header", { class: "pane-bar" },
      h("span", { class: "pane-name" }, "Bible"),
      h("div", { class: "bb-nav" }, prevBtn, h("div", { class: "bb-pill" }, bookSel, chapSel), nextBtn),
      h("span", { class: "grow" }), ilBtn, verSel,
      onClose ? h("button", { class: "ghost small pane-x", type: "button", "aria-label": "Close the Bible", title: "Close", onclick: onClose }, "×") : null),
    scroller);

  bookSel.addEventListener("change", () => show({ b: +bookSel.value, c: 1 }));
  chapSel.addEventListener("change", () => show({ b: pos.b, c: +chapSel.value }));
  text.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const v = t.closest<HTMLElement>(".bb-v");
    if (!v) return;
    const id = Number(v.dataset.id);
    const pl = t.closest<HTMLElement>(".place");
    if (pl) { onPlace(pl.dataset.place!, id); return; }
    // With Hebrew/Greek on, clicking a verse opens the original beneath it.
    if (ilOn && id !== ilVerse) { const prev = ilVerse; ilVerse = id; renderVerse(prev); renderVerse(id); }
  });
  text.addEventListener("pointerover", (e) => {
    const dw = (e.target as HTMLElement).closest<HTMLElement>(".w.dw");
    if (dw && ilData) showDiffTip(dw, ilData, Number(dw.closest<HTMLElement>(".bb-v")?.dataset.id));
  });
  text.addEventListener("pointerout", (e) => { if ((e.target as HTMLElement).closest(".w.dw")) hideDiffTip(); });

  function renderVerse(id: number) {
    const el = text.querySelector<HTMLElement>(`.bb-v[data-id="${id}"]`);
    const raw = verseText.get(id);
    if (!el || raw == null) return;
    const vt = el.querySelector<HTMLElement>(".vt")!;
    const isIl = ilOn && id === ilVerse;
    el.classList.toggle("il-active", isIl);
    const iv = ilData?.v[String(id)];
    const toks = tokenize(raw);
    const links = linksFor(iv, toks.length);
    const marks = links ? diffMarks(ilData, id) : new Map();
    if (!isIl) { vt.replaceChildren(...(marks.size ? wordNodes(raw, id, toks, marks, false) : linkedText(raw, id))); breakVerse(vt, id); return; }
    vt.replaceChildren(h("span", { class: "il-num" }, String(id % 1000)), ...wordNodes(raw, id, toks, marks, true, links));
    layoutInterlinear(vt, iv, ilData?.lang ?? (splitId(id).b <= 39 ? "he" : "el"), links, id, {
      onWord: (verseId, mi) => {
        const m = iv?.m[mi];
        if (!m) return;
        const english = [...new Set(links?.m2e.get(mi) ?? [])].sort((x, y) => x - y).map((i) => toks[i]?.w).filter(Boolean).join(" ");
        openWordCard({ key: m[2], plan: plan ?? undefined, here: { verseId, morph: m, english } });
      },
    });
  }
  async function setIl(on: boolean) {
    ilOn = on;
    localStorage.setItem("qt-il", on ? "1" : "0");
    ilBtn.setAttribute("aria-pressed", String(on));
    hideDiffTip();
    if (on) loadFonts();
    if (on && !ilVerse) ilVerse = hl?.s && splitId(hl.s).c === pos.c ? hl.s : vid(pos.b, pos.c, 1);
    for (const id of verseText.keys()) renderVerse(id);
  }
  let ilW = 0;
  new ResizeObserver(() => {
    if (!ilOn || !ilVerse || scroller.clientWidth === ilW) return;
    ilW = scroller.clientWidth;
    requestAnimationFrame(() => renderVerse(ilVerse));
  }).observe(scroller);
  pane.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
  });
  pane.tabIndex = -1;

  function go(d: 1 | -1) { const n = step(pos.b, pos.c, d); if (n) show(n); }
  let token = 0;
  let show = async function (p: { b: number; c: number }) {
    pos = p;
    localStorage.setItem(POS_KEY, String(chapterKey(p.b, p.c)));
    bookSel.value = String(p.b);
    chapSel.replaceChildren(...CHAPTERS[p.b - 1].map((_, i) => h("option", { value: String(i + 1) }, String(i + 1))));
    chapSel.value = String(p.c);
    const prev = step(p.b, p.c, -1), next = step(p.b, p.c, 1);
    prevBtn.disabled = !prev; nextBtn.disabled = !next;
    footPrev.hidden = !prev; footNext.hidden = !next;
    if (prev) footPrev.replaceChildren(h("span", { html: ARROW("l") }), h("span", {}, h("small", {}, "Previous"), label(prev)));
    if (next) footNext.replaceChildren(h("span", {}, h("small", {}, "Next"), label(next)), h("span", { html: ARROW("r") }));
    title.replaceChildren(h("span", { class: "bb-book-name" }, BOOK_NAMES[p.b - 1]), h("span", { class: "bb-chap-num" }, String(p.c)));
    setAssistantContext({ verse_id: vid(p.b, p.c, 1), page: "Bible" });
    const my = ++token;
    const s = vid(p.b, p.c, 1), e = vid(p.b, p.c, lastVerse(p.b, p.c));
    const ids = verseIdsInRange(s, e);
    if (!text.childElementCount) text.append(h("p", { class: "muted" }, "Loading…"));
    let trouble = "";
    const v0 = version, verses = await getVerses(s, e, ids.length, v0).catch((err) => { trouble = err?.message ?? ""; return new Map(); });
    const notice = v0 === "niv84" ? versionInfo(v0).name : (await loadText(v0, p.b, p.c).catch(() => null))?.copyright || versionInfo(v0).name;
    if (my !== token) return;
    rights.replaceChildren(...(verses.size ? [notice, ...(v0 === "esv" ? [" ", h("a", { href: "https://www.esv.org", target: "_blank", rel: "noopener" }, "www.esv.org")] : [])] : []));
    if (!verses.size) { text.replaceChildren(h("p", { class: "muted" }, trouble || (navigator.onLine ? "This chapter couldn’t be loaded." : "You’re offline and this chapter isn’t saved on this device yet."))); return; }
    ilData = v0 === "niv84" ? await loadChapter(p.b, p.c) : null;
    if (my !== token) return;
    verseText.clear();
    // Another edition may have verses the NIV leaves out, so its own are shown, not ours.
    for (const id of v0 === "niv84" ? ids : [...verses.keys()]) { const v = verses.get(id); if (v) verseText.set(id, v.text.replace(/--/g, "\u2014")); }
    if (ilOn) ilVerse = hl && splitId(hl.s).b === p.b && splitId(hl.s).c === p.c ? hl.s : vid(p.b, p.c, 1);
    text.replaceChildren(h("div", { class: `bb-flow${isPoetry(s) ? " poetry" : ""}` }, ...[...verseText.keys()].flatMap((id, i) =>
      [...beforeVerse(id, i === 0), h("span", { class: "bb-v", "data-id": String(id) }, h("sup", {}, numberIn(id, v0)), h("span", { class: "vt" })), " "])));
    for (const id of verseText.keys()) renderVerse(id);
    scroller.scrollTop = 0;
  };
  let hl: Ref | null = null;
  function paintHl() {
    text.querySelectorAll(".bb-v.hl").forEach((e) => e.classList.remove("hl"));
    if (!hl) return;
    const vs = [...text.querySelectorAll<HTMLElement>(".bb-v")].filter((e) => { const id = Number(e.dataset.id); return id >= hl!.s && id <= hl!.e; });
    vs.forEach((e) => e.classList.add("hl"));
    if (ilOn && vs.length && hl.s !== ilVerse) { const prev = ilVerse; ilVerse = Number(vs[0].dataset.id); renderVerse(prev); renderVerse(ilVerse); }
    if (!vs.length) return;
    // Bring the passage into view (top third of the column) without moving the rest of the page.
    const top = vs[0].getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: Math.max(0, top - scroller.clientHeight * 0.28), behavior: "smooth" });
  }
  async function goto(r: Ref) {
    const { b, c, v } = splitId(r.s);
    hl = { s: r.s, e: v === 1 && r.e === vid(b, c, lastVerse(b, c)) ? r.s - 1 : r.e }; // a whole chapter: no highlight
    if (b !== pos.b || c !== pos.c) await show({ b, c }); else paintHl();
  }
  const show0 = show;
  show = async (p) => { await show0(p); if (hl && splitId(hl.s).b === p.b && splitId(hl.s).c === p.c) paintHl(); else hl = null; };
  loadPlaces().then(() => show(pos)).catch(() => {});
  loadLayout().then((on) => { if (on && !text.querySelector(".sec-title, .ly-para, .ly-line")) show(pos); });
  loadNames().then(() => { for (const id of verseText.keys()) renderVerse(id); }).catch(() => {});
  await show(pos);
  return { el: pane, goto };
}

// ---------------------------------------------------------------- Notebook
const BACK = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M12 4.5 6.5 10l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const FOLDER_ICON = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M2.8 6.2V15a1.4 1.4 0 0 0 1.4 1.4h11.6a1.4 1.4 0 0 0 1.4-1.4V7.6a1.4 1.4 0 0 0-1.4-1.4H10L8.3 4.3H4.2a1.4 1.4 0 0 0-1.4 1.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const PLUS = `<svg viewBox="0 0 32 32" width="34" height="34"><path d="M16 5v22M5 16h22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const MODE_KEY = "qt-nb-mode";
/** A page is either his own lesson or notes on someone else's (older pages are all notes). */
const isOwn = (d: DocRec) => d.meta?.mode === "own";
const isFolder = (d: DocRec) => d.meta?.type === "folder";
const hashText = (s: string) => { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return String(x); };
// Opening and closing a page: the card grows into the page (and shrinks back) on one ease-in-out curve:
// a slow start, a quick middle and a long, soft landing.
const MORPH_EASE = "cubic-bezier(.76, 0, .18, 1)";
const MORPH_OPEN = 620, MORPH_CLOSE = 560;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

async function notebookPane(onClose: (() => void) | null, onRef: ((r: Ref) => void) | null): Promise<HTMLElement> {
  const stage = h("div", { class: "nb-stage" });
  const search = h("input", { type: "search", class: "nb-search", placeholder: "Search pages…", "aria-label": "Search notebook" }) as HTMLInputElement;
  const backLabel = h("span", {}, "All pages");
  const backBtn = h("button", { class: "ghost small nb-back", type: "button", onclick: () => back() }, h("span", { html: BACK }), backLabel);
  // A new page starts in whichever mode was used last.
  const newPage = () => newDoc("notebook", { meta: { heard_on: today(), mode: localStorage.getItem(MODE_KEY) === "own" ? "own" : "heard", ...(folder ? { folder: folder.id } : {}) } });
  /** The first card in the grid: the same size and shape as a page, with just a plus. */
  const plusCard = () => {
    const card = h("button", { class: "nb-card nb-plus", "data-id": "new", type: "button", "aria-label": "New page", title: "New page", onclick: () => openPage(newPage(), card, true) },
      h("span", { class: "nb-plus-ic", "aria-hidden": "true", html: PLUS }));
    return card;
  };
  const newFolderBtn = h("button", { class: "ghost small nb-new-folder", type: "button", title: "New folder", onclick: async () => {
    const f = newDoc("notebook", { meta: { type: "folder" } });
    await saveDoc(f);
    openFolder(f, newFolderBtn, true);
  } }, h("span", { html: FOLDER_ICON }), "New folder");
  let folder: DocRec | null = null;   // the folder being looked at, if any
  let current: DocRec | null = null;
  // A new page isn't stored until something is written on it, so a page left blank never existed.
  const unsaved = new Set<string>();
  const recorded = new Set<string>(); // recorded on during this visit: never blank
  const isBlank = (d: DocRec) => !isFolder(d) && !d.meta?.rec_notes && !recorded.has(d.id)
    && ![d.title, d.meta?.speaker, d.meta?.passage, rt.stripMd(d.body).replace(/[•◦▪]/g, "")].some((t) => t?.trim());
  /** A stored page that was emptied out goes too, but only once we're sure no recording belongs to it. */
  async function dropIfBlank(d: DocRec) {
    if (d.deleted || unsaved.has(d.id) || !isBlank(d) || (await R.hasRecordings(d.id)) !== false) return;
    if (current?.id === d.id || !isBlank(d)) return; // reopened meanwhile
    d.deleted = true; await saveDoc(d);
    while (morph) await new Promise((ok) => setTimeout(ok, 60)); // let the closing motion finish
    renderGrid();
  }
  // Recording a sermon while taking notes (see recorder.ts / recordingUi.ts).
  // The open page plugs into these (see editor()): playback highlighting, Select mode, adding drafted notes.
  let pageHooks: { heard(t: number, playing: boolean): void; selectMode(on: boolean): void } | null = null;
  const audio = notebookAudio({
    beforeStart: async () => { if (current) { unsaved.delete(current.id); recorded.add(current.id); await saveDoc(current); } },
    // Notes made from the recording live with the page (shown in the Transcript / Notes window, never in the page itself).
    notes: {
      get: () => (current?.meta?.rec_notes ? { md: current.meta.rec_notes, parts: current.meta.rec_notes_parts ?? 0 } : null),
      set: (md, parts) => { if (!current) return; current.meta = { ...(current.meta ?? {}), rec_notes: md, rec_notes_parts: parts }; saveDoc(current); },
    },
    onTime: (t, playing) => pageHooks?.heard(t, playing),
    onSelectMode: (on) => { pane.classList.toggle("nb-selecting", on); pageHooks?.selectMode(on); },
  });
  R.setPageContext(async (docId) => {
    const doc = (await allDocs("notebook")).find((x) => x.id === docId);
    return doc ? { title: doc.title, speaker: doc.meta?.speaker ?? "", notes: rt.stripMd(doc.body) } : null;
  });
  R.initRecordings();
  const pane = h("section", { class: "study-pane notebook-pane", "data-pane": "notebook", "aria-label": "Notebook" },
    h("header", { class: "pane-bar" },
      h("span", { class: "pane-name" }, "Notebook"), backBtn, h("span", { class: "grow" }), audio.control, search, newFolderBtn,
      onClose ? h("button", { class: "ghost small pane-x", type: "button", "aria-label": "Close the notebook", title: "Close", onclick: onClose }, "×") : null),
    audio.bar,
    stage,
    audio.panel);
  let leave: (() => void) | null = null; // flushes the open page before leaving it
  search.addEventListener("input", () => renderGrid());

  // ---------- tags, generated behind the scenes ----------
  const tagTimers = new Map<string, number>();
  const tagging = new Set<string>();
  function scheduleTags(d: DocRec, now = false, onDone?: () => void) {
    clearTimeout(tagTimers.get(d.id));
    const run = async () => {
      const text = rt.stripMd(d.body).trim();
      const hash = hashText(`${d.title}\n${text}`);
      if (text.length < 60 || d.meta?.tag_hash === hash || tagging.has(d.id)) return;
      tagging.add(d.id);
      try {
        const tags = await suggestTags(d.title, text);
        if (tags.length) { d.tags = tags; d.meta = { ...(d.meta ?? {}), tag_hash: hash }; await saveDoc(d); onDone?.(); if (!current) renderGrid(); }
      } catch { /* offline or not set up: try again after the next edit */ } finally { tagging.delete(d.id); }
    };
    if (now) run(); else tagTimers.set(d.id, window.setTimeout(run, 15000));
  }

  // ---------- the pages and folders ----------
  const sortPages = (a: DocRec, b: DocRec) => (b.meta?.heard_on ?? b.created_at).localeCompare(a.meta?.heard_on ?? a.created_at) || b.updated_at.localeCompare(a.updated_at);
  const dateOf = (d: DocRec) => d.meta?.heard_on ? fmtDate(d.meta.heard_on, { month: "short", day: "numeric", year: "numeric" }) : "";
  function paintChrome() {
    const editing = !!current;
    pane.classList.toggle("editing", editing);
    pane.classList.toggle("in-folder", !editing && !!folder);
    backLabel.textContent = editing && folder ? (folder.title || "Untitled folder") : "All pages";
    search.placeholder = folder ? "Search this folder…" : "Search pages…";
  }
  function pageCard(d: DocRec) {
    const card = h("button", { class: `nb-card${R.liveRecording()?.docId === d.id ? " is-recording" : ""}`, type: "button", "data-id": d.id, draggable: "true", onclick: () => openPage(d, card) },
      h("span", { class: "nb-card-t" }, d.title || "Untitled"),
      h("span", { class: "nb-card-m" }, [isOwn(d) ? "My lesson" : d.meta?.speaker, dateOf(d)].filter(Boolean).join(" · ") || " "),
      h("span", { class: "nb-card-x" }, rt.stripMd(d.body.slice(0, 900)).trim() || "Empty page"),
      d.tags.length ? h("span", { class: "nb-card-tags" }, ...d.tags.slice(0, 3).map((t) => h("span", { class: "nb-tag" }, t))) : null);
    card.addEventListener("dragstart", (e) => { e.dataTransfer?.setData("text/x-qt-page", d.id); e.dataTransfer!.effectAllowed = "move"; card.classList.add("is-dragging"); });
    card.addEventListener("dragend", () => card.classList.remove("is-dragging"));
    return card;
  }
  function folderCard(f: DocRec, inside: DocRec[]) {
    const card = h("button", { class: "nb-card nb-folder", type: "button", "data-id": f.id, onclick: () => openFolder(f, card) },
      h("span", { class: "nb-folder-ic", html: FOLDER_ICON }),
      h("span", { class: "nb-card-t" }, f.title || "Untitled folder"),
      h("span", { class: "nb-card-m" }, inside.length === 1 ? "1 page" : `${inside.length} pages`),
      h("span", { class: "nb-folder-list" }, ...inside.slice(0, 4).map((p) => h("span", {}, p.title || "Untitled")),
        inside.length ? null : h("span", { class: "muted" }, "Drag pages here")));
    // Drop a page on a folder to file it there.
    card.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("text/x-qt-page")) { e.preventDefault(); card.classList.add("is-drop"); } });
    card.addEventListener("dragleave", () => card.classList.remove("is-drop"));
    card.addEventListener("drop", async (e) => {
      e.preventDefault(); card.classList.remove("is-drop");
      const id = e.dataTransfer?.getData("text/x-qt-page");
      const page = id && (await allDocs("notebook")).find((x) => x.id === id);
      if (page) { page.meta = { ...(page.meta ?? {}), folder: f.id }; await saveDoc(page); renderGrid(); }
    });
    return card;
  }
  async function buildGrid(): Promise<HTMLElement> {
    const q = search.value.trim().toLowerCase();
    const all = await allDocs("notebook");
    const folders = all.filter(isFolder).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    const live = new Set(folders.map((f) => f.id));
    const pages = all.filter((d) => !isFolder(d));
    const inFolder = (d: DocRec) => (d.meta?.folder && live.has(d.meta.folder) ? d.meta.folder : null);
    const match = (d: DocRec) => !q || `${d.title} ${rt.stripMd(d.body)} ${isOwn(d) ? `my lesson ${d.meta?.passage ?? ""}` : d.meta?.speaker ?? ""} ${d.tags.join(" ")}`.toLowerCase().includes(q);
    paintChrome();
    if (folder) {
      // Inside a folder: its name (editable), then its pages.
      const f = folder;
      const mine = pages.filter((d) => inFolder(d) === f.id && match(d)).sort(sortPages);
      const name = h("input", { class: "nb-folder-name", value: f.title, placeholder: "Folder name", "aria-label": "Folder name" }) as HTMLInputElement;
      let t: number | undefined;
      name.addEventListener("input", () => { f.title = name.value; clearTimeout(t); t = window.setTimeout(() => saveDoc(f), 500); });
      name.addEventListener("blur", () => { clearTimeout(t); saveDoc(f); });
      name.addEventListener("keydown", (e) => { if (e.key === "Enter") name.blur(); });
      const count = pages.filter((d) => inFolder(d) === f.id).length;
      const head = h("div", { class: "nb-folder-head" },
        h("span", { class: "nb-folder-ic big", html: FOLDER_ICON }), name,
        h("span", { class: "nb-card-m" }, count === 1 ? "1 page" : `${count} pages`),
        h("span", { class: "grow" }),
        h("button", { class: "ghost small danger", type: "button", onclick: async () => {
          if (!(await ask(`Delete the folder “${f.title || "Untitled folder"}”? ${count ? "Its pages move back to All pages." : ""}`, { ok: "Delete folder", danger: true }))) return;
          for (const d of pages.filter((d) => inFolder(d) === f.id)) { d.meta = { ...(d.meta ?? {}) }; delete d.meta.folder; await saveDoc(d); }
          f.deleted = true; await saveDoc(f);
          back();
        } }, "Delete folder"));
      const grid = h("div", { class: "nb-grid" }, ...(q ? [] : [plusCard()]), ...mine.map(pageCard));
      if (q && !mine.length) grid.append(h("p", { class: "muted nb-none" }, "No pages match."));
      return h("div", { class: "nb-grid-wrap nb-folder-view", "data-folder": f.id }, head, grid);
    }
    // All pages: folders first, then loose pages. A search looks through every page, folders included.
    const shown = q ? pages.filter(match).sort(sortPages) : pages.filter((d) => !inFolder(d)).sort(sortPages);
    const grid = h("div", { class: "nb-grid" },
      ...(q ? [] : folders.map((f) => folderCard(f, pages.filter((d) => inFolder(d) === f.id).sort(sortPages)))),
      ...shown.map(pageCard));
    if (!q) grid.prepend(plusCard());
    if (q && !shown.length) grid.append(h("p", { class: "muted nb-none" }, "No pages match."));
    return h("div", { class: "nb-grid-wrap" }, grid);
  }
  async function renderGrid() {
    if (current || morph) return;
    const el = await buildGrid();
    if (current || morph) return;
    const old = stage.querySelector<HTMLElement>(".nb-grid-wrap");
    const top = old && old.dataset.folder === el.dataset.folder ? old.scrollTop : 0;
    stage.replaceChildren(el);
    if (top) el.scrollTop = top;
  }

  // ---------- the morph between a card and the full page ----------
  // A plain "shell" (the card's paper) is animated inside the notebook pane, so in split screen the page
  // grows to fill just the notebook's half, wherever the divider sits.
  let morph: { stop(): void } | null = null;
  const inStage = (r: DOMRect) => {
    const s = stage.getBoundingClientRect();
    return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height, sw: s.width, sh: s.height };
  };
  /** Where a page grows from: its card, the "+ Start a page" button, or (for "+ New page") the corner under it. */
  function originOf(from: HTMLElement | null) {
    const s = stage.getBoundingClientRect();
    if (from && stage.contains(from)) return { ...inStage(from.getBoundingClientRect()), r: parseFloat(getComputedStyle(from).borderRadius) || 18 };
    const w = Math.min(220, s.width * .5), hh = 140;
    const right = from ? Math.min(s.width - 12, from.getBoundingClientRect().right - s.left) : s.width / 2 + w / 2;
    return { x: Math.max(12, right - w), y: 12, w, h: hh, sw: s.width, sh: s.height, r: 18 };
  }
  const shellFor = (card: HTMLElement | null) => {
    const shell = h("div", { class: "nb-morph", "aria-hidden": "true" });
    let ghost: HTMLElement | null = null;
    if (card?.classList.contains("nb-card")) {
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.classList.add("nb-ghost"); ghost.classList.remove("is-recording", "is-drop", "is-dragging");
      ghost.removeAttribute("data-id");
      const r = card.getBoundingClientRect();
      Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px` });
      shell.append(ghost);
    }
    return { shell, ghost };
  };
  const box = (x: number, y: number, w: number, hh: number, r: number) => ({ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hh}px`, borderRadius: `${r}px` });
  // The page itself is clipped to the same moving shape, so its words appear inside the growing paper.
  const clip = (o: { x: number; y: number; w: number; h: number; sw: number; sh: number }, r: number) =>
    ({ clipPath: `inset(${o.y}px ${o.sw - o.x - o.w}px ${o.sh - o.y - o.h}px ${o.x}px round ${r}px)` });
  const FULL = (o: { sw: number; sh: number }) => ({ x: 0, y: 0, w: o.sw, h: o.sh, sw: o.sw, sh: o.sh });
  /** Run a set of animations; `stop()` jumps to the end state so a quick second click never leaves layers behind. */
  function play(anims: Animation[], cleanup: () => void) {
    let done = false;
    const end = () => { if (done) return; done = true; anims.forEach((a) => a.cancel()); cleanup(); if (morph === handle) morph = null; };
    const handle = { stop: end };
    morph = handle;
    Promise.all(anims.map((a) => a.finished)).then(end, () => {});
  }

  /** A card (or button) grows into `incoming`, which fills the notebook pane. */
  function grow(from: HTMLElement | null, incoming: HTMLElement, toPaper = false) {
    const o = originOf(from);
    const before = Array.from(stage.children) as HTMLElement[];
    if (reducedMotion()) { stage.replaceChildren(incoming); return; }
    const { shell, ghost } = shellFor(from);
    incoming.classList.add("nb-layer");
    stage.append(shell, incoming);
    const t = { duration: MORPH_OPEN, fill: "both" as const };
    const cs = getComputedStyle(pane);
    play([
      shell.animate([box(o.x, o.y, o.w, o.h, o.r), box(0, 0, o.sw, o.sh, 0)], { ...t, easing: MORPH_EASE }),
      ...(toPaper ? [shell.animate([{ backgroundColor: cs.getPropertyValue("--panel") }, { backgroundColor: cs.getPropertyValue("--paper") }], { ...t, easing: MORPH_EASE })] : []),
      ...(ghost ? [ghost.animate([{ opacity: 1 }, { opacity: 1, offset: .1 }, { opacity: 0, offset: .4 }, { opacity: 0 }], t)] : []),
      ...before.map((el) => el.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.985)" }], { ...t, easing: "cubic-bezier(.4, 0, .6, 1)" })),
      incoming.animate([clip(o, o.r), clip(FULL(o), 0)], { ...t, easing: MORPH_EASE }),
      incoming.animate([{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1, offset: .78 }, { opacity: 1 }], t),
    ], () => { before.forEach((el) => el.remove()); shell.remove(); incoming.classList.remove("nb-layer"); });
  }
  /** `outgoing` (a page or a folder) shrinks back into its card in `grid`. */
  function shrink(outgoing: HTMLElement, grid: HTMLElement, id: string | null, fromPaper = false) {
    if (reducedMotion()) { stage.replaceChildren(grid); return; }
    outgoing.classList.add("nb-layer");
    stage.prepend(grid);
    const card = id ? grid.querySelector<HTMLElement>(`.nb-card[data-id="${id}"]`) : null;
    card?.scrollIntoView({ block: "nearest" });
    const s = stage.getBoundingClientRect();
    const o = card ? { ...inStage(card.getBoundingClientRect()), r: 18 }
      : { x: s.width / 2 - 60, y: s.height / 3, w: 120, h: 80, sw: s.width, sh: s.height, r: 18 }; // a deleted page just dissolves
    const { shell, ghost } = shellFor(card);
    stage.insertBefore(shell, outgoing);
    if (card) card.style.visibility = "hidden";
    const t = { duration: MORPH_CLOSE, fill: "both" as const };
    const cs = getComputedStyle(pane);
    play([
      shell.animate([box(0, 0, o.sw, o.sh, 0), box(o.x, o.y, o.w, o.h, o.r)], { ...t, easing: MORPH_EASE }),
      ...(fromPaper ? [shell.animate([{ backgroundColor: cs.getPropertyValue("--paper") }, { backgroundColor: cs.getPropertyValue("--panel") }], { ...t, easing: MORPH_EASE })] : []),
      ...(card ? [] : [shell.animate([{ opacity: 1 }, { opacity: 1, offset: .4 }, { opacity: 0 }], t)]),
      ...(ghost ? [ghost.animate([{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1, offset: .85 }, { opacity: 1 }], t)] : []),
      outgoing.animate([clip(FULL(o), 0), clip(o, o.r)], { ...t, easing: MORPH_EASE }),
      outgoing.animate([{ opacity: 1 }, { opacity: 1, offset: .25 }, { opacity: 0, offset: .66 }, { opacity: 0 }], t),
      grid.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 0, transform: "scale(.985)", offset: .15 }, { opacity: 1, transform: "scale(1)" }], { ...t, easing: "cubic-bezier(.4, 0, .6, 1)" }),
    ], () => { outgoing.remove(); shell.remove(); if (card) card.style.visibility = ""; });
    card?.focus({ preventScroll: true });
  }

  function openPage(d: DocRec, from: HTMLElement | null, fresh = false) {
    morph?.stop();
    leave?.();
    const { sheet, focus } = editor(d, fresh);
    paintChrome();
    grow(from, sheet);
    focus();
  }
  async function openFolder(f: DocRec, from: HTMLElement | null, fresh = false) {
    morph?.stop();
    folder = f;
    const view = await buildGrid();
    grow(from, view, true);
    if (fresh) { const n = view.querySelector<HTMLInputElement>(".nb-folder-name"); n?.focus({ preventScroll: true }); }
  }
  /** "Back": from a page to the pages it sits among, or from a folder to all pages. */
  async function back() {
    if (current) return showGrid();
    if (!folder) return;
    morph?.stop();
    const was = folder;
    folder = null;
    const view = stage.querySelector<HTMLElement>(".nb-folder-view");
    const grid = await buildGrid();
    if (current || folder) return;
    if (!view) { stage.replaceChildren(grid); return; }
    shrink(view, grid, was.deleted ? null : was.id, true);
  }

  async function showGrid() {
    morph?.stop();
    const was = current;
    leave?.(); leave = null;
    current = null;
    // Land where the page now lives (it may have been moved to another folder while open).
    if (was && !isFolder(was)) {
      const fid = was.meta?.folder;
      folder = fid ? (await allDocs("notebook")).find((x) => x.id === fid && isFolder(x)) ?? null : null;
    }
    const sheet = stage.querySelector<HTMLElement>(".nb-sheet");
    const grid = await buildGrid();
    if (current) return; // a page was opened meanwhile
    if (!sheet) { stage.replaceChildren(grid); return; }
    shrink(sheet, grid, was && !was.deleted ? (unsaved.has(was.id) ? "new" : was.id) : null); // a blank page folds back into the +
  }

  // ---------- one page, full size ----------
  function editor(d: DocRec, fresh: boolean): { sheet: HTMLElement; focus(): void } {
    current = d;
    d.meta ??= {};
    let timer: number | undefined;
    const status = h("span", { class: "nb-status", "aria-live": "polite" });
    const tagRow = h("div", { class: "nb-tags", title: "Tags are added automatically from what you write" });
    const paintTags = () => tagRow.replaceChildren(...(d.tags.length ? [h("span", { class: "nb-tags-l" }, "Tags"), ...d.tags.map((t) => h("span", { class: "nb-tag" }, t))] : []));
    paintTags();
    const save = (now = false) => {
      clearTimeout(timer); timer = undefined;
      if (unsaved.has(d.id)) { if (isBlank(d)) return; unsaved.delete(d.id); }
      status.textContent = "Saving…";
      // Scripture mentioned in the page is recorded with it (for search and the assistant).
      const seen = new Set<string>();
      d.refs = findRefs(`${isOwn(d) ? d.meta?.passage ?? "" : ""}\n${d.body}`).flatMap((x) => x.refs).filter((r) => { const k = `${r.s}-${r.e}`; return !seen.has(k) && !!seen.add(k); }).slice(0, 30);
      const run = async () => { await saveDoc(d); status.textContent = "Saved"; };
      if (now) run(); else timer = window.setTimeout(run, 600);
      scheduleTags(d, false, paintTags);
    };
    const input = (cls: string, attrs: Record<string, any>, get: () => string, set: (v: string) => void) => {
      const el = h("input", { class: cls, ...attrs, value: get() });
      el.addEventListener("input", (e) => { stripDeadKey(el, e); set(el.value); save(); });
      el.addEventListener("blur", () => { if (timer) save(true); });
      return el;
    };
    const titleIn = input("nb-title", { placeholder: "Title", "aria-label": "Title" }, () => d.title, (v) => (d.title = v));
    const speaker = input("nb-meta-in", { placeholder: "Speaker", "aria-label": "Speaker" }, () => d.meta!.speaker ?? "", (v) => (d.meta!.speaker = v));
    const passage = input("nb-meta-in", { placeholder: "Main passage, e.g. John 15:1-17", "aria-label": "Main passage", autocapitalize: "words" }, () => d.meta!.passage ?? "", (v) => {
      d.meta!.passage = v;
      clearTimeout(followT);
      followT = window.setTimeout(() => follow(findRefs(v)[0]?.refs[0]), 600);
    });
    const date = input("nb-meta-in nb-date", { type: "date", "aria-label": "Date" }, () => d.meta!.heard_on ?? "", (v) => (d.meta!.heard_on = v));
    // Follow references: the one just typed or the one the caret is placed in.
    let lastRef = "", followT: number | undefined;
    const follow = (r: Ref | undefined, force = false) => {
      if (!r || !onRef) return;
      const k = `${r.s}-${r.e}`;
      if (k === lastRef && !force) return;
      lastRef = k; onRef(r);
    };
    const refAtCaret = (typing: boolean) => {
      const t = plain, at = caret();
      return findRefs(t).find((x) => x.start <= at && at <= x.end + (typing ? 2 : 0) && !/\n/.test(t.slice(x.end, at)))?.refs[0];
    };
    // The page body: a small rich-text editor (bold, italic, underline, headings, bullets).
    const body = h("div", { class: "nb-text", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Notes",
      spellcheck: "true" });
    // My lesson / Taking notes: changes which details are asked for, never what has been written.
    const modeBtns = ([["own", "My lesson"], ["heard", "Taking notes"]] as const).map(([m, label]) =>
      h("button", { type: "button", role: "radio", "data-m": m, onclick: () => { d.meta!.mode = m; localStorage.setItem(MODE_KEY, m); paintMode(); save(true); } }, label));
    const modeRow = h("div", { class: "nb-mode", role: "radiogroup", "aria-label": "What this page is for" }, ...modeBtns);
    modeRow.addEventListener("keydown", (e) => {
      if (!/^Arrow/.test(e.key)) return;
      e.preventDefault();
      const next = modeBtns[isOwn(d) ? 1 : 0];
      next.click(); next.focus();
    });
    const TIP = "  Type “- ” for a bullet, “# ” for a heading.";
    const paintMode = () => {
      const own = isOwn(d);
      for (const b of modeBtns) { const on = (b.dataset.m === "own") === own; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
      titleIn.placeholder = own ? "Lesson title" : "Sermon or lesson title";
      speaker.hidden = own; passage.hidden = !own;
      date.title = own ? "Date you’ll teach it" : "Date heard"; date.setAttribute("aria-label", date.title);
      body.dataset.ph = (own ? "The big idea, your outline, scriptures, illustrations, how to apply it…" : "Main points, scriptures, quotes, questions, what to apply…") + TIP;
      pane.classList.toggle("own-lesson", own);
    };
    const initial = rt.parseMd(d.body);
    for (const [i, m] of d.meta?.marks ?? []) if (initial[i]) initial[i].m = m;
    rt.render(body, initial);
    // Bullet hanging indents are measured in the page's font (again once web fonts have loaded).
    requestAnimationFrame(() => rt.measureHang(body));
    document.fonts?.ready.then(() => rt.measureHang(body));
    try { document.execCommand("defaultParagraphSeparator", false, "div"); } catch { /* older Safari */ }
    let plain = rt.stripMd(d.body);
    const paintEmpty = () => body.classList.toggle("is-empty", !plain && rt.kindAt(body) === "p" && body.childNodes.length <= 1);
    paintEmpty();
    const caret = () => rt.getSel(body)?.e ?? plain.length;
    const sync = () => {
      const { lines } = rt.scan(body);
      d.body = rt.toMd(lines); plain = rt.plainOf(lines);
      const marks = lines.flatMap((l, i) => (l.m ? [[i, l.m] as [number, string]] : []));
      if (marks.length || d.meta?.marks?.length) d.meta = { ...(d.meta ?? {}), marks };
      rt.paintLists(body);
      paintEmpty(); paintTools();
    };
    // ---- Undo / redo: the page keeps its own history, since re-rendering (bullets, headings, pasted
    // notes) would confuse the browser's. A run of typing is one step; Enter, formatting and list
    // changes are steps of their own.
    type Snap = { lines: rt.Line[]; sel: { s: number; e: number } | null };
    const hist: Snap[] = [];
    let hi = -1, lastAt = 0, lastKind = "", quiet = false;
    const TYPING = new Set(["insertText", "deleteContentBackward", "deleteContentForward", "deleteWordBackward", "deleteWordForward"]);
    function record(kind: string) {
      const snap: Snap = { lines: rt.scan(body).lines, sel: rt.getSel(body) };
      const now = performance.now();
      if (hi >= 0 && TYPING.has(kind) && kind === lastKind && now - lastAt < 1200) hist[hi] = snap;
      else { hist.splice(hi + 1); hist.push(snap); if (hist.length > 400) hist.shift(); hi = hist.length - 1; }
      lastAt = now; lastKind = kind;
      paintHistory();
    }
    /** Several edits that should undo as one. */
    function batch(fn: () => void) {
      quiet = true;
      try { fn(); } finally { quiet = false; }
      record("batch");
    }
    function restore(to: number) {
      if (to < 0 || to >= hist.length) return;
      hi = to; lastKind = "";
      const snap = hist[hi];
      body.focus({ preventScroll: true });
      rt.render(body, snap.lines);
      if (snap.sel) rt.setSel(body, snap.sel.s, snap.sel.e);
      sync(); save();
      paintHistory();
    }
    const undo = () => restore(hi - 1);
    const redo = () => restore(hi + 1);
    // While this page is being recorded, each line remembers when in the sermon it was written.
    const blockAtCaret = (): HTMLElement | null => {
      let n: Node | null = getSelection()?.anchorNode ?? null;
      while (n && n.parentNode !== body) n = n.parentNode;
      return n instanceof HTMLElement ? n : null;
    };
    const stamp = () => {
      const l = R.liveRecording();
      if (!l || l.docId !== d.id) return;
      const b = blockAtCaret();
      if (b && (!b.dataset.m || (b.textContent ?? "").replace(/^\s*[•◦▪]\s?/, "").length <= 1)) rt.markBlock(b, `${l.id}@${l.elapsed.toFixed(1)}`);
    };
    const tidy = () => {
      if (!rt.needsTidy(body)) return;
      const sel = rt.getSel(body);
      rt.render(body, rt.scan(body).lines);
      if (sel && document.activeElement === body) rt.setSel(body, sel.s, sel.e);
    };
    /** Apply a bullets.ts edit (offsets in the plain text) through the browser, so undo still works. */
    const apply = (ed: { from: number; to: number; text: string; caret: number }) => batch(() => {
      rt.setSel(body, ed.from, ed.to);
      if (ed.text.startsWith("\n")) {
        if (ed.from !== ed.to) document.execCommand("delete");
        document.execCommand("insertParagraph");
        if (ed.text.length > 1) document.execCommand("insertText", false, ed.text.slice(1));
      } else if (ed.text) document.execCommand("insertText", false, ed.text);
      else if (ed.from !== ed.to) document.execCommand("delete");
      tidy();
      rt.setSel(body, ed.caret);
      sync(); save();
    });
    body.addEventListener("input", (e) => {
      const ie = e as InputEvent;
      if (ie.isComposing) return;
      stamp();
      tidy();
      sync();
      if (!quiet) record(ie.inputType);
      const at = caret();
      // "- " starts a bullet; "# " and "## " at the start of a line make a heading.
      if (ie.inputType === "insertText" && ie.data === " ") {
        const ed = onSpace(plain, at);
        if (ed) { apply(ed); return; }
        const ls = plain.lastIndexOf("\n", at - 1) + 1, lead = plain.slice(ls, at);
        if (lead === "# " || lead === "## ") {
          batch(() => { rt.setSel(body, ls, at); document.execCommand("delete"); rt.setKind(body, lead === "# " ? "h1" : "h2"); });
          return;
        }
      }
      save();
      if (!onRef) return;
      clearTimeout(followT);
      if (/[\s.,;:!?)\]]/.test(plain[at - 1] ?? "")) {
        const hit = findRefs(plain).find((x) => x.end <= at - 1 && /^[.,;:!?)\]]*$/.test(plain.slice(x.end, at - 1)));
        if (hit) { follow(hit.refs[0]); return; }
      }
      followT = window.setTimeout(() => follow(refAtCaret(true)), 450);
    });
    body.addEventListener("paste", (e) => {
      e.preventDefault();
      const t = e.clipboardData?.getData("text/plain") ?? "";
      if (t) document.execCommand("insertText", false, t.replace(/\r\n?/g, "\n"));
    });
    body.addEventListener("drop", (e) => e.preventDefault());
    body.addEventListener("click", () => follow(refAtCaret(false), true));
    body.addEventListener("keyup", (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) follow(refAtCaret(false)); });
    document.addEventListener("selectionchange", () => { if (document.activeElement === body) paintTools(); });

    // Formatting: a quiet bar above the page, plus ⌘B / ⌘I / ⌘U and ⌘⌥1 / ⌘⌥2 for headings.
    const fmt = (cmd: "bold" | "italic" | "underline") => batch(() => { body.focus({ preventScroll: true }); document.execCommand(cmd); tidy(); sync(); save(); });
    const highlight = () => batch(() => { body.focus({ preventScroll: true }); if (rt.toggleFlag(body, rt.HL)) { sync(); save(); } });
    const heading = (k: "toggle-h1" | "toggle-h2" | "p") => batch(() => { body.focus({ preventScroll: true }); rt.setKind(body, k); });
    const tool = (label: string, title: string, run: () => void, cls = "") => {
      const b = h("button", { class: `nb-tool ${cls}`, type: "button", title, "aria-label": title, "aria-pressed": "false", tabindex: "-1" }, label);
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the text selection
      b.addEventListener("click", run);
      return b;
    };
    const UNDO = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M7.5 5 3.8 8.6l3.7 3.6M4.3 8.6h7.2a4.4 4.4 0 0 1 0 8.8H9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const MARKER = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m11.6 3.6 4.8 4.8-6.3 6.3H5.3v-4.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8.3 6.9l4.8 4.8" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="16.2" width="14" height="2.2" rx="1.1" class="swatch"/></svg>`;
    const icon = (svg: string, title: string, run: () => void, cls: string) => { const b = tool("", title, run, cls); b.innerHTML = svg; b.removeAttribute("aria-pressed"); return b; };
    const tools = {
      undo: icon(UNDO, "Undo (⌘Z)", () => undo(), "t-hist"),
      redo: icon(UNDO, "Redo (⇧⌘Z)", () => redo(), "t-hist t-redo"),
      body: tool("B", "Body text (⌘⌥0)", () => heading("p"), "t-h"),
      bold: tool("B", "Bold (⌘B)", () => fmt("bold"), "t-b"),
      italic: tool("I", "Italic (⌘I)", () => fmt("italic"), "t-i"),
      underline: tool("U", "Underline (⌘U)", () => fmt("underline"), "t-u"),
      mark: icon(MARKER, "Highlight (⇧⌘H)", () => highlight(), "t-mark"),
      h1: tool("H1", "Heading (⌘⌥1)", () => heading("toggle-h1"), "t-h"),
      h2: tool("H2", "Subheading (⌘⌥2)", () => heading("toggle-h2"), "t-h"),
    };
    const toolbar = h("div", { class: "nb-tools", role: "toolbar", "aria-label": "Formatting" },
      tools.undo, tools.redo, h("span", { class: "nb-tools-sep" }),
      tools.bold, tools.italic, tools.underline, tools.mark, h("span", { class: "nb-tools-sep" }), tools.body, tools.h1, tools.h2);
    function paintHistory() {
      tools.undo.disabled = hi <= 0;
      tools.redo.disabled = hi >= hist.length - 1;
    }
    function paintTools() {
      if (document.activeElement !== body) return;
      const k = rt.kindAt(body);
      tools.body.setAttribute("aria-pressed", String(k === "p"));
      tools.mark.setAttribute("aria-pressed", String(rt.flagAt(body, rt.HL)));
      for (const c of ["bold", "italic", "underline"] as const) tools[c].setAttribute("aria-pressed", String(k === "p" || c !== "bold" ? document.queryCommandState(c) : false));
      tools.h1.setAttribute("aria-pressed", String(k === "h1"));
      tools.h2.setAttribute("aria-pressed", String(k === "h2"));
    }

    const quickAsk = () => {
      const at = caret();
      openQuickAsk({
        rect: () => {
          const r = rt.rangeAt(body, at);
          let b = r.getBoundingClientRect();
          if (!b.height) b = (r.startContainer.nodeType === 1 ? r.startContainer as Element : r.startContainer.parentElement!).getBoundingClientRect();
          return { x: b.left, y: b.top, h: b.height || 24 };
        },
        restore: () => { body.focus({ preventScroll: true }); rt.setSel(body, at); },
      }, () => ({ title: d.title, speaker: isOwn(d) ? "(the writer’s own lesson, to teach)" : d.meta?.speaker ?? "", refs: refsText(d.refs), before: plain.slice(0, at) }),
      (text) => {
        const pre = at > 0 && !/\s$/.test(plain.slice(0, at)) ? (text.includes("\n") ? "\n" : " ") : "";
        const post = at < plain.length && !/^\s/.test(plain.slice(at)) ? " " : "";
        body.focus({ preventScroll: true });
        rt.setSel(body, at);
        document.execCommand("insertText", false, pre + text + post);
      });
    };
    body.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.altKey && (e.code === "Digit1" || e.code === "Digit2")) { e.preventDefault(); heading(e.code === "Digit1" ? "toggle-h1" : "toggle-h2"); return; }
      if (mod && e.altKey && e.code === "Digit0") { e.preventDefault(); heading("p"); return; }
      if (mod && e.shiftKey && !e.altKey && (e.key === "h" || e.key === "H")) { e.preventDefault(); highlight(); return; }
      if (mod && !e.altKey && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (e.ctrlKey && !e.metaKey && (e.key === "y" || e.key === "Y")) { e.preventDefault(); redo(); return; }
      if (mod && !e.altKey && /^[biu]$/i.test(e.key)) { e.preventDefault(); fmt(({ b: "bold", i: "italic", u: "underline" } as const)[e.key.toLowerCase() as "b" | "i" | "u"]); return; }
      if (mod && (e.key === "j" || e.key === "J")) { e.preventDefault(); quickAsk(); return; }
      if (e.altKey) return;
      const sel = rt.getSel(body); if (!sel) return;
      let ed = null;
      if (e.key === "Tab" && !mod) {
        // Tab nests a bullet; anywhere else it opens a quick question for the assistant.
        ed = onTab(plain, sel.s, e.shiftKey);
        if (!ed) { e.preventDefault(); if (!e.shiftKey) quickAsk(); return; }
      } else if (e.key === "Enter" && e.shiftKey && !mod) {
        // Shift+Enter inside a bullet: a new line that stays lined up with the bullet's text.
        ed = onShiftEnter(plain, sel.s, sel.e);
      } else if (e.key === "Enter" && !e.shiftKey && !mod) {
        ed = onEnter(plain, sel.s, sel.e);
        // Enter at the end of a heading starts an ordinary line, not another heading.
        if (!ed && sel.s === sel.e && rt.kindAt(body) !== "p" && (plain[sel.s] ?? "\n") === "\n") {
          e.preventDefault(); batch(() => { document.execCommand("insertParagraph"); rt.setKind(body, "p"); }); return;
        }
      } else if (e.key === "Backspace" && !mod) ed = onBackspace(plain, sel.s, sel.e);
      if (ed) { e.preventDefault(); apply(ed); }
    });
    body.addEventListener("blur", () => { if (timer) save(true); });
    // Undo / Redo from the Edit menu, iPad gestures or the keyboard's own buttons use the same history.
    body.addEventListener("beforeinput", (e) => {
      if (e.inputType === "historyUndo") { e.preventDefault(); undo(); }
      else if (e.inputType === "historyRedo") { e.preventDefault(); redo(); }
    });
    record("open");
    const del = h("button", { class: "ghost small danger", type: "button", onclick: async () => {
      if (!(await ask(`Delete “${d.title || "Untitled"}”?`, { ok: "Delete page", danger: true }))) return;
      clearTimeout(timer); clearTimeout(tagTimers.get(d.id));
      d.deleted = true; if (!unsaved.has(d.id)) await saveDoc(d);
      leave = null; showGrid();
    } }, "Delete page");
    // ---- The recording: playback lights up the lines written at that moment; Select mode plays from a line.
    const heard = (t: number, playing: boolean) => {
      const on = playing || t > 0;
      for (const b of Array.from(body.children) as HTMLElement[]) {
        const x = b.dataset.m ? audio.markTime(b.dataset.m) : null;
        b.classList.toggle("is-heard", on && x !== null && x <= t + 1 && x > t - 20);
      }
    };
    const selectMode = (on: boolean) => {
      body.contentEditable = on ? "false" : "true";
      if (on) body.blur();
    };
    pageHooks = { heard, selectMode };
    body.addEventListener("click", (e) => {
      if (!audio.selecting()) return;
      let b = (e.target as HTMLElement).closest<HTMLElement>(".nb-text > *");
      if (!b || b.parentElement !== body) return;
      // A line typed outside a recording plays from the nearest line above it that has a moment (or below).
      let m = b.dataset.m;
      for (let x = b.previousElementSibling as HTMLElement | null; !m && x; x = x.previousElementSibling as HTMLElement | null) m = x.dataset.m;
      for (let x = b.nextElementSibling as HTMLElement | null; !m && x; x = x.nextElementSibling as HTMLElement | null) m = x.dataset.m;
      if (!m) return;
      b.classList.remove("is-picked"); void b.offsetWidth; b.classList.add("is-picked");
      audio.seekMark(m);
    });
    const stopListening = new AbortController();
    window.addEventListener("qt-rec-suggest", (e) => {
      const x = (e as CustomEvent).detail as { docId: string; title: string; speaker: string };
      if (x.docId !== d.id) return;
      if (!d.title.trim() && x.title) { d.title = x.title; titleIn.value = x.title; }
      if (!(d.meta!.speaker ?? "").trim() && x.speaker) { d.meta!.speaker = x.speaker; speaker.value = x.speaker; }
      save(true);
    }, { signal: stopListening.signal });
    audio.setDoc(d.id);
    leave = () => {
      if (timer) save(true); scheduleTags(d, true); stopListening.abort();
      pageHooks = null; audio.setSelecting(false); audio.setDoc(null);
      dropIfBlank(d);
    };
    // Which folder the page is filed in (only shown once there are folders).
    const folderSel = h("select", { class: "nb-folder-sel", "aria-label": "Folder", hidden: true }) as HTMLSelectElement;
    allDocs("notebook").then((all) => {
      const fs = all.filter(isFolder).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
      folderSel.replaceChildren(h("option", { value: "" }, "No folder"), ...fs.map((f) => h("option", { value: f.id }, `Folder: ${f.title || "Untitled folder"}`)));
      folderSel.value = fs.some((f) => f.id === d.meta?.folder) ? d.meta!.folder! : "";
      folderSel.hidden = !fs.length;
    });
    folderSel.addEventListener("change", () => {
      d.meta = { ...(d.meta ?? {}), folder: folderSel.value || undefined };
      if (!folderSel.value) delete d.meta.folder;
      save(true);
    });
    const page: HTMLElement = h("article", { class: "nb-page" },
      modeRow,
      titleIn,
      h("div", { class: "nb-meta" }, speaker, passage, date),
      h("div", { class: "nb-rule" }),
      toolbar,
      body,
      h("footer", { class: "nb-foot" }, tagRow, h("span", { class: "grow" }), status, folderSel, del));
    paintMode();
    if (fresh) unsaved.add(d.id);
    return { sheet: h("div", { class: "nb-sheet" }, page), focus: () => (fresh ? titleIn : body).focus({ preventScroll: true }) };
  }

  await renderGrid();
  window.addEventListener("qt-docs-changed", () => renderGrid());
  window.addEventListener("hashchange", () => leave?.(), { once: true });
  return pane;
}

const today = () => new Date().toLocaleDateString("en-CA");
