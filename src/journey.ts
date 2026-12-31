// Transcribe: every day of the challenge as circles. A circle opens into that day's writing, and the writing closes back into it.
import { loadDays, type DayState, type Pace } from "./progress";
import { pullAllTx, type Plan } from "./store";
import { gathered, orderOf, seasonOf } from "./retime";
import { h, addDays, fmtDate } from "./ui";
import { isPhone } from "./mobile";
import SEGMENTS from "./data/segments.json";
import "./journey.css";

const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.8 12.6l3.5 3.5 7-7.6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const WARN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="tri" d="M12 4.6 20.2 18.6H3.8z" stroke-width="2.2" stroke-linejoin="round"/><path class="bang" d="M12 9.6v4.2M12 16.3v.1" fill="none" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ring = (share: number) => `<svg class="jd-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" pathLength="100" stroke-dasharray="${Math.max(3, share * 100)} 100"/></svg>`;
const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function headline(p: Pace, gospels: boolean, today: number): (Node | string)[] {
  if (today < 1 && !p.written) return ["You begin in ", h("em", {}, n(1 - today, "day"))];
  if (p.next === null) return ["You’ve written the ", h("em", {}, gospels ? "four Gospels" : "whole Bible"), "!"];
  if (p.diff > 0) return ["You are ", h("em", {}, n(p.diff, "day")), " ahead!"];
  if (p.diff < 0) return ["You are ", h("em", {}, n(-p.diff, "day")), " behind"];
  return ["You are ", h("em", {}, "on schedule"), "!"];
}

