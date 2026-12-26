// Notebook recording UI.
//   • In the notebook's top bar: "Record" → while recording, a red pill (time, level, pause, stop) → once
//     stopped, a play button and a record button (recording again continues the same recording).
//   • Play reveals a slim scrubber under the bar: play/pause, back 15 s, forward 15 s, Select, hide.
//   • Select mode: tapping a line of notes jumps the recording to when that line was written.
// A page's recordings play as one timeline, in the order they were made.
import { ask, h, tell } from "./ui";
import * as R from "./recorder";
import * as rt from "./richtext";
import { isDesktop } from "./desktop";

const MIC = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><rect x="7.2" y="2.6" width="5.6" height="9.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.6 9.6a5.4 5.4 0 0 0 10.8 0M10 15v2.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const REC = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="10" cy="10" r="5.2" fill="currentColor"/></svg>`;
const PAUSE = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M7 5v10M13 5v10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const STOP = `<svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2.2" fill="currentColor"/></svg>`;
const PLAY = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M6.5 4.6v10.8L15.4 10z" fill="currentColor"/></svg>`;
const BACK15 = `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M5.2 8.6A8 8 0 1 1 4 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.4 4.4v4.4h4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><text x="12.4" y="15.6" text-anchor="middle" font-size="7.4" font-weight="600" font-family="system-ui, sans-serif" fill="currentColor">15</text></svg>`;
const FWD15 = `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><g transform="matrix(-1 0 0 1 24 0)"><path d="M5.2 8.6A8 8 0 1 1 4 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.4 4.4v4.4h4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g><text x="11.6" y="15.6" text-anchor="middle" font-size="7.4" font-weight="600" font-family="system-ui, sans-serif" fill="currentColor">15</text></svg>`;
const SELECT = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M5 3.5 15 9.2l-4.3 1.1-2.2 4.2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const HIDE = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="m5 12.5 5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MENU = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M5 6.5h10M5 10h10M5 13.5h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const COPY = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6.5A1.5 1.5 0 0 0 5.5 13H7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
const CHECK = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="m5 10.5 3.2 3.2L15 6.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LEAD_IN = 5;   // seconds before the moment a line was written, so you hear what prompted it

interface Part { recId: string; idx: number; path: string; start: number; dur: number }

export interface NotebookAudio {
  control: HTMLElement;
  bar: HTMLElement;
  /** The transcript / notes window (placed in the notebook pane). */
  panel: HTMLElement;
  /** The page now open (null when none). */
  setDoc(id: string | null): void;
  /** A line's mark ("<recording>@<seconds>") → its place on the page's timeline. */
  markTime(m: string): number | null;
  /** Play from the moment a line was written. */
  seekMark(m: string): void;
  selecting(): boolean;
  setSelecting(on: boolean): void;
}

