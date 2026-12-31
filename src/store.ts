/**
 * Local-first data layer. Every edit is written to IndexedDB immediately and marked
 * dirty in a durable queue; a debounced flush pushes it to Supabase with revision
 * checks. Nothing depends on unload events: the queue survives reloads and is
 * retried on the next flush, on reconnect and on visibility changes.
 */
import * as idb from "./idb";
import { divide, orderOf } from "./retime";
import { sb } from "./supabase";
import { asVersion, countReading, inChapter, loadBook, loadText, versionInfo, type Version } from "./versions";
import { endIn, splitId } from "./books";

export type TxStatus = "draft" | "complete" | "unverified";
export interface TxRec {
  verse_id: number;
  typed: string;
  status: TxStatus;
  revision: number; // last server revision this local copy is based on (0 = never synced)
  conflict?: { typed: string; status: TxStatus; revision: number };
  updated_local?: number;
}
export type DocKind = "notes" | "sermons" | "notebook";
export interface DocRec {
  id: string;
  kind: DocKind;
  title: string;
  body: string;
  refs: { s: number; e: number }[];
  tags: string[];
  note_ids: string[];
  /** Notebook pages: mode "own" = a lesson he is writing (passage), "heard" = notes on someone else's (speaker) */
  meta?: { mode?: "own" | "heard"; passage?: string; speaker?: string; heard_on?: string; source?: string; tag_hash?: string; marks?: [number, string][]; type?: "folder"; folder?: string; rec_notes?: string; rec_notes_parts?: number };
  revision: number;
  deleted: boolean;
  created_at: string;
  updated_at: string;
}
export interface Verse { id: number; text: string; formatting?: unknown }
export interface Passage { day: number; passage_order: number; start_id: number; end_id: number; label: string }
export interface Plan extends Pick<Challenge, "plan" | "paused_on"> { translation?: string | null; id: string; title: string; start_date: string; end_date: string; days: Passage[][]; meta?: any }

export type SyncState = "synced" | "saving" | "pending" | "offline" | "error";
type Listener = (s: { state: SyncState; pending: number; message?: string }) => void;
const listeners = new Set<Listener>();
let state: SyncState = "synced";
let lastMessage = "";
const dirty = new Set<string>();

export function onSync(l: Listener) { listeners.add(l); l({ state, pending: dirty.size, message: lastMessage }); return () => listeners.delete(l); }
function emit(s: SyncState, message = "") {
  state = s; lastMessage = message;
  listeners.forEach((l) => l({ state, pending: dirty.size, message }));
}

export async function initStore() {
  for (const k of await idb.getAllKeys("dirty")) dirty.add(String(k));
  await healConflicts();
  if (dirty.size) emit("pending");
  window.addEventListener("online", () => flushSoon(200));
  window.addEventListener("offline", () => emit("offline"));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  setInterval(() => { if (dirty.size) flush(); }, 20000);
  flushSoon(500);
}

async function markDirty(key: string) {
  dirty.add(key);
  await idb.put("dirty", Date.now(), key);
}
async function clearDirty(key: string) {
  dirty.delete(key);
  await idb.del("dirty", key);
}

// ---------- Transcriptions ----------
export async function getTx(ids: number[]): Promise<Map<number, TxRec>> {
  if (!ids.length) return new Map();
  // A day's passages need not be in the Bible's own order, so take each unbroken stretch of verses by itself.
  const spans: [number, number][] = [];
  for (const id of ids) { const s = spans[spans.length - 1]; if (s && id > s[1] && id - s[1] < 1000) s[1] = id; else spans.push([id, id]); }
  const recs = (await Promise.all(spans.map(([a, z]) => idb.getAll<TxRec>("tx", idb.range(a, z))))).flat();
  return new Map(recs.map((r) => [r.verse_id, r]));
}

