// The Bible read aloud, from API.Bible (https://docs.api.bible/guides/audio-bibles). One recording to a chapter.
// As with the text, the key stays in the API_BIBLE_KEY secret. The answer is a link the device downloads from directly, with
// the moments each verse is read; nothing is stored here but that link and those times, until the link runs out.
import { createClient } from "npm:@supabase/supabase-js@2";
import { CHAPTERS, times, until, USFM } from "./times.ts";

const API = "https://rest.api.bible/v1/audio-bibles";
const RECORDINGS: Record<string, string> = { niv11: "5dd1a42b02d2dee6-01" };
const MARGIN = 5 * 60_000; // a link about to run out isn't handed on

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const me = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: member } = await me.rpc("is_owner"); // true for anyone with a profile
  if (member !== true) return json({ error: "Log in again to listen." }, 401);

  const body = await req.json().catch(() => ({})), version = String(body?.version ?? ""), book = Number(body?.book), chapter = Number(body?.chapter);
  const count = Number.isInteger(book) ? CHAPTERS[book - 1] ?? 0 : 0;
  if (!(version in RECORDINGS) || !Number.isInteger(chapter) || chapter < 1 || chapter > count) return json({ error: "There’s no recording of that chapter." }, 400);

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: kept } = await admin.from("bible_audio").select("data,link_until").eq("version", version).eq("book", book).eq("chapter", chapter).maybeSingle();
  if (kept && Date.parse(kept.link_until) > Date.now() + MARGIN && !body?.fresh) return json(kept.data);

  const key = Deno.env.get("API_BIBLE_KEY"), code = `${USFM[book - 1]}.${chapter}`;
  if (!key) return json({ error: "Listening isn’t set up yet." }, 503);
  try {
    const r = await fetch(`${API}/${RECORDINGS[version]}/chapters/${code}?include-timecodes=true`, { headers: { "api-key": key }, signal: AbortSignal.timeout(25_000) });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`API.Bible answered ${r.status}`); }
    const { data, meta } = await r.json(), marks = data?.timecodes;
    // How the service writes things, never the link itself.
    console.log("audio", code, JSON.stringify({ keys: Object.keys(data ?? {}), marks: marks?.length ?? null, first: marks?.slice?.(0, 3), last: marks?.slice?.(-1), expires: data?.expiresAt, host: data?.resourceUrl ? new URL(data.resourceUrl).host : null }));
    if (typeof data?.resourceUrl !== "string" || !data.resourceUrl.startsWith("https://")) throw new Error("no recording in the answer");
    const link = until(data.expiresAt);
    const out = { version, book, chapter, url: data.resourceUrl, until: new Date(link).toISOString(), times: times(marks),
      copyright: String(data.copyright ?? "").replace(/<[^>]+>/g, " ").replace(/([a-z.®])(?=(?:Audio )?Copyright|Used by|All rights)/g, "$1 ").replace(/\s+/g, " ").trim(), read: String(meta?.fumsToken ?? "") };
    const { error } = await admin.from("bible_audio").upsert({ version, book, chapter, data: out, link_until: out.until, fetched_at: new Date().toISOString() });
    if (error) console.error("bible_audio", error.message);
    return json(out);
  } catch (e) {
    console.error(version, code, e instanceof Error ? e.message : e);
    return json({ error: "This chapter can’t be played right now. Try again in a little while." }, 503);
  }
});
