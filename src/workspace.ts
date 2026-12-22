import { compare } from "./compare";
import { verseIdsInRange, splitId, BOOK_NAMES, formatId, type Ref } from "./books";
import { getTx, saveTx, pullTx, getVerses, setProgress, resolveConflict, type Plan, type TxRec, type Verse } from "./store";
import { h, esc, syncBadge, themeToggle, fmtDate, addDays, armDeadKeyGuard, stripDeadKey } from "./ui";
import { notesPanel } from "./notes";
import { wordmark } from "./hero";
import { ping } from "./activity";
import { loadNames } from "./people";
import { loadLayout as loadParagraphs, beforeVerse, breakVerse, titlesBefore, startsParagraph, isPoetry } from "./layout";
import { loadPlaces, linkedText, openMapOverlay, openMapDocked, eraForVerse } from "./places";
import { setAssistantContext } from "./assistant";
import { loadChapter, tokenize, linksFor, diffMarks, wordNodes, layoutInterlinear, openWordCard, showDiffTip, hideDiffTip, loadFonts, type ILChapter } from "./interlinear";

interface VerseCtl {
  id: number;
  source?: Verse;
  rec: TxRec;
  ta: HTMLTextAreaElement;
  backdrop: HTMLElement;
  hint: HTMLElement;
  row: HTMLElement;
  refEl?: HTMLElement;
  composing: boolean;
  firstError: number;
}

const PREF_KEY = "qt-panels";
type Layout = { cols: [number, number, number]; hidden: [boolean, boolean, boolean] };
function loadLayout(): Layout {
  try { return JSON.parse(localStorage.getItem(PREF_KEY)!) ?? { cols: [30, 40, 30], hidden: [false, false, false] }; }
  catch { return { cols: [30, 40, 30], hidden: [false, false, false] }; }
}

