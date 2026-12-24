// Challenges: take on any, all or none, whenever. Each card says plainly whether that challenge is active.
// To add one: give it an entry here with `open`, its own pages, and a row in the `challenges` table when it's taken.
import { loadDays } from "./progress";
import { leaveChallenge, pullAllTx, type Plan } from "./store";
import { h, ask, fmtDate } from "./ui";
import { loadFonts } from "./interlinear";
import { BOOK_NAMES } from "./books";
import { figureFor, miniature } from "./memorize/figures";
import { isDim, loadMemory, setOn, tally } from "./memorize/state";
import "./challenges.css";

type Status = "active" | "idle" | "soon";
const LABEL: Record<Status, string> = { active: "Active", idle: "Not active", soon: "Coming soon" };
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
  const transcribe = plan
    ? card("transcribe", "Transcribe the Bible", `Every verse, typed by your own hand. ${fmtDate(plan.start_date, DAY)} to ${fmtDate(plan.end_date, DAY)}.`, "active",
        h("div", { class: "cx-bar" }, bar), where,
        h("div", { class: "cx-go" }, h("a", { class: "button primary", href: "#/write" }, "Open"),
          h("a", { class: "button", href: "#/challenge/transcribe" }, "Change my dates"),
          h("button", { type: "button", class: "ghost", onclick: async () => {
            if (!(await ask("Stop transcribing? Everything you’ve written is kept, and you can take it up again whenever you like.", { ok: "Stop this challenge", danger: true }))) return;
            msg.textContent = "";
            try { await leaveChallenge(); } catch { msg.textContent = "That couldn’t be changed. Check your connection and try again."; }
          } }, "Stop")))
    : card("transcribe", "Transcribe the Bible", "Write out all 66 books by your own hand, a few chapters a day, over as long as you choose.", "idle",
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
    h("header", { class: "cxs-top" }, h("h1", { class: "page-title" }, "Challenges"), h("p", {}, "Take on one, several, or none at all. Start or stop whenever you like.")), msg,
    h("div", { class: "cx-grid" }, transcribe, memorize(),
      card("greek", "Learn Greek", "Read the New Testament in the language it was written in.", "soon"),
      card("hebrew", "Learn Hebrew", "Read the Old Testament in the language it was written in.", "soon"))));

  if (!plan) return;
  const paint = async () => {
    const { pace } = await loadDays(plan), total = plan.days.length;
    bar.style.width = `${(100 * pace.written) / total}%`;
    where.textContent = `${pace.written} of ${total} days written · ${pace.next === null ? "finished" : pace.diff > 0 ? `${days(pace.diff)} ahead` : pace.diff < 0 ? `${days(-pace.diff)} behind` : "on schedule"}`;
  };
  await paint();
  pullAllTx().then((changed) => { if (changed && where.isConnected) paint(); }).catch(() => { /* offline: what's on this device stands */ });
}
