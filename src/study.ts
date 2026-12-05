// Bible and Notebook. Each opens full screen; opening the other while one is open splits the screen between them.
import "./study.css";
import { h, fmtDate, stripDeadKey } from "./ui";
import { topbar } from "./home";
import { BOOK_NAMES, CHAPTERS, vid, splitId, lastVerse, verseIdsInRange, parseRefs, findRefs, type Ref } from "./books";
import { getVerses, allDocs, saveDoc, newDoc, type DocRec, type Plan } from "./store";
import { loadPlaces, linkedText, openMapOverlay, openMapDocked, eraForVerse } from "./places";
import { loadChapter, tokenize, linksFor, diffMarks, wordNodes, layoutInterlinear, openWordCard, showDiffTip, hideDiffTip, loadFonts, type ILChapter } from "./interlinear";
import { refsText } from "./notes";
import { setAssistantContext } from "./assistant";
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
  if (panes.includes("bible")) { bible = await biblePane(plan, both ? () => close("bible") : null, showPlace); els.bible = bible.el; }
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
  let ilOn = localStorage.getItem("qt-il") === "1";
  let ilVerse = 0;
  let ilData: ILChapter | null = null;
  const verseText = new Map<number, string>();
  const ilBtn = h("button", { class: "ghost small toggle il-btn bb-il", type: "button", "aria-pressed": String(ilOn),
    title: "Show the Hebrew/Greek beneath a verse (click a verse to choose it)", onclick: () => setIl(!ilOn) },
    h("span", { class: "lbl-l" }, "Hebrew/Greek"), h("span", { class: "lbl-s", "aria-hidden": "true" }, "Heb/Gk"));
  const bookSel = h("select", { class: "bb-book", "aria-label": "Book" },
    h("optgroup", { label: "Old Testament" }, ...BOOK_NAMES.slice(0, 39).map((n, i) => h("option", { value: String(i + 1) }, n))),
    h("optgroup", { label: "New Testament" }, ...BOOK_NAMES.slice(39).map((n, i) => h("option", { value: String(i + 40) }, n))));
  const chapSel = h("select", { class: "bb-chap", "aria-label": "Chapter" });
  const prevBtn = h("button", { class: "bb-arrow", type: "button", "aria-label": "Previous chapter", title: "Previous chapter (←)", html: ARROW("l"), onclick: () => go(-1) });
  const nextBtn = h("button", { class: "bb-arrow", type: "button", "aria-label": "Next chapter", title: "Next chapter (→)", html: ARROW("r"), onclick: () => go(1) });
  const title = h("h1", { class: "bb-title" });
  const text = h("div", { class: "bb-text", lang: "en" });
  const footPrev = h("button", { class: "bb-foot prev", type: "button", onclick: () => go(-1) });
  const footNext = h("button", { class: "bb-foot next", type: "button", onclick: () => go(1) });
  const scroller = h("div", { class: "bb-scroll" }, h("article", { class: "bb-page" }, title, text, h("nav", { class: "bb-foot-nav", "aria-label": "Chapters" }, footPrev, footNext)));
  const pane = h("section", { class: "study-pane bible-pane", "data-pane": "bible", "aria-label": "Bible" },
    h("header", { class: "pane-bar" },
      h("span", { class: "pane-name" }, "Bible"),
      h("div", { class: "bb-nav" }, prevBtn, bookSel, chapSel, nextBtn),
      h("span", { class: "grow" }), ilBtn,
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
    if (!isIl) { vt.replaceChildren(...(marks.size ? wordNodes(raw, id, toks, marks, false) : linkedText(raw, id))); return; }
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
    const verses = await getVerses(s, e, ids.length);
    if (my !== token) return;
    if (!verses.size) { text.replaceChildren(h("p", { class: "muted" }, navigator.onLine ? "This chapter couldn’t be loaded." : "You’re offline and this chapter isn’t saved on this device yet.")); return; }
    ilData = await loadChapter(p.b, p.c);
    if (my !== token) return;
    verseText.clear();
    for (const id of ids) { const v = verses.get(id); if (v) verseText.set(id, v.text.replace(/--/g, "\u2014")); }
    if (ilOn) ilVerse = hl && splitId(hl.s).b === p.b && splitId(hl.s).c === p.c ? hl.s : vid(p.b, p.c, 1);
    text.replaceChildren(h("p", {}, ...[...verseText.keys()].flatMap((id) =>
      [h("span", { class: "bb-v", "data-id": String(id) }, h("sup", {}, String(id % 1000)), h("span", { class: "vt" })), " "])));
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
  await show(pos);
  return { el: pane, goto };
}

// ---------------------------------------------------------------- Notebook
const PAGE_KEY = "qt-nb-page";
const NB_ICON = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 3.5h9.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H5zM5 3.5v13M8 7h5M8 10h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

async function notebookPane(onClose: (() => void) | null, onRef: ((r: Ref) => void) | null): Promise<HTMLElement> {
  const list = h("div", { class: "nb-list" });
  const search = h("input", { type: "search", class: "nb-search", placeholder: "Search pages…", "aria-label": "Search notebook" });
  const sheet = h("div", { class: "nb-sheet" });
  const side = h("aside", { class: "nb-side" },
    h("button", { class: "primary nb-new", type: "button", onclick: () => open(newDoc("notebook", { meta: { heard_on: today() } }), true) }, "+ New page"),
    search, list);
  const pagesBtn = h("button", { class: "ghost small nb-pages-btn", type: "button", "aria-expanded": "false", onclick: () => toggleSide() }, h("span", { html: NB_ICON }), "Pages");
  const pane = h("section", { class: "study-pane notebook-pane", "data-pane": "notebook", "aria-label": "Notebook" },
    h("header", { class: "pane-bar" },
      h("span", { class: "pane-name" }, "Notebook"), pagesBtn, h("span", { class: "grow" }),
      onClose ? h("button", { class: "ghost small pane-x", type: "button", "aria-label": "Close the notebook", title: "Close", onclick: onClose }, "×") : null),
    h("div", { class: "nb-body" }, side, sheet));

  let current: DocRec | null = null;
  const toggleSide = (force?: boolean) => {
    const on = force ?? !pane.classList.contains("side-open");
    pane.classList.toggle("side-open", on);
    pagesBtn.setAttribute("aria-expanded", String(on));
  };
  search.addEventListener("input", () => renderList());
  sheet.addEventListener("pointerdown", () => { if (pane.classList.contains("side-open")) toggleSide(false); });

  async function renderList() {
    const q = search.value.trim().toLowerCase();
    const pages = (await allDocs("notebook"))
      .filter((d) => !q || `${d.title} ${d.body} ${d.meta?.speaker ?? ""} ${d.tags.join(" ")}`.toLowerCase().includes(q))
      .sort((a, b) => (b.meta?.heard_on ?? b.created_at).localeCompare(a.meta?.heard_on ?? a.created_at) || b.updated_at.localeCompare(a.updated_at));
    list.replaceChildren(...pages.map((d) => h("button", { class: `nb-item${d.id === current?.id ? " on" : ""}`, type: "button", onclick: () => { open(d); toggleSide(false); } },
      h("span", { class: "nb-item-t" }, d.title || "Untitled"),
      h("span", { class: "nb-item-m" }, [d.meta?.speaker, d.meta?.heard_on ? fmtDate(d.meta.heard_on, { month: "short", day: "numeric", year: "numeric" }) : ""].filter(Boolean).join(" · ") || "No details yet"))));
    if (!pages.length) list.append(h("p", { class: "muted small nb-none" }, q ? "No pages match." : "Your notebook is empty."));
  }

  function open(d: DocRec, fresh = false) {
    current = d;
    localStorage.setItem(PAGE_KEY, d.id);
    d.meta ??= {};
    let timer: number | undefined;
    const status = h("span", { class: "nb-status", "aria-live": "polite" });
    const save = (now = false) => {
      clearTimeout(timer);
      status.textContent = "Saving…";
      const run = async () => { await saveDoc(d); status.textContent = "Saved"; renderList(); };
      if (now) run(); else timer = window.setTimeout(run, 600);
    };
    const input = (cls: string, attrs: Record<string, any>, get: () => string, set: (v: string) => void) => {
      const el = h("input", { class: cls, ...attrs, value: get() });
      el.addEventListener("input", (e) => { stripDeadKey(el, e); set(el.value); save(); });
      el.addEventListener("blur", () => { if (timer) save(true); });
      return el;
    };
    const titleIn = input("nb-title", { placeholder: "Sermon title", "aria-label": "Title" }, () => d.title, (v) => (d.title = v));
    const speaker = input("nb-meta-in", { placeholder: "Speaker", "aria-label": "Speaker" }, () => d.meta!.speaker ?? "", (v) => (d.meta!.speaker = v));
    const where = input("nb-meta-in", { placeholder: "Church, conference or podcast", "aria-label": "Where" }, () => d.meta!.source ?? "", (v) => (d.meta!.source = v));
    const date = input("nb-meta-in nb-date", { type: "date", "aria-label": "Date heard" }, () => d.meta!.heard_on ?? "", (v) => (d.meta!.heard_on = v));
    const refMsg = h("small", { class: "nb-ref-msg" });
    const refs = input("nb-meta-in nb-refs", { placeholder: "Scripture, e.g. Romans 8:28-39; Gen 50:20", "aria-label": "Scripture references", spellcheck: false, autocapitalize: "off" },
      () => refsText(d.refs), (v) => { const p: Ref[] | null = v.trim() ? parseRefs(v) : []; if (p) { d.refs = p; refMsg.textContent = ""; } else refMsg.textContent = "Can’t read that reference yet."; });
    refs.addEventListener("blur", () => { refs.value = refsText(d.refs); refMsg.textContent = ""; });
    const tags = input("nb-meta-in", { placeholder: "Tags (grace, prayer)", "aria-label": "Tags", autocapitalize: "off" }, () => d.tags.join(", "),
      (v) => (d.tags = v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)));
    // Follow references: the one just typed (after a short pause) or the one the caret is placed in.
    let lastRef = "", followT: number | undefined;
    const follow = (r: Ref | undefined, force = false) => {
      if (!r || !onRef) return;
      const k = `${r.s}-${r.e}`;
      if (k === lastRef && !force) return;
      lastRef = k; onRef(r);
    };
    const refAtCaret = (typing: boolean) => {
      const t = body.value, at = body.selectionStart ?? 0;
      const hit = findRefs(t).find((x) => x.start <= at && at <= x.end + (typing ? 2 : 0) && !/\n/.test(t.slice(x.end, at)));
      return hit?.refs[0];
    };
    const body = h("textarea", { class: "nb-text", placeholder: "Main points, scriptures, quotes, questions, what to apply…", "aria-label": "Notes" }) as HTMLTextAreaElement;
    body.value = d.body;
    const grow = () => { body.style.height = "auto"; body.style.height = `${Math.max(body.scrollHeight, 360)}px`; };
    body.addEventListener("input", (e) => {
      stripDeadKey(body, e); d.body = body.value; grow(); save();
      if (!onRef) return;
      clearTimeout(followT);
      // A space, Enter or punctuation right after a reference finishes it: go there at once.
      const t = body.value, at = body.selectionStart ?? 0;
      if (/[\s.,;:!?)\]]/.test(t[at - 1] ?? "")) {
        const hit = findRefs(t).find((x) => x.end <= at - 1 && /^[.,;:!?)\]]*$/.test(t.slice(x.end, at - 1)));
        if (hit) { follow(hit.refs[0]); return; }
      }
      followT = window.setTimeout(() => follow(refAtCaret(true)), 450);
    });
    body.addEventListener("click", () => follow(refAtCaret(false), true));
    // Tab: a quick question for the assistant; its answer can drop straight into the page.
    body.addEventListener("keydown", (e) => {
      if (e.key !== "Tab" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      e.preventDefault();
      openQuickAsk(body, () => ({ title: d.title, speaker: d.meta?.speaker ?? "", refs: refsText(d.refs), before: body.value.slice(0, body.selectionStart ?? 0) }),
        (text, at) => {
          const v = body.value;
          const pre = at > 0 && !/\s$/.test(v.slice(0, at)) ? (text.includes("\n") ? "\n" : " ") : "";
          const post = at < v.length && !/^\s/.test(v.slice(at)) ? " " : "";
          body.focus({ preventScroll: true });
          body.setSelectionRange(at, at);
          // insertText keeps the browser's undo history (⌘Z removes the inserted answer).
          if (!document.execCommand("insertText", false, pre + text + post)) {
            body.setRangeText(pre + text + post, at, at, "end");
            body.dispatchEvent(new Event("input", { bubbles: true }));
          }
        });
    });
    body.addEventListener("keyup", (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) follow(refAtCaret(false)); });
    refs.addEventListener("input", () => {
      if (!onRef) return;
      clearTimeout(followT);
      if (/[\s,;]$/.test(refs.value)) follow(d.refs[d.refs.length - 1]);
      else followT = window.setTimeout(() => follow(d.refs[d.refs.length - 1]), 450);
    });
    refs.addEventListener("keydown", (e) => { if (e.key === "Enter" && onRef) { e.preventDefault(); follow(d.refs[d.refs.length - 1], true); } });
    body.addEventListener("blur", () => { if (timer) save(true); });
    const del = h("button", { class: "ghost small danger", type: "button", onclick: async () => {
      if (!confirm(`Delete “${d.title || "Untitled"}”?`)) return;
      d.deleted = true; await saveDoc(d); current = null; localStorage.removeItem(PAGE_KEY);
      await renderList(); const first = (await allDocs("notebook"))[0]; if (first) open(first); else empty();
    } }, "Delete page");
    sheet.replaceChildren(h("article", { class: "nb-page" },
      titleIn,
      h("div", { class: "nb-meta" }, speaker, date, where),
      h("div", { class: "nb-meta" }, refs, tags), refMsg,
      h("div", { class: "nb-rule" }),
      body,
      h("footer", { class: "nb-foot" }, status, h("span", { class: "grow" }), del)));
    requestAnimationFrame(grow);
    renderList();
    if (fresh) { save(true); titleIn.focus(); }
  }
  function empty() {
    sheet.replaceChildren(h("div", { class: "nb-empty" },
      h("span", { class: "nb-empty-ic", html: NB_ICON }),
      h("p", { class: "nb-empty-h" }, "A notebook for the sermons you hear"),
      h("p", { class: "muted" }, "Full pages for the speaker, the passage, the main points and what you want to carry with you."),
      h("button", { class: "primary", type: "button", onclick: () => open(newDoc("notebook", { meta: { heard_on: today() } }), true) }, "+ Start a page")));
  }

  const pages = await allDocs("notebook");
  const last = pages.find((d) => d.id === localStorage.getItem(PAGE_KEY))
    ?? [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  if (last) open(last); else { empty(); renderList(); }
  window.addEventListener("qt-docs-changed", () => renderList());
  return pane;
}

const today = () => new Date().toLocaleDateString("en-CA");
