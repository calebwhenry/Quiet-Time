// The study assistant: a quiet button in the corner that opens a conversation with Claude, and reminders that
// step in when you reach the passage you asked about. The model runs in the `assistant` edge function.
import "./assistant.css";
import { h, ask } from "./ui";
import { isDesktop } from "./desktop";
import { sb } from "./supabase";
import { formatId, formatRange, splitId, vid, lastVerse, overlaps } from "./books";
import { pullDocs } from "./store";

export interface AssistantCtx { verse_id?: number; passages?: { s: number; e: number }[]; day?: number; page?: string }
interface Reminder { id: string; start_id: number; end_id: number; body: string; made_at_id: number | null; created_at: string }
interface Msg { role: "user" | "assistant"; body: string }

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/assistant`;
const THREAD_KEY = "qt-ai-thread";
const THREAD_CH_KEY = "qt-ai-thread-ch";   // the chapter a conversation began in
const chapterKey = () => (ctx.verse_id ? String(Math.floor(ctx.verse_id / 1000)) : "");
const SPARK = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5Z" fill="currentColor"/><path d="M18.5 15.5c.25 1.6 1.05 2.4 2.5 2.6-1.45.25-2.25 1.05-2.5 2.6-.25-1.55-1.05-2.35-2.5-2.6 1.45-.2 2.25-1 2.5-2.6Z" fill="currentColor" opacity=".55"/></svg>`;
const SEND = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// The Mac App Store asks that people agree before anything of theirs goes to an outside AI service. Asked once per person.
const agreedKey = () => `qt-ai-agreed:${localStorage.getItem("qt-user") ?? ""}`;
const agreed = () => !isDesktop || localStorage.getItem(agreedKey()) === "1";
async function agree(): Promise<boolean> {
  if (agreed()) return true;
  const yes = await ask("Your study companion is an AI that runs on an outside company’s service, not on this computer. When you ask something, Quiet Time sends that service your question, your name, what you’re reading or writing, your sticky notes, and your saved reminders and memories, so it can answer. It can be wrong; weigh what it says against Scripture.", { ok: "Continue", cancel: "Not now" });
  if (yes) localStorage.setItem(agreedKey(), "1");
  return yes;
}

let ctx: AssistantCtx = { page: "home" };
let mounted = false;
let reminders: Reminder[] = [];
const nudged = new Set<string>(); // reminders already shown this visit

let fab: HTMLButtonElement, panel: HTMLElement, log: HTMLElement, input: HTMLTextAreaElement, ctxChip: HTMLElement, sendBtn: HTMLButtonElement, nudgeEl: HTMLElement | null = null;
let busy = false;
let returnFocus: HTMLElement | null = null;
let view: "chat" | "reminders" | "memory" = "chat";
let body: HTMLElement;

const thread = () => {
  let t = localStorage.getItem(THREAD_KEY);
  if (!t) { t = crypto.randomUUID(); localStorage.setItem(THREAD_KEY, t); }
  return t;
};

/** Where the reader is. The workspace calls this as the active verse changes; pages call it with just `page`. */
export function setAssistantContext(c: AssistantCtx) {
  const prevCh = ctx.verse_id ? Math.floor(ctx.verse_id / 1000) : 0;
  ctx = c;
  if (!mounted) return;
  renderCtx();
  const ch = c.verse_id ? Math.floor(c.verse_id / 1000) : 0;
  if (ch && ch !== prevCh) checkReminders();
}

