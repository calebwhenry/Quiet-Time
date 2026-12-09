// Notebook recording UI: the record control in the pane bar, the "From the recording" section of a page
// (draft notes, transcript, playback), and a small indicator when recording continues elsewhere in the app.
import { h } from "./ui";
import * as R from "./recorder";
import * as rt from "./richtext";

const MIC = `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><rect x="7.2" y="2.6" width="5.6" height="9.6" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.6 9.6a5.4 5.4 0 0 0 10.8 0M10 15v2.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const PAUSE = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M7 5v10M13 5v10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const STOP = `<svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2.2" fill="currentColor"/></svg>`;
const PLAY = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M6.5 4.6v10.8L15.4 10z" fill="currentColor"/></svg>`;

// ---------------------------------------------------------------- record control (pane bar)
export function recordControl(getDoc: () => { id: string } | null, beforeStart: () => Promise<void>) {
  const el = h("div", { class: "nb-recbar" });
  let raf = 0;
  const bars = Array.from({ length: 5 }, () => h("i"));
  const meter = h("span", { class: "nb-meter", "aria-hidden": "true" }, ...bars);
  const clock = h("span", { class: "nb-rec-clock" });
  const paint = () => {
    const l = R.liveRecording();
    const doc = getDoc();
    cancelAnimationFrame(raf);
    el.classList.toggle("is-live", !!l);
    if (!l) {
      el.replaceChildren(h("button", { class: "ghost small nb-rec-start", type: "button", title: "Record this sermon while you take notes", disabled: !R.canRecord() || !doc,
        onclick: async () => {
          try { await beforeStart(); await R.startRecording(getDoc()!.id); }
          catch (e) { alert((e as Error).name === "NotAllowedError" ? "Microphone access was blocked. Allow it in your browser's site settings to record." : (e as Error).message); }
        } }, h("span", { html: MIC }), "Record"));
      return;
    }
    const here = doc?.id === l.docId;
    el.replaceChildren(
      h("span", { class: `nb-rec-dot${l.paused ? " paused" : ""}`, "aria-hidden": "true" }),
      clock, here ? meter : h("span", { class: "nb-rec-else" }, "on another page"),
      h("button", { class: "nb-rec-btn", type: "button", title: l.paused ? "Resume" : "Pause", "aria-label": l.paused ? "Resume recording" : "Pause recording",
        onclick: () => (l.paused ? R.resumeRecording() : R.pauseRecording()), html: l.paused ? MIC : PAUSE }),
      h("button", { class: "nb-rec-btn stop", type: "button", title: "Stop recording", "aria-label": "Stop recording", onclick: () => R.stopRecording(), html: STOP }));
    const frame = () => {
      const cur = R.liveRecording(); if (!cur) return;
      clock.textContent = R.fmtClock(cur.elapsed);
      const v = cur.paused ? 0 : R.level();
      bars.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(.18, Math.min(1, v * (1.4 - Math.abs(i - 2) * .25) + Math.random() * .05))})`; });
      raf = requestAnimationFrame(frame);
    };
    frame();
  };
  const off = R.onRecordings(paint);
  paint();
  return { el, refresh: paint, destroy: () => { off(); cancelAnimationFrame(raf); } };
}

// ---------------------------------------------------------------- a page's recordings
export function recordingsSection(docId: string, insertDraft: (md: string) => void,
  onTime: (recId: string, t: number, playing: boolean) => void = () => {}) {
  const el = h("section", { class: "nb-recs", "aria-label": "Recordings" });
  const players = new Map<string, ReturnType<typeof player>>();
  const tabs = new Map<string, "draft" | "transcript">();
  const added = new Set<string>(JSON.parse(localStorage.getItem("qt-rec-added") || "[]"));
  let poll = 0, alive = true;

  async function paint() {
    if (!alive) return;
    const recs = await R.recordingsFor(docId);
    if (!alive) return;
    el.replaceChildren(...recs.map(card));
    clearTimeout(poll);
    // Another device may be the one transcribing: look again while anything is unfinished.
    if (recs.some((r) => r.live || r.status !== "done" || r.pendingParts)) poll = window.setTimeout(paint, recs.some((r) => r.live) ? 15000 : 8000);
  }
  function card(v: R.RecView) {
    const segs = [...v.segments].sort((a, b) => a.idx - b.idx);
    const done = segs.filter((s) => s.status === "done").length;
    const err = v.error || segs.find((s) => s.error)?.error || null;
    const busy = R.isBusy(v.id);
    let status = "", cls = "";
    if (v.live) { status = "Recording · transcript arrives every few minutes"; cls = "live"; }
    else if (v.pendingParts && !navigator.onLine) status = "Saved on this device · uploads when you're online";
    else if (v.pendingParts) status = "Uploading…";
    else if (done < segs.length || !segs.length) status = segs.length ? `Transcribing… ${done} of ${segs.length}` : "Preparing…";
    else if (v.draft === null) status = "Drafting notes…";
    if (err && !busy && !v.live) { status = err; cls = "err"; }
    const tab = tabs.get(v.id) ?? (v.draft ? "draft" : "transcript");
    const p = players.get(v.id) ?? player(v, (t, playing) => onTime(v.id, t, playing));
    players.set(v.id, p);
    p.update(v);
    const when = new Date(v.startedAt);
    const head = h("header", { class: "nb-rec-h" },
      h("span", { class: "nb-rec-ic", html: MIC }),
      h("span", { class: "nb-rec-t" }, "From the recording"),
      h("span", { class: "nb-rec-m" }, `${when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ${Math.max(1, Math.round(v.duration / 60))} min`),
      h("span", { class: "grow" }),
      status ? h("span", { class: `nb-rec-status ${cls}`, role: "status" }, !cls || cls === "live" ? h("span", { class: "nb-spin", "aria-hidden": "true" }) : null, status) : null,
      cls === "err" ? h("button", { class: "ghost small", type: "button", onclick: () => { R.process(v.id); paint(); } }, "Retry") : null);
    const tabBtn = (k: "draft" | "transcript", label: string) => h("button", { class: "nb-rec-tab", type: "button", role: "tab", "aria-selected": String(tab === k),
      onclick: () => { tabs.set(v.id, k); paint(); } }, label);
    const body = h("div", { class: "nb-rec-body" });
    if (tab === "draft") {
      if (v.draft) {
        const view = h("div", { class: "nb-text nb-rec-draft" });
        rt.render(view, rt.parseMd(v.draft));
        const isAdded = added.has(v.id);
        body.append(view, h("div", { class: "nb-rec-actions" },
          h("button", { class: isAdded ? "small" : "primary small", type: "button", onclick: () => {
            insertDraft(v.draft!); added.add(v.id); localStorage.setItem("qt-rec-added", JSON.stringify([...added])); paint();
          } }, isAdded ? "Add to page again" : "Add to page"),
          h("button", { class: "ghost small", type: "button", onclick: () => navigator.clipboard?.writeText(rt.stripMd(v.draft!)) }, "Copy"),
          h("span", { class: "grow" }),
          h("button", { class: "ghost small", type: "button", title: "Write the notes again, including anything you've typed since", onclick: async () => { await R.redraft(v.id); paint(); } }, "Redraft")));
      } else body.append(h("p", { class: "muted nb-rec-empty" }, v.live ? "Notes are drafted from the whole sermon when you stop recording." : "The draft appears here once the transcript is finished."));
    } else {
      const paras = paragraphs(segs);
      if (!paras.length) body.append(h("p", { class: "muted nb-rec-empty" }, v.live ? "The first part of the transcript appears a few minutes in." : "Transcribing…"));
      else body.append(h("div", { class: "nb-rec-tx" }, ...paras.map(([t, text]) => h("p", { "data-t": String(t) },
        h("button", { class: "nb-ts", type: "button", title: "Play from here", onclick: () => p.seek(t) }, R.fmtClock(t)), " ", text))));
    }
    return h("article", { class: `nb-rec${v.live ? " is-live" : ""}` }, head,
      segs.some((s) => s.status !== "local" || s.path) || segs.length ? p.el : null,
      h("div", { class: "nb-rec-tabs", role: "tablist" }, tabBtn("draft", "Draft notes"), tabBtn("transcript", "Transcript"),
        h("span", { class: "grow" }),
        v.live ? null : h("button", { class: "ghost small danger nb-rec-del", type: "button", onclick: async () => {
          if (!confirm("Delete this recording, its transcript and draft? Your page's notes stay.")) return;
          p.stop(); await R.deleteRecording(v.id); paint();
        } }, "Delete recording")),
      body);
  }
  const off = R.onRecordings(paint);
  paint();
  return {
    el, refresh: paint,
    /** Play a recording from a moment (used when a line of notes is clicked). */
    seek: (recId: string, t: number) => { players.get(recId)?.seek(t); },
    destroy: () => { alive = false; off(); clearTimeout(poll); players.forEach((p) => p.stop()); },
  };
}

/** Transcript paragraphs of about 45 seconds each, with overlapping words between parts removed. */
function paragraphs(segs: R.RecSegment[]): [number, string][] {
  const out: [number, string][] = [];
  let cur = "", at = -1, lastEnd = -1;
  for (const s of segs) {
    const timed = s.timed ?? (s.text ? [[s.start_s, s.start_s + s.dur_s, s.text]] as [number, number, string][] : []);
    for (const [a, b, t] of timed) {
      if (b <= lastEnd + .2) continue;
      if (at < 0) at = a;
      cur += (cur ? " " : "") + t; lastEnd = b;
      if (b - at > 45 && /[.?!]["”']?$/.test(t)) { out.push([at, cur]); cur = ""; at = -1; }
    }
  }
  if (cur) out.push([at, cur]);
  return out;
}

// ---------------------------------------------------------------- playback across parts
function player(initial: R.RecView, onTime: (t: number, playing: boolean) => void) {
  let v = initial;
  const audio = new Audio();
  audio.preload = "auto";
  let cur = -1, url = "", loading = false;
  const btn = h("button", { class: "nb-play", type: "button", "aria-label": "Play", html: PLAY });
  const time = h("span", { class: "nb-play-t" }, "0:00");
  const total = h("span", { class: "nb-play-t" });
  const bar = h("input", { type: "range", class: "nb-play-bar", min: "0", step: "1", value: "0", "aria-label": "Position" }) as HTMLInputElement;
  const el = h("div", { class: "nb-player" }, btn, time, bar, total);
  const parts = () => [...v.segments].sort((a, b) => a.idx - b.idx);
  const length = () => Math.max(v.duration, ...parts().map((p) => p.start_s + p.dur_s));
  const showTime = (t: number) => {
    time.textContent = R.fmtClock(t);
    onTime(t, !audio.paused);
    if (document.activeElement !== bar) bar.value = String(Math.floor(t));
    el.closest(".nb-rec")?.querySelectorAll<HTMLElement>(".nb-rec-tx p").forEach((p, i, all) => {
      const s = Number(p.dataset.t), n = Number(all[i + 1]?.dataset.t ?? Infinity);
      p.classList.toggle("is-now", !audio.paused && t >= s && t < n);
    });
  };
  async function load(i: number, offset: number, play: boolean) {
    const p = parts()[i]; if (!p) return;
    loading = true;
    const blob = await R.partAudio(v.id, p.idx, p.path);
    loading = false;
    if (!blob) { alert("This part of the recording isn't available yet."); return; }
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    cur = i;
    audio.src = url;
    await once(audio, "loadedmetadata");
    // Recordings made in the browser often don't say how long they are; find out so seeking works.
    if (!Number.isFinite(audio.duration)) { audio.currentTime = 1e7; await once(audio, "durationchange", 1500); }
    audio.currentTime = Math.max(0, offset);
    if (play) await audio.play().catch(() => {});
  }
  async function seek(t: number) {
    const ps = parts();
    let i = ps.length - 1;
    while (i > 0 && ps[i].start_s > t) i--;
    if (i < 0) return;
    if (i === cur && !loading) { audio.currentTime = Math.max(0, t - ps[i].start_s); if (audio.paused) audio.play().catch(() => {}); }
    else await load(i, t - ps[i].start_s, true);
  }
  btn.addEventListener("click", async () => {
    if (!audio.paused) { audio.pause(); return; }
    if (cur < 0) await load(0, 0, true); else audio.play().catch(() => {});
  });
  bar.addEventListener("change", () => seek(Number(bar.value)));
  audio.addEventListener("play", () => { btn.innerHTML = PAUSE; btn.setAttribute("aria-label", "Pause"); });
  audio.addEventListener("pause", () => { btn.innerHTML = PLAY; btn.setAttribute("aria-label", "Play"); showTime(cur >= 0 ? parts()[cur].start_s + audio.currentTime : 0); });
  audio.addEventListener("timeupdate", () => { if (cur >= 0) showTime(parts()[cur].start_s + audio.currentTime); });
  // Parts overlap by a moment; start the next one just past the overlap.
  audio.addEventListener("ended", () => { if (cur + 1 < parts().length) load(cur + 1, .4, true); });
  return {
    el, seek,
    update(nv: R.RecView) { v = nv; const L = Math.floor(length()); bar.max = String(L); total.textContent = R.fmtClock(L); },
    stop() { audio.pause(); if (url) URL.revokeObjectURL(url); url = ""; },
  };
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
