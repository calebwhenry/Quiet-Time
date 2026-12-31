// Challenges: take on any, all or none, whenever. Each card says plainly whether that challenge is active.
// To add one: give it an entry here with `open`, its own pages, and a row in the `challenges` table when it's taken.
import { loadDays } from "./progress";
import { allTx, pauseChallenge, pullAllTx, stopChallenge, todayDay, type Plan } from "./store";
import { gathered, orderOf, PLANS } from "./retime";
import { h, ask, choose, fmtDate } from "./ui";
import { loadFonts } from "./interlinear";
import { BOOK_NAMES } from "./books";
import { figureFor, miniature } from "./memorize/figures";
import { isDim, loadMemory, setOn, tally } from "./memorize/state";
import "./challenges.css";

type Status = "active" | "paused" | "idle" | "soon";
const LABEL: Record<Status, string> = { active: "Active", paused: "Paused", idle: "Not active", soon: "Coming soon" };
const TICK = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3.6 8.4l2.9 2.9 5.9-6.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const DAY = { month: "long", day: "numeric", year: "numeric" } as const;
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** Each challenge's own picture: lines being written, two words in their own scripts, a verse being taken to heart. */
const art = {
  transcribe: () => h("div", { class: "cx-art cx-lines", "aria-hidden": "true" }, ...[88, 97, 82, 93, 46].map((w, i) => h("i", { style: `--w:${w}%;--i:${i}` }))),
  greek: () => h("div", { class: "cx-art cx-word", "aria-hidden": "true", lang: "grc" }, "λόγος"),
  hebrew: () => h("div", { class: "cx-art cx-word", "aria-hidden": "true", lang: "hbo", dir: "rtl" }, "דָּבָר"),
  memorize: () => h("div", { class: "cx-art cx-heart", "aria-hidden": "true" }, ..."The Lord is my shepherd".split(" ").map((w, i) => h("span", { style: `--i:${i}` }, `${w} `))),
};

const OFFLINE = "That couldn’t be changed. Check your connection and try again.";
/** Stopping erases everything written, so it says so plainly, offers a pause first, and asks once more. */
async function stopTranscribing(paused: boolean, problem: (s: string) => void) {
  const n = (await allTx()).filter((r) => r.typed.trim()).length, all = n > 1 ? `all ${n.toLocaleString()} verses you’ve written` : "everything you’ve written";
  const answer = await choose("Stop this challenge?", `Stopping permanently deletes ${all}, along with your progress, on every device. This cannot be undone.${paused ? "" : " If you only need a break, pause it instead: your writing is kept and your dates wait for you."}`,
    [...(paused ? [] : [{ value: "pause" as const, label: "Pause instead", cls: "primary" }]), { value: "stop" as const, label: "Stop and erase my writing", cls: "danger-text" }]);
  try {
    if (answer === "pause") await pauseChallenge(true);
    else if (answer === "stop" && (n === 0 || await ask(`Erase ${all}? They will be lost for good, and no one can bring them back.`, { ok: "Erase everything", cancel: "Keep my writing", danger: true }))) await stopChallenge();
  } catch { problem(OFFLINE); }
}
export async function resumeTranscribing(problem: (s: string) => void) { try { await pauseChallenge(false); } catch { problem(OFFLINE); } }

/** In place of the writing while the challenge rests. */
export function pausedPage(root: HTMLElement, topbar: HTMLElement, plan: Plan) {
  const msg = h("p", { class: "form-msg", role: "alert" }), day = Math.min(Math.max(todayDay(plan), 1), plan.days.length);
  root.replaceChildren(topbar, h("main", { class: "cx-paused" },
    h("p", { class: "eyebrow" }, `Paused since ${fmtDate(plan.paused_on!, { month: "long", day: "numeric" })}`),
    h("h1", { class: "page-title" }, "Your writing is resting."),
    h("p", {}, `Everything is as you left it, at Day ${day} of ${plan.days.length}: ${gathered(plan.days[day - 1]).map((p) => p.label).join(", ")}. When you resume, your dates move on by as long as you were away.`),
    h("div", { class: "cx-go" }, h("button", { type: "button", class: "primary", onclick: () => resumeTranscribing((s) => { msg.textContent = s; }) }, "Resume"),
      h("a", { class: "button ghost", href: "#/challenge" }, "Challenges")), msg));
}

