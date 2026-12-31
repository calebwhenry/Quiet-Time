import { greeting } from "./greeting";
import { allDocs, countComplete, dayOfVerse, getProgress, getTx, hasChallenge, loadProfile, sourceInfo, todayDay, versionOf, type Plan } from "./store";
import { versionInfo } from "./versions";
import { versesIn, verseIdsInRange, vid, BOOK_NAMES, splitId } from "./books";
import { gathered, orderOf, seasonOf } from "./retime";
import { h, syncBadge, themeToggle, fmtDate, addDays } from "./ui";
import { dawnStage, wordmark } from "./hero";
import { noteCard } from "./notes";
import SEGMENTS from "./data/segments.json";
import { loadStats, streaks, counts, localDay, type DayStat } from "./activity";
import { columnChart } from "./charts";
import { studyHref, isStudyOpen } from "./study";
import { figureFor, miniature } from "./memorize/figures";
import { isDim, loadMemory, tally } from "./memorize/state";
import "./challenges.css";

export const TOTAL_VERSES = 31086;

const SHORT: Record<string, string> = { "Genealogical Record": "Genealogy", "Sticky notes": "Notes" }; // on an iPad
function navLinks() {
  const cur = location.hash.split("?")[0];
  const study = (["bible", "notebook"] as const).map((p) =>
    h("a", { href: studyHref(p), "aria-current": isStudyOpen(p) ? "page" : null }, p === "bible" ? "Bible" : "Notebook"));
  const on = (href: string) => (cur === href || cur.startsWith(`${href}/`) ? "page" : null);
  // Transcribe and its plan belong to that challenge, so they're here only while it's active.
  return [...(hasChallenge() ? [h("a", { href: "#/write", "aria-current": on("#/write") }, "Transcribe")] : []),
    h("a", { href: "#/challenge", "aria-current": on("#/challenge") }, "Challenges"), ...study,
    ...[["#/map", "Map"], ["#/people", "Genealogical Record"], ["#/notes", "Sticky notes"], ...(hasChallenge() ? [["#/plan", "Plan"]] : []), ["#/settings", "Settings"]].map(([href, label]) =>
    h("a", { href, "aria-current": cur === href ? "page" : null, "aria-label": label },
      ...(SHORT[label] ? [h("span", { class: "nl" }, label), h("span", { class: "ns" }, SHORT[label])] : [label])))];
}

export function topbar() {
  return h("header", { class: "topbar" }, wordmark(),
    h("nav", { class: "links" }, ...navLinks()),
    h("div", { class: "row" }, syncBadge(), themeToggle()));
}

export function shell(root: HTMLElement, title: string, ...content: (Node | null)[]) {
  root.replaceChildren(
    topbar(),
    h("main", { class: "page rise" }, title ? h("h1", { class: "page-title" }, title) : null, ...content));
}