export function mountAssistant() {
  if (mounted) return;
  mounted = true;
  fab = h("button", { class: "ai-fab", type: "button", "aria-label": "Ask the study assistant", title: "Study assistant (⌥A)", html: SPARK, onclick: () => toggle() }) as HTMLButtonElement;
  ctxChip = h("span", { class: "ai-ctx" });
  const tabs = h("div", { class: "ai-tabs", role: "tablist" },
    ...(["chat", "reminders", "memory"] as const).map((v) => h("button", { type: "button", role: "tab", "data-v": v, "aria-selected": String(v === view), onclick: () => show(v) },
      v === "chat" ? "Ask" : v === "reminders" ? "Reminders" : "Remembered")));
  log = h("div", { class: "ai-log", "aria-live": "polite" });
  input = h("textarea", { class: "ai-input", rows: "1", placeholder: "Ask about this passage, or “remind me in Luke 1 to…”", "aria-label": "Message the assistant",
    autocomplete: "off", autocorrect: "on", spellcheck: true }) as HTMLTextAreaElement;
  sendBtn = h("button", { class: "ai-send", type: "button", "aria-label": "Send", html: SEND, onclick: () => send() }) as HTMLButtonElement;
  const composer = h("div", { class: "ai-composer" }, input, sendBtn);
  body = h("div", { class: "ai-body" }, log);
  panel = h("section", { class: "ai-panel chatting", role: "dialog", "aria-label": "Study assistant", hidden: true },
    h("header", { class: "ai-head" },
      h("div", { class: "ai-title" }, h("span", { class: "ai-mark", html: SPARK }), h("div", {}, h("h2", {}, "Study companion"), ctxChip)),
      h("button", { class: "ghost small ai-new", type: "button", title: "Start a new conversation", onclick: () => newThread() }, "New"),
      h("button", { class: "ghost small ai-x", type: "button", "aria-label": "Close", title: "Close (Esc)", onclick: () => toggle(false) }, "×")),
    tabs, body, composer);
  document.body.append(panel, fab);

  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggle(false); } });
  window.addEventListener("keydown", (e) => {
    if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === "KeyA") { e.preventDefault(); e.stopPropagation(); toggle(); }
  }, true);
  // Remember where the reader was working, so closing the panel puts the caret back there.
  document.addEventListener("focusin", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest(".ai-panel, .ai-nudge, .ai-fab")) returnFocus = t;
  });
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { fab.hidden = true; toggle(false); } else fab.hidden = false; });
  renderCtx();
  loadReminders().then(checkReminders);
}

function grow() { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; }

function renderCtx() {
  ctxChip.textContent = ctx.verse_id ? `Reading ${formatId(ctx.verse_id)}` : ctx.page && ctx.page !== "home" ? `On ${ctx.page}` : "Ready when you are";
}

function toggle(open = panel.hidden) {
  if (open === !panel.hidden) return;
  if (open) {
    hideNudge();
    panel.hidden = false;
    fab.classList.add("open");
    fab.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => panel.classList.add("in"));
    // Reading a different chapter from where this conversation began: open to a fresh page.
    const ch = chapterKey(), began = localStorage.getItem(THREAD_CH_KEY);
    if (ch && began && began !== ch && !busy) { freshThread(); view = "chat"; show("chat"); }
    else if (view === "chat") ensureThread(); else show(view);
    setTimeout(() => input.focus({ preventScroll: true }), 60);
  } else {
    panel.classList.remove("in");
    fab.classList.remove("open");
    fab.setAttribute("aria-expanded", "false");
    setTimeout(() => { if (!panel.classList.contains("in")) panel.hidden = true; }, 180);
    const back = returnFocus?.isConnected ? returnFocus : document.querySelector<HTMLElement>(".verse.active textarea");
    back?.focus({ preventScroll: true });
  }
}