/** Save typed text locally. Revision and conflict state are owned by the sync layer, never the editor. */
export async function saveTx(verse_id: number, typed: string, status: TxStatus) {
  await idb.update<TxRec>("tx", verse_id, (cur) => ({ ...(cur ?? { verse_id, revision: 0 }), verse_id, typed, status, updated_local: Date.now() }));
  await markDirty(`tx:${verse_id}`);
  emit("pending");
  flushSoon();
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** A "conflict" where the cloud copy is just an earlier draft of what this device has is not a real conflict. */
export const isStaleDraft = (cloud: string, local: string) => squash(local).startsWith(squash(cloud));

/** Auto-resolve conflicts left over from older versions of the app when the cloud copy is a stale draft. */
async function healConflicts() {
  for (const k of [...dirty].filter((k) => k.startsWith("tx:"))) {
    await idb.update<TxRec>("tx", Number(k.slice(3)), (cur) => {
      if (!cur?.conflict || !isStaleDraft(cur.conflict.typed, cur.typed)) return undefined;
      const { conflict, ...rest } = cur;
      return { ...rest, revision: Math.max(cur.revision, conflict.revision) };
    });
  }
}

/** Pull server rows for a verse range and merge without losing local edits. */
export async function pullTx(s: number, e: number): Promise<number[]> {
  const { data, error } = await sb.from("transcriptions").select("verse_id,typed,status,revision")
    .gte("verse_id", s).lte("verse_id", e);
  if (error) throw error;
  return mergeTx(data as TxRec[], s, e);
}
export const allTx = () => idb.getAll<TxRec>("tx");

/** Everything written on any device since the last look, so the whole year can be shown (and read offline). */
export async function pullAllTx(): Promise<number> {
  await heedErasure();
  const since = (await idb.get<string>("kv", "pulled:tx")) ?? "1970-01-01T00:00:00Z";
  let maxTs = since, changed = 0;
  for (let after = 0; ;) { // paged by verse, which never moves, so nothing is missed while other devices write
    const { data, error } = await sb.from("transcriptions").select("verse_id,typed,status,revision,updated_at")
      .gt("updated_at", since).gt("verse_id", after).order("verse_id").limit(1000);
    if (error) throw error;
    if (!data.length) break;
    const rows = data as (TxRec & { updated_at: string })[];
    after = rows[rows.length - 1].verse_id;
    changed += (await mergeTx(rows, rows[0].verse_id, after)).length;
    for (const x of rows) if (x.updated_at > maxTs) maxTs = x.updated_at;
    if (rows.length < 1000) break;
  }
  // Look back a few minutes next time: a save already on its way can carry a slightly earlier time.
  const seen = Date.parse(maxTs);
  if (maxTs !== since && seen) await idb.put("kv", new Date(seen - 300_000).toISOString(), "pulled:tx");
  return changed;
}

async function mergeTx(data: TxRec[], s: number, e: number): Promise<number[]> {
  const changed: number[] = [];
  const local = await idb.getAll<TxRec>("tx", idb.range(s, e));
  const byId = new Map(local.map((r) => [r.verse_id, r]));
  const writes: TxRec[] = [];
  for (const row of data) {
    const l = byId.get(row.verse_id);
    const isDirty = dirty.has(`tx:${row.verse_id}`);
    if (!l || (!isDirty && l.revision !== row.revision) || (!isDirty && l.typed !== row.typed)) {
      writes.push({ verse_id: row.verse_id, typed: row.typed, status: row.status, revision: row.revision });
      changed.push(row.verse_id);
    } else if (isDirty && row.revision > l.revision && row.typed !== l.typed) {
      if (isStaleDraft(row.typed, l.typed)) writes.push({ ...l, revision: row.revision });
      else { writes.push({ ...l, conflict: { typed: row.typed, status: row.status, revision: row.revision } }); changed.push(row.verse_id); }
    } else if (isDirty && row.revision > l.revision) {
      writes.push({ ...l, revision: row.revision });
    }
  }
  await idb.putMany("tx", writes);
  return changed;
}

export async function resolveConflict(verse_id: number, keep: "mine" | "cloud") {
  const r = await idb.update<TxRec>("tx", verse_id, (cur) => {
    if (!cur?.conflict) return undefined;
    const c = cur.conflict;
    return keep === "cloud" ? { verse_id, typed: c.typed, status: c.status, revision: c.revision }
      : (({ conflict, ...rest }) => ({ ...rest, revision: c.revision }))(cur);
  });
  if (!r) return;
  if (keep === "cloud") await clearDirty(`tx:${verse_id}`);
  else { await markDirty(`tx:${verse_id}`); flushSoon(100); }
}

// ---------- Notes & sermons ----------
export async function allDocs(kind: DocKind): Promise<DocRec[]> {
  return (await idb.getAll<DocRec>("docs")).filter((d) => d.kind === kind && !d.deleted);
}
/** Save a note/sermon locally. The revision is owned by the sync layer, never by the editor's copy. */
export async function saveDoc(d: DocRec) {
  d.updated_at = new Date().toISOString();
  await idb.update<DocRec>("docs", d.id, (cur) => ({ ...d, revision: cur ? cur.revision : d.revision }));
  await markDirty(`doc:${d.id}`);
  emit("pending");
  flushSoon();
}
export function newDoc(kind: DocKind, init: Partial<DocRec> = {}): DocRec {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), kind, title: "", body: "", refs: [], tags: [], note_ids: [], revision: 0,
    deleted: false, created_at: now, updated_at: now, ...init };
}

