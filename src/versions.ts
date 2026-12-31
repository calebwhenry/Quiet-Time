// The Bible versions people can read and write out. The NIV 1984 comes from our own table (store.ts); the others come from
// API.Bible through the `bible` function, which holds the key. Whole books are kept on this device, and kept versions are
// checked again well inside the 30 days the publisher's service asks for. The ESV comes from Crossway through `esv`.
import * as idb from "./idb";
import { sb } from "./supabase";
import { splitId } from "./books";
import { forgetLayout, layoutFor, type Layout } from "./layout";

export type Version = "niv84" | "niv11" | "nasb95" | "nlt" | "csb" | "kjv" | "esv";
/** `online`: for reading with a connection only. Its publisher lets no more than half a book be kept, so it can't be
 *  downloaded or written out, and a chapter is asked for each time it's opened. */
export const VERSIONS: { id: Version; short: string; name: string; about: string; online?: true }[] = [
  { id: "niv84", short: "NIV 1984", name: "New International Version · 1984", about: "Clear and familiar, in its earlier wording." },
  { id: "niv11", short: "NIV 2011", name: "New International Version · 2011", about: "The NIV in print today." },
  { id: "nasb95", short: "NASB 1995", name: "New American Standard Bible · 1995", about: "Closer to the original, word for word." },
  { id: "nlt", short: "NLT", name: "New Living Translation", about: "Warm, everyday English, thought for thought." },
  { id: "csb", short: "CSB", name: "Christian Standard Bible", about: "Faithful to the original, and easy to read." },
  { id: "kjv", short: "KJV", name: "King James Version", about: "The classic English Bible, in its old and stately words." },
  { id: "esv", short: "ESV", name: "English Standard Version", about: "Word for word, in clear modern English.", online: true },
];
/** Anything missing or unknown is the NIV 1984, the only one there used to be. */
export const asVersion = (v: unknown): Version => VERSIONS.find((x) => x.id === v)?.id ?? "niv84";
export const versionInfo = (v: Version) => VERSIONS.find((x) => x.id === v)!;
/** Those that can be kept on a device and written out. */
export const KEEPABLE = VERSIONS.filter((v) => !v.online);
const KEY = "qt-version";
export const readingVersion = (): Version => asVersion(localStorage.getItem(KEY));
export const setReadingVersion = (v: Version) => localStorage.setItem(KEY, v);

export interface BookRec { verses: { id: number; text: string }[]; layout: Layout; copyright: string; reads: [number, number, string][]; fetched_at: string }
const DAY = 86_400_000, REFRESH = 14, LIMIT = 30;
export const ageOf = (r: Pick<BookRec, "fetched_at">, now = Date.now()) => (now - Date.parse(r.fetched_at)) / DAY;
const keyOf = (v: Version, b: number) => `bible:${v}:${b}`;
const recent = new Map<string, BookRec>();
const asking = new Map<string, Promise<BookRec>>();

async function fetchText(v: Version, place: { book: number; chapter?: number }): Promise<BookRec> {
  const { data, error } = await sb.functions.invoke(v === "esv" ? "esv" : "bible", { body: { version: v, ...place } });
  if (error) {
    const said = await (error as any).context?.json?.().catch(() => null);
    throw new Error(said?.error ?? (navigator.onLine ? `${versionInfo(v).short} can’t be reached right now. Try again in a little while.` : `Connect to open ${versionInfo(v).short}.`));
  }
  if (!data?.verses?.length) throw new Error(`${versionInfo(v).short} can’t be reached right now. Try again in a little while.`);
  return data as BookRec;
}
async function fetchBook(v: Version, b: number): Promise<BookRec> {
  const k = keyOf(v, b);
  const job = asking.get(k) ?? (async () => {
    const rec = await fetchText(v, { book: b });
    await idb.put("kv", rec, k).catch(() => {}); // no room: it can still be read now
    return remember(v, b, rec);
  })().finally(() => asking.delete(k));
  asking.set(k, job);
  return job;
}
function remember(v: Version, b: number, rec: BookRec) {
  const k = keyOf(v, b);
  recent.delete(k); recent.set(k, rec);
  if (recent.size > 8) recent.delete(recent.keys().next().value!);
  layoutFor(v, rec.layout);
  return rec;
}
/** A book of a version other than the NIV 1984: from this device when it's here and fresh enough, else from the cloud. Throws with words to show. */
export async function loadBook(v: Version, b: number): Promise<BookRec> {
  const k = keyOf(v, b), rec = recent.get(k) ?? (await idb.get<BookRec>("kv", k));
  if (rec && ageOf(rec) < LIMIT) {
    if (ageOf(rec) >= REFRESH && navigator.onLine) fetchBook(v, b).catch(() => {});
    return remember(v, b, rec);
  }
  if (rec) { recent.delete(k); await idb.del("kv", k).catch(() => {}); }
  return fetchBook(v, b);
}