function show(v: typeof view) {
  view = v;
  panel.querySelectorAll<HTMLElement>(".ai-tabs [role=tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.v === v)));
  panel.classList.toggle("chatting", v === "chat");
  if (v === "chat") { body.replaceChildren(log); scrollDown(); return; }
  const list = h("div", { class: "ai-list" }, h("p", { class: "muted small" }, "Loading…"));
  body.replaceChildren(list);
  if (v === "reminders") renderReminders(list); else renderMemories(list);
}

async function renderReminders(list: HTMLElement) {
  await loadReminders();
  if (!reminders.length) { list.replaceChildren(empty("No reminders yet.", "While reading, try “Remind me when I get to Luke 1 to compare this with Mary’s song.”")); return; }
  list.replaceChildren(...reminders.map((r) => h("article", { class: "ai-item" },
    h("p", { class: "ai-item-ref" }, formatRange(r.start_id, r.end_id), r.made_at_id ? h("span", { class: "muted" }, ` · from ${formatId(r.made_at_id)}`) : null),
    h("p", { class: "ai-item-body" }, r.body),
    h("div", { class: "ai-item-act" },
      h("button", { class: "ghost small", type: "button", onclick: async () => { await doneReminder(r.id); renderReminders(list); } }, "Done")))));
}
async function renderMemories(list: HTMLElement) {
  const { data } = await sb.from("ai_memories").select("id,body,created_at").order("created_at", { ascending: false });
  if (!data?.length) { list.replaceChildren(empty("Nothing remembered yet.", "Say “remember that…” and it will keep it for every conversation.")); return; }
  list.replaceChildren(...data.map((m: any) => h("article", { class: "ai-item" },
    h("p", { class: "ai-item-body" }, m.body),
    h("div", { class: "ai-item-act" }, h("span", { class: "muted small" }, new Date(m.created_at).toLocaleDateString()),
      h("button", { class: "ghost small", type: "button", onclick: async () => { await sb.from("ai_memories").delete().eq("id", m.id); renderMemories(list); } }, "Forget")))));
}
const empty = (a: string, b: string) => h("div", { class: "ai-empty" }, h("span", { class: "ai-empty-mark", html: SPARK }), h("p", {}, a), h("p", { class: "muted" }, b));

// ---------- conversation ----------
let threadP: Promise<void> | null = null;
const ensureThread = () => (threadP ??= loadThread());
async function loadThread() {
  log.replaceChildren();
  const { data } = await sb.from("ai_messages").select("role,body").eq("thread_id", thread()).order("created_at").limit(100);
  if (!data?.length) { log.append(welcome()); return; }
  for (const m of data as Msg[]) log.append(bubble(m.role, m.body));
  scrollDown();
}
function freshThread() {
  localStorage.setItem(THREAD_KEY, crypto.randomUUID());
  localStorage.removeItem(THREAD_CH_KEY);
  threadP = Promise.resolve();
  log.replaceChildren(welcome());
}
function newThread() {
  if (busy) return;
  freshThread();
  show("chat");
  input.focus();
}
function welcome() {
  const ideas = ctx.verse_id
    ? [`What’s the background of ${formatId(ctx.verse_id).replace(/:\d+$/, "")}?`, "Where else does this theme show up?", "What have I noted about this before?"]
    : ["What did I write about faith?", "What reminders do I have coming up?", "Help me outline a lesson on Psalm 23"];
  return h("div", { class: "ai-welcome" },
    h("span", { class: "ai-empty-mark", html: SPARK }),
    h("p", { class: "ai-welcome-h" }, "Ask anything about what you’re reading."),
    h("p", { class: "muted" }, "I can see your notes and where you are, draw on classic commentaries, and set reminders for passages ahead."),
    h("div", { class: "ai-ideas" }, ...ideas.map((q) => h("button", { class: "ai-idea", type: "button", onclick: () => { input.value = q; send(); } }, q))));
}
function bubble(role: string, text: string) {
  const el = h("div", { class: `ai-msg ${role}` });
  if (role === "assistant") el.innerHTML = md(text); else el.textContent = text;
  return el;
}
const scrollDown = () => requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; });

export async function askAssistant(text: string) {
  toggle(true);
  show("chat");
  await ensureThread();
  input.value = text;
  send();
}