export function notebookAudio(opts: {
  beforeStart: () => Promise<void>;
  /** Notes generated for the open page are kept with the page. */
  notes: { get(): { md: string; parts: number } | null; set(md: string, parts: number): void };
  onTime: (t: number, playing: boolean) => void;
  onSelectMode: (on: boolean) => void;
}): NotebookAudio {
  let docId: string | null = null;
  let recs: R.RecView[] = [];
  let offsets = new Map<string, number>();
  let parts: Part[] = [];
  let total = 0;
  let loadSeq = 0;
  let selecting = false;

  // ---------------------------------------------------------------- audio across parts
  const audio = new Audio();
  audio.preload = "auto";
  let cur = -1, url = "", pos = 0, loading = false;
  const now = () => (cur >= 0 && parts[cur] ? parts[cur].start + audio.currentTime : pos);
  async function load(i: number, offset: number, play: boolean) {
    const p = parts[i]; if (!p) return;
    loading = true;
    const blob = await R.partAudio(p.recId, p.idx, p.path).catch(() => null);
    loading = false;
    if (!blob) { status("This part isn't available yet."); return; }
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    cur = i;
    audio.src = url;
    await once(audio, "loadedmetadata");
    // Recordings made in the browser often don't say how long they are; find out so seeking works.
    if (!Number.isFinite(audio.duration)) { audio.currentTime = 1e7; await once(audio, "durationchange", 1500); }
    audio.currentTime = Math.max(0, offset);
    if (play) await audio.play().catch(() => {});
    paintBar();
  }
  async function seek(t: number, play = true) {
    if (!parts.length) return;
    t = Math.max(0, Math.min(t, total - .2));
    let i = parts.length - 1;
    while (i > 0 && parts[i].start > t) i--;
    pos = t;
    if (i === cur && !loading) { audio.currentTime = Math.max(0, t - parts[i].start); if (play && audio.paused) await audio.play().catch(() => {}); }
    else await load(i, t - parts[i].start, play);
    paintBar();
    opts.onTime(now(), !audio.paused);
  }
  async function togglePlay() {
    if (!audio.paused) { audio.pause(); return; }
    if (cur < 0) await seek(pos >= total - .5 ? 0 : pos, true); else await audio.play().catch(() => {});
  }
  audio.addEventListener("play", () => { paintBar(); paintControl(); });
  audio.addEventListener("pause", () => { pos = now(); paintBar(); paintControl(); opts.onTime(pos, false); });
  audio.addEventListener("timeupdate", () => { if (cur >= 0) { pos = now(); paintTime(); opts.onTime(pos, !audio.paused); } });
  // Parts of one recording overlap by a moment; start the next one just past the overlap.
  audio.addEventListener("ended", () => {
    const next = parts[cur + 1];
    if (next) load(cur + 1, next.recId === parts[cur].recId ? .4 : 0, true);
    else { pos = total; cur = -1; paintBar(); paintControl(); }
  });
  function stopAudio() {
    audio.pause();
    if (url) URL.revokeObjectURL(url);
    url = ""; cur = -1; pos = 0;
    audio.removeAttribute("src");
    opts.onTime(0, false);
  }

  // ---------------------------------------------------------------- the scrubber bar
  const ib = (svg: string, label: string, onclick: () => void, cls = "") =>
    h("button", { class: `nb-pb-btn ${cls}`, type: "button", "aria-label": label, title: label, html: svg, onclick });
  const playBtn = ib(PLAY, "Play", () => togglePlay(), "play");
  const timeEl = h("span", { class: "nb-pb-t" }, "0:00");
  const totalEl = h("span", { class: "nb-pb-t end" }, "0:00");
  const track = h("input", { type: "range", class: "nb-pb-track", min: "0", max: "0", step: "1", value: "0", "aria-label": "Position in the recording" }) as HTMLInputElement;
  track.addEventListener("input", () => { timeEl.textContent = R.fmtClock(Number(track.value)); track.style.setProperty("--p", `${total ? (Number(track.value) / total) * 100 : 0}%`); });
  track.addEventListener("change", () => seek(Number(track.value), !audio.paused));
  const selectBtn = h("button", { class: "nb-pb-select", type: "button", "aria-pressed": "false",
    title: "Select: tap a line of your notes to hear the moment you wrote it (Esc to finish)",
    onclick: () => api.setSelecting(!selecting) }, h("span", { html: SELECT }), h("span", { class: "nb-pb-select-l" }, "Select"));
  const hint = h("span", { class: "nb-pb-hint", "aria-live": "polite" });
  const menuBtn = h("button", { class: "nb-pb-menu", type: "button", "aria-label": "Transcript and notes", title: "Transcript and notes", "aria-expanded": "false", "aria-haspopup": "dialog",
    html: MENU, onclick: () => (panel.hidden ? openPanel() : closePanel()) });
  const strip = h("div", { class: "nb-pb", role: "region", "aria-label": "Recording playback" },
    playBtn,
    ib(BACK15, "Back 15 seconds", () => seek(now() - 15, !audio.paused)),
    ib(FWD15, "Forward 15 seconds", () => seek(now() + 15, !audio.paused)),
    timeEl, track, totalEl, hint, selectBtn, menuBtn,
    ib(HIDE, "Hide playback", () => hideBar(), "hide"));
  // The bar slides down from under the top bar, and back up when hidden.
  const bar = h("div", { class: "nb-pb-wrap", inert: true }, h("div", { class: "nb-pb-clip" }, strip));
  let open = false;
  function paintTime() {
    const t = now();
    timeEl.textContent = R.fmtClock(t);
    if (document.activeElement !== track) {
      track.value = String(Math.floor(t));
      track.style.setProperty("--p", `${total ? Math.min(100, (t / total) * 100) : 0}%`);
    }
  }
  function paintBar() {
    playBtn.innerHTML = audio.paused ? PLAY : PAUSE;
    playBtn.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
    playBtn.title = audio.paused ? "Play" : "Pause";
    track.max = String(Math.floor(total));
    totalEl.textContent = R.fmtClock(total);
    paintTime();
  }
  function showBar() { open = true; bar.classList.add("open"); bar.inert = false; paintBar(); paintControl(); }
  function hideBar() { open = false; bar.classList.remove("open"); bar.inert = true; api.setSelecting(false); closePanel(); paintControl(); }
  function status(msg: string) {
    hint.textContent = msg;
    setTimeout(() => { if (hint.textContent === msg) hint.textContent = selecting ? "Tap a line" : ""; }, 3000);
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!panel.hidden) { e.preventDefault(); closePanel(); menuBtn.focus(); }
    else if (selecting) { e.preventDefault(); api.setSelecting(false); }
  });

  // ---------------------------------------------------------------- transcript / notes window
  let tab: "transcript" | "notes" = "transcript";
  let generating = false, genError = "";
  const tabBtn = (k: typeof tab, label: string) => h("button", { class: "nb-pn-tab", type: "button", role: "tab", "data-k": k, onclick: () => { tab = k; paintPanel(); } }, label);
  const tabs = h("div", { class: "nb-pn-tabs", role: "tablist" }, tabBtn("transcript", "Transcript"), tabBtn("notes", "Notes"));
  const copyBtn = h("button", { class: "nb-pn-icon", type: "button", "aria-label": "Copy text", title: "Copy text", html: COPY, onclick: () => copy() });
  const pnBody = h("div", { class: "nb-pn-body" });
  const panel = h("div", { class: "nb-pn", role: "dialog", "aria-label": "Transcript and notes", hidden: true },
    h("header", { class: "nb-pn-head" }, tabs, h("span", { class: "grow" }), copyBtn,
      h("button", { class: "nb-pn-icon", type: "button", "aria-label": "Close", title: "Close", onclick: () => closePanel() }, "×")),
    pnBody);
  let closeT = 0;
  function openPanel() {
    clearTimeout(closeT);
    panel.hidden = false;
    const par = panel.parentElement;
    if (par) panel.style.top = `${Math.round(bar.getBoundingClientRect().bottom - par.getBoundingClientRect().top + 8)}px`;
    menuBtn.setAttribute("aria-expanded", "true");
    paintPanel();
    requestAnimationFrame(() => panel.classList.add("in"));
  }
  function closePanel() {
    if (panel.hidden) return;
    panel.classList.remove("in");
    menuBtn.setAttribute("aria-expanded", "false");
    closeT = window.setTimeout(() => { panel.hidden = true; }, 220);
  }
  document.addEventListener("pointerdown", (e) => {
    if (!panel.hidden && !panel.contains(e.target as Node) && !menuBtn.contains(e.target as Node)) closePanel();
  });
  const timeline = () => recs.flatMap((r) => [...r.segments].sort((a, b) => a.idx - b.idx).map((s) => ({ s, off: offsets.get(r.id) ?? 0 })));
  const transcriptParas = () => paragraphs(timeline());
  const savedNotes = (): { md: string; parts: number } | null => {
    const n = opts.notes.get();
    if (n?.md) return n;
    // Notes made before they were kept with the page.
    const old = recs.map((r) => r.draft ?? "").filter((x) => x.trim());
    return old.length ? { md: old.join("\n\n"), parts: parts.length } : null;
  };
  function paintPanel() {
    if (panel.hidden) return;
    tabs.querySelectorAll<HTMLElement>(".nb-pn-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === tab)));
    const segs = timeline().map((x) => x.s);
    const done = segs.filter((s) => s.status === "done").length;
    const complete = segs.length > 0 && done === segs.length;
    if (tab === "transcript") {
      const paras = transcriptParas();
      copyBtn.hidden = !paras.length;
      if (!paras.length) {
        pnBody.replaceChildren(h("p", { class: "nb-pn-empty" }, R.liveRecording()?.docId === docId ? "The transcript appears a few minutes into the recording."
          : segs.length && !R.transcribing() ? "This recording hasn’t been written out." : segs.length ? `Transcribing… ${done} of ${segs.length}` : "No transcript yet."),
          ...(segs.length && !complete && !R.transcribing() ? [h("button", { class: "ghost small", type: "button", onclick: async () => {
            if (await ask("Quiet Time will send your recordings to an outside company’s AI service to be written out.", { ok: "Transcribe recordings" })) { await R.allowTranscribing(true); paintPanel(); } } }, "Transcribe recordings")] : []));
        return;
      }
      pnBody.replaceChildren(...kids(h("div", { class: "nb-pn-tx" }, ...paras.map(([t, text]) => h("p", {},
        h("button", { class: "nb-ts", type: "button", title: "Move playback here", onclick: () => seek(t, !audio.paused) }, R.fmtClock(t)), " ", text))),
        complete ? null : h("p", { class: "nb-pn-empty" }, `Transcribing… ${done} of ${segs.length}`)));
      return;
    }
    const n = savedNotes();
    copyBtn.hidden = !n || generating;
    const gen = (label: string, cls: string) => h("button", { class: cls, type: "button", disabled: generating || !complete,
      title: complete ? "" : "Waiting for the transcript to finish", onclick: () => makeNotes() },
      generating ? h("span", { class: "nb-spin", "aria-hidden": "true" }) : null, generating ? "Generating notes…" : label);
    if (n && !generating) {
      const view = h("div", { class: "nb-text nb-pn-notes" });
      rt.render(view, rt.parseMd(n.md));
      rt.measureHang(view);
      pnBody.replaceChildren(...kids(view, n.parts < parts.length && complete
        ? h("div", { class: "nb-pn-foot" }, h("span", { class: "muted" }, "The recording has grown since these notes were made."), gen("Update notes", "ghost small")) : null));
      return;
    }
    pnBody.replaceChildren(h("div", { class: "nb-pn-gen" }, gen("Generate notes", "primary"),
      genError ? h("p", { class: "nb-pn-err" }, genError) : !complete && segs.length ? h("p", { class: "nb-pn-empty" }, `Notes can be made once the transcript is finished (${done} of ${segs.length}).`) : null));
  }
  async function makeNotes() {
    if (!docId || generating) return;
    generating = true; genError = ""; paintPanel();
    const id = docId, count = parts.length;
    try {
      const md = await R.generateNotes(id, recs.map((r) => r.id));
      if (id === docId) opts.notes.set(md || "(The recording had no speech to summarize.)", count);
    } catch (e) { genError = (e as Error).message || "Couldn't make the notes just now."; }
    generating = false;
    paintPanel();
  }
  async function copy() {
    const text = tab === "transcript" ? transcriptParas().map(([, t]) => t).join("\n\n") : rt.stripMd(savedNotes()?.md ?? "");
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = h("textarea", { style: "position:fixed;opacity:0" }) as HTMLTextAreaElement;
      ta.value = text; document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    copyBtn.innerHTML = CHECK; copyBtn.classList.add("done"); copyBtn.setAttribute("aria-label", "Copied");
    setTimeout(() => { copyBtn.innerHTML = COPY; copyBtn.classList.remove("done"); copyBtn.setAttribute("aria-label", "Copy text"); }, 1400);
  }

  // ---------------------------------------------------------------- the control in the top bar
  const control = h("div", { class: "nb-recbar" });
  let raf = 0;
  const bars = Array.from({ length: 5 }, () => h("i"));
  const meter = h("span", { class: "nb-meter", "aria-hidden": "true" }, ...bars);
  const clock = h("span", { class: "nb-rec-clock" });
  function paintControl() {
    const l = R.liveRecording();
    cancelAnimationFrame(raf);
    control.classList.toggle("is-live", !!l);
    control.classList.remove("has-rec");
    if (l) {
      const here = docId === l.docId;
      control.replaceChildren(
        h("span", { class: `nb-rec-dot${l.paused ? " paused" : ""}`, "aria-hidden": "true" }),
        clock, here ? meter : h("span", { class: "nb-rec-else" }, "on another page"),
        h("button", { class: "nb-rec-btn", type: "button", title: l.paused ? "Resume" : "Pause", "aria-label": l.paused ? "Resume recording" : "Pause recording",
          onclick: () => (l.paused ? R.resumeRecording() : R.pauseRecording()), html: l.paused ? MIC : PAUSE }),
        h("button", { class: "nb-rec-btn stop", type: "button", title: "Stop recording", "aria-label": "Stop recording", onclick: () => R.stopRecording(), html: STOP }));
      const frame = () => {
        const c = R.liveRecording(); if (!c) return;
        clock.textContent = R.fmtClock(c.elapsed);
        const v = c.paused ? 0 : R.level();
        bars.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(.18, Math.min(1, v * (1.4 - Math.abs(i - 2) * .25)))})`; });
        raf = requestAnimationFrame(frame);
      };
      frame();
      return;
    }
    if (!docId) { control.replaceChildren(); return; }
    const start = async (cont?: R.Continue) => {
      try { await R.askToTranscribe(); await opts.beforeStart(); stopAudio(); hideBar(); await R.startRecording(docId!, cont); }
      catch (e) {
        tell((e as Error).name === "NotAllowedError"
          ? (isDesktop ? "Microphone access is turned off for Quiet Time. Turn it on in System Settings → Privacy & Security → Microphone." : "Microphone access was blocked. Allow it in your browser's site settings to record.")
          : (e as Error).message);
      }
    };
    if (!parts.length) {
      control.replaceChildren(h("button", { class: "ghost small nb-rec-start", type: "button", title: "Record this sermon while you take notes", disabled: !R.canRecord(),
        onclick: () => start() }, h("span", { html: MIC }), "Record"));
      return;
    }
    // Stopped: play, and record more onto the end of the last recording.
    control.classList.add("has-rec");
    const last = recs[recs.length - 1];
    const off = offsets.get(last.id) ?? 0;
    const lastParts = parts.filter((p) => p.recId === last.id);
    const cont: R.Continue = {
      id: last.id, startedAt: last.startedAt,
      duration: Math.max(last.duration, ...lastParts.map((p) => p.start - off + p.dur)),
      nextIdx: Math.max(-1, ...lastParts.map((p) => p.idx)) + 1,
    };
    const playing = !audio.paused;
    const label = open ? (playing ? "Pause" : "Play the recording") : "Show playback";
    control.replaceChildren(
      ...[busyDot()].filter((x): x is HTMLElement => !!x),
      h("button", { class: `nb-rec-btn play${playing ? " on" : ""}`, type: "button", title: label, "aria-label": label, html: playing ? PAUSE : PLAY,
        onclick: () => { if (!open) showBar(); else togglePlay(); } }),
      h("button", { class: "nb-rec-btn rec", type: "button", title: "Record more (adds to the end of this recording)", "aria-label": "Record more, continuing the recording",
        html: REC, disabled: !R.canRecord(), onclick: () => start(cont) }));
  }
  /** A quiet sign that the transcript or notes are still being made (or, if something failed, a retry). */
  function busyDot() {
    const r = recs.find((x) => x.error || x.status !== "done" || x.pendingParts || x.segments.some((s) => s.status !== "done"));
    if (!r) return null;
    const segs = r.segments, done = segs.filter((s) => s.status === "done").length;
    const err = r.error || segs.find((s) => s.error)?.error;
    if (err && !R.isBusy(r.id)) return h("button", { class: "nb-rec-warn", type: "button", title: `${err} Tap to try again.`, "aria-label": `${err} Try again`, onclick: () => { R.process(r.id); } }, "!");
    const label = r.pendingParts ? (navigator.onLine ? "Uploading the recording…" : "Saved on this device; it uploads when you're online")
      : done < segs.length ? `Transcribing… ${done} of ${segs.length}` : "Drafting notes…";
    return h("span", { class: "nb-spin", role: "status", title: label, "aria-label": label });
  }

  // ---------------------------------------------------------------- a page's recordings, as one timeline
  let poll = 0;
  async function refresh() {
    const seq = ++loadSeq;
    const id = docId;
    clearTimeout(poll);
    if (!id) { recs = []; parts = []; total = 0; paintControl(); return; }
    const list = (await R.recordingsFor(id)).filter((r) => r.segments.length);
    if (seq !== loadSeq || id !== docId) return;
    const playingKey = cur >= 0 && parts[cur] ? `${parts[cur].recId}:${parts[cur].idx}` : "";
    recs = list;
    offsets = new Map();
    const ps: Part[] = [];
    let off = 0;
    for (const r of recs) {
      offsets.set(r.id, off);
      const segs = [...r.segments].sort((a, b) => a.idx - b.idx);
      for (const s of segs) ps.push({ recId: r.id, idx: s.idx, path: s.path, start: off + s.start_s, dur: s.dur_s });
      off += Math.max(r.duration, ...segs.map((s) => s.start_s + s.dur_s));
    }
    parts = ps; total = off;
    if (playingKey) cur = parts.findIndex((p) => `${p.recId}:${p.idx}` === playingKey);
    paintControl(); paintBar(); paintPanel();
    // Another device may be doing the transcribing: look again while anything is unfinished.
    if (recs.some((r) => r.status !== "done" || r.pendingParts || r.segments.some((s) => s.status !== "done"))) poll = window.setTimeout(refresh, 8000);
  }
  R.onRecordings(() => refresh());

  const api: NotebookAudio = {
    control, bar, panel,
    setDoc(id) {
      if (id === docId) return;
      closePanel(); tab = "transcript"; genError = "";
      stopAudio(); hideBar();
      docId = id;
      recs = []; parts = []; total = 0; offsets = new Map();
      refresh();
    },
    markTime(m) {
      const [r, at] = m.split("@");
      const off = offsets.get(r);
      return off === undefined ? null : off + Number(at);
    },
    seekMark(m) {
      const t = api.markTime(m);
      if (t === null) { status("That line's recording isn't here."); return; }
      if (!open) showBar();
      seek(Math.max(0, t - LEAD_IN), true);
    },
    selecting: () => selecting,
    setSelecting(on) {
      on = on && open;
      if (on === selecting) return;
      selecting = on;
      selectBtn.setAttribute("aria-pressed", String(on));
      bar.classList.toggle("selecting", on);
      hint.textContent = on ? "Tap a line" : "";
      opts.onSelectMode(on);
    },
  };
  return api;
}

const kids = (...xs: (Node | null)[]) => xs.filter((x): x is Node => !!x);

/** Transcript paragraphs of about 45 seconds each (overlapping words between parts removed). */
function paragraphs(segs: { s: R.RecSegment; off: number }[]): [number, string][] {
  const out: [number, string][] = [];
  let cur = "", at = -1, lastEnd = -1;
  for (const { s, off } of segs) {
    const timed = s.timed ?? (s.text ? [[s.start_s, s.start_s + s.dur_s, s.text]] as [number, number, string][] : []);
    for (const [a0, b0, t] of timed) {
      const a = a0 + off, b = b0 + off;
      if (b <= lastEnd + .2) continue;
      if (at < 0) at = a;
      cur += (cur ? " " : "") + t; lastEnd = b;
      if (b - at > 45 && /[.?!]["”']?$/.test(t)) { out.push([at, cur]); cur = ""; at = -1; }
    }
  }
  if (cur) out.push([at, cur]);
  return out;
}

const once = (t: EventTarget, ev: string, ms = 8000) => new Promise<void>((res) => {
  const done = () => { t.removeEventListener(ev, done); clearTimeout(timer); res(); };
  const timer = setTimeout(done, ms);
  t.addEventListener(ev, done);
});

// ---------------------------------------------------------------- recording elsewhere in the app
export function mountRecordingIndicator() {
  const pill = h("a", { class: "rec-pill", href: "#/study?p=notebook", hidden: true, "aria-live": "polite" },
    h("span", { class: "nb-rec-dot", "aria-hidden": "true" }), h("span", {}, "Recording"), h("span", { class: "rec-pill-t" }));
  document.body.append(pill);
  let timer = 0;
  const paint = () => {
    const l = R.liveRecording();
    clearInterval(timer);
    const shown = () => !!R.liveRecording() && !document.querySelector(".nb-recbar.is-live");
    const tick = () => { const c = R.liveRecording(); pill.hidden = !shown(); if (c) pill.lastElementChild!.textContent = R.fmtClock(c.elapsed); };
    tick();
    if (l) timer = window.setInterval(tick, 1000);
  };
  R.onRecordings(paint);
  window.addEventListener("hashchange", () => setTimeout(paint, 50));
  paint();
}