function rowToDoc(kind: DocKind, r: any): DocRec {
  return { id: r.id, kind, title: r.title, body: r.body, refs: r.refs ?? [], tags: r.tags ?? [], note_ids: r.note_ids ?? [],
    meta: r.meta ?? undefined,
    revision: r.revision, deleted: !!r.deleted_at, created_at: r.created_at, updated_at: r.updated_at };
}

export async function pullDocs(kind: DocKind) {
  const sinceKey = `pulled:${kind}`;
  const since = (await idb.get<string>("kv", sinceKey)) ?? "1970-01-01T00:00:00Z";
  const cols = kind === "notes" ? "id,title,body,refs,tags,revision,created_at,updated_at,deleted_at"
    : kind === "notebook" ? "id,title,body,refs,tags,meta,revision,created_at,updated_at,deleted_at"
    : "id,title,body,refs,note_ids,revision,created_at,updated_at,deleted_at";
  let maxTs = since;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(kind).select(cols).gt("updated_at", since).order("updated_at").range(from, from + 999);
    if (error) throw error;
    for (const r of data as any[]) {
      const local = await idb.get<DocRec>("docs", r.id);
      const isDirty = dirty.has(`doc:${r.id}`);
      if (isDirty && local && r.revision > local.revision) {
        if (r.deleted_at) {
          await clearDirty(`doc:${r.id}`); // a deletion elsewhere wins
        } else if (isStaleDraft(r.title, local.title) && isStaleDraft(r.body, local.body)) {
          // The cloud has an earlier draft of what's here: keep ours, just catch up the revision.
          await idb.update<DocRec>("docs", r.id, (cur) => cur && { ...cur, revision: r.revision });
          continue;
        } else {
          await keepConflictCopy(local);
          await clearDirty(`doc:${r.id}`);
        }
      }
      if (!isDirty || (local && r.revision > local.revision)) await idb.put("docs", rowToDoc(kind, r));
      if (r.updated_at > maxTs) maxTs = r.updated_at;
    }
    if ((data as any[]).length < 1000) break;
  }
  await idb.put("kv", maxTs, sinceKey);
  // Something arrived from another device: whatever is on screen should show it.
  if (maxTs !== since) window.dispatchEvent(new CustomEvent("qt-docs-changed"));
}

async function keepConflictCopy(local: DocRec) {
  const copy = { ...local, id: crypto.randomUUID(), revision: 0, title: `${local.title || "Untitled"} (conflict copy)` };
  await idb.put("docs", copy);
  await markDirty(`doc:${copy.id}`);
}

// ---------- Flush ----------
let timer: number | undefined;
let flushing = false;
let pendingSince = 0;
/** Debounced cloud save, but never postponed more than ~8s while you keep typing. */
export function flushSoon(ms = 2500) {
  const now = Date.now();
  if (!pendingSince) pendingSince = now;
  const wait = Math.max(0, Math.min(ms, pendingSince + 8000 - now));
  clearTimeout(timer);
  timer = window.setTimeout(() => { pendingSince = 0; flush(); }, wait);
}