/** `from`: the day just closed, so the page opens where he left it. */
export async function journeyPage(root: HTMLElement, plan: Plan, top: HTMLElement, from?: number) {
  const total = plan.days.length;
  const dateOf = (d: number, o?: Intl.DateTimeFormatOptions) => fmtDate(addDays(plan.start_date, d - 1), o);
  let data = await loadDays(plan);

  // ---------- the days ----------
  const cells: HTMLAnchorElement[] = plan.days.map((_, i) => h("a", { class: "jd", href: `#/day/${i + 1}`, "data-day": String(i + 1) },
    h("span", { class: "jd-c" }), h("span", { class: "jd-l" }, `Day ${i + 1}`)));
  function paintCell(i: number) {
    const a = cells[i], s: DayState = data.days[i], d = i + 1;
    const today = d === data.today, next = d === data.pace.next;
    a.className = `jd is-${s.state}${today ? " is-today" : ""}${next ? " is-next" : ""}`;
    const c = a.firstElementChild as HTMLElement;
    c.innerHTML = s.state === "done" ? CHECK : s.state === "warn" ? WARN : s.state === "part" ? ring(s.share) : "";
    // A day with something to fix opens right at it.
    a.setAttribute("href", `#/day/${d}${s.problems.length ? `?v=${s.problems[0]}` : ""}`);
    a.querySelector(".jd-tag")?.remove();
    if (today || next) a.append(h("span", { class: "jd-tag" }, today && next ? "Today · next" : today ? "Today" : "Next"));
    const state = s.state === "done" ? "written" : s.state === "warn" ? `${n(s.problems.length, "verse")} to fix` : s.state === "part" ? `${Math.round(s.share * 100)}% written` : "not started";
    a.setAttribute("aria-label", `Day ${d}, ${dateOf(d)}. ${gathered(plan.days[i]).map((p) => p.label).join(" and ")}. ${state}${today ? ". Today" : ""}${next ? ". Next to write" : ""}`);
  }
  const days = h("div", { class: "j-days" });
  let at = 0;
  for (const s of (plan.meta?.segments ?? SEGMENTS) as any[]) {
    const mine = cells.slice(at, at + s.days), season = seasonOf(s);
    if (!mine.length) break;
    const M = { month: "short", day: "numeric" } as const;
    days.append(h("section", { class: "j-seg" },
      h("header", {}, h("h2", {}, season.title, season.with ? h("i", {}, ` with ${season.with}`) : null),
        h("span", {}, `${dateOf(at + 1, M)} – ${dateOf(at + mine.length, M)}`)),
      h("div", { class: "j-grid" }, ...mine)));
    at += s.days;
  }

  // ---------- where he stands ----------
  const side = h("aside", { class: "j-side" });
  function paintSide() {
    const { pace, today, days: st } = data;
    const fix = st.flatMap((s, i) => (s.state === "warn" ? [i + 1] : []));
    const plus = pace.finish ? pace.finish - total : 0;
    let k = 0;
    side.replaceChildren(...[
      h("p", { class: "eyebrow" }, today < 1 ? `Begins ${dateOf(1)}` : today > total ? "The last day has passed" : `Day ${today} · ${dateOf(today)}`),
      h("h1", { class: "j-head" }, ...headline(pace, orderOf(plan) === "gospels", today)),
      h("p", { class: "j-proj" }, ...(pace.next === null ? ["Every day is written."]
        : pace.finish ? ["You are projected to finish on ", h("strong", {}, dateOf(pace.finish, { month: "long", day: "numeric", year: "numeric" })), "."]
        : ["Write your first day to see when you’re projected to finish."])),
      pace.finish ? h("p", { class: "j-note" }, `At your average pace so far${plus ? `, ${n(Math.abs(plus), "day")} ${plus < 0 ? "early" : "after the plan ends"}` : ", right on the plan’s last day"}.`) : null,
      h("div", { class: "j-bar", role: "img", "aria-label": `${pace.written} of ${total} days written` }, h("span", { style: `width:${(100 * pace.written) / total}%` })),
      h("p", { class: "j-count" }, `${pace.written} of ${total} days written`),
      pace.next ? h("a", { class: "button primary j-go", href: `#/day/${pace.next}`, onclick: (e: MouseEvent) => open(e, pace.next!) }, `${st[pace.next - 1].share ? "Continue" : "Begin"} Day ${pace.next}`) : null,
      h("div", { class: "j-links" }, h("a", { class: "j-dates", href: "#/challenge/transcribe" }, "Change my dates"),
        h("a", { class: "j-dates", href: "#/challenge" }, "Pause or stop"), h("a", { class: "j-dates", href: "#/plan" }, "Reading plan")),
      fix.length ? h("button", { class: "j-fix", type: "button", onclick: () => { const d = fix[k++ % fix.length]; center(d, true); nudge(cells[d - 1]); } },
        h("span", { class: "j-fix-ic", html: WARN }), fix.length === 1 ? `Day ${fix[0]} has a mistake to fix` : `${fix.length} days have a mistake to fix`) : null].filter((x) => !!x));
  }

  const main = h("main", { class: "journey" }, side, days);
  const paint = () => { cells.forEach((_, i) => paintCell(i)); paintSide(); };
  paint();
  root.replaceChildren(top, main);
  root.classList.add("fill-root");

  // ---------- scrolling ----------
  function center(d: number, smooth: boolean, off = 0) {
    const s = days, r = cells[d - 1].getBoundingClientRect(), b = s.getBoundingClientRect();
    s.scrollTo({ top: s.scrollTop + r.top - b.top - (b.height - r.height) / 2 + off, behavior: smooth && !reduced() ? "smooth" : "auto" });
  }
  const seen = (d: number) => { const r = cells[d - 1].getBoundingClientRect(), b = days.getBoundingClientRect(); return r.top > b.top + 20 && r.bottom < b.bottom - 20; };
  const nudge = (el: HTMLElement) => { if (!reduced()) el.firstElementChild!.animate([{ transform: "none" }, { transform: "scale(1.16)" }, { transform: "none" }], { duration: 520, delay: 350, easing: "ease-in-out" }); };
  const goal = data.pace.next ?? total;
  if (from) center(from, false);
  else { center(goal, false, -260); requestAnimationFrame(() => center(goal, true)); }

  // ---------- opening a day ----------
  function open(e: MouseEvent, d: number) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button || isPhone()) return; // phones read the day's passage instead
    if (!seen(d)) center(d, false);
    origin = { day: d, el: cells[d - 1] };
  }
  days.addEventListener("click", (e) => { const a = (e.target as HTMLElement).closest<HTMLElement>(".jd"); if (a) open(e, Number(a.dataset.day)); });

  // ---------- a small label with the day's passages ----------
  const tip = h("div", { class: "j-tip", hidden: true });
  main.append(tip);
  const showTip = (a: HTMLElement | null) => {
    tip.hidden = !a; if (!a) return;
    const d = Number(a.dataset.day), s = data.days[d - 1];
    tip.replaceChildren(h("strong", {}, gathered(plan.days[d - 1]).map((p) => p.label).join(" · ")),
      h("span", {}, dateOf(d, { weekday: "short", month: "short", day: "numeric" }) + (s.state === "warn" ? ` · ${n(s.problems.length, "verse")} to fix` : s.state === "part" ? ` · ${Math.round(s.share * 100)}% written` : "")));
    const r = a.firstElementChild!.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
    tip.style.left = `${Math.min(innerWidth - w - 10, Math.max(10, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${r.top - hgt - 10 < 60 ? r.bottom + 30 : r.top - hgt - 10}px`;
  };
  if (matchMedia("(hover: hover)").matches) {
    days.addEventListener("pointerover", (e) => showTip((e.target as HTMLElement).closest(".jd")));
    days.addEventListener("pointerleave", () => showTip(null));
    days.addEventListener("scroll", () => showTip(null), { passive: true });
  }
  days.addEventListener("focusin", (e) => { const a = (e.target as HTMLElement).closest<HTMLElement>(".jd"); if (a?.matches(":focus-visible")) showTip(a); });
  days.addEventListener("focusout", () => showTip(null));

  // Then catch up with the other devices.
  pullAllTx().then(async (changed) => {
    if (!changed) return;
    const was = data.pace.next;
    data = await loadDays(plan);
    if (!main.isConnected) return;
    paint();
    if (data.pace.next && data.pace.next !== was) center(data.pace.next, true);
  }).catch(() => { /* offline: what's on this device stands */ });

  return {
    circle: (d: number) => { if (!seen(d)) center(d, false); return cells[d - 1]?.firstElementChild as HTMLElement | undefined; },
    settle: () => { if (data.pace.next && !seen(data.pace.next)) center(data.pace.next, true); },
  };
}

