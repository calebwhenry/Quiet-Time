// Sermon recording for the notebook.
//
// Audio is captured mono at a low bitrate (Opus ~24 kbps where the browser supports it, AAC otherwise),
// in five-minute parts. Every few seconds the part in progress is written to IndexedDB, so a crash or a
// closed tab loses at most a few seconds. Finished parts are uploaded to a private Supabase bucket and
// transcribed one by one while the sermon is still going; when the recording stops and every part has a
// transcript, notes are drafted from it. Everything after capture is retried until it succeeds.
import { sb } from "./supabase";
import { isDesktop, keepAwake as macAwake } from "./desktop";
import { ask } from "./ui";

export const SEG_S = Number(localStorage.getItem("qt-rec-seg") || 300);   // seconds per part
const BITRATE = 24_000;
const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sermon`;

export interface LocalRec {
  id: string; docId: string; mime: string; ext: string;
  startedAt: string; duration: number;
  state: "recording" | "stopped";
  parts: number;        // finished parts
  done?: boolean;       // drafted: local audio can go
  curIdx?: number; curStart?: number;   // the part being recorded (for recovery after a crash)
}
interface LocalPart { key: [string, number]; recId: string; idx: number; blob: Blob; start: number; dur: number; uploaded: boolean }

export interface RecSegment { idx: number; path: string; start_s: number; dur_s: number; text: string | null; timed: [number, number, string][] | null; status: string; error: string | null }
export interface RecView {
  id: string; docId: string; startedAt: string; duration: number; mime: string;
  status: string; draft: string | null; error: string | null;
  segments: RecSegment[];
  live: boolean;                 // being recorded on this device now
  pendingParts: number;          // finished parts not yet in the cloud
}

// ---------------------------------------------------------------- IndexedDB ("quiet-time-audio")
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open("quiet-time-audio", 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("recs", { keyPath: "id" });
      d.createObjectStore("parts", { keyPath: "key" });
      d.createObjectStore("chunks");                    // key [recId, idx, n] → Blob
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function st(name: string, mode: IDBTransactionMode = "readonly") { return (await db()).transaction(name, mode).objectStore(name); }
const putRec = async (r: LocalRec) => { await req((await st("recs", "readwrite")).put(r)); };
const getRec = async (id: string) => req((await st("recs")).get(id)) as Promise<LocalRec | undefined>;
const allRecs = async () => req((await st("recs")).getAll()) as Promise<LocalRec[]>;
const partsOf = async (recId: string) =>
  req((await st("parts")).getAll(IDBKeyRange.bound([recId, 0], [recId, Infinity]))) as Promise<LocalPart[]>;
const chunkRange = (recId: string, idx: number) => IDBKeyRange.bound([recId, idx, 0], [recId, idx, Infinity]);

// ---------------------------------------------------------------- events
const listeners = new Set<() => void>();
export function onRecordings(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((f) => { try { f(); } catch { /* ignore */ } });

// ---------------------------------------------------------------- capture
function pickFormat(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [["audio/webm;codecs=opus", "webm"], ["audio/mp4;codecs=mp4a.40.2", "m4a"], ["audio/mp4", "m4a"], ["audio/webm", "webm"], ["audio/ogg;codecs=opus", "ogg"]] as const)
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && !!pickFormat();

interface Seg { idx: number; rec: MediaRecorder; start: number; n: number; writes: Promise<void>[] }
interface Live {
  rec: LocalRec; stream: MediaStream; seg: Seg; activeMs: number; resumedAt: number | null;
  base: number;                        // seconds already recorded before this session (a continued recording)
  tick: number; wake: any; ctx: AudioContext | null; analyser: AnalyserNode | null; buf: Uint8Array | null;
  finishing: Promise<void>[];
  pendingEnd: (() => void) | null;     // the previous part, still overlapping the new one
}
let live: Live | null = null;

export const liveRecording = () => live && { id: live.rec.id, docId: live.rec.docId, paused: live.resumedAt === null, elapsed: elapsed() };
function elapsed() { return live ? live.base + (live.activeMs + (live.resumedAt !== null ? performance.now() - live.resumedAt : 0)) / 1000 : 0; }
/** 0–1 loudness of the microphone right now, for a small meter. */
export function level(): number {
  if (!live?.analyser || !live.buf) return 0;
  live.analyser.getByteTimeDomainData(live.buf as Uint8Array<ArrayBuffer>);
  let peak = 0;
  for (const v of live.buf) peak = Math.max(peak, Math.abs(v - 128));
  return Math.min(1, peak / 90);
}

function beginSeg(l: Live, idx: number, start: number): Seg {
  const rec = new MediaRecorder(l.stream, { mimeType: l.rec.mime, audioBitsPerSecond: BITRATE });
  const seg: Seg = { idx, rec, start, n: 0, writes: [] };
  l.rec.curIdx = idx; l.rec.curStart = start;
  putRec(l.rec);
  rec.ondataavailable = (e) => {
    if (!e.data.size) return;
    const n = seg.n++;
    seg.writes.push((async () => { await req((await st("chunks", "readwrite")).put(e.data, [l.rec.id, idx, n])); })());
  };
  rec.start(4000);
  return seg;
}
/** Close a part: wait for its last chunk, join its chunks into one file and queue it for upload. */
function endSeg(l: Live, seg: Seg, dur: number): Promise<void> {
  const p = new Promise<void>((resolve) => {
    seg.rec.onstop = async () => {
      await Promise.all(seg.writes);
      await sealPart(l.rec.id, seg.idx, seg.start, dur, l.rec.mime);
      l.rec.parts = Math.max(l.rec.parts, seg.idx + 1);
      await putRec(l.rec);
      resolve();
      process(l.rec.id);
    };
    try { seg.rec.stop(); } catch { resolve(); }
  });
  l.finishing.push(p);
  return p;
}
async function sealPart(recId: string, idx: number, start: number, dur: number, mime: string) {
  const chunks = (await req((await st("chunks")).getAll(chunkRange(recId, idx)))) as Blob[];
  if (!chunks.length) return;
  const blob = new Blob(chunks, { type: mime.split(";")[0] });
  if (!dur) dur = Math.max(1, (blob.size * 8) / BITRATE);         // recovered after a crash: estimate
  const d = await db();
  const t = d.transaction(["parts", "chunks"], "readwrite");
  t.objectStore("parts").put({ key: [recId, idx], recId, idx, blob, start, dur, uploaded: false } satisfies LocalPart);
  t.objectStore("chunks").delete(chunkRange(recId, idx));
  await new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}

/** What a new session continues: the page's last recording, so the audio and its timing carry on. */
export interface Continue { id: string; startedAt: string; duration: number; nextIdx: number }
export async function startRecording(docId: string, cont?: Continue): Promise<void> {
  if (live) throw new Error("Already recording.");
  const fmt = pickFormat();
  if (!fmt) throw new Error("This browser can't record audio.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const prior = cont ? await getRec(cont.id) : undefined;
  const rec: LocalRec = cont
    ? { ...(prior ?? { parts: 0 }), id: cont.id, docId, mime: fmt.mime, ext: fmt.ext, startedAt: cont.startedAt, duration: cont.duration, state: "recording", parts: Math.max(prior?.parts ?? 0, cont.nextIdx), done: false }
    : { id: crypto.randomUUID(), docId, mime: fmt.mime, ext: fmt.ext, startedAt: new Date().toISOString(), duration: 0, state: "recording", parts: 0 };
  await putRec(rec);
  const base = cont?.duration ?? 0;
  const l = { rec, stream, base, activeMs: 0, resumedAt: performance.now(), tick: 0, wake: null, ctx: null, analyser: null, buf: null, finishing: [], pendingEnd: null } as unknown as Live;
  l.seg = beginSeg(l, cont?.nextIdx ?? 0, base);
  live = l;
  try {
    l.ctx = new AudioContext();
    const src = l.ctx.createMediaStreamSource(stream);
    l.analyser = l.ctx.createAnalyser(); l.analyser.fftSize = 512;
    l.buf = new Uint8Array(l.analyser.fftSize);
    src.connect(l.analyser);
  } catch { /* the meter is optional */ }
  keepAwake(l);
  l.tick = window.setInterval(() => {
    const t = elapsed();
    rec.duration = t;
    if (l.resumedAt !== null && t - l.seg.start >= SEG_S) rollover(l, t);
  }, 500);
  stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (live === l) stopRecording(); });
  createCloudRow(rec);
  emit();
}
function rollover(l: Live, t: number) {
  const old = l.seg;
  l.seg = beginSeg(l, old.idx + 1, t);
  // A short overlap, so no words fall between parts.
  const end = () => { if (l.pendingEnd !== end) return; l.pendingEnd = null; clearTimeout(timer); endSeg(l, old, t - old.start + .4); };
  l.pendingEnd = end;
  const timer = window.setTimeout(end, 400);
}
async function keepAwake(l: Live) {
  macAwake(true);
  try { l.wake = await (navigator as any).wakeLock?.request("screen"); } catch { /* not supported or refused */ }
}
// The screen lock is dropped when the tab is hidden; take it again on return.
document.addEventListener("visibilitychange", () => { if (live && document.visibilityState === "visible" && (!live.wake || live.wake.released)) keepAwake(live); });

export function pauseRecording() {
  if (!live || live.resumedAt === null) return;
  live.activeMs += performance.now() - live.resumedAt; live.resumedAt = null;
  try { live.seg.rec.pause(); } catch { /* ignore */ }
  emit();
}
export function resumeRecording() {
  if (!live || live.resumedAt !== null) return;
  live.resumedAt = performance.now();
  try { live.seg.rec.resume(); } catch { /* ignore */ }
  emit();
}
export async function stopRecording() {
  const l = live; if (!l) return;
  live = null;
  clearInterval(l.tick);
  const t = l.base + (l.activeMs + (l.resumedAt !== null ? performance.now() - l.resumedAt : 0)) / 1000;
  l.rec.duration = t;
  emit();
  l.pendingEnd?.();
  endSeg(l, l.seg, t - l.seg.start);
  await Promise.all(l.finishing);
  l.stream.getTracks().forEach((tr) => tr.stop());
  try { await l.ctx?.close(); } catch { /* ignore */ }
  try { await l.wake?.release(); } catch { /* ignore */ }
  macAwake(false);
  l.rec.state = "stopped";
  await putRec(l.rec);
  emit();
  process(l.rec.id);
}
window.addEventListener("pagehide", () => { if (live) try { live.seg.rec.requestData(); } catch { /* ignore */ } });

// ---------------------------------------------------------------- cloud
async function uid() { return (await sb.auth.getSession()).data.session?.user.id ?? null; }
async function callFn(body: Record<string, unknown>) {
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(FN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify(body),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { status: res.status });
  return d;
}
async function createCloudRow(r: LocalRec) {
  const { error } = await sb.from("recordings").upsert({ id: r.id, doc_id: r.docId, mime: r.mime.split(";")[0], started_at: r.startedAt,
    duration_s: Math.round(r.duration * 100) / 100, status: r.state === "recording" ? "recording" : "processing" }, { onConflict: "id" });
  return !error;
}

// As with the companion, the Mac App Store asks that people agree before a recording goes to an outside AI service. Asked once
// per person; saying no keeps recordings in their own account and nowhere else.
const sendKey = () => `qt-transcribe:${localStorage.getItem("qt-user") ?? ""}`;
export const transcribing = () => !isDesktop || localStorage.getItem(sendKey()) === "1";
export async function allowTranscribing(yes: boolean) {
  localStorage.setItem(sendKey(), yes ? "1" : "0");
  if (yes) for (const r of await allRecs()) process(r.id);
}
export async function askToTranscribe() {
  if (!isDesktop || localStorage.getItem(sendKey()) !== null) return;
  await allowTranscribing(await ask("Turn recordings into text? To write out what’s said, Quiet Time sends the recording to an outside company’s AI service. If you ask for notes, the transcript and the page’s notes go to one too. Ask before you record other people.", { ok: "Record and transcribe", cancel: "Record only" }));
}

const running = new Map<string, Promise<void>>();
const lastError = new Map<string, string>();
/** Upload, transcribe and draft whatever this recording still needs. Safe to call any time. */
export function process(recId: string): Promise<void> {
  const cur = running.get(recId);
  if (cur) { cur.then(() => process(recId)); return cur; }
  const p = (async () => {
    try { await step(recId); lastError.delete(recId); } catch (e) { lastError.set(recId, (e as Error).message); }
    finally { running.delete(recId); emit(); }
  })();
  running.set(recId, p);
  return p;
}
async function step(recId: string) {
  const r = await getRec(recId);
  const me = await uid();
  if (!me || !navigator.onLine) return;
  if (r) {
    if (!(await createCloudRow(r))) throw new Error("Couldn't reach the cloud.");
    for (const part of (await partsOf(recId)).filter((x) => !x.uploaded).sort((a, b) => a.idx - b.idx)) {
      const path = `${me}/${recId}/${String(part.idx).padStart(3, "0")}.${r.ext}`;
      const up = await sb.storage.from("recordings").upload(path, part.blob, { upsert: true, contentType: r.mime.split(";")[0] });
      if (up.error) throw new Error(`Upload failed: ${up.error.message}`);
      const { error } = await sb.from("recording_segments").upsert({ recording_id: recId, idx: part.idx, path, start_s: round(part.start), dur_s: round(part.dur), bytes: part.blob.size },
        { onConflict: "recording_id,idx", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      await req((await st("parts", "readwrite")).put({ ...part, uploaded: true }));
      emit();
    }
  }
  // Transcribe parts in order (each one is primed with the end of the last).
  const { data: segs, error } = await sb.from("recording_segments").select("idx,status").eq("recording_id", recId).order("idx");
  if (error) throw new Error(error.message);
  for (const s of segs ?? []) {
    if (s.status === "done" || !transcribing()) continue;
    await callFn({ mode: "transcribe", recording_id: recId, idx: s.idx });
    emit();
  }
  const stopped = !r || r.state === "stopped";
  if (!stopped || live?.rec.id === recId) return;
  // Transcribed and safely in the cloud: the copy on this device can go (notes are made only on request).
  if (r && !r.done) { r.done = true; await putRec(r); }
}
const round = (x: number) => Math.round(x * 100) / 100;

/** Notes are drafted only when asked; the notebook page supplies its title, speaker and typed notes. */
let pageContext: (docId: string) => Promise<{ title: string; speaker: string; notes: string } | null> = async () => null;
export function setPageContext(fn: typeof pageContext) { pageContext = fn; }
export async function generateNotes(docId: string, recIds: string[]): Promise<string> {
  const ctx = await pageContext(docId);
  const d = await callFn({ mode: "draft", recording_id: recIds[recIds.length - 1], recording_ids: recIds,
    title: ctx?.title ?? "", speaker: ctx?.speaker ?? "", notes: ctx?.notes ?? "" });
  if (d.title || d.speaker) window.dispatchEvent(new CustomEvent("qt-rec-suggest", { detail: { docId, title: d.title ?? "", speaker: d.speaker ?? "" } }));
  return String(d.draft ?? "");
}

/** Everything known about a page's recordings: the cloud's transcripts plus anything still on this device. */
export async function recordingsFor(docId: string): Promise<RecView[]> {
  const local = (await allRecs()).filter((r) => r.docId === docId);
  const out = new Map<string, RecView>();
  if (navigator.onLine) {
    const { data: rows } = await sb.from("recordings").select("id,doc_id,started_at,duration_s,mime,status,draft,error").eq("doc_id", docId).order("started_at");
    const ids = (rows ?? []).map((r: any) => r.id);
    const { data: segs } = ids.length ? await sb.from("recording_segments").select("recording_id,idx,path,start_s,dur_s,text,timed,status,error").in("recording_id", ids).order("idx") : { data: [] };
    for (const r of rows ?? []) out.set(r.id, {
      id: r.id, docId: r.doc_id, startedAt: r.started_at, duration: Number(r.duration_s), mime: r.mime, status: r.status, draft: r.draft, error: r.error,
      segments: (segs ?? []).filter((s: any) => s.recording_id === r.id).map((s: any) => ({ ...s, start_s: Number(s.start_s), dur_s: Number(s.dur_s) })),
      live: false, pendingParts: 0,
    });
  }
  for (const r of local) {
    const parts = await partsOf(r.id);
    const v = out.get(r.id) ?? { id: r.id, docId, startedAt: r.startedAt, duration: r.duration, mime: r.mime, status: "recording", draft: null, error: null, segments: [], live: false, pendingParts: 0 };
    v.duration = Math.max(v.duration, r.duration);
    v.live = live?.rec.id === r.id;
    v.pendingParts = parts.filter((p) => !p.uploaded).length;
    if (!v.segments.length) v.segments = parts.map((p) => ({ idx: p.idx, path: "", start_s: p.start, dur_s: p.dur, text: null, timed: null, status: "local", error: null }));
    if (lastError.has(r.id)) v.error = lastError.get(r.id)!;
    out.set(r.id, v);
  }
  return [...out.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
/** Does any recording belong to this page? null when we can't be sure (offline, or the cloud didn't answer). */
export async function hasRecordings(docId: string): Promise<boolean | null> {
  if (live?.rec.docId === docId || (await allRecs()).some((r) => r.docId === docId)) return true;
  if (!navigator.onLine) return null;
  const { data, error } = await sb.from("recordings").select("id").eq("doc_id", docId).limit(1);
  return error ? null : data.length > 0;
}

export const isBusy = (recId: string) => running.has(recId);
export const errorOf = (recId: string) => lastError.get(recId) ?? null;

/** The audio of one part, from this device if it's still here, otherwise from the cloud. */
const audioCache = new Map<string, Blob>();
export async function partAudio(recId: string, idx: number, path: string): Promise<Blob | null> {
  const k = `${recId}:${idx}`;
  if (audioCache.has(k)) return audioCache.get(k)!;
  const local = (await req((await st("parts")).get([recId, idx]))) as LocalPart | undefined;
  let blob = local?.blob ?? null;
  if (!blob && path) { const { data } = await sb.storage.from("recordings").download(path); blob = data ?? null; }
  if (blob) audioCache.set(k, blob);
  return blob;
}

export async function deleteRecording(recId: string) {
  const me = await uid();
  if (me) {
    const { data: files } = await sb.storage.from("recordings").list(`${me}/${recId}`);
    if (files?.length) await sb.storage.from("recordings").remove(files.map((f) => `${me}/${recId}/${f.name}`));
    await sb.from("recordings").delete().eq("id", recId);
  }
  const d = await db();
  const t = d.transaction(["recs", "parts", "chunks"], "readwrite");
  t.objectStore("recs").delete(recId);
  t.objectStore("parts").delete(IDBKeyRange.bound([recId, 0], [recId, Infinity]));
  t.objectStore("chunks").delete(IDBKeyRange.bound([recId, 0, 0], [recId, Infinity, Infinity]));
  await new Promise<void>((res) => { t.oncomplete = () => res(); t.onerror = () => res(); });
  emit();
}

// ---------------------------------------------------------------- start-up: recover and resume
let started = false;
export async function initRecordings() {
  if (started) return; started = true;
  for (const r of await allRecs()) {
    if (r.state === "recording" && live?.rec.id !== r.id) {
      // The tab closed mid-sermon: turn what was saved into parts.
      const keys = (await req((await st("chunks")).getAllKeys(IDBKeyRange.bound([r.id, 0, 0], [r.id, Infinity, Infinity])))) as [string, number, number][];
      const idxs = [...new Set(keys.map((k) => k[1]))].sort((a, b) => a - b);
      const parts = await partsOf(r.id);
      let start = parts.reduce((m, p) => Math.max(m, p.start + p.dur), 0);
      for (const idx of idxs) {
        if (idx === r.curIdx && r.curStart !== undefined) start = r.curStart;
        await sealPart(r.id, idx, start, 0, r.mime);
        const p = (await partsOf(r.id)).find((x) => x.idx === idx); start += p?.dur ?? 0;
      }
      r.parts = (await partsOf(r.id)).length;
      r.duration = Math.max(r.duration, start);
      r.state = "stopped";
      await putRec(r);
    }
    if (!r.done) process(r.id);
    else if ((await partsOf(r.id)).every((p) => p.uploaded)) {
      // Drafted and safely in the cloud: free the space on this device.
      const t = (await db()).transaction("parts", "readwrite");
      t.objectStore("parts").delete(IDBKeyRange.bound([r.id, 0], [r.id, Infinity]));
    }
  }
  window.addEventListener("online", async () => { for (const r of await allRecs()) if (!r.done) process(r.id); });
}

export const fmtClock = (s: number) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
};