export async function flush(): Promise<void> {
  if (flushing || erasing || !dirty.size) { if (!dirty.size && state !== "offline") emit("synced"); return; }
  if (!navigator.onLine) { emit("offline"); return; }
  flushing = true;
  emit("saving");
  try {
    const keys = [...dirty];
    const txKeys = keys.filter((k) => k.startsWith("tx:")).slice(0, 300);
    if (txKeys.length && !(await heedErasure())) {
      const recs: TxRec[] = [];
      for (const k of txKeys) {
        const r = await idb.get<TxRec>("tx", Number(k.slice(3)));
        if (!r) { await clearDirty(k); continue; }
        if (r.conflict) continue; // waits for the user's decision
        recs.push(r);
      }
      if (recs.length) {
        const items = recs.map((r) => ({ verse_id: r.verse_id, typed: r.typed, status: r.status, base_revision: r.revision }));
        const { data, error } = await sb.rpc("save_transcriptions", { p_items: items });
        if (error) throw error;
        let retry = false;
        for (const res of data as any[]) {
          const sent = recs.find((r) => r.verse_id === res.verse_id)!;
          if (res.ok) {
            const cur = await idb.update<TxRec>("tx", res.verse_id, (cur) => cur && { ...cur, revision: res.revision });
            // Only clear if nothing changed locally while the request was in flight.
            if (cur && cur.typed === sent.typed && cur.status === sent.status) await clearDirty(`tx:${res.verse_id}`);
          } else {
            let stale = false;
            await idb.update<TxRec>("tx", res.verse_id, (cur) => {
              if (!cur) return undefined;
              if (isStaleDraft(res.conflict.typed, cur.typed)) { stale = retry = true; return { ...cur, revision: res.conflict.revision }; }
              return { ...cur, conflict: res.conflict };
            });
            if (!stale) window.dispatchEvent(new CustomEvent("qt-conflict", { detail: res.verse_id }));
          }
        }
        if (retry) flushSoon(200);
      }
    }
    for (const k of keys.filter((k) => k.startsWith("doc:")).slice(0, 50)) {
      const d = await idb.get<DocRec>("docs", k.slice(4));
      if (!d) { await clearDirty(k); continue; }
      const payload: any = { id: d.id, title: d.title, body: d.body, refs: d.refs, deleted: d.deleted, base_revision: d.revision };
      if (d.kind === "notes") payload.tags = d.tags;
      else if (d.kind === "notebook") { payload.tags = d.tags; payload.meta = d.meta ?? {}; }
      else payload.note_ids = d.note_ids;
      const { data, error } = await sb.rpc("save_doc", { p_table: d.kind, p: payload });
      if (error) {
        // A notebook page that can't be saved yet must not hold up notes and sermons; it stays queued.
        if (d.kind === "notebook") { console.warn("notebook save", error.message); continue; }
        throw error;
      }
      if ((data as any).ok) {
        const cur = await idb.update<DocRec>("docs", d.id, (cur) => cur && { ...cur, revision: (data as any).revision });
        if (cur && cur.updated_at === d.updated_at) await clearDirty(k);
        continue;
      }
      const { data: srv } = await sb.from(d.kind).select("title,body,revision,deleted_at").eq("id", d.id).maybeSingle();
      const cur = (await idb.get<DocRec>("docs", d.id))!;
      if (srv && !srv.deleted_at && isStaleDraft(srv.title, cur.title) && isStaleDraft(srv.body, cur.body)) {
        // Not a real conflict: the cloud only has an earlier draft of this same note. Catch up and resend.
        await idb.update<DocRec>("docs", d.id, (c) => c && { ...c, revision: srv.revision });
        flushSoon(200);
      } else if (srv?.deleted_at) {
        await clearDirty(k);
      } else {
        // Someone (another device) saved a newer revision: keep ours as a copy, take theirs.
        await keepConflictCopy(cur);
        await clearDirty(k);
        await idb.put("kv", "1970-01-01T00:00:00Z", `pulled:${d.kind}`);
        await pullDocs(d.kind);
        window.dispatchEvent(new CustomEvent("qt-docs-changed"));
      }
    }
    const blocked = [...dirty].every((k) => k.startsWith("tx:"))
      && (await Promise.all([...dirty].map((k) => idb.get<TxRec>("tx", Number(k.slice(3)))))).every((r) => r?.conflict);
    emit(dirty.size === 0 ? "synced" : blocked ? "error" : "pending", blocked ? "Resolve conflicts to finish syncing" : "");
    if (dirty.size && !blocked) flushSoon(1000);
  } catch (e: any) {
    emit(navigator.onLine ? "error" : "offline", e?.message ?? String(e));
    flushSoon(10000);
  } finally {
    flushing = false;
  }
}