// ---------- the circle that becomes the page, and back ----------
let origin: { day: number; el: HTMLElement } | null = null;
let finish: (() => void) | null = null; // jumps a running motion to its end
export const settleMotion = () => finish?.();
const OPEN = 640, CLOSE = 520, EASE = "cubic-bezier(.62, .02, .16, 1)";

/** Lift what's on screen out of `root` into a layer of its own, keeping every scroll position. */
function lift(root: HTMLElement, cls: string): HTMLElement {
  const tops = [...root.querySelectorAll<HTMLElement>("*")].filter((e) => e.scrollTop).map((e) => [e, e.scrollTop] as const);
  const layer = h("div", { class: `j-layer ${cls}`, "aria-hidden": "true", inert: true }, ...root.childNodes);
  document.body.append(layer);
  for (const [e, t] of tops) e.scrollTop = t;
  return layer;
}
function circles(r: DOMRect) {
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const full = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 4;
  return { small: `circle(${r.width / 2}px at ${x}px ${y}px)`, big: `circle(${full}px at ${x}px ${y}px)` };
}
/** The circle's own colour, over the page while it's still small. */
const veil = (el: HTMLElement) => { const v = h("div", { class: "j-veil" }); v.style.background = getComputedStyle(el).getPropertyValue("--fill") || "var(--panel)"; return v; };

async function run(anims: Animation[], done: () => void) {
  finish = () => { finish = null; anims.forEach((a) => a.cancel()); done(); };
  await Promise.all(anims.map((a) => a.finished)).catch(() => {});
  finish?.();
}

export async function openDay(root: HTMLElement, day: number, render: () => Promise<void>) {
  const o = origin?.day === day ? origin.el.firstElementChild as HTMLElement : null;
  origin = null;
  if (!o?.isConnected || reduced()) return render();
  const c = circles(o.getBoundingClientRect()), v = veil(o);
  const under = lift(root, "is-under");
  root.classList.add("j-over");
  root.style.clipPath = c.small;
  v.style.clipPath = c.small;
  document.body.append(v);
  const clean = () => { under.remove(); v.remove(); root.classList.remove("j-over"); root.style.clipPath = ""; };
  const ready = render();
  try {
    // Lay the page out first (it's nearly always instant), so nothing hitches while the circle grows.
    await Promise.race([ready, new Promise((ok) => setTimeout(ok, 450))]);
  } catch (e) { clean(); throw e; }
  const t = { duration: OPEN, easing: EASE, fill: "both" as const };
  run([
    root.animate([{ clipPath: c.small }, { clipPath: c.big }], t),
    v.animate([{ clipPath: c.small }, { clipPath: c.big }], t),
    v.animate([{ opacity: 1 }, { opacity: 1, offset: .12 }, { opacity: 0, offset: .62 }, { opacity: 0 }], { duration: OPEN, fill: "both" }),
    under.animate([{ transform: "none", opacity: 1 }, { transform: "scale(1.04)", opacity: .6 }], t),
  ], clean);
  return ready;
}

export async function closeDay(root: HTMLElement, day: number, render: () => Promise<Awaited<ReturnType<typeof journeyPage>>>) {
  if (reduced() || isPhone()) { (await render()).settle(); return; }
  const over = lift(root, "is-over");
  let page: Awaited<ReturnType<typeof journeyPage>>;
  try { page = await render(); } catch (e) { over.remove(); throw e; }
  const o = page.circle(day);
  if (!o) { over.remove(); return; }
  const c = circles(o.getBoundingClientRect()), v = veil(o);
  document.body.append(v);
  const t = { duration: CLOSE, easing: EASE, fill: "both" as const };
  run([
    over.animate([{ clipPath: c.big }, { clipPath: c.small }], t),
    v.animate([{ clipPath: c.big }, { clipPath: c.small }], t),
    v.animate([{ opacity: 0 }, { opacity: 0, offset: .3 }, { opacity: 1, offset: .85 }, { opacity: 1 }], { duration: CLOSE, fill: "both" }),
  ], () => { over.remove(); v.remove(); page.settle(); });
}