export async function challengesPage(root: HTMLElement, topbar: HTMLElement, plan: Plan | null) {
  loadFonts(); // for the Greek and Hebrew words
  const msg = h("p", { class: "form-msg", role: "alert" });
  function card(kind: keyof typeof art, title: string, about: string, status: Status, ...rest: (Node | null)[]) {
    return h("section", { class: `cx is-${status}`, "data-kind": kind, "aria-labelledby": `cx-${kind}` },
      h("p", { class: "cx-status" }, status === "active" ? h("span", { html: TICK }) : null, LABEL[status]),
      art[kind](), h("h2", { id: `cx-${kind}` }, title), h("p", { class: "cx-about" }, about), ...rest);
  }

  // ---------- Transcribe the Bible ----------
  const bar = h("span", {}), where = h("p", { class: "cx-where" }, " ");
  const problem = (s: string) => { msg.textContent = s; };
  const paused = !!plan?.paused_on;
  const transcribe = plan
    ? card("transcribe", "Transcribe the Bible", paused ? `Resting since ${fmtDate(plan.paused_on!, DAY)}. When you resume, your dates move on by as long as you were away.`
        : `Every verse, typed by your own hand. ${PLANS.find((p) => p.id === orderOf(plan))!.name}${orderOf(plan) === "gospels" ? "" : " plan"}, ${fmtDate(plan.start_date, DAY)} to ${fmtDate(plan.end_date, DAY)}.`, paused ? "paused" : "active",
        h("div", { class: "cx-bar" }, bar), where,
        h("div", { class: "cx-go" }, ...(paused
          ? [h("button", { type: "button", class: "primary", onclick: () => { problem(""); resumeTranscribing(problem); } }, "Resume")]
          : [h("a", { class: "button primary", href: "#/write" }, "Open"), h("a", { class: "button", href: "#/challenge/transcribe" }, "Change my dates"),
            h("button", { type: "button", onclick: async () => { problem(""); try { await pauseChallenge(true); } catch { problem(OFFLINE); } } }, "Pause")]),
          h("button", { type: "button", class: "ghost", onclick: () => { problem(""); stopTranscribing(paused, problem); } }, "Stop")))
    : card("transcribe", "Transcribe the Bible", "Write out all 66 books, or just the four Gospels, by your own hand, a few chapters a day, over as long as you choose.", "idle",
        h("div", { class: "cx-go" }, h("a", { class: "button primary", href: "#/challenge/transcribe" }, "Take this challenge")));

  // ---------- Memorize a chapter ----------
  const mem = await loadMemory(), cur = mem.on && mem.cur ? mem.ch[mem.cur] : null;
  function memorize() {
    if (!cur) return card("memorize", "Memorize a chapter", "Take one chapter of the Bible to heart, word for word. Every verse you learn lights a star.", "idle",
      h("div", { class: "cx-go" }, h("a", { class: "button primary", href: "#/challenge/memorize" }, "Take this challenge")));
    const [b, c] = mem.cur!.split("/").map(Number), t = tally(cur), name = `${b === 19 ? "Psalm" : BOOK_NAMES[b - 1]} ${c}`;
    const el = card("memorize", "Memorize a chapter", cur.x ? `You know ${name} by heart.` : `You’re learning ${name}.`, "active",
      h("div", { class: "cx-bar" }, h("span", { style: `width:${(100 * t.lit) / t.total}%` })),
      h("p", { class: "cx-where" }, `${t.lit} of ${t.total} stars lit${t.dim ? ` · ${t.dim} dimming` : ""}`),
      h("div", { class: "cx-go" }, h("a", { class: "button primary", href: "#/challenge/memorize" }, "Open"),
        h("a", { class: "button", href: "#/challenge/memorize/choose" }, "Change chapter"),
        h("button", { type: "button", class: "ghost", onclick: async () => {
          if (!(await ask("Stop memorizing? Your stars are kept, and you can take it up again whenever you like.", { ok: "Stop this challenge", danger: true }))) return;
          await setOn(false); window.dispatchEvent(new CustomEvent("qt-challenge"));
        } }, "Stop")));
    el.querySelector(".cx-art")!.replaceWith(h("div", { class: "cx-art cx-sky", html: miniature(figureFor(b, c, t.total), t.lit, new Set(cur.v.flatMap((s, i) => (isDim(s) ? [i] : [])))) }));
    return el;
  }

  root.replaceChildren(topbar, h("main", { class: "cxs" },
    h("header", { class: "cxs-top" }, h("h1", { class: "page-title" }, "Challenges"), h("p", {}, "Take on one, several, or none at all. Start whenever you like.")), msg,
    h("div", { class: "cx-grid" }, transcribe, memorize(),
      card("greek", "Learn Greek", "Read the New Testament in the language it was written in.", "soon"),
      card("hebrew", "Learn Hebrew", "Read the Old Testament in the language it was written in.", "soon"))));

  if (!plan) return;
  const paint = async () => {
    const { pace } = await loadDays(plan), total = plan.days.length;
    bar.style.width = `${(100 * pace.written) / total}%`;
    where.textContent = `${pace.written} of ${total} days written · ${paused ? "paused" : pace.next === null ? "finished" : pace.diff > 0 ? `${days(pace.diff)} ahead` : pace.diff < 0 ? `${days(-pace.diff)} behind` : "on schedule"}`;
  };
  await paint();
  pullAllTx().then((changed) => { if (changed && where.isConnected) paint(); }).catch(() => { /* offline: what's on this device stands */ });
}