// ---------- Source text & plan ----------
/** `version` other than the NIV 1984 throws, with words to show, when its text can't be had. */
export async function getVerses(s: number, e: number, expected: number, version: Version = "niv84"): Promise<Map<number, Verse>> {
  if (version !== "niv84") {
    const out = new Map<number, Verse>(), a = splitId(s), z = splitId(e);
    if (versionInfo(version).online) { // a chapter at a time
      const rec = await loadText(version, a.b, a.c);
      return new Map(inChapter(rec, s, endIn(e, version)).map((v) => [v.id, v]));
    }
    for (let b = a.b; b <= z.b; b++) {
      const rec = await loadBook(version, b);
      for (const v of inChapter(rec, s, endIn(e, version))) out.set(v.id, v);
      if (b === a.b) countReading(rec, a.c);
    }
    return out;
  }
  let cached = await idb.getAll<Verse>("verses", idb.range(s, e));
  if (cached.length < expected && navigator.onLine) {
    try {
      const { data, error } = await sb.from("bible_verses").select("id,text,formatting").gte("id", s).lte("id", e).order("id");
      if (!error && data) { await idb.putMany("verses", data); cached = data as Verse[]; }
    } catch { /* offline: use cache */ }
  }
  return new Map(cached.map((v) => [v.id, v]));
}

/** Scattered verses (e.g. every place a Hebrew word appears). Cached ones first, the rest from the cloud. */
export async function getVersesByIds(ids: number[], version: Version = "niv84"): Promise<Map<number, Verse>> {
  const out = new Map<number, Verse>();
  if (version !== "niv84") {
    const want = new Set(ids);
    for (const b of new Set(ids.map((id) => splitId(id).b))) {
      const rec = await loadBook(version, b).catch(() => null);
      for (const v of rec?.verses ?? []) if (want.has(v.id)) out.set(v.id, v);
    }
    return out;
  }
  const missing: number[] = [];
  for (const id of ids) {
    const v = await idb.get<Verse>("verses", id);
    if (v) out.set(id, v); else missing.push(id);
  }
  if (missing.length && navigator.onLine) {
    try {
      const { data, error } = await sb.from("bible_verses").select("id,text,formatting").in("id", missing);
      if (!error && data) { await idb.putMany("verses", data); for (const v of data as Verse[]) out.set(v.id, v); }
    } catch { /* offline */ }
  }
  return out;
}

// ---------- Who is here, and whether they're writing out the Bible (one of the challenges, challenges.ts) ----------
export interface Profile { name: string; birthday: string | null; created_at?: string }
/** `translation`: chosen when the challenge is taken, and never changed until it ends. */
export interface Challenge { start_date: string; end_date: string; translation?: string | null;
  /** The order it's written in (retime.ts). Missing means Old and New side by side, the only one there used to be. */
  plan?: string | null;
  /** The local day it was paused. Until it's taken up again, that day is "today". */
  paused_on?: string | null }
export const versionOf = (p: { translation?: string | null } | null): Version => { const v = asVersion(p?.translation); return versionInfo(v).online ? "niv84" : v; };
let accepted = false;
/** Known as soon as loadPlan has run: decides whether Transcribe is offered at all. */
export const hasChallenge = () => accepted;
export const lengthOf = (c: Challenge) => Math.round((Date.parse(c.end_date) - Date.parse(c.start_date)) / 86400000) + 1;

export async function loadProfile(refresh = false): Promise<Profile | null> {
  const cached = await idb.get<Profile>("kv", "profile");
  if (cached && !refresh) { loadProfile(true).catch(() => {}); return cached; }
  try {
    const { data, error } = await sb.from("profiles").select("name,birthday,created_at").maybeSingle();
    if (error || !data) return cached ?? null;
    await idb.put("kv", data, "profile");
    return data as Profile;
  } catch { return cached ?? null; }
}
export async function saveProfile(p: { name: string; birthday: string | null }) {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) throw new Error("Log in again to change your profile.");
  const { error } = await sb.from("profiles").update({ ...p, updated_at: new Date().toISOString() }).eq("user_id", s.session.user.id);
  if (error) throw error;
  await idb.put("kv", { ...((await idb.get<Profile>("kv", "profile")) ?? {}), ...p }, "profile");
}

