// "Ask about David…" at the foot of a profile. The open profile travels with the question, so the assistant
// knows who is meant. Each person keeps their own conversation until the app is reloaded.
import { h } from "./ui";
import { askInThread, currentAssistantCtx, md } from "./assistant";
import { BOOK_NAMES, formatId, splitId } from "./books";

export interface BriefPerson {
  name: string; bio: string; aliases: string[]; group: string; setting?: string; sex: string; collective?: boolean;
  events?: [string, number[]][]; verses: number[];
}
export interface BriefKin { name: string; label: string; status: string; ref?: number }

/** The profile as plain text for the assistant (references only, never verse text). */
export function personBrief(p: BriefPerson, kin: BriefKin[], namesakes: number, verse?: number): string {
  const refs = (ids: number[]) => ids.map(formatId).join("; ");
  const v = p.verses;
  const keyRefs = [...new Set([...v.slice(0, 12), ...v.slice(-4)])];
  const books = [...new Set(v.map((id) => BOOK_NAMES[splitId(id).b - 1]))];
  const lines = [
    `Name: ${p.name}`,
    p.aliases.length ? `Also indexed as: ${p.aliases.join(", ")}` : "",
    `Who: ${p.bio}`,
    p.sex ? `Record type: ${p.sex}` : "",
    p.group ? `Tribe or affiliation: ${p.group}` : "",
    p.setting ? `Historical setting: ${p.setting}` : "",
    verse ? `Opened by clicking the name in ${formatId(verse)}` : "",
    namesakes ? `Note: ${namesakes} other ${namesakes === 1 ? "person in the Bible shares" : "people in the Bible share"} this name. This profile is only about the one described here.` : "",
    p.collective ? "Note: some occurrences mean the tribe or nation with this name." : "",
    v.length ? `Appears in ${v.length} indexed verse${v.length === 1 ? "" : "s"} (${books.join(", ")}), including ${refs(keyRefs)}` : "",
    ...(p.events ?? []).slice(0, 12).map(([t, r]) => `Life: ${t} (${refs(r.slice(0, 4))})`),
    ...kin.slice(0, 30).map((k) => `Family: ${k.label}: ${k.name} (${k.status}${k.ref ? `, ${formatId(k.ref)}` : ""})`),
    kin.length > 30 ? `Family: and ${kin.length - 30} more` : "",
  ];
  return lines.filter(Boolean).join("\n").slice(0, 5500);
}

/** What is actually sent. The profile is repeated now and then because the assistant only sees recent messages. */
export function withProfile(question: string, name: string, brief: string, turn: number): string {
  if (turn % 8) return question;
  return `I have ${name}'s profile open in the Genealogical Record, and my questions here are about this person ("he", "she" or "they" means ${name} unless I say otherwise). Keep answers short and cite passages. Family links marked "Inferred", "Check context" or "Disputed" are uncertain, so say so if you rely on one.

--- Profile ---
${brief}
--- End of profile ---

My question: ${question}`;
}

const SEND = `<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SPARK = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5Z" fill="currentColor"/></svg>`;

export interface PersonAsk { log: HTMLElement; bar: HTMLElement; started(): boolean }
const open = new Map<string, PersonAsk & { verse?: number }>();

export function personAsk(key: string, name: string, brief: () => string, verse?: number): PersonAsk {
  const known = open.get(key);
  if (known) { if (verse) known.verse = verse; return known; }
  const thread = crypto.randomUUID();
  let turn = 0, busy = false;
  const log = h("section", { class: "gr-chat", hidden: true, "aria-live": "polite", "aria-label": `Questions about ${name}` });
  const input = h("textarea", { class: "gr-ask-in", rows: "1", placeholder: `Ask about ${name}…`, "aria-label": `Ask the assistant about ${name}`, enterkeyhint: "send", autocomplete: "off" });
  const send = h("button", { class: "gr-ask-go", type: "button", "aria-label": "Send question", html: SEND });
  const bar = h("div", { class: "gr-ask" }, h("span", { class: "gr-ask-mark", html: SPARK }), input, send);
  const grow = () => { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 110)}px`; };
  const state: PersonAsk & { verse?: number } = { log, bar, verse, started: () => !log.hidden };
  open.set(key, state);

  async function ask() {
    const q = input.value.trim();
    if (!q || busy) return;
    busy = true; send.disabled = true;
    input.value = ""; grow();
    // On a touch screen, put the keyboard away so the answer has room.
    if (matchMedia("(pointer: coarse)").matches) input.blur();
    if (log.hidden) { log.hidden = false; log.append(h("h3", {}, `Questions about ${name}`)); }
    const mine = h("div", { class: "ai-msg user" }, q);
    const status = h("div", { class: "ai-status" }, h("span", { class: "ai-dots" }, h("i"), h("i"), h("i")), h("span", {}, "Thinking"));
    const out = h("div", { class: "ai-msg assistant streaming", hidden: true });
    log.append(mine, status, out);
    const settle = (fresh = false) => log.dispatchEvent(new CustomEvent("gr-asked", { bubbles: true, detail: { mine, fresh } }));
    settle(true);
    try {
      const { verse_id: _, passages: __, ...here } = currentAssistantCtx();
      const text = await askInThread(thread, withProfile(q, name, brief(), turn),
        { ...here, page: "Genealogical Record", ...(state.verse ? { verse_id: state.verse } : {}) }, {
          text: (acc) => { status.hidden = true; out.hidden = false; out.innerHTML = md(acc); settle(); },
          tool: (label) => { status.hidden = false; status.lastElementChild!.textContent = label; },
        });
      if (!text) throw new Error("No answer came back. Please try again.");
      turn++;
      out.innerHTML = md(text);
      settle();
    } catch (e: any) {
      if (!out.textContent) out.remove();
      log.append(h("div", { class: "ai-error" }, navigator.onLine ? e?.message ?? "Something went wrong." : "You’re offline. Questions need a connection."));
      if (!input.value) { input.value = q; grow(); }
    } finally {
      status.remove(); out.classList.remove("streaming");
      busy = false; send.disabled = false;
    }
  }
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void ask(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); input.blur(); }
  });
  send.addEventListener("click", () => void ask());
  return state;
}