function arrow() {
  const s = h("span", { class: "arrow", "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return s;
}

async function planStage(plan: Plan, first: string, welcome: string) {
  const today = todayDay(plan);
  const day = Math.min(Math.max(today, 1), plan.days.length);
  const passages = plan.days[day - 1];
  const ids = passages.flatMap((p) => verseIdsInRange(p.start_id, p.end_id, versionOf(plan)));
  const tx = await getTx(ids);
  const doneToday = ids.filter((id) => ["complete", "unverified"].includes(tx.get(id)?.status ?? "")).length;
  const prog = await getProgress();
  const resume = prog.verse_id ? dayOfVerse(plan, prog.verse_id) : 0; // by verse: the dates may have been changed since
  const pct = (100 * doneToday) / ids.length;

  // Which season of the plan we're in, and why this New Testament book sits here.
  const segs = (plan.meta?.segments ?? SEGMENTS) as any[];
  let acc = 0, seg = segs[0];
  for (const s of segs) { if (day <= acc + s.days) { seg = s; break; } acc += s.days; }
  const part = seg ? seasonOf(seg) : null, season = part ? part.title + (part.with ? ` with ${part.with}` : "") : "";
  const why = part ? part.note.split(/(?<=\.)\s/)[0] : "", lines = gathered(passages), sides = orderOf(plan) === "harmony";

  const { stage, content } = dawnStage("stage-dash");
  if (plan.paused_on) {
    content.append(
      h("header", { class: "stage-nav" }, wordmark(), h("nav", { class: "glass pill-nav" }, ...navLinks(), syncBadge(), themeToggle())),
      h("div", { class: "stage-spacer" }),
      h("div", { class: "stage-bottom" }, h("div", { class: "stage-copy" },
        h("p", { class: "eyebrow rise d1" }, `Day ${day} of ${plan.days.length} · Paused since ${fmtDate(plan.paused_on)}`),
        h("h1", { class: "display rise d2" }, h("span", { class: "line" }, `${welcome}${first ? "," : "."}`), first ? h("span", { class: "line soft" }, `${first}.`) : null),
        h("div", { class: "cta-row rise d3" }, h("a", { class: "btn-light", href: studyHref("bible") }, "Open the Bible", arrow()),
          h("a", { class: "btn-glass glass", href: "#/write" }, "Resume writing")))));
    return stage;
  }
  const dateLabel = today < 1 ? `Begins ${fmtDate(plan.start_date)}` : fmtDate(addDays(plan.start_date, day - 1));
  content.append(
    h("header", { class: "stage-nav" }, wordmark(), h("nav", { class: "glass pill-nav" }, ...navLinks(), syncBadge(), themeToggle())),
    h("div", { class: "stage-spacer" }),
    h("div", { class: "stage-bottom" },
      h("div", { class: "stage-copy" },
        h("p", { class: "eyebrow rise d1" }, `${first ? `${welcome}, ${first} · ` : ""}Day ${day} of ${plan.days.length} · ${dateLabel}`),
        h("h1", { class: `display rise d2${lines.length > 3 ? " many" : ""}` },
          ...lines.map((p, i) => h("span", { class: (sides ? splitId(p.start_id).b > 39 : i % 2) ? "line soft" : "line" }, p.label))),
        // Phones read the passages (typing them out happens on the iPad and Mac).
        h("div", { class: "cta-row phone-only rise d3" },
          ...lines.map((p, i) => h("a", { class: i ? "btn-glass glass" : "btn-light", href: `#/study?p=bible&r=${p.start_id}` },
            `Read ${p.label}`, i ? null : arrow()))),
        h("div", { class: "cta-row desktop-only rise d3" },
          h("a", { class: "btn-light", href: "#/write" }, "Transcribe", arrow()),
          h("a", { class: "btn-glass glass", href: `#/day/${day}` }, doneToday ? "Continue today’s reading" : "Begin today’s reading"),
          resume && resume !== day ? h("a", { class: "btn-glass glass", href: `#/day/${resume}?v=${prog.verse_id}` }, `Resume Day ${resume}`) : null),
        h("div", { class: "today-progress desktop-only rise d4" },
          h("div", { class: "hair" }, h("span", { style: `width:${pct}%` })),
          h("span", {}, `${doneToday} of ${ids.length} verses today`))),
      seg ? h("aside", { class: "glass season rise d4" }, h("p", { class: "eyebrow" }, "This season"), h("p", { class: "season-title" }, season),
        h("p", { class: "season-why" }, why), h("a", { href: "#/plan" }, "The whole plan", arrow())) : null));
  return stage;
}

/** Home for someone who isn't writing out the Bible: a welcome, the Bible, and an invitation. */
function openStage(first: string, welcome: string) {
  const { stage, content } = dawnStage("stage-dash");
  content.append(
    h("header", { class: "stage-nav" }, wordmark(), h("nav", { class: "glass pill-nav" }, ...navLinks(), syncBadge(), themeToggle())),
    h("div", { class: "stage-spacer" }),
    h("div", { class: "stage-bottom" },
      h("div", { class: "stage-copy" },
        h("p", { class: "eyebrow rise d1" }, fmtDate(localDay())),
        h("h1", { class: "display rise d2" }, h("span", { class: "line" }, `${welcome}${first ? "," : "."}`), first ? h("span", { class: "line soft" }, `${first}.`) : null),
        h("div", { class: "cta-row rise d3" },
          h("a", { class: "btn-light", href: studyHref("bible") }, "Open the Bible", arrow()),
          h("a", { class: "btn-glass glass", href: "#/challenge" }, "Challenges"))),
      h("aside", { class: "glass season rise d4" }, h("p", { class: "season-title" }, "Take on a challenge"),
        h("p", { class: "season-why" }, "Learn a chapter by heart, one star at a time, or write out the whole Bible by your own hand."),
        h("a", { class: "season-cta", href: "#/challenge" }, "See the challenges", arrow()))));
  return stage;
}

export async function dashboard(root: HTMLElement, plan: Plan | null) {
  const me = await loadProfile();
  const first = me?.name.trim().split(/\s+/)[0] ?? "";
  const welcome = greeting(me?.birthday);
  const stage = plan ? await planStage(plan, first, welcome) : openStage(first, welcome);

  // For someone writing only the Gospels, what counts is the Gospels.
  const gospels = plan && orderOf(plan) === "gospels", scope = gospels ? "The four Gospels" : "The whole Bible";
  const all = gospels ? verseIdsInRange(vid(40, 1, 1), vid(43, 21, 25), versionOf(plan)).length : versesIn(versionOf(plan));
  const overall = h("section", { class: "tile" }, h("p", { class: "eyebrow" }, scope), h("p", { class: "big-num" }, "·"));
  countComplete(gospels ? [vid(40, 1, 1), vid(43, 21, 25)] : undefined).then((n) => {
    const v = n ?? 0;
    overall.replaceChildren(h("p", { class: "eyebrow" }, scope),
      h("p", { class: "big-num" }, `${((100 * v) / all).toFixed(v ? 1 : 0)}`, h("small", {}, "%")),
      h("div", { class: "hair dark" }, h("span", { style: `width:${(100 * v) / all}%` })),
      h("p", { class: "muted small" }, n == null ? "Offline right now" : `${v.toLocaleString()} of ${all.toLocaleString()} verses written and checked`));
  });

  const q = h("input", { type: "search", placeholder: "A word, a tag, or “Gen 1”", class: "search", "aria-label": "Search notes" });
  const notesTile = h("form", { class: "tile", onsubmit: (e: Event) => { e.preventDefault(); location.hash = `#/notes?q=${encodeURIComponent(q.value)}`; } },
    h("p", { class: "eyebrow" }, "Your notes"), q);
  const recent = (await allDocs("notes")).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3);
  if (recent.length) notesTile.append(h("div", { class: "note-list" }, ...recent.map((n) => noteCard(n, () => (location.hash = `#/notes?id=${n.id}`)))));
  else notesTile.append(h("p", { class: "muted small" }, "Reflections you write beside the text gather here, searchable by word, tag and passage."));

  const src = h("section", { class: "tile" }, h("p", { class: "eyebrow" }, "Source text"), h("p", { class: "tile-title" }, "·"));
  (plan && versionOf(plan) !== "niv84" ? Promise.resolve({ translation: versionInfo(versionOf(plan)).short, verse_count: all }) : sourceInfo()).then((s) => src.replaceChildren(h("p", { class: "eyebrow" }, "Source text"),
    h("p", { class: "tile-title" }, s ? s.translation : "Not imported"),
    h("p", { class: "muted small" }, s ? `${Number(s.verse_count).toLocaleString()} verses, every one checked as you type.` : "Type from your printed Bible for now.")));

  const rhythm = h("section", { class: "rhythm rise d4", "aria-label": "Your rhythm" });
  const band = await memorizeBand();
  root.replaceChildren(h("div", { class: "dash-wrap" }, stage, band,
    h("div", { class: "section-head" }, h("p", { class: "eyebrow" }, "Your rhythm")), rhythm,
    h("div", { class: "section-head" }, h("p", { class: "eyebrow" }, "Overview")),
    h("main", { class: `tiles rise d4${plan ? "" : " two"}` }, plan ? overall : null, notesTile, src)));
  renderRhythm(rhythm, plan && plan.start_date < localDay() ? plan.start_date : (me?.created_at ?? localDay()).slice(0, 10), !!plan);
}

/** The chapter being learned by heart: how much of its sky is lit, and what's next. */
async function memorizeBand(): Promise<HTMLElement | null> {
  const m = await loadMemory(), c = m.on && m.cur ? m.ch[m.cur] : null;
  if (!c) return null;
  const [b, n] = m.cur!.split("/").map(Number), t = tally(c), dim = new Set(c.v.flatMap((s, i) => (isDim(s) ? [i] : [])));
  return h("a", { class: "mem-band rise d4", href: "#/challenge/memorize" },
    h("span", { class: "mb-fig", html: miniature(figureFor(b, n, t.total), t.lit, dim) }),
    h("span", { class: "mb-say" }, h("strong", {}, `${b === 19 ? "Psalm" : BOOK_NAMES[b - 1]} ${n}`, c.x ? h("em", {}, " by heart") : null),
      h("span", {}, t.dim ? `${t.dim} ${t.dim === 1 ? "star is" : "stars are"} dimming. A minute or two brings ${t.dim === 1 ? "it" : "them"} back.` : c.x ? "Every star is bright." : t.lit ? `${t.lit} of ${t.total} stars lit.` : "Your first star is waiting.")),
    h("span", { class: "btn-light" }, t.dim ? "Rekindle" : c.x ? "Open" : t.lit ? "Light the next one" : "Begin", arrow()));
}

const minutes = (s: number) => Math.round(s / 60);
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);