export async function renderWorkspace(root: HTMLElement, plan: Plan, day: number, focusVerse?: number) {
  const passages = plan.days[day - 1];
  if (!passages) { root.replaceChildren(h("p", {}, "No such day.")); return; }
  const date = addDays(plan.start_date, day - 1);
  const ranges: Ref[] = passages.map((p) => ({ s: p.start_id, e: p.end_id }));
  const layout = loadLayout();
  const saveLayout = () => localStorage.setItem(PREF_KEY, JSON.stringify(layout));

  // ---------- shell ----------
  const refPanel = h("section", { class: "panel ref-panel", "aria-label": "Scripture" });
  const txPanel = h("section", { class: "panel tx-panel", "aria-label": "Transcription" });
  const notes = notesPanel({ dayRanges: ranges, current: () => active?.id ?? null, onReturn: () => active?.ta.focus() });
  const notesSec = h("section", { class: "panel notes-sec", "aria-label": "Sticky notes" }, notes.el);
  const panels = [refPanel, txPanel, notesSec];
  const grid = h("div", { class: "workspace" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const tabNames = ["Scripture", "Transcribe", "Sticky notes"];
  let mobileTab = 1;
  // When a place name is clicked on desktop or iPad, the map takes the notes panel's place.
  let dock: { select(id: string | null, fly?: boolean): void; setEra(id: any): void; destroy(): void } | null = null;
  let docking = false;
  let pendingPlace: { place: string; era: any } | null = null;
  let sideTab: 0 | 2 = 0; // medium layout: which side panel shows next to transcription
  // Hebrew/Greek: the active verse shows the original beneath each line; repeated English words with different
  // original words are softly marked across the chapter.
  let ilOn = localStorage.getItem("qt-il") === "1";
  const ilData = new Map<string, ILChapter | null>();
  const ilBtn = h("button", { class: "ghost small toggle il-btn", "aria-pressed": String(ilOn), title: "Show the Hebrew/Greek behind the current verse (⌥O)", onclick: () => setIl(!ilOn) },
    h("span", { class: "lbl-l" }, "Hebrew/Greek"), h("span", { class: "lbl-s", "aria-hidden": "true" }, "Heb/Gk"));
  ilBtn.setAttribute("aria-label", "Hebrew/Greek");

  const progressEl = h("span", { class: "day-progress" });
  const header = h("header", { class: "topbar ws-top" },
    wordmark("#/"),
    h("div", { class: "day-title" },
      h("strong", {}, `Day ${day}`), h("span", { class: "muted small" }, ` · ${fmtDate(date)}`),
      h("div", { class: "muted small" }, passages.map((p) => p.label.replace(/(\d)-(\d)/g, "$1\u2013$2")).join(" · "))),
    progressEl,
    h("nav", { class: "row" },
      day > 1 ? h("a", { href: `#/day/${day - 1}`, class: "ghost", title: "Previous day" }, "‹") : null,
      day < plan.days.length ? h("a", { href: `#/day/${day + 1}`, class: "ghost", title: "Next day" }, "›") : null),
    h("div", { class: "row" },
      ilBtn,
      h("button", { class: "ghost small toggle map-btn", title: "Open the Bible map", onclick: () => openMap(undefined, active?.id ?? passages[0].start_id) }, "Map"),
      ...[0, 1, 2].map((i) => h("button", { class: "ghost small toggle", "aria-pressed": String(!layout.hidden[i]), title: `Show/hide ${tabNames[i]} panel`,
        onclick: (e: Event) => { layout.hidden[i] = !layout.hidden[i]; if (layout.hidden.every(Boolean)) layout.hidden[1] = false; (e.currentTarget as HTMLElement).setAttribute("aria-pressed", String(!layout.hidden[i])); saveLayout(); applyLayout(); } }, tabNames[i])),
      syncBadge(), themeToggle()));

  let layoutKey = "";
  function applyLayout() {
    const w = window.innerWidth;
    const mode = w >= 1100 ? "wide" : w >= 700 ? "medium" : "narrow";
    grid.dataset.mode = mode;
    let visible: number[];
    if (mode === "wide") visible = [0, 1, 2].filter((i) => !layout.hidden[i] || (i === 2 && !!dock));
    else if (mode === "medium") visible = [sideTab, 1].sort();
    else visible = [mobileTab];
    const key = mode + visible.join() + (dock ? "m" : "");
    if (key === layoutKey) return;
    layoutKey = key;
    const hadFocus = document.activeElement as HTMLElement | null;
    panels.forEach((p, i) => (p.hidden = !visible.includes(i)));
    // Re-parenting panels resets their scroll position; remember it and put it back afterwards.
    const scrollers = [...grid.querySelectorAll<HTMLElement>(".panel, .ref-scroll")].map((el) => [el, el.scrollTop] as const);
    const resizers = grid.querySelectorAll<HTMLElement>(".resizer");
    resizers.forEach((r) => r.remove());
    grid.replaceChildren();
    const cols: string[] = [];
    visible.forEach((i, k) => {
      if (k > 0) {
        const r = h("div", { class: "resizer", role: "separator", "aria-orientation": "vertical", tabindex: "0" });
        attachResizer(r, visible[k - 1], i);
        grid.append(r); cols.push("6px");
      }
      grid.append(panels[i]);
      cols.push(mode === "narrow" ? "1fr" : `minmax(0, ${layout.cols[i]}fr)`);
    });
    grid.style.gridTemplateColumns = cols.join(" ");
    tabs.hidden = mode === "wide";
    tabs.replaceChildren(...(mode === "narrow" ? [0, 1, 2] : [0, 2]).map((i) =>
      h("button", { role: "tab", "aria-selected": String(visible.includes(i)), onclick: () => {
        if (mode === "narrow") mobileTab = i; else sideTab = i as 0 | 2;
        applyLayout();
      } }, tabNames[i])));
    if (hadFocus && grid.contains(hadFocus)) hadFocus.focus({ preventScroll: true });
    for (const [el, top] of scrollers) if (top && el.isConnected) el.scrollTop = top;
  }
  function attachResizer(r: HTMLElement, a: number, b: number) {
    r.addEventListener("pointerdown", (e) => {
      r.setPointerCapture(e.pointerId);
      const startX = e.clientX, total = layout.cols[a] + layout.cols[b];
      const pxPerFr = grid.clientWidth / [0, 1, 2].filter((i) => !panels[i].hidden).reduce((s, i) => s + layout.cols[i], 0);
      const a0 = layout.cols[a];
      const move = (ev: PointerEvent) => {
        const na = Math.min(total - 12, Math.max(12, a0 + (ev.clientX - startX) / pxPerFr));
        layout.cols[a] = na; layout.cols[b] = total - na;
        applyColsOnly();
      };
      const up = () => { r.removeEventListener("pointermove", move); r.removeEventListener("pointerup", up); saveLayout(); };
      r.addEventListener("pointermove", move); r.addEventListener("pointerup", up);
    });
  }
  function applyColsOnly() {
    const cols: string[] = [];
    [...grid.children].forEach((c) => {
      if (c.classList.contains("resizer")) cols.push("6px");
      else cols.push(`minmax(0, ${layout.cols[panels.indexOf(c as HTMLElement)]}fr)`);
    });
    grid.style.gridTemplateColumns = cols.join(" ");
  }

  root.replaceChildren(header, tabs, grid);
  root.classList.add("fill-root");
  applyLayout();
  const onResize = () => applyLayout();
  window.addEventListener("resize", onResize);

  // ---------- data ----------
  txPanel.append(h("p", { class: "muted pad" }, "Loading…"));
  const ctls: VerseCtl[] = [];
  let anySource = false;
  const passageData: { ids: number[]; verses: Map<number, Verse>; tx: Map<number, TxRec> }[] = [];
  for (const p of passages) {
    const ids = verseIdsInRange(p.start_id, p.end_id);
    const [verses, tx] = await Promise.all([getVerses(p.start_id, p.end_id, ids.length), getTx(ids)]);
    if (verses.size) anySource = true;
    passageData.push({ ids, verses, tx });
  }

  // ---------- render ----------
  txPanel.replaceChildren();
  refPanel.replaceChildren();
  const returnBtn = h("button", { class: "return-btn small", hidden: true, onclick: () => { lastManual = 0; returnBtn.hidden = true; scrollRefToActive(true); } }, "↓ Return to current verse");
  const refScroll = h("div", { class: "ref-scroll" });
  refPanel.append(refScroll, returnBtn);
  if (!anySource) {
    refScroll.append(h("div", { class: "notice" },
      h("strong", {}, "NIV 1984 text not imported yet."),
      h("p", {}, "Type from your printed Bible. Every verse is saved, and will be checked automatically once the NIV 1984 text is imported.")));
  }

  passages.forEach((p, pi) => {
    const { ids, verses, tx } = passageData[pi];
    txPanel.append(h("h2", { class: "passage-title" }, p.label.replace(/(\d)-(\d)/g, "$1\u2013$2")));
    const refSection = h("div", { class: "ref-passage" }, h("h2", { class: "passage-title" }, p.label.replace(/(\d)-(\d)/g, "$1\u2013$2")));
    refScroll.append(refSection);
    let lastChap = -1;
    let refPara: HTMLElement | null = null;
    for (const id of ids) {
      const { b, c, v } = splitId(id);
      if (c !== lastChap) {
        const heading = `${BOOK_NAMES[b - 1]} ${c}`;
        txPanel.append(h("h3", { class: "chapter" }, heading));
        refPara = h("p", { class: "ref-chapter" });
        refSection.append(h("h3", { class: "chapter" }, heading), refPara);
        lastChap = c;
      }
      const source = verses.get(id);
      const rec: TxRec = tx.get(id) ?? { verse_id: id, typed: "", status: "draft", revision: 0 };
      const ta = h("textarea", {
        rows: 1, autocapitalize: "off", autocomplete: "off", spellcheck: false, "data-gramm": "false", "aria-label": `${formatId(id)} transcription`,
        placeholder: source ? "" : `${c}:${v}`,
      }) as HTMLTextAreaElement;
      ta.setAttribute("autocorrect", "off");
      ta.setAttribute("enterkeyhint", "next");
      ta.value = rec.typed;
      const backdrop = h("div", { class: "backdrop", "aria-hidden": "true" });
      const hint = h("div", { class: "hint" });
      const row = h("div", { class: "verse", "data-id": String(id) },
        h("button", { class: "vnum", tabindex: "-1", title: formatId(id), onclick: () => ta.focus() }, String(v)),
        h("div", { class: "field" }, backdrop, ta), hint);
      txPanel.append(row);
      let refEl: HTMLElement | undefined;
      if (source && refPara) {
        refEl = h("span", { class: "ref-v", "data-id": String(id) }, h("sup", {}, String(v)), " ", h("span", { class: "vt" }, source.text.replace(/--/g, "\u2014")), " ");
        refEl.addEventListener("click", (e) => {
          const pl = (e.target as HTMLElement).closest<HTMLElement>(".place");
          if (pl) { e.stopPropagation(); openMapInPanel(pl.dataset.place!, id); return; }
          ta.focus();
        });
        refPara.append(refEl);
      }
      const ctl: VerseCtl = { id, source, rec, ta, backdrop, hint, row, refEl, composing: false, firstError: -1 };
      ctls.push(ctl);
      wire(ctl);
    }
  });
  txPanel.append(h("div", { class: "end-of-day" }, h("p", { class: "muted" }, "End of today’s passages."),
    day < plan.days.length ? h("a", { href: `#/day/${day + 1}`, class: "ghost" }, `Day ${day + 1} ›`) : null));

  // Place names in the Scripture panel become quiet links to the map (no colour, no underline).
  loadPlaces().then(() => { for (const c of ctls) renderRef(c); }).catch(() => {});
  loadNames().then(() => { for (const c of ctls) renderRef(c); }).catch(() => {});
  // The NIV's paragraphs and section titles: shown in both columns, never typed or checked.
  loadParagraphs().then((on) => {
    if (!on || !root.contains(grid)) return;
    let prev: VerseCtl | null = null;
    for (const c of ctls) {
      const first = !prev || Math.floor(prev.id / 1000) !== Math.floor(c.id / 1000);
      if (first && isPoetry(c.id)) c.refEl?.parentElement?.classList.add("poetry");
      c.refEl?.before(...beforeVerse(c.id, first));
      for (const m of titlesBefore(c.id)) c.row.before(h("p", { class: `tx-title ${m[2]}` }, String(m[3])));
      if (!first && startsParagraph(c.id)) c.row.classList.add("para-start");
      renderRef(c);
      prev = c;
    }
    if (active) scrollRefToActive(true);
  });

  function renderRef(c: VerseCtl) {
    const t = c.refEl?.querySelector<HTMLElement>(".vt");
    if (!t || !c.source || !c.refEl) return;
    const text = c.source.text.replace(/--/g, "\u2014");
    const isIl = ilOn && active === c;
    c.refEl.classList.toggle("il-active", isIl);
    const { b, c: ch, v } = splitId(c.id);
    const data = ilData.get(`${b}/${ch}`) ?? null;
    if (!ilOn && !data?.d.length) { t.replaceChildren(...linkedText(text, c.id)); breakVerse(t, c.id); return; }
    const iv = data?.v[String(c.id)];
    const toks = tokenize(text);
    const links = linksFor(iv, toks.length);
    const marks = links ? diffMarks(data, c.id) : new Map();
    if (!isIl) { t.replaceChildren(...wordNodes(text, c.id, toks, marks, false)); breakVerse(t, c.id); return; }
    t.replaceChildren(h("span", { class: "il-num" }, String(v)), ...wordNodes(text, c.id, toks, marks, true, links));
    layoutInterlinear(t, iv, data?.lang ?? (b <= 39 ? "he" : "el"), links, c.id, {
      onWord: (verseId, mi) => {
        const m = iv?.m[mi];
        if (!m) return;
        const es = links?.m2e.get(mi) ?? [];
        const english = [...new Set(es)].sort((x, y) => x - y).map((i) => toks[i]?.w).filter(Boolean).join(" ");
        openWordCard({ key: m[2], plan, here: { verseId, morph: m, english }, onClose: () => active?.ta.focus({ preventScroll: true }) });
      },
    });
  }
  async function loadIl() {
    const keys = new Set(ctls.map((c) => { const { b, c: ch } = splitId(c.id); return `${b}/${ch}`; }));
    await Promise.all([...keys].filter((k) => !ilData.has(k)).map(async (k) => {
      const [b, ch] = k.split("/").map(Number);
      ilData.set(k, await loadChapter(b, ch));
    }));
  }
  async function setIl(on: boolean) {
    ilOn = on;
    localStorage.setItem("qt-il", on ? "1" : "0");
    ilBtn.setAttribute("aria-pressed", String(on));
    hideDiffTip();
    if (on) { loadFonts(); await loadIl(); }
    if (ilOn !== on) return;
    for (const c of ctls) renderRef(c);
    lastManual = 0; scrollRefToActive(true);
  }
  let ilW = 0, ilRaf = 0;
  new ResizeObserver(() => {
    if (!ilOn || refScroll.clientWidth === ilW) return;
    ilW = refScroll.clientWidth;
    cancelAnimationFrame(ilRaf);
    ilRaf = requestAnimationFrame(() => { if (active) renderRef(active); });
  }).observe(refScroll);
  refScroll.addEventListener("pointerover", (e) => {
    const dw = (e.target as HTMLElement).closest<HTMLElement>(".w.dw");
    if (!dw) return;
    const id = Number(dw.closest<HTMLElement>(".ref-v")?.dataset.id);
    const { b, c: ch } = splitId(id);
    const data = ilData.get(`${b}/${ch}`);
    if (data) showDiffTip(dw, data, id);
  });
  refScroll.addEventListener("pointerout", (e) => { if ((e.target as HTMLElement).closest(".w.dw")) hideDiffTip(); });
  refScroll.addEventListener("scroll", hideDiffTip, { passive: true });
  function openMap(place: string | undefined, verse: number) {
    openMapOverlay({ place, verse, era: eraForVerse(verse) }, () => active?.ta.focus({ preventScroll: true }));
  }
  async function openMapInPanel(place: string, verse: number) {
    if (window.innerWidth < 700) return openMap(place, verse);
    const era = eraForVerse(verse);
    if (docking) { pendingPlace = { place, era }; return; }
    if (dock) { dock.setEra(era); dock.select(place); return; }
    docking = true;
    const host = h("div", { class: "map-dock" });
    notesSec.classList.add("has-map");
    notesSec.setAttribute("aria-label", "Map");
    notesSec.replaceChildren(host);
    tabNames[2] = "Map";
    if (grid.dataset.mode === "medium") sideTab = 2;
    dock = { select() {}, setEra() {}, destroy() {} };
    applyLayout();
    try {
      dock = await openMapDocked(host, { place, verse, era }, closeDock);
    } finally { docking = false; }
    // A place clicked while the map was still opening wins.
    if (pendingPlace && dock) { const q = pendingPlace; pendingPlace = null; dock.setEra(q.era); dock.select(q.place); }
  }
  function closeDock() {
    if (!dock) return;
    const d = dock;
    dock = null;
    d.destroy();
    notesSec.classList.remove("has-map");
    notesSec.setAttribute("aria-label", "Sticky notes");
    notesSec.replaceChildren(notes.el);
    tabNames[2] = "Sticky notes";
    layoutKey = "";
    applyLayout();
    active?.ta.focus({ preventScroll: true });
  }
  window.addEventListener("hashchange", () => { if (dock) { dock.destroy(); dock = null; } }, { once: true });

  // Re-measure verse fields whenever the column width changes (resizing, rotation, layout switch).
  let lastW = 0;
  new ResizeObserver(() => {
    if (txPanel.clientWidth === lastW) return;
    lastW = txPanel.clientWidth;
    for (const c of ctls) autosize(c.ta);
  }).observe(txPanel);

  // Validate everything once (also revalidates old work against newly imported text).
  for (const c of ctls) { evaluate(c, false); autosize(c.ta); }
  updateProgress();

  // ---------- behaviour ----------
  let active: VerseCtl | null = null;
  let lastManual = 0;

  function evaluate(c: VerseCtl, persist: boolean): boolean {
    const typed = c.ta.value;
    let status: TxRec["status"];
    if (!c.source) {
      status = typed.trim() ? "unverified" : "draft";
      c.backdrop.innerHTML = esc(typed) + "​";
      c.hint.textContent = "";
      c.firstError = -1;
    } else {
      const r = compare(typed, c.source.text);
      status = r.complete ? "complete" : "draft";
      c.firstError = r.firstError;
      c.backdrop.innerHTML = paint(typed, r.errors, r.missing) + "​";
      c.hint.textContent = r.hint;
      c.row.classList.toggle("has-error", r.firstError >= 0);
    }
    const wasComplete = c.rec.status === "complete";
    c.row.dataset.status = status;
    c.refEl?.classList.toggle("done", status === "complete");
    if (c.rec.conflict) showConflict(c);
    const changed = typed !== c.rec.typed || status !== c.rec.status;
    if (changed) {
      const had = c.rec.typed || c.rec.revision > 0;
      c.rec.typed = typed; c.rec.status = status;
      if (persist || had || typed) saveTx(c.id, typed, status);
    }
    return !wasComplete && status === "complete";
  }

  function wire(c: VerseCtl) {
    const { ta } = c;
    ta.addEventListener("beforeinput", (e) => {
      // Never let the browser insert or replace Scripture for the user.
      if (["insertFromPaste", "insertFromDrop", "insertReplacementText", "insertFromYank", "insertTranspose"].includes(e.inputType)) e.preventDefault();
      // A space typed at the very start of a verse (the habit of spacing between sentences) is dropped,
      // so every verse starts the same way. It's never required.
      else if (e.inputType === "insertText" && e.data && /^\s+$/.test(e.data) && ta.selectionStart === 0 && ta.selectionEnd === 0) e.preventDefault();
    });
    ta.addEventListener("paste", (e) => e.preventDefault());
    ta.addEventListener("drop", (e) => e.preventDefault());
    ta.addEventListener("compositionstart", () => (c.composing = true));
    ta.addEventListener("compositionend", () => { c.composing = false; onInput(c); });
    ta.addEventListener("input", (e) => { stripDeadKey(ta, e); if (!c.composing) onInput(c); else autosize(ta); });
    ta.addEventListener("focus", () => setActive(c));
    ta.addEventListener("keydown", (e) => onKey(c, e));
  }

  function onInput(c: VerseCtl) {
    ping("typing");
    // Fallback for keyboards that bypass beforeinput: strip leading whitespace, keep the caret in place.
    const lead = c.ta.value.match(/^\s+/)?.[0].length ?? 0;
    if (lead) {
      const pos = Math.max(0, c.ta.selectionStart - lead), end = Math.max(0, c.ta.selectionEnd - lead);
      c.ta.value = c.ta.value.slice(lead);
      c.ta.setSelectionRange(pos, end);
    }
    autosize(c.ta);
    const justCompleted = evaluate(c, true);
    updateProgress();
    if (justCompleted && c.ta.selectionStart === c.ta.value.length) {
      const next = ctls[ctls.indexOf(c) + 1];
      if (next) { next.ta.focus(); next.ta.setSelectionRange(next.ta.value.length, next.ta.value.length); }
      else celebrate();
    }
    if (active === c) scrollTxToCaret(c);
    setProgress({ plan_id: plan.id, current_day: day, verse_id: c.id, caret: c.ta.selectionStart });
  }

  // Keep the line you're typing near the middle of the writing column, like the Scripture column.
  function scrollTxToCaret(c: VerseCtl) {
    if (txPanel.hidden || txPanel.scrollHeight <= txPanel.clientHeight) return;
    const box = txPanel.getBoundingClientRect(), r = c.ta.getBoundingClientRect();
    const len = c.ta.value.length;
    const lineH = parseFloat(getComputedStyle(c.ta).lineHeight) || 30;
    const caretY = r.top + Math.min(r.height - lineH / 2, Math.max(lineH / 2, len ? (c.ta.selectionStart / len) * r.height : lineH / 2));
    const rel = (caretY - box.top) / box.height;
    if (rel < 0.3 || rel > 0.55) txPanel.scrollTo({ top: txPanel.scrollTop + caretY - box.top - box.height * 0.42, behavior: "smooth" });
  }

  function onKey(c: VerseCtl, e: KeyboardEvent) {
    const i = ctls.indexOf(c);
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      const next = ctls[i + 1];
      if (next) { next.ta.focus(); next.ta.setSelectionRange(next.ta.value.length, next.ta.value.length); }
    } else if (e.key === "Backspace" && c.ta.selectionStart === 0 && c.ta.selectionEnd === 0 && i > 0) {
      e.preventDefault();
      const prev = ctls[i - 1];
      prev.ta.focus(); prev.ta.setSelectionRange(prev.ta.value.length, prev.ta.value.length);
    } else if (e.key === "ArrowUp" && c.ta.selectionStart === 0 && i > 0) {
      e.preventDefault(); ctls[i - 1].ta.focus();
    } else if (e.key === "ArrowDown" && c.ta.selectionEnd === c.ta.value.length && ctls[i + 1]) {
      e.preventDefault(); ctls[i + 1].ta.focus(); ctls[i + 1].ta.setSelectionRange(0, 0);
    }
  }

  function setActive(c: VerseCtl) {
    if (active === c) return;
    const prev = active;
    prev?.row.classList.remove("active");
    prev?.refEl?.classList.remove("active");
    active = c;
    c.row.classList.add("active");
    c.refEl?.classList.add("active");
    if (ilOn) { if (prev) renderRef(prev); renderRef(c); }
    setAssistantContext({ verse_id: c.id, day, passages: passages.map((p) => ({ s: p.start_id, e: p.end_id })) });
    notes.setVerse(c.id);
    scrollRefToActive(false);
    requestAnimationFrame(() => scrollTxToCaret(c));
    setProgress({ plan_id: plan.id, current_day: day, verse_id: c.id, caret: c.ta.selectionStart });
  }

  // Auto-scroll the reference text as the caret progresses, but never fight manual browsing.
  ["wheel", "touchmove", "keydown"].forEach((ev) => refScroll.addEventListener(ev, () => {
    lastManual = Date.now();
    returnBtn.hidden = !active?.refEl;
  }, { passive: true }));
  function scrollRefToActive(force: boolean) {
    const el = active?.refEl;
    if (!el || refPanel.hidden) return;
    if (!force && Date.now() - lastManual < 15000) { returnBtn.hidden = false; return; }
    const box = refScroll.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (force || r.top < box.top + box.height * 0.2 || r.bottom > box.top + box.height * 0.7) {
      refScroll.scrollTo({ top: refScroll.scrollTop + r.top - box.top - box.height * 0.3, behavior: "smooth" });
    }
    returnBtn.hidden = true;
  }

  function updateProgress() {
    const done = ctls.filter((c) => c.row.dataset.status === "complete").length;
    const typed = ctls.filter((c) => c.row.dataset.status === "unverified").length;
    progressEl.textContent = anySource ? `${done} / ${ctls.length} verses` : `${typed} / ${ctls.length} typed`;
    progressEl.title = "Today’s progress";
  }

  function celebrate() {
    const m = h("div", { class: "toast" }, "Today’s passages are complete. Take a moment to reflect.");
    document.body.append(m); setTimeout(() => m.remove(), 6000);
  }

  function showConflict(c: VerseCtl) {
    const cf = c.rec.conflict!;
    c.hint.replaceChildren(h("div", { class: "conflict" },
      h("span", {}, "Another device saved a different version: ", h("q", {}, cf.typed)),
      h("button", { class: "small", onclick: async () => { await resolveConflict(c.id, "mine"); c.rec.revision = cf.revision; delete c.rec.conflict; evaluate(c, false); } }, "Keep this one"),
      h("button", { class: "small", onclick: async () => { await resolveConflict(c.id, "cloud"); c.rec = { verse_id: c.id, typed: cf.typed, status: cf.status, revision: cf.revision }; c.ta.value = cf.typed; evaluate(c, false); autosize(c.ta); } }, "Use the other")));
  }

  const keyHandler = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    if (e.altKey && ["KeyN", "KeyE", "KeyT", "KeyO"].includes(e.code)) armDeadKeyGuard();
    if (e.altKey && e.code === "KeyO") { e.preventDefault(); setIl(!ilOn); return; }
    if (e.altKey && e.code === "KeyN") { e.preventDefault(); if (grid.dataset.mode !== "wide") { sideTab = 2; mobileTab = 2; applyLayout(); } notes.newNote(); }
    else if (e.altKey && e.code === "KeyE") {
      e.preventDefault();
      const c = ctls.find((x) => x.firstError >= 0);
      if (c) { c.ta.focus(); c.ta.setSelectionRange(c.firstError, c.firstError); c.row.scrollIntoView({ block: "center", behavior: "smooth" }); }
    } else if (e.altKey && e.code === "KeyT") { e.preventDefault(); if (grid.dataset.mode === "narrow") { mobileTab = 1; applyLayout(); } active?.ta.focus(); }
    else if (e.key === "Escape" && notesSec.contains(document.activeElement)) { active?.ta.focus(); }
  };
  document.addEventListener("keydown", keyHandler);
  window.addEventListener("qt-conflict", ((e: CustomEvent) => {
    const c = ctls.find((x) => x.id === e.detail);
    if (c) { getTx([c.id]).then((m) => { const r = m.get(c.id); if (r) { c.rec = r; evaluate(c, false); } }); }
  }) as EventListener);
  const cleanup = new MutationObserver(() => {
    if (!root.contains(grid)) { window.removeEventListener("resize", onResize); document.removeEventListener("keydown", keyHandler); cleanup.disconnect(); }
  });
  cleanup.observe(root, { childList: true });

  // Different-word shading is always on, so chapter data loads with the page.
  if (ilOn) setIl(true);
  else loadIl().then(() => { for (const c of ctls) renderRef(c); }).catch(() => {});

  // Restore position: requested verse, else saved progress, else first unfinished verse.
  const target = ctls.find((c) => c.id === focusVerse) ?? ctls.find((c) => c.row.dataset.status !== "complete" && c.row.dataset.status !== "unverified") ?? ctls[0];
  if (target) {
    target.ta.focus({ preventScroll: true });
    target.ta.setSelectionRange(target.ta.value.length, target.ta.value.length);
    target.row.scrollIntoView({ block: "center" });
    lastManual = 0; scrollRefToActive(true);
  }

  // Background: pull cloud state for today's ranges and merge (other devices).
  if (navigator.onLine) {
    for (const r of ranges) {
      pullTx(r.s, r.e).then(async (changedIds) => {
        if (!changedIds.length) return;
        const fresh = await getTx(changedIds.sort((a, b) => a - b));
        for (const id of changedIds) {
          const c = ctls.find((x) => x.id === id);
          const rec = fresh.get(id);
          if (!c || !rec) continue;
          c.rec = rec;
          if (document.activeElement !== c.ta || rec.conflict) { if (!rec.conflict) c.ta.value = rec.typed; evaluate(c, false); autosize(c.ta); }
        }
        updateProgress();
      }).catch(() => {});
    }
  }
}

function autosize(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + "px";
}

function paint(text: string, errors: [number, number][], missing: number[]): string {
  const marks: { at: number; html: string }[] = [];
  for (const [s, e] of errors) { marks.push({ at: s, html: "<mark class=\"err\">" }); marks.push({ at: e, html: "</mark>" }); }
  for (const m of missing) marks.push({ at: m, html: "<span class=\"miss\"></span>" });
  marks.sort((a, b) => a.at - b.at || (a.html.startsWith("</") ? -1 : 1));
  let out = "", pos = 0;
  for (const m of marks) { out += esc(text.slice(pos, m.at)) + m.html; pos = m.at; }
  return out + esc(text.slice(pos));
}
