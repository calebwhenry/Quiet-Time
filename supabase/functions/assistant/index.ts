// Quiet Time study assistant.
// The browser sends one message plus where the person is reading; this function (running as them, so RLS applies)
// gathers their notes, memories, reminders and the current chapter, talks to Claude with tools, and streams
// the answer back as server-sent events. The Anthropic key lives only in the ANTHROPIC_API_KEY secret.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BOOK_NAMES, parseRefs, formatRange, formatId, splitId, vid, lastVerse, overlaps, type Ref } from "./books.ts";

const MODEL = Deno.env.get("ASSISTANT_MODEL") ?? "claude-sonnet-5-5";
const DAILY_USD = Number(Deno.env.get("ASSISTANT_DAILY_USD") ?? "3");   // each person, each day
const TOTAL_USD = Number(Deno.env.get("ASSISTANT_TOTAL_USD") ?? "15");  // everyone together, each day (the admin is exempt)
// USD per million tokens: input, output, cache read, cache write (5 min).
const PRICES: Record<string, number[]> = {
  "claude-sonnet-5-5": [2, 10, 0.2, 2.5],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
  "claude-opus-5-5": [4, 20, 0.4, 5],
};
const price = PRICES[MODEL] ?? PRICES["claude-sonnet-5-5"];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

interface Note { id: string; title: string; body: string; refs: Ref[]; tags: string[]; updated_at: string }
interface Ctx {
  verse_id?: number; passages?: { s: number; e: number }[]; day?: number; page?: string;
  /** Quick questions from the notebook: the page being written and the text just before the cursor. */
  notebook?: { title?: string; speaker?: string; refs?: string; before?: string };
}
const QUICK_TOOLS = new Set(["read_passage", "search_notes", "get_commentary"]);
const QUICK_RULES = `## Quick question (asked from their notebook while they write)
Answer in as few words as will do: usually one or two sentences, at most a short list. No preamble, no follow-up offers, no headings. Your answer may be pasted straight into their notes, so write it as a clean note.
- If they give the first words of a verse or a paraphrase, identify the passage: give the reference, then the NIV 1984 text, which you must take from read_passage (never from memory). Example shape: "Romans 8:28 — And we know that in all things…"
- If you aren't sure which passage they mean, give the most likely one or two references briefly.`;

const refsText = (refs: Ref[]) => refs.map((r) => formatRange(r.s, r.e)).join("; ");
const chapterRange = (id: number): Ref => { const { b, c } = splitId(id); return { s: vid(b, c, 1), e: vid(b, c, lastVerse(b, c)) }; };
const short = (id: string) => id.slice(0, 8);
/** null while there's budget left, otherwise what to tell the person. */
async function overBudget(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.rpc("ai_budget", { p_user: DAILY_USD, p_total: TOTAL_USD });
  return data === "ok" ? null : data === "total" ? "The assistant has reached its limit for today. It’s back at midnight, Pacific time." : `Today's assistant budget ($${DAILY_USD.toFixed(2)}) is used up. It resets at midnight, Pacific time.`;
}
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

