// A chapter of the ESV, from Crossway's own service (https://api.esv.org). The key lives only in the ESV_API_KEY secret.
// Crossway's terms allow at most 500 verses, or half a book, to be stored, so a chapter is fetched each time it's opened and
// nothing is kept: not here, not in the database, not on a device. They also rule out any use of the text with AI, so it is
// never given to the study companion.
import { createClient } from "npm:@supabase/supabase-js@2";
import { read, shape } from "./read.ts";

const BOOKS = "Genesis,Exodus,Leviticus,Numbers,Deuteronomy,Joshua,Judges,Ruth,1 Samuel,2 Samuel,1 Kings,2 Kings,1 Chronicles,2 Chronicles,Ezra,Nehemiah,Esther,Job,Psalm,Proverbs,Ecclesiastes,Song of Solomon,Isaiah,Jeremiah,Lamentations,Ezekiel,Daniel,Hosea,Joel,Amos,Obadiah,Jonah,Micah,Nahum,Habakkuk,Zephaniah,Haggai,Zechariah,Malachi,Matthew,Mark,Luke,John,Acts,Romans,1 Corinthians,2 Corinthians,Galatians,Ephesians,Philippians,Colossians,1 Thessalonians,2 Thessalonians,1 Timothy,2 Timothy,Titus,Philemon,Hebrews,James,1 Peter,2 Peter,1 John,2 John,3 John,Jude,Revelation".split(",");
const SINGLE = new Set([31, 57, 63, 64, 65]); // "Jude 1" would be a verse
const NOTICE = "Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved. The ESV text may not be quoted in any publication made available to the public by a Creative Commons license. The ESV may not be translated in whole or in part into any other language. Users may not copy or download more than 500 verses of the ESV Bible or more than one half of any book of the ESV Bible.";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const me = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: member } = await me.rpc("is_owner"); // true for anyone with a profile
  if (member !== true) return json({ error: "Log in again to open the ESV." }, 401);

  const body = await req.json().catch(() => ({})), book = Number(body?.book), chapter = Number(body?.chapter);
  if (!Number.isInteger(book) || !BOOKS[book - 1] || !Number.isInteger(chapter) || chapter < 1 || chapter > 150 || (SINGLE.has(book) && chapter !== 1)) return json({ error: "That chapter isn’t available." }, 400);
  const key = Deno.env.get("ESV_API_KEY")?.trim();
  if (!key) { console.error("ESV_API_KEY is missing"); return json({ error: "The ESV isn’t set up yet." }, 503); }

  try {
    const q = new URLSearchParams({
      q: SINGLE.has(book) ? BOOKS[book - 1] : `${BOOKS[book - 1]} ${chapter}`, "include-passage-references": "false", "include-footnotes": "false",
      "include-audio-link": "false", "include-short-copyright": "false", "include-surrounding-chapters-below": "false",
    });
    const r = await fetch(`https://api.esv.org/v3/passage/html/?${q}`, { headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) {
      await r.body?.cancel(); console.error("esv", book, chapter, "answered", r.status);
      return json({ error: r.status === 429 ? "The ESV has been opened too often just now. Try again in a few minutes." : "The ESV can’t be reached right now. Try again in a little while." }, 503);
    }
    const said = await r.json(), html = (said.passages ?? []).join("");
    const got = read(html), verses = got.verses.filter((v) => Math.floor(v.id / 1000) === book * 1000 + chapter);
    // Never show part of a chapter as if it were the whole of it: Crossway says where it ends.
    const end = Number(said.passage_meta?.[0]?.chapter_end?.[1] ?? 0);
    if (!verses.length || verses[0].id % 1000 !== 1 || (end && verses[verses.length - 1].id !== end) || verses.length < (end % 1000) - 3) {
      console.error("esv", book, chapter, "incomplete:", verses.length, "verses, ends at", end, shape(html));
      return json({ error: "The ESV can’t be reached right now. Try again in a little while." }, 503);
    }
    return json({ version: "esv", book, chapter, fetched_at: new Date().toISOString(), verses, layout: got.layout, copyright: NOTICE, reads: [] });
  } catch (e) {
    console.error("esv", book, chapter, e instanceof Error ? e.message : e);
    return json({ error: "The ESV can’t be reached right now. Try again in a little while." }, 503);
  }
});