/** Only the chapter that's open, in memory. */
let open: { k: string; job: Promise<BookRec> } | null = null;
/** The words around a chapter: the whole book, or just the chapter for a version that's only read online. */
export function loadText(v: Version, b: number, c: number): Promise<BookRec> {
  if (!versionInfo(v).online) return loadBook(v, b);
  const k = `${v}:${b}:${c}`;
  if (open?.k === k) return open.job;
  const job = fetchText(v, { book: b, chapter: c }).then((r) => { if (open?.k === k) { forgetLayout(v); layoutFor(v, r.layout); } return r; });
  open = { k, job };
  job.catch(() => { if (open?.job === job) open = null; });
  return job;
}

// ---------- reading counts ----------
// API.Bible asks web pages to say which passages were opened (its "Fair Use Management System"). It is told only the
// passage and a random number for this browser, never who is reading.
const counted = new Set<string>();
const session = Math.random().toString(36).slice(2);
export function countReading(rec: BookRec, chapter: number) {
  const token = rec.reads?.find(([a, z]) => chapter >= a && chapter <= z)?.[2];
  if (!token || !navigator.onLine || counted.has(token)) return;
  counted.add(token);
  let device = localStorage.getItem("qt-reader");
  if (!device) localStorage.setItem("qt-reader", (device = crypto.randomUUID()));
  fetch(`https://fums.api.bible/f3?${new URLSearchParams({ t: token, dId: device, sId: session })}`, { mode: "no-cors" }).catch(() => {});
}

// ---------- keeping a whole version on this device ----------
export interface Shelf { kept: boolean; books: number; working: boolean; problem: string }
const TOTAL_84 = 31086;
const jobs = new Map<Version, Promise<void>>(), problems = new Map<Version, string>();
const keptNow = async () => (await idb.get<Version[]>("kv", "bible-kept")) ?? [];
const changed = () => window.dispatchEvent(new CustomEvent("qt-versions"));

/** Books here (the NIV 1984 is kept verse by verse, so its books are counted by share). */
async function booksHere(v: Version): Promise<number[]> {
  if (v === "niv84") { const n = Math.min(66, Math.floor(((await idb.count("verses")) / TOTAL_84) * 66)); return Array.from({ length: n }, (_, i) => i + 1); }
  return (await idb.getAllKeys("kv")).map(String).filter((k) => k.startsWith(`bible:${v}:`)).map((k) => Number(k.split(":")[2]));
}
export async function shelf(v: Version): Promise<Shelf> {
  return { kept: (await keptNow()).includes(v), books: (await booksHere(v)).length, working: jobs.has(v), problem: problems.get(v) ?? "" };
}
export async function keepVersion(v: Version) {
  if (versionInfo(v).online) return;
  await idb.update<Version[]>("kv", "bible-kept", (cur) => [...new Set([...(cur ?? []), v])]);
  await tend(v);
}
function tend(v: Version): Promise<void> {
  const running = jobs.get(v);
  if (running) return running;
  problems.delete(v);
  const job = (v === "niv84" ? all84() : rest(v)).catch((e: any) => { problems.set(v, navigator.onLine ? e?.message || "The download stopped. Try again." : "The download stopped. Connect and try again."); })
    .finally(() => { jobs.delete(v); changed(); });
  jobs.set(v, job); changed();
  return job;
}
async function all84() {
  if ((await idb.count("verses")) >= TOTAL_84) return;
  for (let after = 0; ;) {
    const { data, error } = await sb.from("bible_verses").select("id,text,formatting").gt("id", after).order("id").limit(1000);
    if (error) throw error;
    if (!(await keptNow()).includes("niv84")) return; // removed meanwhile
    await idb.putMany("verses", data); changed();
    if (data.length < 1000) return;
    after = data[data.length - 1].id;
  }
}
async function rest(v: Version) {
  const due: number[] = [];
  for (let b = 1; b <= 66; b++) { const r = await idb.get<BookRec>("kv", keyOf(v, b)); if (!r || ageOf(r) >= REFRESH) due.push(b); }
  await Promise.all([0, 1, 2].map(async () => {
    for (let b = due.shift(); b; b = due.shift()) {
      if (!(await keptNow()).includes(v)) return;
      try { await fetchBook(v, b); } catch (e) { due.length = 0; throw e; }
      changed();
    }
  }));
}
export async function dropVersion(v: Version) {
  await idb.update<Version[]>("kv", "bible-kept", (cur) => (cur ?? []).filter((x) => x !== v));
  await jobs.get(v);
  for (const k of [...recent.keys()]) if (k.startsWith(`bible:${v}:`)) recent.delete(k);
  if (v === "niv84") await idb.clear("verses");
  else for (const b of await booksHere(v)) await idb.del("kv", keyOf(v, b));
  problems.delete(v); changed();
}
/** At opening, and on coming back online: finish downloads and refresh what's due. `writing` is always kept. */
export async function tendVersions(writing: Version | null) {
  if (!navigator.onLine) return;
  if (writing && !(await keptNow()).includes(writing)) { await keepVersion(writing); }
  for (const v of await keptNow()) await tend(v);
}
export const inChapter = (rec: BookRec, s: number, e: number) => rec.verses.filter((x) => x.id >= s && x.id <= e);
export const bookOf = (id: number) => splitId(id).b;
