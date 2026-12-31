// Bible versions other than the NIV 1984, from API.Bible (https://rest.api.bible).
// The keys live only in the API_BIBLE_KEY and API_BIBLE_KEY_2 secrets (each opens some of the versions): no app, page or
// repository ever holds them. A book is fetched once, kept in `bible_texts` and shared by every member, so many readers
// cost no more of the monthly allowance than one.
// API.Bible asks that kept copies are refreshed at least every 30 days: a copy older than REFRESH days is fetched again
// the next time someone asks for it, and one older than 30 days is never handed out.
import { createClient } from "npm:@supabase/supabase-js@2";
import { parse, pieces, USFM, type Mark, type Verse } from "./parse.ts";
import structure from "./structure.json" with { type: "json" };

const API = "https://rest.api.bible/v1";
const VERSIONS: Record<string, { id: string; key: string }> = {
  niv11: { id: "78a9f6124f344018-01", key: "API_BIBLE_KEY" }, nasb95: { id: "b8ee27bcd1cae43a-01", key: "API_BIBLE_KEY" },
  nlt: { id: "d6e14a625393b4da-01", key: "API_BIBLE_KEY_2" }, csb: { id: "a556c5305ee15c3f-01", key: "API_BIBLE_KEY_2" }, kjv: { id: "a6aee10bb058511c-02", key: "API_BIBLE_KEY_2" },
};
const DAY = 86_400_000, REFRESH = 13, LIMIT = 30;
const READING = 3; // raise it when parse.ts changes, and kept books are read again

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

/** `reads`: [first chapter, last chapter, token] for API.Bible's reading counts, which web pages must report. */
interface Book { verses: Verse[]; layout: Record<string, Mark[]>; copyright: string; reads: [number, number, string][]; reading?: number }

async function fetchBook(version: string, book: number, key: string): Promise<Book> {
  const code = USFM[book - 1], parts = pieces(structure.chapters[book - 1]);
  const out: Book = { verses: [], layout: {}, copyright: "", reads: [], reading: READING };
  const styles: Record<string, number> = {};
  const got: { data: any; meta: any }[] = new Array(parts.length);
  let next = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (next < parts.length) {
      const i = next++, [a, z] = parts[i];
      const q = new URLSearchParams({ "content-type": "json", "include-notes": "false", "include-titles": "true", "include-chapter-numbers": "false", "include-verse-numbers": "true", "include-verse-spans": "false" });
      const r = await fetch(`${API}/bibles/${VERSIONS[version].id}/passages/${a === z ? `${code}.${a}` : `${code}.${a}-${code}.${z}`}?${q}`, { headers: { "api-key": key }, signal: AbortSignal.timeout(40_000) });
      if (!r.ok) { await r.body?.cancel(); throw new Error(`API.Bible answered ${r.status}`); }
      got[i] = await r.json();
    }
  }));
  got.forEach(({ data, meta }, i) => {
    const content = typeof data?.content === "string" ? JSON.parse(data.content) : data?.content;
    for (const m of JSON.stringify(content).matchAll(/"style":"(\w+)"/g)) styles[m[1]] = (styles[m[1]] ?? 0) + 1;
    const p = parse(content);
    out.verses.push(...p.verses); Object.assign(out.layout, p.layout);
    out.copyright ||= String(data?.copyright ?? "").replace(/\s+/g, " ").trim();
    if (meta?.fumsToken) out.reads.push([...parts[i], String(meta.fumsToken)]);
  });
  console.log(version, code, JSON.stringify(styles));
  // Never keep half a book: every chapter must be there, and end where it should (give or take verses numbered differently or run together).
  const last = new Map<number, number>();
  for (const v of out.verses) last.set(Math.floor(v.id / 1000) % 1000, v.id % 1000);
  structure.chapters[book - 1].forEach((n, i) => { if ((last.get(i + 1) ?? 0) < n - 3) throw new Error(`${code} ${i + 1} came back incomplete`); });
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const me = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: member } = await me.rpc("is_owner"); // true for anyone with a profile
  if (member !== true) return json({ error: "Log in again to open this version." }, 401);

  const body = await req.json().catch(() => ({})), version = String(body?.version ?? ""), book = Number(body?.book);
  if (!Object.hasOwn(VERSIONS, version) || !Number.isInteger(book) || book < 1 || book > 66) return json({ error: "That book isn’t available." }, 400);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: kept } = await admin.from("bible_texts").select("data,fetched_at").eq("version", version).eq("book", book).maybeSingle();
  const age = kept ? (Date.now() - Date.parse(kept.fetched_at)) / DAY : Infinity;
  const reply = (data: Book, fetched_at: string) => json({ version, book, fetched_at, ...data });
  if (kept && age < REFRESH && (kept.data as Book).reading === READING) return reply(kept.data as Book, kept.fetched_at);

  const key = Deno.env.get(VERSIONS[version].key);
  if (key) {
    try {
      const data = await fetchBook(version, book, key), fetched_at = new Date().toISOString();
      const { error } = await admin.from("bible_texts").upsert({ version, book, data, fetched_at });
      if (error) console.error("bible_texts", error.message);
      return reply(data, fetched_at);
    } catch (e) { console.error(version, book, e instanceof Error ? e.message : e); }
  }
  if (kept && age < LIMIT) return reply(kept.data as Book, kept.fetched_at);
  return json({ error: key ? "This version can’t be reached right now. Try again in a little while." : "This version isn’t set up yet." }, 503);
});