/** null: not taken. Kept on the device so the app opens the same way offline. */
async function loadChallenge(): Promise<Challenge | null> {
  const cached = await idb.get<{ c: Challenge | null }>("kv", "challenge");
  const fresh = (async () => {
    const { data, error } = await sb.from("challenges").select("start_date,end_date,translation:settings->>translation,plan:settings->>plan,paused_on:settings->>paused_on").eq("kind", "transcribe").maybeSingle();
    if (error) throw error;
    const c = (data as unknown as Challenge | null) ?? null;
    await heedErasure();
    await idb.put("kv", { c }, "challenge");
    return c;
  })();
  if (cached) {
    // Taken, changed or left on another device: say so once it's known.
    fresh.then((c) => { if (JSON.stringify(c) !== JSON.stringify(cached.c)) window.dispatchEvent(new CustomEvent("qt-challenge")); }).catch(() => {});
    return cached.c;
  }
  try { return await fresh; } catch {
    // Offline on a device that was already writing before challenges had a record of their own.
    const old = await idb.get<Plan>("kv", "plan");
    return old ? { start_date: old.start_date, end_date: old.end_date } : null;
  }
}
/** `taking`: the challenge is new, so its translation and order are written down. Changing the dates never touches them. */
export async function saveChallenge(c: Challenge, taking: boolean) {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) throw new Error("Log in again to begin.");
  const { error } = await sb.from("challenges").upsert({ owner_id: s.session.user.id, kind: "transcribe", start_date: c.start_date, end_date: c.end_date,
    updated_at: new Date().toISOString(), ...(taking ? { settings: { translation: versionOf(c), plan: orderOf(c) } } : {}) });
  if (error) throw error;
  await idb.put("kv", { c }, "challenge");
  window.dispatchEvent(new CustomEvent("qt-challenge"));
}
const localDate = () => new Date().toLocaleDateString("en-CA");
/** Freezes the challenge where it stands, or takes it up again with its dates moved on by as long as it rested. */
export async function pauseChallenge(pause: boolean) {
  if (pause) await flush();
  const { error } = await sb.rpc(pause ? "pause_transcribing" : "resume_transcribing", { p_day: localDate() });
  if (error) throw error;
  await idb.del("kv", "challenge");
  await loadChallenge();
  window.dispatchEvent(new CustomEvent("qt-challenge"));
}

// ---------- Stopping: everything transcribed is erased, here and everywhere ----------
let erasing = false;
async function eraseHere(mark: string) {
  for (const k of [...dirty].filter((k) => k.startsWith("tx:"))) await clearDirty(k);
  await idb.clear("tx");
  clearTimeout(progTimer);
  for (const k of ["progress", "pulled:tx", "stats-cache"]) await idb.del("kv", k);
  for (const k of (await idb.getAllKeys("kv")).map(String).filter((k) => k.startsWith("act:")))
    await idb.update<{ typing_seconds: number }>("kv", k, (cur) => cur && { ...cur, typing_seconds: 0 });
  await idb.put("kv", mark, "erased");
}
/** Has the writing been erased from another device since this one last looked? Then what's left of it here goes too. */
async function heedErasure(): Promise<boolean> {
  const { data, error } = await sb.from("profiles").select("writing_erased_at").maybeSingle();
  if (error) throw error;
  const mark = (data as { writing_erased_at: string | null } | null)?.writing_erased_at;
  if (!mark) return false;
  const seen = await idb.get<string>("kv", "erased");
  if (seen && Date.parse(seen) === Date.parse(mark)) return false; // the same moment, however it is written
  await eraseHere(mark);
  return true;
}
/** Stops the challenge and permanently erases everything written for it. Nothing here is touched unless the server has done it. */
export async function stopChallenge() {
  erasing = true;
  try {
    while (flushing) await new Promise((ok) => setTimeout(ok, 60)); // a save already on its way must not land after
    clearTimeout(progTimer);
    const { data, error } = await sb.rpc("stop_transcribing");
    if (error) throw error;
    await eraseHere(data as string);
    await idb.put("kv", { c: null }, "challenge");
    await idb.del("kv", "plan");
  } finally { erasing = false; }
  emit(dirty.size ? "pending" : "synced");
  window.dispatchEvent(new CustomEvent("qt-challenge"));
}

