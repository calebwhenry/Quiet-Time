// The Transcribe challenge: writing out the whole Bible. First what it is, then how long to take: the sun is dragged across the
// sky from a brisk three months to an unhurried three years, and the page shows what a week of it would be like.
import { divide, gathered, orderOf, PLANS, scopeOf, type Order } from "./retime";
import { countComplete, lengthOf, saveChallenge, loadPlan, versionOf, type Challenge } from "./store";
import { splitId } from "./books";
import { h, addDays, fmtDate } from "./ui";
import { isPhone } from "./mobile";
import { KEEPABLE, loadBook, versionInfo, readingVersion } from "./versions";
import "./challenge.css";

const WPM = 35;
/** The lengths the sky offers from end to end, the ones with a name, where the sun first rises to, and the latest date that can be typed in. */
interface Pace { MIN: number; MAX: number; STOPS: [number, string][]; usual: number; most: number }
const BIBLE: Pace = { MIN: 90, MAX: 1096, STOPS: [[91, "3 months"], [183, "6 months"], [365, "1 year"], [548, "1½ years"], [731, "2 years"], [1096, "3 years"]], usual: 365, most: 1189 };
const GOSPELS: Pace = { MIN: 28, MAX: 89, STOPS: [[30, "1 month"], [42, "6 weeks"], [61, "2 months"], [89, "3 months"]], usual: 61, most: 89 };
export const paceOf = (order: Order) => (order === "gospels" ? GOSPELS : BIBLE);
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
// Even steps along the sky are even ratios of time, so six months and three years both have room.
const place = (n: number, { MIN, MAX }: Pace) => Math.log(clamp(n, MIN, MAX) / MIN) / Math.log(MAX / MIN);
const length = (t: number, { MIN, MAX }: Pace) => Math.round(MIN * (MAX / MIN) ** clamp(t, 0, 1));
const localISO = (d = new Date()) => d.toLocaleDateString("en-CA");
const LONG = { month: "long", day: "numeric", year: "numeric" } as const;

/** "1 year", "about 14 months", "about 5 weeks". */
export function spell(n: number, order: Order = "canonical"): string {
  const near = paceOf(order).STOPS.find(([d]) => Math.abs(d - n) <= 2);
  if (near) return near[1];
  if (order === "gospels") return `about ${Math.round(n / 7)} weeks`;
  const months = Math.round(n / 30.44);
  return `about ${months} months`;
}
export function perDay(n: number, order: Order = "canonical"): string { const c = scopeOf(order).chapters / n; return c >= 10 ? String(Math.round(c)) : c.toFixed(1).replace(/\.0$/, ""); }
export function minutesPerDay(n: number, order: Order = "canonical"): number { const m = scopeOf(order).words / n / WPM; return m < 60 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10; }
const spellMin = (m: number) => (m < 60 ? `${m} minutes` : `${Math.floor(m / 60)} hour${m >= 120 ? "s" : ""}${m % 60 ? ` ${m % 60} minutes` : ""}`);