// ---------- commentary (bible.helloao.org: public-domain and CC BY-SA commentaries) ----------
const USFM = ["GEN","EXO","LEV","NUM","DEU","JOS","JDG","RUT","1SA","2SA","1KI","2KI","1CH","2CH","EZR","NEH","EST","JOB","PSA","PRO","ECC","SNG","ISA","JER","LAM","EZK","DAN","HOS","JOL","AMO","OBA","JON","MIC","NAM","HAB","ZEP","HAG","ZEC","MAL","MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];
const PREFERRED = ["matthew-henry", "jamieson-fausset-brown", "tyndale", "adam-clarke", "john-gill", "keil-delitzsch"];
let commentaryList: { id: string; name: string }[] | null = null;
async function commentaries() {
  if (commentaryList) return commentaryList;
  try {
    const r = await fetch("https://bible.helloao.org/api/available_commentaries.json");
    const d = await r.json();
    commentaryList = (d.commentaries ?? []).map((c: any) => ({ id: c.id, name: c.name ?? c.englishName ?? c.id }));
  } catch { commentaryList = []; }
  return commentaryList!;
}
const flat = (x: unknown): string => typeof x === "string" ? x : Array.isArray(x) ? x.map(flat).join(" ") : x && typeof x === "object" ? flat((x as any).text ?? (x as any).content ?? "") : "";
async function commentaryFor(ref: Ref, source?: string): Promise<string> {
  const all = await commentaries();
  const ids = source ? [source] : PREFERRED.filter((id) => all.some((c) => c.id === id)).slice(0, 2);
  if (!ids.length) return "No commentaries are available right now.";
  const a = splitId(ref.s), z = splitId(ref.e);
  const out: string[] = [];
  for (const id of ids) {
    const name = all.find((c) => c.id === id)?.name ?? id;
    let text = "";
    for (let c = a.c; c <= (a.b === z.b ? z.c : a.c) && text.length < 9000; c++) {
      try {
        const r = await fetch(`https://bible.helloao.org/api/c/${id}/${USFM[a.b - 1]}/${c}.json`);
        if (!r.ok) continue;
        const d = await r.json();
        const ch = d.chapter ?? {};
        const lo = c === a.c ? a.v : 1, hi = c === z.c ? z.v : 999;
        if (ch.introduction && lo === 1) text += `\n[${BOOK_NAMES[a.b - 1]} ${c} introduction] ${flat(ch.introduction)}`;
        for (const item of ch.content ?? []) {
          if (item.type === "verse" && item.number >= lo && item.number <= hi) text += `\n[${c}:${item.number}] ${flat(item.content)}`;
        }
      } catch { /* skip */ }
    }
    if (text) out.push(`## ${name}\n${text.trim().slice(0, 9000)}`);
  }
  return out.length ? out.join("\n\n") : `No commentary found for ${formatRange(ref.s, ref.e)}. Available: ${all.map((c) => c.id).join(", ")}`;
}

// ---------- context ----------
async function gather(sb: SupabaseClient, ctx: Ctx) {
  const [notesR, memR, remR, meR, chR] = await Promise.all([
    sb.from("notes").select("id,title,body,refs,tags,updated_at").is("deleted_at", null).order("updated_at", { ascending: false }).limit(3000),
    sb.from("ai_memories").select("id,body,created_at").order("created_at").limit(300),
    sb.from("ai_reminders").select("id,start_id,end_id,body,made_at_id,created_at").is("done_at", null).order("start_id").limit(300),
    sb.from("profiles").select("name").maybeSingle(),
    sb.from("challenges").select("start_date,end_date").eq("kind", "transcribe").maybeSingle(),
  ]);
  const notes = (notesR.data ?? []) as Note[];
  let chapter = "";
  if (ctx.verse_id) {
    const r = chapterRange(ctx.verse_id);
    const { data } = await sb.from("bible_verses").select("id,text").gte("id", r.s).lte("id", r.e).order("id");
    if (data?.length) chapter = data.map((v: any) => `${v.id % 1000} ${v.text.replace(/--/g, "—")}`).join("\n");
  }
  return { name: String((meR.data as any)?.name ?? "the reader").replace(/[\n\r`]/g, " ").slice(0, 80), challenge: chR.data as { start_date: string; end_date: string } | null, notes, memories: memR.data ?? [], reminders: remR.data ?? [], chapter };
}

function systemBlocks(g: Awaited<ReturnType<typeof gather>>, ctx: Ctx) {
  const here = ctx.verse_id ? chapterRange(ctx.verse_id) : null;
  const index: string[] = [];
  let size = 0;
  for (const n of [...g.notes].sort((a, b) => (a.refs[0]?.s ?? 1e9) - (b.refs[0]?.s ?? 1e9))) {
    const line = `- [note ${short(n.id)}] ${n.title || "Untitled"}${n.refs.length ? ` — ${refsText(n.refs)}` : ""}${n.tags.length ? ` — #${n.tags.join(" #")}` : ""} — ${n.body.replace(/\s+/g, " ").slice(0, 180)}`;
    if (size + line.length > 70000) { index.push(`- …and ${g.notes.length - index.length} more (use search_notes).`); break; }
    index.push(line); size += line.length;
  }
  const stable = `You are the study companion inside Quiet Time, an app for reading and studying the Bible. You are helping ${g.name}, who reads the NIV 1984 here and keeps study notes and lessons.${g.challenge ? ` From ${g.challenge.start_date} to ${g.challenge.end_date} ${g.name} is also typing out the entire Bible by hand, slowly and prayerfully, inspired by Deuteronomy 17:18–20.` : ""} Offer depth: connections between the Testaments, the original languages, historical setting, and how passages illuminate each other. Speak to ${g.name} as "you".

How to help:
- Be a thoughtful, warm, concise study partner. Answer directly; short paragraphs; lists only when they truly help. Cite references precisely (e.g. "Luke 1:31").
- Quote the NIV 1984 only from text you were given (the current chapter below, or read_passage). Never invent or paraphrase-as-quote Scripture.
- Keep three things distinct: what the text says, what commentators say (name them — use get_commentary when commentary would help or they ask), and your own suggestions. On disputed questions, present the main views fairly rather than settling them for them.
- Use their notes, which are their own developing commentary. When relevant, mention them by title and reference. Use search_notes for anything not in the index.
- When they ask to be reminded about something when they reach a passage ("remind me when I'm in Luke 1…"), call set_reminder with that passage and a self-contained reminder that says where it came from and what to explore. Then confirm in one sentence.
- When they ask you to remember something (a preference, an insight, a plan), call remember. Use forget when they ask you to drop something.
- When they ask to save something as a note, call save_note with clear references and tags.
- Don't moralize or pad. Don't claim certainty you don't have. If you don't know, say so.

## What they have asked you to remember
${g.memories.length ? g.memories.map((m: any) => `- [memory ${short(m.id)}] ${m.body}`).join("\n") : "(nothing yet)"}

## Their notes (index, oldest reference first)
${index.length ? index.join("\n") : "(no notes yet)"}`;

  const nearby = here ? g.notes.filter((n) => n.refs.some((r) => overlaps(r, here))).slice(0, 12) : [];
  const passages = (ctx.passages ?? []).map((p) => formatRange(p.s, p.e)).join("; ");
  const dynamic = `## Right now (${today()})
${ctx.verse_id ? `They are at ${formatId(ctx.verse_id)}${ctx.day ? `, on day ${ctx.day} of writing out the Bible` : ""}${passages ? ` (today's reading: ${passages})` : ""}.` : `They are on the ${ctx.page ?? "home"} page, not in a passage.`}

## Pending reminders
${g.reminders.length ? g.reminders.map((r: any) => `- [reminder ${short(r.id)}] at ${formatRange(r.start_id, r.end_id)}: ${r.body}`).join("\n") : "(none)"}
${nearby.length ? `\n## Their notes on this chapter (full text)\n${nearby.map((n) => `### ${n.title || "Untitled"} (${refsText(n.refs)}) [note ${short(n.id)}]\n${n.body.slice(0, 3000)}`).join("\n\n")}` : ""}
${g.chapter ? `\n## The chapter they are in (NIV 1984)\n${g.chapter}` : ""}
${ctx.notebook ? `\n## The notebook page they are writing\nTitle: ${ctx.notebook.title || "(untitled)"}${ctx.notebook.speaker ? `\nSpeaker: ${ctx.notebook.speaker}` : ""}${ctx.notebook.refs ? `\nScripture: ${ctx.notebook.refs}` : ""}\nText just before their cursor:\n${(ctx.notebook.before ?? "").slice(-1500)}` : ""}`;
  return [
    { type: "text", text: stable, cache_control: { type: "ephemeral" } },
    { type: "text", text: dynamic },
  ];
}

const TOOLS = [
  { name: "search_notes", description: "Search the person's study notes by words, Scripture reference and/or tag. Returns full note text.",
    input_schema: { type: "object", properties: { query: { type: "string" }, reference: { type: "string", description: "e.g. 'Isaiah 7' or 'John 1:1-14'" }, tag: { type: "string" } } } },
  { name: "read_passage", description: "Read NIV 1984 text for a reference (up to about three chapters).",
    input_schema: { type: "object", properties: { reference: { type: "string" } }, required: ["reference"] } },
  { name: "get_commentary", description: "Classic commentary on a passage (e.g. Matthew Henry, Jamieson-Fausset-Brown, Adam Clarke, John Gill, Keil & Delitzsch, Tyndale Open Study Notes). Omit source for the two best available.",
    input_schema: { type: "object", properties: { reference: { type: "string" }, source: { type: "string", description: "commentary id, e.g. 'matthew-henry'" } }, required: ["reference"] } },
  { name: "set_reminder", description: "Remind the person about something the next time they are studying a passage. The reminder appears when they reach it.",
    input_schema: { type: "object", properties: { reference: { type: "string", description: "Where to remind them, e.g. 'Luke 1' or 'Luke 1:26-38'" }, reminder: { type: "string", description: "Self-contained: what to explore and where the idea came from." } }, required: ["reference", "reminder"] } },
  { name: "list_reminders", description: "List pending reminders.", input_schema: { type: "object", properties: {} } },
  { name: "complete_reminder", description: "Mark a reminder done or cancel it.", input_schema: { type: "object", properties: { id: { type: "string", description: "reminder id (first 8 characters are enough)" } }, required: ["id"] } },
  { name: "remember", description: "Save something the person wants you to remember across conversations.", input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "forget", description: "Delete a saved memory.", input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "save_note", description: "Save a new study note in the person's notes (only when they ask).",
    input_schema: { type: "object", properties: { title: { type: "string" }, body: { type: "string" }, references: { type: "string", description: "e.g. 'Isaiah 7:14; Luke 1:31'" }, tags: { type: "array", items: { type: "string" } } }, required: ["title", "body"] } },
];
const TOOL_LABEL: Record<string, string> = {
  search_notes: "Searching your notes", read_passage: "Reading the passage", get_commentary: "Consulting commentaries",
  set_reminder: "Setting a reminder", list_reminders: "Checking reminders", complete_reminder: "Updating a reminder",
  remember: "Remembering", forget: "Forgetting", save_note: "Saving a note",
};

async function runTool(sb: SupabaseClient, g: Awaited<ReturnType<typeof gather>>, ctx: Ctx, name: string, input: any, changed: Set<string>): Promise<string> {
  const byPrefix = async (table: string, id: string) => {
    const { data } = await sb.from(table).select("id");
    return (data ?? []).find((r: any) => r.id.startsWith(String(id).trim().toLowerCase()))?.id as string | undefined;
  };
  switch (name) {
    case "search_notes": {
      const refs = input.reference ? parseRefs(input.reference) : null;
      if (input.reference && !refs) return `Couldn't read the reference "${input.reference}".`;
      const words = String(input.query ?? "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const tag = input.tag ? String(input.tag).toLowerCase().replace(/^#/, "") : "";
      const scored = g.notes.map((n) => {
        if (refs && !n.refs.some((r) => refs.some((x) => overlaps(r, x)))) return null;
        if (tag && !n.tags.some((t) => t.toLowerCase() === tag)) return null;
        const hay = `${n.title} ${n.body} ${n.tags.join(" ")}`.toLowerCase();
        const score = words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0);
        if (words.length && !score) return null;
        return { n, score };
      }).filter(Boolean).sort((a, b) => b!.score - a!.score).slice(0, 8) as { n: Note }[];
      if (!scored.length) return "No matching notes.";
      return scored.map(({ n }) => `### ${n.title || "Untitled"} [note ${short(n.id)}]\nReferences: ${refsText(n.refs) || "none"} · Tags: ${n.tags.join(", ") || "none"} · Updated ${n.updated_at.slice(0, 10)}\n${n.body.slice(0, 4000)}`).join("\n\n");
    }
    case "read_passage": {
      const refs = parseRefs(String(input.reference ?? ""));
      if (!refs) return `Couldn't read the reference "${input.reference}".`;
      const parts: string[] = [];
      let count = 0;
      for (const r of refs) {
        const { data } = await sb.from("bible_verses").select("id,text").gte("id", r.s).lte("id", r.e).order("id").limit(200 - count);
        count += data?.length ?? 0;
        parts.push(`${formatRange(r.s, r.e)}\n${(data ?? []).map((v: any) => { const s = splitId(v.id); return `${s.c}:${s.v} ${v.text.replace(/--/g, "—")}`; }).join("\n")}`);
        if (count >= 200) { parts.push("(truncated)"); break; }
      }
      return parts.join("\n\n");
    }
    case "get_commentary": {
      const refs = parseRefs(String(input.reference ?? ""));
      if (!refs) return `Couldn't read the reference "${input.reference}".`;
      return commentaryFor(refs[0], input.source);
    }
    case "set_reminder": {
      const refs = parseRefs(String(input.reference ?? ""));
      if (!refs) return `Couldn't read the reference "${input.reference}". Ask which passage they mean.`;
      const r = { s: Math.min(...refs.map((x) => x.s)), e: Math.max(...refs.map((x) => x.e)) };
      const { error } = await sb.from("ai_reminders").insert({ start_id: r.s, end_id: r.e, body: String(input.reminder), made_at_id: ctx.verse_id ?? null });
      if (error) return `Couldn't save the reminder: ${error.message}`;
      changed.add("reminders");
      return `Reminder set for ${formatRange(r.s, r.e)}.`;
    }
    case "list_reminders":
      return g.reminders.length ? g.reminders.map((r: any) => `[${short(r.id)}] ${formatRange(r.start_id, r.end_id)}: ${r.body}`).join("\n") : "No pending reminders.";
    case "complete_reminder": {
      const id = await byPrefix("ai_reminders", input.id);
      if (!id) return "No reminder with that id.";
      await sb.from("ai_reminders").update({ done_at: new Date().toISOString() }).eq("id", id);
      changed.add("reminders");
      return "Done.";
    }
    case "remember": {
      const { error } = await sb.from("ai_memories").insert({ body: String(input.text) });
      changed.add("memories");
      return error ? `Couldn't save: ${error.message}` : "Saved.";
    }
    case "forget": {
      const id = await byPrefix("ai_memories", input.id);
      if (!id) return "No memory with that id.";
      await sb.from("ai_memories").delete().eq("id", id);
      changed.add("memories");
      return "Forgotten.";
    }
    case "save_note": {
      const refs = input.references ? parseRefs(String(input.references)) : [];
      if (input.references && !refs) return `Couldn't read the references "${input.references}".`;
      const { error } = await sb.from("notes").insert({ id: crypto.randomUUID(), title: String(input.title), body: String(input.body), refs: refs ?? [],
        tags: Array.isArray(input.tags) ? input.tags.map(String) : [], revision: 1 });
      if (error) return `Couldn't save the note: ${error.message}`;
      changed.add("notes");
      return "Note saved.";
    }
  }
  return "Unknown tool.";
}

async function* sseEvents(res: Response) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
      if (data) { try { yield JSON.parse(data); } catch { /* ignore */ } }
    }
  }
}

// Notebook tags: a cheap model reads one page and suggests a few topical tags for finding it again.
const TAG_MODEL = Deno.env.get("ASSISTANT_TAG_MODEL") ?? "claude-haiku-5-5";
async function tagsFor(sb: SupabaseClient, key: string, page: string) {
  if (!page) return json({ error: "Bad request" }, 400);
  if (await overBudget(sb)) return json({ error: "Daily budget used." }, 429);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: TAG_MODEL, max_tokens: 200,
      system: "You tag a Christian's sermon-notes page so they can find it later. Reply with ONLY a JSON array of 3 to 8 short lowercase tags " +
        "(1-3 words each), most useful first: the main themes and doctrines, key people, and the Bible books most discussed. " +
        "No generic tags like \"sermon\", \"notes\", \"church\" or \"bible\".",
      messages: [{ role: "user", content: page.slice(0, 8000) }],
    }),
  });
  if (!res.ok) return json({ error: `Tagging failed (${res.status}).` }, 502);
  const d = await res.json();
  const text = (d.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  let tags: string[] = [];
  try { tags = JSON.parse(text.match(/\[[\s\S]*\]/)?.[0] ?? "[]"); } catch { /* leave empty */ }
  tags = [...new Set(tags.map((t) => String(t).toLowerCase().trim().slice(0, 32)).filter(Boolean))].slice(0, 8);
  const p = PRICES[TAG_MODEL] ?? PRICES["claude-haiku-5-5"];
  const u = d.usage ?? {};
  const usd = ((u.input_tokens ?? 0) * p[0] + (u.output_tokens ?? 0) * p[1]) / 1e6;
  await sb.rpc("ai_add_usage", { p_in: u.input_tokens ?? 0, p_out: u.output_tokens ?? 0, p_cr: 0, p_cw: 0, p_usd: usd });
  return json({ tags });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: isMember } = await sb.rpc("is_owner"); // true for anyone with a profile
  if (!isMember) return json({ error: "Not authorized." }, 403);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "The assistant isn't set up yet: add ANTHROPIC_API_KEY to the Supabase Edge Function secrets." }, 503);

  let body: { thread_id?: string; message?: string; context?: Ctx; mode?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const thread = String(body.thread_id ?? "");
  const message = String(body.message ?? "").trim().slice(0, 8000);
  const ctx: Ctx = body.context ?? {};
  if (body.mode === "tags") return tagsFor(sb, key, message);
  // Quick mode: one-off, concise, nothing saved to the conversation history.
  const quick = body.mode === "quick";
  if ((!quick && !/^[0-9a-f-]{36}$/.test(thread)) || !message) return json({ error: "Bad request" }, 400);

  const over = await overBudget(sb);
  if (over) return json({ error: over }, 429);

  const [g, hist] = await Promise.all([
    gather(sb, ctx),
    quick ? Promise.resolve({ data: [] as any[] }) : sb.from("ai_messages").select("role,body").eq("thread_id", thread).order("created_at", { ascending: false }).limit(24),
  ]);
  const history = (hist.data ?? []).reverse().map((m: any) => ({ role: m.role, content: m.body }));
  while (history.length && history[0].role !== "user") history.shift();
  if (!quick) await sb.from("ai_messages").insert({ thread_id: thread, role: "user", body: message, verse_id: ctx.verse_id ?? null });

  const system: any[] = systemBlocks(g, ctx);
  if (quick) system.push({ type: "text", text: QUICK_RULES });
  const tools = quick ? TOOLS.filter((t) => QUICK_TOOLS.has(t.name)) : TOOLS;
  const msgs: any[] = [...history, { role: "user", content: message }];
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      const changed = new Set<string>();
      let answer = "";
      const tot = { in: 0, out: 0, cr: 0, cw: 0 };
      try {
        for (let round = 0; round < 6; round++) {
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: MODEL, max_tokens: quick ? 900 : 2500, system, tools, messages: msgs, stream: true }),
          });
          if (!res.ok) {
            const t = await res.text();
            console.error("anthropic", res.status, t.slice(0, 500));
            send({ t: "error", d: res.status === 401 ? "The Anthropic API key was rejected. Check the ANTHROPIC_API_KEY secret." : res.status === 429 || res.status === 529 ? "Claude is busy right now. Try again in a moment." : "The assistant couldn't answer just now." });
            break;
          }
          const blocks: any[] = [];
          let stop = "";
          for await (const ev of sseEvents(res)) {
            if (ev.type === "message_start") {
              const u = ev.message?.usage ?? {};
              tot.in += u.input_tokens ?? 0; tot.cr += u.cache_read_input_tokens ?? 0; tot.cw += u.cache_creation_input_tokens ?? 0; tot.out += u.output_tokens ?? 0;
            } else if (ev.type === "content_block_start") {
              const b = ev.content_block;
              // Keep every block exactly as Claude sent it (thinking blocks must be returned with their
              // text and signature on the next turn of a tool loop).
              blocks[ev.index] = b.type === "tool_use" ? { ...b, _json: "" }
                : b.type === "thinking" ? { ...b, thinking: b.thinking ?? "", signature: b.signature ?? "" }
                : b.type === "text" ? { ...b, text: b.text ?? "" } : { ...b };
              if (b.type === "text" && answer && !answer.endsWith("\n\n")) { answer += "\n\n"; send({ t: "text", d: "\n\n" }); }
            } else if (ev.type === "content_block_delta") {
              const b = blocks[ev.index];
              if (ev.delta.type === "text_delta") { b.text += ev.delta.text; answer += ev.delta.text; send({ t: "text", d: ev.delta.text }); }
              else if (ev.delta.type === "input_json_delta") b._json += ev.delta.partial_json;
              else if (ev.delta.type === "thinking_delta") b.thinking += ev.delta.thinking;
              else if (ev.delta.type === "signature_delta") b.signature = (b.signature ?? "") + ev.delta.signature;
            } else if (ev.type === "message_delta") {
              stop = ev.delta?.stop_reason ?? stop;
              tot.out += ev.usage?.output_tokens ?? 0;
            } else if (ev.type === "error") {
              throw new Error(ev.error?.message ?? "stream error");
            }
          }
          const content = blocks.filter(Boolean).map((b) => {
            if (b.type === "tool_use") return { type: "tool_use", id: b.id, name: b.name, input: b._json ? JSON.parse(b._json) : {} };
            if (b.type === "text") return { type: "text", text: b.text };
            return b; // thinking / redacted_thinking: pass back unchanged
          }).filter((b) => b.type !== "text" || b.text);
          msgs.push({ role: "assistant", content });
          if (stop !== "tool_use") break;
          // Quick answers get pasted into notes: drop any "let me look that up" text written before a tool call.
          if (quick && answer) { answer = ""; send({ t: "reset" }); }
          const results = [];
          for (const b of content.filter((b: any) => b.type === "tool_use")) {
            send({ t: "tool", name: b.name, label: TOOL_LABEL[b.name] ?? b.name });
            let out: string;
            try { out = await runTool(sb, g, ctx, b.name, b.input, changed); } catch (e) { out = `Tool failed: ${(e as Error).message}`; }
            results.push({ type: "tool_result", tool_use_id: b.id, content: out.slice(0, 30000) });
          }
          msgs.push({ role: "user", content: results });
        }
      } catch (e) {
        console.error(e);
        send({ t: "error", d: "The connection to the assistant was interrupted." });
      }
      if (answer.trim() && !quick) await sb.from("ai_messages").insert({ thread_id: thread, role: "assistant", body: answer.trim(), verse_id: ctx.verse_id ?? null });
      const usd = (tot.in * price[0] + tot.out * price[1] + tot.cr * price[2] + tot.cw * price[3]) / 1e6;
      await sb.rpc("ai_add_usage", { p_in: tot.in, p_out: tot.out, p_cr: tot.cr, p_cw: tot.cw, p_usd: usd });
      send({ t: "done", changed: [...changed], usd: Math.round(usd * 10000) / 10000 });
      controller.close();
    },
  });
  return new Response(stream, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
});