async function send() {
  const text = input.value.trim();
  if (!text || busy || !(await agree()) || busy) return;
  busy = true;
  if (!localStorage.getItem(THREAD_CH_KEY) && chapterKey()) localStorage.setItem(THREAD_CH_KEY, chapterKey());
  sendBtn.disabled = true;
  input.value = ""; grow();
  log.querySelector(".ai-welcome")?.remove();
  log.append(bubble("user", text));
  const out = h("div", { class: "ai-msg assistant streaming" });
  const status = h("div", { class: "ai-status" }, h("span", { class: "ai-dots" }, h("i"), h("i"), h("i")), h("span", {}, "Thinking"));
  log.append(status, out);
  scrollDown();
  let acc = "";
  let raf = 0;
  const paint = () => { raf = 0; out.innerHTML = md(acc); if (body.scrollHeight - body.scrollTop - body.clientHeight < 120) body.scrollTop = body.scrollHeight; };
  try {
    const { data: s } = await sb.auth.getSession();
    const res = await fetch(FN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ thread_id: thread(), message: text, context: ctx }),
    });
    if (!res.ok || !res.body) {
      let msg = "The assistant isn’t reachable right now.";
      try { msg = (await res.json()).error ?? msg; } catch { /* keep default */ }
      throw new Error(msg);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, i).replace(/^data:\s*/, ""); buf = buf.slice(i + 2);
        let ev: any;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.t === "text") { acc += ev.d; status.hidden = true; if (!raf) raf = requestAnimationFrame(paint); }
        else if (ev.t === "tool") { status.hidden = false; status.lastElementChild!.textContent = ev.label; }
        else if (ev.t === "error") throw new Error(ev.d);
        else if (ev.t === "done") onChanged(ev.changed ?? []);
      }
    }
  } catch (e: any) {
    log.append(h("div", { class: "ai-error" }, e?.message ?? "Something went wrong."));
  } finally {
    cancelAnimationFrame(raf);
    status.remove();
    if (acc) { out.innerHTML = md(acc); out.classList.remove("streaming"); } else out.remove();
    busy = false;
    sendBtn.disabled = false;
    scrollDown();
    if (!panel.hidden) input.focus({ preventScroll: true });
  }
}

interface StreamOn { text(acc: string): void; tool(label: string): void }
/** Sends one request and streams the answer through `on`; resolves with the full text. */
async function streamAnswer(payload: object, on: StreamOn, signal?: AbortSignal): Promise<string> {
  if (!(await agree())) throw new Error("The study companion is off until you agree to use it.");
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(FN_URL, {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    let msg = "The assistant isn’t reachable right now.";
    try { msg = (await res.json()).error ?? msg; } catch { /* keep */ }
    throw new Error(msg);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "", acc = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data:\s*/, ""); buf = buf.slice(i + 2);
      let ev: any;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev.t === "text") { acc += ev.d; on.text(acc); }
      else if (ev.t === "reset") { acc = ""; on.text(acc); }
      else if (ev.t === "tool") on.tool(ev.label);
      else if (ev.t === "error") throw new Error(ev.d);
      else if (ev.t === "done") onChanged(ev.changed ?? []);
    }
  }
  return acc.trim();
}
/** A one-off question (no history kept). Streams text through onText; resolves with the full answer. */
export const askQuick = (message: string, context: AssistantCtx & { notebook?: Record<string, string> }, on: StreamOn, signal?: AbortSignal) =>
  streamAnswer({ mode: "quick", message, context }, on, signal);
/** A question in its own conversation, separate from the study companion's. Follow-ups are remembered. */
export const askInThread = (thread_id: string, message: string, context: AssistantCtx, on: StreamOn) =>
  streamAnswer({ thread_id, message, context }, on);
