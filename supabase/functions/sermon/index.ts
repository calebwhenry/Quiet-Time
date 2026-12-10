// Sermon recordings: transcribe one part at a time, then draft notebook notes from the whole transcript.
// Runs as the signed-in owner (RLS applies to every read and write). Keys live only in function secrets:
//   GROQ_API_KEY   (preferred: Whisper large-v3 on Groq) or OPENAI_API_KEY (Whisper on OpenAI)
//   ANTHROPIC_API_KEY for the drafted notes.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const DRAFT_MODEL = Deno.env.get("SERMON_DRAFT_MODEL") ?? Deno.env.get("ASSISTANT_MODEL") ?? "claude-sonnet-5-5";
const DAILY_USD = Number(Deno.env.get("ASSISTANT_DAILY_USD") ?? "3");
const PRICES: Record<string, number[]> = { "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5], "claude-opus-5-5": [4, 20] };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const clock = (s: number) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(x).padStart(2, "0")}`; };

// Names Whisper tends to miss in sermons; the end of the previous part keeps sentences continuous.
const VOCAB = "Sermon. Scripture readings, e.g. Genesis, Deuteronomy, Habakkuk, Zephaniah, Ecclesiastes, 1 Corinthians, Philippians, Colossians, Thessalonians, Philemon. " +
  "Jesus Christ, the Holy Spirit, the Lord, Yahweh, Messiah, gospel, grace, righteousness, sanctification, justification, Pharisees, Sadducees.";

function transcriber() {
  const groq = Deno.env.get("GROQ_API_KEY"), openai = Deno.env.get("OPENAI_API_KEY");
  // Groq's free tier costs nothing; set GROQ_USD_PER_HOUR (e.g. 0.111) if you move to a paid plan.
  if (groq) return { url: "https://api.groq.com/openai/v1/audio/transcriptions", key: groq, model: Deno.env.get("SERMON_STT_MODEL") ?? "whisper-large-v3", usdPerHour: Number(Deno.env.get("GROQ_USD_PER_HOUR") ?? "0") };
  if (openai) return { url: "https://api.openai.com/v1/audio/transcriptions", key: openai, model: "whisper-1", usdPerHour: 0.36 };
  return null;
}
async function overBudget(sb: SupabaseClient) {
  const { data } = await sb.from("ai_usage").select("usd").eq("day", today()).maybeSingle();
  return data && Number(data.usd) >= DAILY_USD;
}

async function transcribe(sb: SupabaseClient, recId: string, idx: number) {
  const stt = transcriber();
  if (!stt) return json({ error: "Transcription isn't set up yet: add GROQ_API_KEY (or OPENAI_API_KEY) to the Supabase Edge Function secrets." }, 503);
  const { data: seg } = await sb.from("recording_segments").select("path,start_s,dur_s,status").eq("recording_id", recId).eq("idx", idx).maybeSingle();
  if (!seg) return json({ error: "No such part." }, 404);
  if (seg.status === "done") return json({ ok: true });
  if (await overBudget(sb)) return json({ error: "Today's assistant budget is used up. Transcription will continue tomorrow." }, 429);
  const { data: audio, error: dlErr } = await sb.storage.from("recordings").download(seg.path);
  if (dlErr || !audio) return json({ error: "Couldn't read the audio." }, 502);
  const { data: prev } = idx > 0 ? await sb.from("recording_segments").select("text").eq("recording_id", recId).eq("idx", idx - 1).maybeSingle() : { data: null };

  const form = new FormData();
  const ext = seg.path.split(".").pop() ?? "webm";
  const TYPES: Record<string, string> = { webm: "audio/webm", m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", mp3: "audio/mpeg" };
  form.append("file", new File([audio], `part.${ext}`, { type: TYPES[ext] ?? audio.type }));
  form.append("model", stt.model);
  form.append("language", "en");
  form.append("temperature", "0");
  form.append("response_format", "verbose_json");
  form.append("prompt", `${VOCAB} ${(prev?.text ?? "").split(/\s+/).slice(-60).join(" ")}`.slice(-900));
  const res = await fetch(stt.url, { method: "POST", headers: { Authorization: `Bearer ${stt.key}` }, body: form });
  if (!res.ok) {
    const t = await res.text();
    console.error("stt", res.status, t.slice(0, 400));
    const msg = res.status === 401 ? "The transcription key was rejected." : res.status === 429 ? "The transcription service is busy; it will retry." : `Transcription failed (${res.status}).`;
    await sb.from("recording_segments").update({ status: "error", error: msg }).eq("recording_id", recId).eq("idx", idx);
    return json({ error: msg }, 502);
  }
  const d = await res.json();
  const off = Number(seg.start_s);
  // Whisper invents text in silence ("Thank you for watching."): drop segments it marks as probably not speech.
  const timed: [number, number, string][] = (d.segments ?? [])
    .filter((s: any) => !(s.no_speech_prob > 0.6 && s.avg_logprob < -0.8))
    .map((s: any) => [Math.round((off + s.start) * 10) / 10, Math.round((off + s.end) * 10) / 10, String(s.text ?? "").trim()] as [number, number, string])
    .filter((s: [number, number, string]) => s[2]);
  const text = timed.length ? timed.map((s) => s[2]).join(" ") : String(d.text ?? "").trim();
  await sb.from("recording_segments").update({ status: "done", text, timed, error: null }).eq("recording_id", recId).eq("idx", idx);
  const usd = (Number(seg.dur_s) / 3600) * stt.usdPerHour;
  if (usd > 0) await sb.rpc("ai_add_usage", { p_in: 0, p_out: 0, p_cr: 0, p_cw: 0, p_usd: usd });
  return json({ ok: true, chars: text.length });
}

const DRAFT_SYSTEM = `You turn a sermon transcript into clear notes for Caleb's personal notebook. He was listening and may have typed a few notes of his own; yours are shown beside his.

Write in this exact plain-text format (it is rendered by his notebook):
- "# " for at most one main heading, "## " for section headings.
- Bullets start with "• ". A sub-point is indented four spaces and starts with "◦ ", a third level eight spaces and "▪ ".
- **double asterisks** for bold key phrases, sparingly. Never use a single asterisk, underscores, numbered lists, tables or "-" bullets.
- Write Scripture references plainly, like "Romans 8:28" or "1 Corinthians 13:4–7".

Structure:
## Big idea — the sermon's main point in one sentence.
## Outline — the preacher's actual points in order, each with its key supporting ideas, illustrations and the passages used.
## Scripture — every passage read or cited, one bullet each, with a few words on how it was used.
## Worth remembering — a few memorable lines in quotation marks, only if they were said that way.
## To consider — two to four questions or applications the sermon raised.

Rules:
- Only what the preacher said. Do not add your own teaching, and never quote the text of a Bible verse — give its reference.
- The transcript comes from speech recognition: fix obvious mis-hearings of names and books (e.g. "Philippines" → "Philippians") but don't guess at unclear content; leave it out.
- Concise: notes, not prose. Usually 250–600 words.
- His typed notes are context (what struck him); your notes should still stand on their own as a full summary.

Reply with:
<title>a short sermon title, from the preacher's own words if he gave one</title>
<speaker>the preacher's name if it was said, otherwise empty</speaker>
<notes>
…the notes…
</notes>`;

/** Clean up anything that would render badly in the notebook. */
function tidy(notes: string) {
  return notes.split("\n").map((line) => {
    const m = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    if (m) {
      const level = Math.min(2, Math.floor(m[1].replace(/\t/g, "    ").length / 2));
      return `${"    ".repeat(level)}${["•", "◦", "▪"][level]} ${m[2]}`;
    }
    const n = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line);
    if (n) return `${n[1].length >= 2 ? "    ◦" : "•"} ${n[3]}`;
    return line.replace(/^###+\s/, "## ");
  }).join("\n").replace(/(^|[^*])\*(?!\*)([^*\n]+)\*(?!\*)/g, "$1$2").replace(/\n{3,}/g, "\n\n").trim();
}

async function draft(sb: SupabaseClient, recIds: string[], page: { title?: string; speaker?: string; notes?: string }) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "Drafting needs ANTHROPIC_API_KEY in the Supabase Edge Function secrets." }, 503);
  // The page's recordings, in order, as one timeline.
  const { data: recs } = await sb.from("recordings").select("id,duration_s").in("id", recIds);
  const { data: all } = await sb.from("recording_segments").select("recording_id,idx,status,timed,text,start_s,dur_s").in("recording_id", recIds).order("idx");
  if (!all?.length) return json({ error: "Nothing has been transcribed yet." }, 409);
  if (all.some((s: any) => s.status !== "done")) return json({ error: "The transcript isn't finished yet." }, 409);
  const segs: any[] = [];
  let off = 0;
  for (const id of recIds) {
    const mine = all.filter((s: any) => s.recording_id === id);
    for (const s of mine) segs.push({ ...s, timed: (s.timed ?? []).map(([a, b, t]: [number, number, string]) => [a + off, b + off, t]) });
    const dur = Number(recs?.find((r: any) => r.id === id)?.duration_s ?? 0);
    off += Math.max(dur, ...mine.map((s: any) => Number(s.start_s) + Number(s.dur_s)));
  }
  if (await overBudget(sb)) return json({ error: "Today's assistant budget is used up." }, 429);
  // Timestamped paragraphs of about half a minute; overlapping words between parts are dropped.
  const lines: string[] = [];
  let cur = "", at = -1, lastEnd = -1;
  for (const s of segs as any[]) for (const [a, b, t] of (s.timed ?? []) as [number, number, string][]) {
    if (b <= lastEnd + 0.2) continue;
    if (at < 0) at = a;
    cur += (cur ? " " : "") + t; lastEnd = b;
    if (b - at > 30) { lines.push(`[${clock(at)}] ${cur}`); cur = ""; at = -1; }
  }
  if (cur) lines.push(`[${clock(at)}] ${cur}`);
  const transcript = lines.join("\n").slice(0, 150000);
  if (transcript.replace(/\[[\d:]+\]/g, "").trim().length < 40) return json({ draft: "", title: "", speaker: "" });
  const user = `Notebook page title: ${page.title || "(none yet)"}\nSpeaker: ${page.speaker || "(not given)"}\n\nHis own notes so far:\n${(page.notes ?? "").slice(0, 6000) || "(none)"}\n\nTranscript:\n${transcript}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: DRAFT_MODEL, max_tokens: 3000, system: DRAFT_SYSTEM, messages: [{ role: "user", content: user }] }),
  });
  if (!res.ok) {
    console.error("draft", res.status, (await res.text()).slice(0, 400));
    return json({ error: res.status === 429 || res.status === 529 ? "Claude is busy right now; try again in a moment." : `Drafting failed (${res.status}).` }, 502);
  }
  const d = await res.json();
  const out = (d.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  const pick = (tag: string) => (new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`).exec(out)?.[1] ?? "").trim();
  const notes = tidy(pick("notes") || out);
  const p = PRICES[DRAFT_MODEL] ?? PRICES["claude-sonnet-5-5"];
  const u = d.usage ?? {};
  await sb.rpc("ai_add_usage", { p_in: u.input_tokens ?? 0, p_out: u.output_tokens ?? 0, p_cr: 0, p_cw: 0, p_usd: ((u.input_tokens ?? 0) * p[0] + (u.output_tokens ?? 0) * p[1]) / 1e6 });
  const last = recIds[recIds.length - 1];
  await sb.from("recordings").update({ status: "done", draft: notes, error: null, updated_at: new Date().toISOString() }).eq("id", last);
  return json({ draft: notes, title: pick("title").slice(0, 120), speaker: pick("speaker").slice(0, 80) });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
  });
  const { data: isOwner } = await sb.rpc("is_owner");
  if (!isOwner) return json({ error: "Not authorized." }, 403);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const recId = String(body.recording_id ?? "");
  if (!/^[0-9a-f-]{36}$/.test(recId)) return json({ error: "Bad request" }, 400);
  try {
    if (body.mode === "transcribe") return await transcribe(sb, recId, Number(body.idx) | 0);
    const ids = Array.isArray(body.recording_ids) ? body.recording_ids.map(String).filter((x: string) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 12) : [recId];
    if (body.mode === "draft") return await draft(sb, ids.length ? ids : [recId], { title: String(body.title ?? ""), speaker: String(body.speaker ?? ""), notes: String(body.notes ?? "") });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong; try again in a moment." }, 500);
  }
  return json({ error: "Bad request" }, 400);
});