// ---------- the sky ----------
type RGB = [number, number, number];
const SKY: { t: number; top: RGB; mid: RGB; low: RGB; sun: RGB }[] = [
  { t: 0, top: [34, 42, 88], mid: [126, 92, 128], low: [240, 160, 118], sun: [255, 214, 170] },      // first light
  { t: .3, top: [40, 78, 138], mid: [96, 138, 182], low: [226, 206, 178], sun: [255, 240, 208] },
  { t: .58, top: [36, 92, 154], mid: [92, 150, 196], low: [190, 214, 220], sun: [255, 250, 236] },    // high day
  { t: .82, top: [36, 38, 92], mid: [142, 82, 116], low: [240, 142, 92], sun: [255, 206, 146] },      // evening
  { t: 1, top: [14, 16, 48], mid: [58, 44, 96], low: [178, 92, 110], sun: [255, 190, 150] },          // last light
];
function sky(t: number) {
  const i = Math.max(0, SKY.findIndex((k, j) => j < SKY.length - 1 && t <= SKY[j + 1].t)), a = SKY[i], b = SKY[i + 1];
  const f = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const mix = (x: RGB, y: RGB) => `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * f)).join(" ")})`;
  return { top: mix(a.top, b.top), mid: mix(a.mid, b.mid), low: mix(a.low, b.low), sun: mix(a.sun, b.sun), stars: clamp((t - .74) / .26, 0, 1) };
}
const W = 1000, H = 330, HY = 318, RX = 452, RY = 268;
const onArc = (t: number) => { const a = Math.PI * (1 - (.045 + t * .91)); return { x: W / 2 + RX * Math.cos(a), y: HY - RY * Math.sin(a) }; };
/** Where along the arc a point on the drawing is nearest, by its angle from the middle of the horizon. */
const fromPoint = (x: number, y: number) => ((1 - Math.atan2(Math.max(0, (HY - y) / RY), (x - W / 2) / RX) / Math.PI) - .045) / .91;
const STARS = Array.from({ length: 70 }, (_, i) => { const r = (k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  return `<circle cx="${(r(1) * W).toFixed(0)}" cy="${(r(2) * 235).toFixed(0)}" r="${(.6 + r(3) * 1.1).toFixed(1)}" opacity="${(.35 + r(4) * .65).toFixed(2)}"/>`; }).join("");

/** `current`: dates already chosen, when they're being changed. */
export async function challengePage(root: HTMLElement, topbar: HTMLElement, current: Challenge | null, onSaved: () => void) {
  const page = h("main", { class: "ch" });
  root.replaceChildren(topbar, page);
  if (current) setup(); else intro();

  function intro() {
    const fact = (n: string, l: string) => h("div", {}, h("dt", {}, l), h("dd", {}, n));
    const point = (t: string, d: string) => h("li", {}, h("strong", {}, t), h("span", {}, d));
    page.className = "ch ch-intro";
    page.replaceChildren(
      h("div", { class: "ch-lead" },
        h("p", { class: "eyebrow" }, "Challenge"),
        h("h1", { class: "ch-title" }, "Write out the ", h("em", {}, "whole Bible"), "."),
        h("p", { class: "ch-say" }, "Israel’s kings were told to copy God’s law in their own hand, keep it with them, and read it all the days of their lives (Deuteronomy 17:18–20). This is that practice, stretched over all of Scripture: every verse, typed out by you, slowly enough to notice each word."),
        h("div", { class: "ch-go" },
          h("button", { type: "button", class: "primary", onclick: () => setup() }, "I accept the challenge"),
          h("a", { class: "button ghost", href: "#/challenge" }, "Not now")),
        isPhone() ? h("p", { class: "ch-fine" }, "You’ll write on a computer or iPad. On your phone, each day’s passages are there to read.") : null),
      h("div", { class: "ch-side" },
        h("dl", { class: "ch-facts" }, fact("66", "books"), fact("1,189", "chapters"), fact("31,086", "verses")),
        h("ol", { class: "ch-points" },
          point("You choose the pace.", "Three months or three years. Every day’s reading is laid out for you."),
          point("Four ways through.", "Straight from Genesis to Revelation, in the order it happened, Old and New Testament side by side, or just the four Gospels."),
          point("Every word is checked.", "A slip is marked as you type, so what you finish is a faithful copy."),
          point("It’s not a race.", "Miss a day and nothing is lost. Change your dates, or pause whenever life asks you to."))));
  }

  function setup() {
    let start = current?.start_date ?? localISO(), order: Order = current ? orderOf(current) : "canonical", P = paceOf(order);
    let n = current ? clamp(lengthOf(current), P.MIN, P.most) : P.usual;
    const toT = (d: number) => place(d, P), toN = (t: number) => length(t, P);
    page.className = "ch ch-set";
    page.style.minHeight = "";
    const dur = h("span", { class: "sun-label" });
    const range = h("input", { type: "range", class: "sr-only", min: "0", max: "1000", step: "1", "aria-label": "How long to take" }) as HTMLInputElement;
    const art = h("div", { class: "ch-art" });
    art.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs><radialGradient id="glow"><stop offset="0" stop-color="var(--sun)" stop-opacity=".85"/><stop offset=".35" stop-color="var(--sun)" stop-opacity=".28"/><stop offset="1" stop-color="var(--sun)" stop-opacity="0"/></radialGradient></defs>
      <g class="stars" fill="#fff">${STARS}</g>
      <path class="arc" d="M${W / 2 - RX} ${HY}A${RX} ${RY} 0 0 1 ${W / 2 + RX} ${HY}" fill="none"/><path class="arc done" pathLength="100" d="M${W / 2 - RX} ${HY}A${RX} ${RY} 0 0 1 ${W / 2 + RX} ${HY}" fill="none"/>
      <g class="ticks"></g>
      <g class="sun"><circle r="120" fill="url(#glow)"/><circle class="focus" r="37"/><circle class="disc" r="25"/></g></svg>`;
    const svg = art.querySelector("svg")!, sun = art.querySelector<SVGGElement>(".sun")!, done = art.querySelector<SVGPathElement>(".arc.done")!;
    let stops: HTMLElement[] = [];
    // The names along the arc, which differ with what's being written.
    function mark() {
      stops.forEach((s) => s.remove());
      svg.querySelector(".ticks")!.innerHTML = P.STOPS.map(([d]) => { const p = onArc(toT(d)); return `<circle cx="${p.x}" cy="${p.y}" r="4.5"/>`; }).join("");
      stops = P.STOPS.map(([d, l]) => { const p = onArc(toT(d)); // labels sit just inside the arc
      const dx = (W / 2 - p.x) / RX, dy = (HY - p.y) / RY;
      return h("button", { type: "button", class: "stop", style: `left:${((p.x + dx * 62) / W) * 100}%;top:${((p.y + (dy < .3 ? -20 : 34 * dy + 4)) / H) * 100}%`, onclick: () => glide(d) }, l); });
      dur.before(...stops);
    }
    art.append(dur, range);
    mark();

    const big = h("span", { class: "ch-num" }), unit = h("span", { class: "ch-unit" }), time = h("p", { class: "ch-time" });
    const from = h("input", { type: "date", required: true, "aria-label": "Start date" }) as HTMLInputElement;
    const to = h("input", { type: "date", required: true, "aria-label": "Goal end date" }) as HTMLInputElement;
    if (!current) from.min = localISO();
    const week = h("div", { class: "ch-week" }), road = h("p", { class: "ch-road" }), m = h("p", { class: "form-msg", role: "alert" });
    const go = h("button", { type: "button", class: "btn-light" }) as HTMLButtonElement;

    // The translation is chosen with the dates, then stays the same until the last verse.
    let version = current ? versionOf(current) : versionInfo(readingVersion()).online ? "niv84" : readingVersion();
    const already = h("p", { class: "ch-already", hidden: true });
    const picks = current
      ? h("p", { class: "ch-same" }, `You’re writing ${order === "gospels" ? `the Gospels in the ${versionInfo(version).short}` : `the ${versionInfo(version).short} on the ${PLANS.find((p) => p.id === order)!.name.toLowerCase()} plan`}. Both stay the same until you finish.`)
      : h("div", {}, h("fieldset", { class: "ch-versions" }, h("legend", {}, "Your plan"),
          h("div", { class: "ch-picks four" }, ...PLANS.map((p) => h("label", { class: "ch-pick" },
            h("input", { type: "radio", name: "plan", value: p.id, checked: p.id === order, onchange: () => pick(p.id) }),
            h("strong", {}, p.name), h("span", {}, p.about))))),
        h("fieldset", { class: "ch-versions" }, h("legend", {}, "Your translation"),
          h("div", { class: "ch-picks" }, ...KEEPABLE.map((v) => h("label", { class: "ch-pick" },
            h("input", { type: "radio", name: "translation", value: v.id, checked: v.id === version, onchange: () => { version = v.id; m.textContent = ""; } }),
            h("strong", {}, v.short), h("span", {}, v.about)))),
          h("p", { class: "ch-note" }, "Choose with care: once you begin, neither can be changed. The translation downloads by itself, so you can write anywhere."), already));
    if (!current) countComplete().then((k) => { if (k) { already.hidden = false; already.textContent = `You’ve already written ${k.toLocaleString()} verses. Choose the version you wrote them in, or the old and new won’t match.`; } });

    page.replaceChildren(
      h("header", { class: "ch-top" }, h("h1", {}, current ? "Change your dates" : "How long will you take?"),
        h("p", {}, current ? `Everything you’ve written stays. ${order === "gospels" ? "The Gospels are" : "The whole Bible is"} divided again over the new dates.` : "Drag the sun, or pick the dates yourself.")),
      art,
      h("div", { class: "ch-land" },
        h("div", { class: "ch-read" },
          h("label", { class: "ch-date" }, h("span", {}, "Start"), from),
          h("div", { class: "ch-pace", "aria-live": "polite" }, h("p", {}, big, unit), time),
          h("label", { class: "ch-date" }, h("span", {}, "Goal finish"), to)),
        picks,
        h("div", { class: "ch-go" }, go, current ? h("a", { class: "btn-glass glass", href: "#/challenge" }, "Keep my dates") : h("button", { type: "button", class: "btn-glass glass", onclick: intro }, "Back")), m,
        h("h2", {}, "Your first week"), week, road));

    // ---------- drawing ----------
    function paintSky(t: number) {
      const s = sky(t), p = onArc(t);
      for (const [k, v] of Object.entries({ "--top": s.top, "--mid": s.mid, "--low": s.low, "--sun": s.sun, "--stars": String(s.stars), "--sx": `${(p.x / W) * 100}%` })) page.style.setProperty(k, v);
      sun.setAttribute("transform", `translate(${p.x} ${p.y})`);
      done.setAttribute("stroke-dasharray", `${(.045 + t * .91) * 100} 100`);
      dur.style.left = `${(p.x / W) * 100}%`; dur.style.top = `${(p.y / H) * 100}%`;
    }
    let drawn = 0;
    /** Another plan. Between the whole Bible and the Gospels the lengths change too, so the sun goes to that one's usual pace. */
    function pick(next: Order) {
      order = next; drawn = 0; m.textContent = "";
      if (paceOf(next) === P) return paint();
      cancelAnimationFrame(anim);
      const t = toT(n), to = paceOf(next).usual;
      P = paceOf(next); n = toN(t); mark(); paint(); glide(to);
    }
    function paint(t = toT(n)) {
      paintSky(t);
      range.value = String(Math.round(toT(n) * 1000));
      range.setAttribute("aria-valuetext", `${spell(n, order)}, ${perDay(n, order)} chapters a day`);
      dur.textContent = spell(n, order);
      stops.forEach((s, i) => { s.setAttribute("aria-pressed", String(Math.abs(P.STOPS[i][0] - n) <= 2)); s.classList.toggle("near", Math.abs(toT(P.STOPS[i][0]) - t) < .075); });
      big.textContent = perDay(n, order); unit.textContent = perDay(n, order) === "1" ? " chapter a day" : " chapters a day";
      time.textContent = `About ${spellMin(minutesPerDay(n, order))} of typing at an easy pace`;
      if (document.activeElement !== from) from.value = start;
      if (document.activeElement !== to) to.value = addDays(start, n - 1);
      to.min = addDays(start, P.MIN - 1); to.max = addDays(start, P.most - 1);
      go.textContent = current ? "Save my new dates" : start === localISO() ? "Begin today" : `Begin ${fmtDate(start, { weekday: "long", month: "long", day: "numeric" })}`;
      if (drawn === n && week.dataset.s === start) return;
      drawn = n; week.dataset.s = start;
      const { days } = divide(n, order);
      week.replaceChildren(...days.slice(0, 7).map((ps, i) => {
        const pages = ps.flatMap((p) => { const a = splitId(p.start_id), z = splitId(p.end_id); return Array.from({ length: z.c - a.c + 1 }, () => (a.b > 39 ? "nt" : "ot")); });
        return h("div", { class: "wk" }, h("div", { class: "wk-pages", "aria-hidden": "true" }, ...pages.map((k, j) => h("i", { class: k, style: `--w:${[92, 100, 84, 96, 78, 100, 88][(i * 3 + j) % 7]}%` }))),
          h("strong", {}, fmtDate(addDays(start, i), { weekday: "short" })), ...gathered(ps).map((p) => h("span", {}, p.label)));
      }));
      const when = (b: number) => fmtDate(addDays(start, days.findIndex((ps) => ps.some((p) => splitId(p.start_id).b >= b && (b > 39 || splitId(p.start_id).b === b)))), { month: "long", ...(n > 330 ? { year: "numeric" } : { day: "numeric" }) });
      if (order === "gospels") {
        road.replaceChildren("You’d open Luke on ", h("b", {}, when(42)), ", John on ", h("b", {}, when(43)), ", and write the last verse on ", h("b", {}, fmtDate(addDays(start, n - 1), LONG)), ".");
        return;
      }
      const on = n > 330 ? "in " : "on ", woven = order === "chronological";
      road.replaceChildren(`${woven ? "You’d meet Samuel and David" : "You’d open the Psalms"} ${on}`, h("b", {}, when(woven ? 9 : 19)), woven ? ", the Gospels " : ", Isaiah ", on, h("b", {}, when(woven ? 40 : 23)), ", and write the last verse on ", h("b", {}, fmtDate(addDays(start, n - 1), LONG)), ".");
    }
    let raf = 0, anim = 0;
    const soon = (t?: number) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => paint(t)); };
    function glide(to: number) {
      cancelAnimationFrame(anim);
      const a = toT(n), b = toT(to), t0 = performance.now(), ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 700;
      const step = (now: number) => {
        const f = clamp((now - t0) / ms, 0, 1), e = 1 - (1 - f) ** 3, t = a + (b - a) * e;
        n = f < 1 ? toN(t) : to; paint(t);
        if (f < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    }
    // ---------- input ----------
    const at = (e: PointerEvent) => { const r = svg.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H);
      return fromPoint((e.clientX - r.left - (r.width - W * k) / 2) / k, (e.clientY - r.top - (r.height - H * k)) / k); };
    art.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".stop") || e.button) return;
      cancelAnimationFrame(anim); art.setPointerCapture(e.pointerId); art.classList.add("held");
      const move = (ev: PointerEvent) => { let t = clamp(at(ev), 0, 1); const s = P.STOPS.find(([d]) => Math.abs(toT(d) - t) < .012); n = s ? s[0] : toN(t); if (s) t = toT(s[0]); soon(t); };
      const up = () => { art.removeEventListener("pointermove", move); art.classList.remove("held"); range.focus({ preventScroll: true }); };
      move(e); art.addEventListener("pointermove", move);
      art.addEventListener("pointerup", up, { once: true }); art.addEventListener("pointercancel", up, { once: true });
    });
    range.addEventListener("input", () => { cancelAnimationFrame(anim); n = toN(Number(range.value) / 1000); paint(); });
    range.addEventListener("keydown", (e) => { // arrow keys: a week at a time
      const d = ({ ArrowRight: 7, ArrowUp: 7, ArrowLeft: -7, ArrowDown: -7, PageUp: 30, PageDown: -30 } as Record<string, number>)[e.key];
      if (d) { e.preventDefault(); n = clamp(n + d, P.MIN, P.MAX); paint(); }
    });
    const real = (v: string) => /^2\d{3}-\d\d-\d\d$/.test(v);
    from.addEventListener("input", () => { if (real(from.value) && (!from.min || from.value >= from.min)) { start = from.value; paint(); } });
    to.addEventListener("input", () => { if (!real(to.value)) return; const k = lengthOf({ start_date: start, end_date: to.value }); if (k >= P.MIN && k <= P.most) { m.textContent = ""; n = k; paint(); } });
    to.addEventListener("blur", () => { const k = real(to.value) ? lengthOf({ start_date: start, end_date: to.value }) : 0;
      if (k && (k < P.MIN || k > P.most)) m.textContent = k < P.MIN ? `That’s under ${order === "gospels" ? "four weeks" : "three months"}. Give yourself a little longer.` : "That’s less than a chapter a day. Choose a closer date."; else m.textContent = ""; paint(); });
    from.addEventListener("blur", () => paint());

    go.addEventListener("click", async () => {
      go.disabled = true; m.textContent = "";
      try {
        if (!current && version !== "niv84") await loadBook(version, 1); // make sure its words can be had before promising a year with them
        await saveChallenge({ start_date: start, end_date: addDays(start, n - 1), translation: version, plan: order, paused_on: current?.paused_on }, !current); await loadPlan();
      } catch (e: any) { go.disabled = false; m.textContent = navigator.onLine ? e?.message ?? "That couldn’t be saved. Try again." : "You seem to be offline. Connect and try again."; return; }
      await sunrise(sun.querySelector(".disc")!);
      onSaved();
    });
    paint();
    if (!current) { n = 183; const t = 365; paint(); setTimeout(() => page.isConnected && glide(t), 350); } // the sun rises to a year
    window.scrollTo(0, 0);
  }
}

/** The sun opens until its light fills the screen, then fades from the first of the days. */
async function sunrise(disc: Element) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = disc.getBoundingClientRect(), light = h("div", { class: "ch-light" });
  const x = r.left + r.width / 2, y = r.top + r.height / 2, full = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 10;
  document.body.append(light);
  await light.animate([{ clipPath: `circle(${r.width / 2}px at ${x}px ${y}px)` }, { clipPath: `circle(${full}px at ${x}px ${y}px)` }], { duration: 760, easing: "cubic-bezier(.6,0,.3,1)", fill: "both" }).finished.catch(() => {});
  light.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, delay: 180, easing: "ease", fill: "both" }).finished.catch(() => {}).then(() => light.remove());
}