async function renderRhythm(el: HTMLElement, planStart: string, writing: boolean) {
  const today = localDay();
  const d30 = new Date(); d30.setDate(d30.getDate() - 29);
  const from30 = localDay(d30);
  const from = planStart < from30 ? planStart : from30;
  el.replaceChildren(h("p", { class: "muted small" }, "Gathering your days…"));
  const rows = await loadStats(from);
  if (!rows?.length) { el.replaceChildren(h("p", { class: "muted small" }, "Your rhythm appears here once you’re online.")); return; }
  const last30 = rows.filter((r) => r.day >= from30 && r.day <= today);
  const t = rows[rows.length - 1];
  const s = streaks(rows);
  const sum = (f: (r: DayStat) => number) => rows.reduce((a, r) => a + f(r), 0);
  const totalMin = minutes(sum((r) => r.typing_seconds + r.notes_seconds));
  const totalWords = sum((r) => r.words);
  const activeDays = rows.filter(counts).length;

  const dots = h("div", { class: "streak-dots", "aria-hidden": "true" },
    ...rows.slice(-14).map((r, i, a) => h("span", { class: counts(r) ? "on" : i === a.length - 1 ? "now" : "" })));
  const streakTile = h("section", { class: "tile streak" },
    h("p", { class: "eyebrow" }, "Streak"),
    h("p", { class: "big-num" }, String(s.current), h("small", {}, s.current === 1 ? " day" : " days")),
    dots,
    h("p", { class: "muted small" }, s.todayDone ? (writing ? "Today is written." : "Today counts.") : s.current ? "Today keeps it going." : "Begin whenever you’re ready."),
    h("dl", { class: "totals" },
      h("div", {}, h("dt", {}, "Longest"), h("dd", {}, `${s.longest} ${s.longest === 1 ? "day" : "days"}`)),
      h("div", {}, h("dt", {}, "Days in the Word"), h("dd", {}, String(activeDays))),
      h("div", {}, h("dt", {}, "Time"), h("dd", {}, fmtMin(totalMin))),
      writing || totalWords ? h("div", {}, h("dt", {}, "Words written"), h("dd", {}, totalWords.toLocaleString())) : null));

  const time = columnChart({
    title: "Time in the Word", headline: fmtMin(minutes(t.typing_seconds + t.notes_seconds)),
    sub: `today · ${fmtMin(minutes(last30.reduce((a, r) => a + r.typing_seconds + r.notes_seconds, 0)))} in 30 days`,
    points: last30.map((r) => ({ day: r.day, value: minutes(r.typing_seconds + r.notes_seconds),
      tip: `${fmtMin(minutes(r.typing_seconds))} typing, ${fmtMin(minutes(r.notes_seconds))} notes` })),
    format: (v) => `${v} min`,
  });
  const words = columnChart({
    title: "Words written", headline: t.words.toLocaleString(),
    sub: `today · ${t.verses} ${t.verses === 1 ? "verse" : "verses"} checked`,
    points: last30.map((r) => ({ day: r.day, value: r.words, tip: `${r.words.toLocaleString()} words, ${r.verses} verses` })),
    format: (v) => v.toLocaleString(),
  });
  const notes = columnChart({
    title: "Sticky notes", headline: String(t.notes),
    sub: `today · ${last30.reduce((a, r) => a + r.notes, 0)} notes in 30 days`,
    points: last30.map((r) => ({ day: r.day, value: r.notes, tip: `${r.notes} ${r.notes === 1 ? "note" : "notes"}, ${r.note_words.toLocaleString()} words` })),
    format: (v) => String(v),
  });
  el.classList.toggle("three", !writing && !totalWords);
  el.replaceChildren(...[streakTile, time, writing || totalWords ? words : null, notes].filter((x) => !!x));
}