/** This person's days: the one-year plan as it was made, or the same order divided over the length they chose. */
export async function loadPlan(): Promise<Plan | null> {
  const c = await loadChallenge();
  accepted = !!c;
  if (!c) return null;
  const n = lengthOf(c);
  const order = orderOf(c);
  if (n === 365 && order === "harmony") {
    const base = await loadYear();
    if (base?.days.length === 365) return { ...base, ...c };
  }
  const { days, segments } = divide(n, order);
  return { id: `${order === "harmony" ? "challenge" : order}-${n}`, title: "Your challenge", ...c, days, meta: { segments } };
}
async function loadYear(refresh = false): Promise<Plan | null> {
  const cached = await idb.get<Plan>("kv", "plan");
  if (cached && !refresh) { loadYear(true).catch(() => {}); return cached; }
  try {
    const { data: plans, error } = await sb.from("reading_plans").select("*").order("created_at", { ascending: false }).limit(1);
    if (error || !plans?.length) return cached ?? null;
    const p = plans[0];
    const { data: rows, error: e2 } = await sb.from("plan_assignments").select("day,passage_order,start_id,end_id,label")
      .eq("plan_id", p.id).order("day").order("passage_order").limit(5000);
    if (e2 || !rows) return cached ?? null;
    const days: Passage[][] = [];
    for (const r of rows as Passage[]) (days[r.day - 1] ??= []).push(r);
    const plan: Plan = { id: p.id, title: p.title, start_date: p.start_date, end_date: p.end_date, days, meta: p.meta };
    await idb.put("kv", plan, "plan");
    return plan;
  } catch { return cached ?? null; }
}
/** The day of the plan a verse falls on (1-based), or 0. */
export const dayOfVerse = (plan: Plan, id: number) => plan.days.findIndex((ps) => ps.some((p) => id >= p.start_id && id <= endIn(p.end_id, plan.translation ?? undefined))) + 1;
export function todayDay(plan: Plan): number {
  const start = new Date(plan.start_date + "T00:00:00");
  const now = plan.paused_on ? new Date(plan.paused_on + "T00:00:00") : new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor((today.getTime() - start.getTime()) / 86400000) + 1;
}

// ---------- Progress ----------
export interface Progress { plan_id?: string; current_day?: number; verse_id?: number; caret?: number }
let progTimer: number | undefined;
export async function getProgress(): Promise<Progress> {
  const local = (await idb.get<Progress & { t?: number }>("kv", "progress")) ?? {};
  try {
    const { data } = await sb.from("user_progress").select("plan_id,current_day,verse_id,caret,updated_at").maybeSingle();
    if (data && (!local.t || new Date(data.updated_at).getTime() > local.t)) return data;
  } catch { /* offline */ }
  return local;
}
export async function setProgress(p: Progress) {
  const rec = { ...((await idb.get<Progress>("kv", "progress")) ?? {}), ...p, t: Date.now() };
  await idb.put("kv", rec, "progress");
  clearTimeout(progTimer);
  progTimer = window.setTimeout(async () => {
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return;
    await sb.from("user_progress").upsert({ owner_id: u.user.id, plan_id: rec.plan_id, current_day: rec.current_day,
      verse_id: rec.verse_id, caret: rec.caret, updated_at: new Date().toISOString() });
  }, 3000);
}

export async function countComplete([from, to] = [0, 67_000_000]): Promise<number | null> {
  try {
    const { count } = await sb.from("transcriptions").select("verse_id", { count: "exact", head: true }).eq("status", "complete").gte("verse_id", from).lte("verse_id", to);
    return count ?? null;
  } catch { return null; }
}
export async function sourceInfo(): Promise<any | null> {
  try {
    const { data } = await sb.from("bible_sources").select("translation,edition,verse_count,imported_at").eq("is_active", true).maybeSingle();
    return data;
  } catch { return null; }
}
