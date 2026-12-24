// What has been learned, and when each verse is due to be recalled again. Kept on the device first, then in this
// person's own row of the `challenges` table; two devices are merged verse by verse, the later recital winning.
import * as idb from "../idb";
import { sb } from "../supabase";

/** [level, due, last] in minutes since 2026. Level 0 (or nothing): not learned yet. */
export type Star = [number, number, number];
export interface Chapter {
  v: (Star | null)[];
  /** First day, and the day the whole chapter was first recited. */
  s: string; x?: string;
  /** Longest run of words without a slip, and the furthest Starfall has gone. */
  f?: number; b?: number;
}
export interface Memory { on: boolean; cur: string | null; t: number; ch: Record<string, Chapter>; days: { last: string; run: number } }

const EPOCH = Date.UTC(2026, 0, 1) / 60000;
export const nowMin = () => Math.round(Date.now() / 60000 - EPOCH);
export const localDate = (d = new Date()) => d.toLocaleDateString("en-CA");
const H = 60, D = 24 * H;
/** Each clean recital from the dark roughly doubles how long a star stays bright. */
export const STAY = [0, 20 * H, 2 * D, 4 * D, 8 * D, 16 * D, 35 * D, 70 * D, 120 * D];

export const isDim = (s: Star | null | undefined, now = nowMin()) => !!s && s[0] > 0 && now >= s[1];
/** 0 unlit; 1 just recited; falls gently toward the day it's due and lower after. */
export function brightness(s: Star | null | undefined, now = nowMin()): number {
  if (!s || !s[0]) return 0;
  const r = (now - s[2]) / Math.max(1, s[1] - s[2]);
  return r < 1 ? 1 - .3 * Math.max(0, r) : Math.max(.28, .5 - .1 * (r - 1));
}
export const lightUp = (now = nowMin()): Star => [1, now + STAY[1], now];
/** `missed` of `words` needed help. Clean and near its due time: longer until the next. Shaky: soon again. */
export function recited(s: Star, missed: number, words: number, now = nowMin()): Star {
  const [l, due, last] = s, rate = missed / Math.max(1, words);
  if (missed <= Math.max(1, words * .08)) {
    const ready = now - last >= (due - last) * .5, up = ready ? Math.min(STAY.length - 1, l + 1) : l;
    return [up, Math.max(due, now + STAY[up]), now];
  }
  if (rate <= .25) return [l, now + STAY[1], now];
  return [Math.max(1, l - 2), now, now];
}

export const blank = (): Memory => ({ on: false, cur: null, t: 0, ch: {}, days: { last: "", run: 0 } });
const later = (a: Star | null | undefined, b: Star | null | undefined) => (!a ? b ?? null : !b ? a : b[2] > a[2] ? b : a);
export function merge(a: Memory, b: Memory): Memory {
  const top = b.t > a.t ? b : a, ch: Record<string, Chapter> = {};
  for (const k of [...new Set([...Object.keys(a.ch), ...Object.keys(b.ch)])].sort()) {
    const p = a.ch[k] ?? b.ch[k], q = b.ch[k] ?? p;
        const c: Chapter = { v: Array.from({ length: Math.max(p.v.length, q.v.length) }, (_, i) => later(p.v[i], q.v[i])), s: p.s < q.s ? p.s : q.s };
    const x = [p.x, q.x].filter(Boolean).sort()[0]; if (x) c.x = x;
    const f = Math.max(p.f ?? 0, q.f ?? 0), best = Math.max(p.b ?? 0, q.b ?? 0);
    if (f) c.f = f; if (best) c.b = best;
    ch[k] = c;
  }
  const days = a.days.last === b.days.last ? (a.days.run >= b.days.run ? a.days : b.days) : a.days.last > b.days.last ? a.days : b.days;
  return { on: top.on, cur: top.cur, t: top.t, ch, days: { last: days.last, run: days.run } };
}
export function runNow(d: Memory["days"], today = localDate()): number {
  const y = new Date(`${today}T12:00:00`); y.setDate(y.getDate() - 1);
  return d.last === today || d.last === localDate(y) ? d.run : 0;
}

// ---------- keeping it ----------
let mem: Memory | null = null, pulled = false, timer = 0;
const valid = (m: any): m is Memory => !!m && typeof m === "object" && !!m.ch && !!m.days;

export async function loadMemory(): Promise<Memory> {
  if (!mem) { const m = await idb.get<Memory>("kv", "memorize"); mem = valid(m) ? m : blank(); }
  if (!pulled) {
    pulled = true;
    // Nothing on this device yet: wait for what other devices know. Otherwise open at once and catch up behind.
    const p = pull().catch(() => { pulled = false; });
    if (!mem.t) await Promise.race([p, new Promise((ok) => setTimeout(ok, 4000))]);
  }
  return mem;
}
async function fetchRow(): Promise<Memory | null> {
  const { data, error } = await sb.from("challenges").select("settings").eq("kind", "memorize").maybeSingle();
  if (error) throw error;
  return valid(data?.settings) ? (data!.settings as Memory) : null;
}
async function pull() {
  const there = await fetchRow(), before = JSON.stringify(mem);
  if (there) mem = merge(mem!, there);
  if (JSON.stringify(mem) !== before) { await idb.put("kv", mem, "memorize"); window.dispatchEvent(new CustomEvent("qt-memorize")); }
  if (await idb.get("kv", "memorize-dirty") || (mem!.t && (!there || JSON.stringify(merge(there, there)) !== JSON.stringify(merge(mem!, mem!))))) push();
}
async function push() {
  const { data: s } = await sb.auth.getSession();
  if (!s.session || !mem) return;
  try {
    const there = await fetchRow();
    if (there) { mem = merge(mem, there); await idb.put("kv", mem, "memorize"); }
    const sent = JSON.stringify(mem);
    const { error } = await sb.from("challenges").upsert({ owner_id: s.session.user.id, kind: "memorize", settings: mem, updated_at: new Date().toISOString() });
    if (error) throw error;
    if (JSON.stringify(mem) === sent) await idb.del("kv", "memorize-dirty"); else soon();
  } catch { /* offline: it stays marked and goes up next time */ }
}
const soon = () => { clearTimeout(timer); timer = window.setTimeout(push, 1500); };
if (typeof window !== "undefined") window.addEventListener("online", () => { if (mem?.t) soon(); });

/** Change something, keep it on the device at once and send it up shortly after. */
export async function change(fn: (m: Memory) => void): Promise<Memory> {
  const m = await loadMemory();
  fn(m);
  await idb.put("kv", m, "memorize");
  await idb.put("kv", 1, "memorize-dirty");
  soon();
  return m;
}
export const choose = (key: string, verses: number) => change((m) => {
  m.on = true; m.cur = key; m.t = Date.now();
  m.ch[key] ??= { v: Array(verses).fill(null), s: localDate() };
});
/** Stop or take up again. The stars are kept either way. */
export const setOn = (on: boolean) => change((m) => { m.on = on; m.t = Date.now(); });
export const practised = (m: Memory, today = localDate()) => { if (m.days.last !== today) m.days = { last: today, run: runNow(m.days, today) + 1 }; };

export function tally(c: Chapter, now = nowMin()) {
  const lit = c.v.filter((s) => s && s[0] > 0).length;
  return { lit, total: c.v.length, dim: c.v.filter((s) => isDim(s, now)).length, next: c.v.findIndex((s) => !s || !s[0]) };
}