/** A handful of topical tags for a notebook page (generated behind the scenes; nothing is kept server-side). */
export async function suggestTags(title: string, body: string): Promise<string[]> {
  if (!agreed()) return []; // happens quietly in the background, so it never asks
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(FN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ mode: "tags", message: `Title: ${title || "(untitled)"}\n\n${body}`.slice(0, 12000) }),
  });
  if (!res.ok) throw new Error(`tags ${res.status}`);
  const d = await res.json();
  return Array.isArray(d.tags) ? d.tags.map((t: unknown) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 8) : [];
}
/** Markdown answer → plain note text. */
export const plainText = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1$2").replace(/`([^`]+)`/g, "$1").replace(/^#{1,4}\s+/gm, "").trim();
export function currentAssistantCtx() { return ctx; }

function onChanged(what: string[]) {
  if (what.includes("reminders")) loadReminders();
  if (what.includes("notes")) pullDocs("notes").then(() => window.dispatchEvent(new CustomEvent("qt-docs-changed"))).catch(() => {});
}

// ---------- reminders that step in ----------
async function loadReminders() {
  const { data, error } = await sb.from("ai_reminders").select("id,start_id,end_id,body,made_at_id,created_at").is("done_at", null).order("start_id");
  if (!error) reminders = (data ?? []) as Reminder[];
}
async function doneReminder(id: string) {
  await sb.from("ai_reminders").update({ done_at: new Date().toISOString() }).eq("id", id);
  reminders = reminders.filter((r) => r.id !== id);
}
function checkReminders() {
  if (!ctx.verse_id) return;
  const { b, c } = splitId(ctx.verse_id);
  const here = { s: vid(b, c, 1), e: vid(b, c, lastVerse(b, c)) };
  const due = reminders.filter((r) => !nudged.has(r.id) && overlaps({ s: r.start_id, e: r.end_id }, here));
  if (due.length) nudge(due);
}
function hideNudge() { nudgeEl?.remove(); nudgeEl = null; fab.classList.remove("calling"); }
function nudge(due: Reminder[]) {
  hideNudge();
  if (!panel.hidden) { /* panel already open: still mark it, show inline */ }
  for (const r of due) nudged.add(r.id);
  sb.from("ai_reminders").update({ shown_at: new Date().toISOString() }).in("id", due.map((r) => r.id)).then(() => {});
  const r = due[0];
  const more = due.length - 1;
  nudgeEl = h("aside", { class: "ai-nudge", role: "status" },
    h("div", { class: "ai-nudge-top" }, h("span", { class: "ai-mark", html: SPARK }),
      h("span", { class: "ai-nudge-eyebrow" }, `You asked me to remind you here`),
      h("button", { class: "ghost small ai-x", type: "button", "aria-label": "Dismiss for now", title: "Later", onclick: () => hideNudge() }, "×")),
    h("p", { class: "ai-nudge-body" }, r.body),
    h("p", { class: "ai-nudge-meta" }, `${formatRange(r.start_id, r.end_id)}${r.made_at_id ? ` · noted while reading ${formatId(r.made_at_id)}` : ""}${more ? ` · ${more} more` : ""}`),
    h("div", { class: "ai-nudge-act" },
      h("button", { class: "primary small", type: "button", onclick: () => { hideNudge(); askAssistant(`Let’s explore this reminder now (set at ${r.made_at_id ? formatId(r.made_at_id) : "an earlier passage"}): ${r.body}`); } }, "Explore it with me"),
      h("button", { class: "ghost small", type: "button", onclick: async () => { await doneReminder(r.id); hideNudge(); } }, "Mark done"),
      more ? h("button", { class: "ghost small", type: "button", onclick: () => { toggle(true); show("reminders"); } }, "See all") : null));
  document.body.append(nudgeEl);
  fab.classList.add("calling");
}

// ---------- tiny, safe markdown ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>");
}
export function md(src: string): string {
  const lines = src.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flush(); close(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flush(); close(); out.push(`<h4>${inline(m[2])}</h4>`); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flush(); if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flush(); if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if (list) close();
    para.push(line.trim());
  }
  flush(); close();
  return out.join("");
}
