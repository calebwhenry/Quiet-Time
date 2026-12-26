// The Memorize challenge. A chapter is a constellation and each verse a star: learn a verse and its star lights, leave
// it too long and it dims, recite the whole chapter and the sun comes up.
import { BOOK_NAMES, lastVerse, parseRefs, splitId, verseIdsInRange, vid } from "../books";
import { linesOf, loadLayout, showLayout } from "../layout";
import { getVerses } from "../store";
import { ask, fmtDate, h } from "../ui";
import WORDS from "../data/words.json";
import { SUGGESTED, figureFor, miniature, type Figure } from "./figures";
import { letters, surface, type Hit, type Options, type Said } from "./recite";
import { Sky, calm, paintNight } from "./sky";
import * as snd from "./sound";
import { starfall } from "./starfall";
import { brightness, change, choose, isDim, lightUp, loadMemory, localDate, nowMin, practised, recited, runNow, tally, type Chapter, type Memory } from "./state";
import { hidden, partsOf, roundsFor, seeded, toLine, type Line } from "./text";
import "./memorize.css";

const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const keyOf = (b: number, c: number) => `${b}/${c}`;
const split = (key: string) => key.split("/").map(Number) as [number, number];
const nameOf = (b: number, c: number) => `${b === 19 ? "Psalm" : BOOK_NAMES[b - 1]} ${c}`;
const wordsIn = (b: number, c: number) => SUGGESTED.find((s) => s.b === b && s.c === c)?.words ?? Math.round((((WORDS as number[][])[b - 1]?.[c - 1] ?? 0) * .92) / 5) * 5;
const versesIn = (b: number, c: number) => verseIdsInRange(vid(b, c, 1), vid(b, c, lastVerse(b, c)));
const inTime = (min: number) => (min < 90 ? "within the hour" : min < 1440 ? `in ${Math.round(min / 60)} hours` : `in ${many(Math.round(min / 1440), "day")}`);

const I = (d: string, s = 18) => `<svg viewBox="0 0 20 20" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  x: I(`<path d="M5 5l10 10M15 5L5 15"/>`),
  loud: I(`<path d="M3 8v4h3l4 3.500V4.500L6 8zM13 7.500a3.5 3.5 0 0 1 0 5M15.3 5.200a6.8 6.8 0 0 1 0 9.6"/>`), mute: I(`<path d="M3 8v4h3l4 3.500V4.500L6 8zM13.5 8l4 4M17.5 8l-4 4"/>`),
  hear: I(`<path d="M6 4.500v11l9-5.500z"/>`, 16), go: I(`<path d="M4 10h12M11 5l5 5-5 5"/>`, 16),
  star: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .8c.9 7 3.3 10.3 11.2 11.2-7.9.9-10.3 4.2-11.2 11.200C11.1 16.2 8.7 12.9.8 12 8.7 11.1 11.1 7.8 12 .8z"/></svg>`,
};
const icon = (html: string, label: string, fn: () => void, cls = "") => h("button", { type: "button", class: `mem-ic ${cls}`, "aria-label": label, title: label, html, onclick: fn });
const light = (label: string, fn: () => void) => h("button", { type: "button", class: "btn-light", onclick: () => { snd.wake(); fn(); } }, label, h("span", { class: "arrow", html: ICON.go }));
const glass = (label: string, fn: () => void) => h("button", { type: "button", class: "btn-glass glass", onclick: () => { snd.wake(); fn(); } }, label);

export async function memorizePage(root: HTMLElement, topbar: HTMLElement, choosing = false) {
  const sky = new Sky(), ui = h("div", { class: "mem-ui" }), live = h("p", { class: "mem-sr", role: "status", "aria-live": "polite" });
  const sun = h("div", { class: "mem-sun", "aria-hidden": "true" });
  const stage = h("main", { class: "mem" }, sun, sky.el, h("div", { class: "mem-aur", "aria-hidden": "true" }), h("div", { class: "mem-land", "aria-hidden": "true" }), ui, live);
  root.replaceChildren(topbar, stage);
  paintNight(stage, 0); sky.start();

  let mem: Memory = await loadMemory();
  if (!stage.isConnected) return;
  let onKey: ((k: string, e: KeyboardEvent) => void) | null = null, busy = false, fit: () => void = () => {}, turn = 0;
  let hardware = !matchMedia("(pointer: coarse)").matches;

  // ---------- the page's own housekeeping ----------
  const keydown = (e: KeyboardEvent) => {
    if (!stage.isConnected || !onKey || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if ((e.target as HTMLElement)?.closest?.("input, textarea, select, dialog, .ai-panel")) return;
    if (e.key.length === 1 && /[a-z]/i.test(e.key) && !hardware) { hardware = true; ui.querySelector(".lks")?.remove(); }
    onKey(e.key, e);
  };
  const resized = () => { sky.size(); fit(); };
  const changed = async () => { mem = await loadMemory(); if (!busy && stage.isConnected && !ui.contains(document.activeElement?.closest("input") ?? null)) home(); };
  window.addEventListener("keydown", keydown);
  window.addEventListener("resize", resized);
  window.addEventListener("qt-memorize", changed);
  const watch = new ResizeObserver(resized); watch.observe(stage);
  window.addEventListener("hashchange", () => {
    turn++; document.body.classList.remove("mem-on"); snd.hush(); sky.stop(); watch.disconnect();
    window.removeEventListener("keydown", keydown); window.removeEventListener("resize", resized); window.removeEventListener("qt-memorize", changed);
  }, { once: true });
  const say = (s: string) => { live.textContent = s; };
  function show(cls: string, ...kids: (Node | null)[]) {
    ui.className = `mem-ui ${cls}`; ui.replaceChildren(...(kids.filter(Boolean) as Node[])); fit = () => {}; onKey = null;
  }
  const soundButton = () => { const b = icon(snd.soundOn() ? ICON.loud : ICON.mute, snd.soundOn() ? "Sound is on" : "Sound is off", () => { snd.setSound(!snd.soundOn()); b.replaceWith(soundButton()); }); return b; };
  function home() {
    turn++; busy = false; document.body.classList.remove("mem-on"); stage.classList.remove("in-session", "is-full", "is-dawn"); stage.style.setProperty("--flow", "0"); sky.layer = null; snd.hush();
    if (mem.on && mem.cur && !choosing) chapter(); else chooser();
  }

  // ---------- choosing ----------
  function facts(b: number, c: number) {
    const n = versesIn(b, c).length, w = wordsIn(b, c), nights = Math.ceil(n / 2);
    return { n, w, nights, grade: w <= 160 ? "Easy" : w <= 300 ? "Easy to medium" : w <= 520 ? "Medium" : w <= 900 ? "Long" : "Very long" };
  }
  async function take(b: number, c: number) { mem = await choose(keyOf(b, c), versesIn(b, c).length); choosing = false; if (location.hash.includes("/choose")) location.hash = "#/challenge/memorize"; else { snd.lift(); home(); } }
  function chooser() {
    paintNight(stage, .12);
    const cards = SUGGESTED.map((s, i) => {
      const f = figureFor(s.b, s.c, s.verses);
      return h("button", { type: "button", class: "pick", style: `--i:${i}`, "data-key": keyOf(s.b, s.c), onclick: () => { snd.wake(); take(s.b, s.c); } },
        h("span", { class: "pick-fig", html: miniature(f, s.verses) }),
        h("span", { class: "pick-grade", "aria-label": s.grade }, ...[1, 2, 3].map((k) => h("i", { class: k <= s.level ? "on" : "" })), s.grade),
        h("strong", {}, nameOf(s.b, s.c)), h("span", { class: "pick-why" }, s.why), h("span", { class: "pick-n" }, `${s.verses} verses · ${s.words} words`));
    });
    // Any other chapter: its constellation appears as soon as it's named.
    const peek = h("div", { class: "own-peek", "aria-live": "polite" }), box = h("input", { type: "text", id: "own", placeholder: "Romans 8", autocomplete: "off", autocapitalize: "words", spellcheck: "false", enterkeyhint: "go" });
    let picked: [number, number] | null = null;
    const look = () => {
      const t = box.value.trim(), r = /\d/.test(t) || /obadiah|philemon|jude|[23] ?john/i.test(t) ? parseRefs(t) : null;
      picked = null;
      if (r) { const { b, c } = splitId(r[0].s); picked = [b, c]; }
      if (!picked) { peek.replaceChildren(t && /\d/.test(t) ? h("p", {}, "That chapter isn’t in the Bible. Try a book and a number.") : h("p", {}, "Type a book and a chapter.")); return; }
      const [b, c] = picked, x = facts(b, c);
      peek.replaceChildren(h("span", { class: "own-fig", html: miniature(figureFor(b, c, x.n), x.n) }),
        h("div", {}, h("strong", {}, nameOf(b, c)), h("p", {}, `${many(x.n, "verse")} · about ${x.w} words · ${x.grade.toLowerCase()}`)), light("Begin", () => take(b, c)));
    };
    box.addEventListener("input", look);
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && picked) { snd.wake(); take(...picked); } });
    look();
    const mine = Object.entries(mem.ch).filter(([, c]) => tally(c).lit || c.x).sort((a, b) => (a[1].x ? 1 : 0) - (b[1].x ? 1 : 0));
    show("is-choosing",
      h("header", { class: "mem-head" }, h("div", {}, h("h1", {}, "Learn a chapter ", h("em", {}, "by heart")), h("p", {}, "Every chapter is a constellation, and every verse a star. Learn a verse and its star lights.")),
        h("div", { class: "mem-tools" }, soundButton(), mem.on && mem.cur ? icon(ICON.x, "Back to your chapter", () => { choosing = false; location.hash = "#/challenge/memorize"; }) : null)),
      mine.length ? h("section", { class: "mine" }, h("h2", {}, "Your sky"), h("div", { class: "mine-row" }, ...mine.map(([k, c]) => {
        const [b, n] = split(k), t = tally(c);
        return h("button", { type: "button", class: `mine-c${c.x ? " done" : ""}`, onclick: () => { snd.wake(); take(b, n); } }, h("span", { class: "mine-fig", html: miniature(figureFor(b, n, t.total), t.lit, new Set(c.v.flatMap((s, i) => (isDim(s) ? [i] : [])))) }),
          h("span", {}, h("strong", {}, nameOf(b, n)), h("small", {}, c.x ? (t.dim ? `By heart · ${t.dim} dimming` : "By heart") : `${t.lit} of ${t.total} lit`)));
      }))) : null,
      h("section", { class: "picks" }, h("h2", {}, "Good places to start"), h("div", { class: "pick-row" }, ...cards)),
      h("section", { class: "own" }, h("label", { for: "own" }, "Or any chapter you like"), box, peek));
  }

  // ---------- the chapter's own sky ----------
  const chap = (): Chapter => mem.ch[mem.cur!];
  let lines: Line[] = [], loaded = "";
  async function loadLines(): Promise<boolean> {
    if (loaded === mem.cur) return true;
    const [b, c] = split(mem.cur!), ids = versesIn(b, c), key = mem.cur!;
    showLayout("niv84"); // the constellations are drawn from its verses
    await loadLayout();
    const got = await getVerses(ids[0], ids[ids.length - 1], ids.length);
    if (ids.some((id) => !got.get(id)?.text)) return false;
    lines = ids.map((id) => { const { start, breaks } = linesOf(id); return toLine(splitId(id).v, got.get(id)!.text, start, breaks); });
    loaded = key;
    return true;
  }
  const tune = (i: number) => { const [b, c] = split(mem.cur!); return snd.tuneOf(lines[i], b * 151 + c); };
  const nightOf = (c: Chapter) => { const t = tally(c); return c.x ? .9 : .78 * (t.lit / t.total); };

  interface Con { el: HTMLElement; stars: HTMLElement[]; links: SVGElement[]; fig: Figure; picture(): void }
  function constellation(c: Chapter, opts: { without?: Set<number>; pick?(i: number): void; next?: number }): Con {
    const [b, n] = split(mem.cur!), fig = figureFor(b, n, c.v.length), now = nowMin(), lit = (i: number) => !!c.v[i]?.[0] && !opts.without?.has(i);
    const A = fig.aspect * 100, NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${A} 100`); svg.setAttribute("aria-hidden", "true");
    const line = (p: number[], q: number[], cls: string) => { const l = document.createElementNS(NS, "line"); [["x1", p[0] * fig.aspect], ["y1", p[1]], ["x2", q[0] * fig.aspect], ["y2", q[1]]].forEach(([k, v]) => l.setAttribute(String(k), String(v))); l.setAttribute("class", cls); l.setAttribute("pathLength", "1"); svg.append(l); return l; };
    const links = fig.stars.slice(1).map((p, i) => line(fig.stars[i], p, lit(i) && lit(i + 1) ? "on" : ""));
    if (fig.closed) links.push(line(fig.stars[fig.stars.length - 1], fig.stars[0], c.v.every((_, i) => lit(i)) ? "on" : ""));
    const picture = () => { // drawn behind the stars once they're all lit
      const p = document.createElementNS(NS, "path"); p.setAttribute("d", fig.art.map((a) => a.map(([x, y], i) => `${i ? "L" : "M"}${(x * fig.aspect).toFixed(1)} ${y.toFixed(1)}`).join("")).join("")); p.setAttribute("class", "shape"); svg.prepend(p);
    };
    if (c.v.every((_, i) => lit(i))) picture();
    const many = c.v.length > 26;
    const stars = c.v.map((s, i) => {
      const [x, y] = fig.stars[i], dim = lit(i) && isDim(s, now), v = lines[i]?.verse ?? i + 1;
      const what = !lit(i) ? (i === opts.next ? "Next to light" : "Not lit yet") : dim ? "Dimming. Recite it to bring it back." : `Bright. Recite it again ${inTime(s![1] - now)}.`;
      return h("button", { type: "button", class: `st${lit(i) ? " lit" : ""}${dim ? " dim" : ""}${i === opts.next ? " next" : ""}`, style: `left:${x}%;top:${y}%;--b:${lit(i) ? brightness(s, now).toFixed(2) : 0};--i:${i}`, "aria-label": `Verse ${v}. ${what}`, title: `Verse ${v} · ${what}`, onclick: () => { snd.wake(); snd.note(2 + (i % 8), .5); opts.pick?.(i); } }, h("i", { html: ICON.star }), h("b", {}, String(v)));
    });
    return { el: h("div", { class: `con${c.v.length <= 13 ? " few" : ""}${many ? " many" : ""}${c.v.length > 60 ? " crowd" : ""}`, style: `--a:${fig.aspect}` }, svg as unknown as Node, ...stars), stars, links, fig, picture };
  }
  function place(holder: HTMLElement, con: Con) {
    fit = () => { const r = holder.getBoundingClientRect(), pad = 30, H = Math.min(r.height - pad * 2, (r.width - pad * 2) / con.fig.aspect); con.el.style.height = `${Math.max(120, H)}px`; con.el.style.width = `${Math.max(120, H) * con.fig.aspect}px`; };
    fit();
  }

  async function chapter() {
    const mine = turn;
    if (!(await loadLines())) {
      if (mine !== turn || !stage.isConnected) return;
      show("is-sky", h("div", { class: "mem-lost" }, h("h1", {}, "This chapter isn’t on this device yet"), h("p", {}, "Connect to the internet once to bring it in. After that it works anywhere."), h("div", { class: "cta-row" }, light("Try again", home), glass("Choose another chapter", () => { location.hash = "#/challenge/memorize/choose"; }))));
      return;
    }
    if (mine !== turn || !stage.isConnected) return;
    const [b, n] = split(mem.cur!), c = chap(), t = tally(c), run = runNow(mem.days);
    paintNight(stage, nightOf(c));
    const due = c.v.flatMap((s, i) => (isDim(s) ? [i] : [])), dock = h("div", { class: "dock" });
    const con = constellation(c, { next: t.next, pick: (i) => detail(i) }), holder = h("div", { class: "sky-mid" }, con.el);
    const all = t.lit === t.total, soonest = Math.min(...c.v.flatMap((s) => (s?.[0] ? [s[1]] : [])));
    const doing = (): [string, string, () => void] =>
      due.length ? [`Rekindle ${many(due.length, "star")}`, `${due.length === 1 ? "A star has" : "Some stars have"} begun to dim. Reciting now, just as it fades, is what makes it last.`, () => review(due)]
      : t.next >= 0 ? [t.lit ? `Light verse ${lines[t.next].verse}` : "Light the first star", t.lit ? `${lines[t.next].words.length} words. About ${Math.max(2, Math.round(lines[t.next].words.length / 9))} minutes.` : `Start with verse 1. You’ll ${touch().toLowerCase()} only the first letter of each word.`, () => learn(t.next)]
      : !c.x ? ["Recite the whole chapter", "Every star is lit. Say it all from memory and bring up the sun.", () => recital()]
      : ["Recite it again", `You know this by heart. The first star needs you again ${inTime(soonest - nowMin())}.`, () => recital()];
    function idle() {
      const [label, why, fn] = doing();
      dock.replaceChildren(h("p", { class: "dock-say" }, why), h("div", { class: "cta-row" }, light(label, fn),
        c.x && !due.length ? glass("Learn another chapter", () => { location.hash = "#/challenge/memorize/choose"; }) : null,
        t.lit >= 2 && !all ? glass(`Recite verses 1–${lines[t.next - 1]?.verse ?? t.lit}`, () => recital(t.next)) : null,
        t.lit >= 2 ? glass("Starfall", play) : null));
    }
    function detail(i: number) {
      const lit = !!c.v[i]?.[0], line = lines[i], first = i === t.next;
      const text = line.words.map((w) => w.raw + (w.tight ? "" : " ")).join("");
      con.stars.forEach((s, k) => s.classList.toggle("picked", k === i));
      dock.replaceChildren(h("p", { class: "dock-verse" }, h("sup", {}, String(line.verse)), text), h("div", { class: "cta-row" },
        lit ? light("Recite this verse", () => review([i])) : first ? light(`Light verse ${line.verse}`, () => learn(i)) : null,
        lit ? glass("Learn it again", () => learn(i)) : !first ? h("p", { class: "dock-say" }, `Light verse ${lines[t.next].verse} first. The verses hold on to each other.`) : null,
        glass("Close", () => { con.stars[i].classList.remove("picked"); idle(); fit(); })));
      fit();
    }
    idle();
    show("is-sky", h("header", { class: "mem-head" }, h("div", {}, h("h1", {}, nameOf(b, n)), h("p", {}, all ? h("em", {}, con.fig.name) : `${t.lit} of ${many(t.total, "star")} lit`, c.x ? ` · by heart since ${fmtDate(c.x, { month: "long", day: "numeric" })}` : "", run > 1 ? ` · ${run} days in a row` : "")),
      h("div", { class: "mem-tools" }, soundButton(), h("a", { class: "mem-all", href: "#/challenge/memorize/choose" }, "Chapters"))), holder, dock);
    place(holder, con);
  }

  // ---------- a sitting ----------
  interface Sitting { coach: HTMLElement; box: HTMLElement; foot: HTMLElement; star: HTMLElement; pips: HTMLElement; mine: number; charge(f: number): void; best: number; keys(on: boolean): void; press(k: string): void; help(): void; flow(n: number): void }
  function sit(leave: () => Promise<boolean> | boolean): Sitting {
    turn++; busy = true; document.body.classList.add("mem-on"); stage.classList.add("in-session", "is-full"); window.scrollTo(0, 0);
    const mine = turn, flowEl = h("span", { class: "flow", hidden: true }), star = h("div", { class: "charge", "aria-hidden": "true" }, h("i", { html: ICON.star }));
    const coach = h("p", { class: "coach", role: "status" }), box = h("div", { class: "read" }), foot = h("div", { class: "foot" }), pips = h("div", { class: "pips", "aria-hidden": "true" });
    const out = async () => { if (await leave()) { mem = await loadMemory(); home(); } };
    const s: Sitting = {
      coach, box, foot, star, pips, mine, best: 0, press: () => {}, help: () => {},
      charge: (f) => star.style.setProperty("--c", String(Math.min(1, f))),
      keys(on) { ui.querySelector(".lks")?.remove(); if (on && !hardware) ui.append(letters((k) => { snd.wake(); s.press(k); }, () => s.help())); },
      flow(n) {
        s.best = Math.max(s.best, n); flowEl.hidden = n < 5; flowEl.textContent = `${n} in a row`;
        stage.style.setProperty("--flow", String(Math.min(1, n / 45)));
        if (n === 10 || n === 25 || n === 50 || (n > 50 && n % 50 === 0)) { snd.lift(); sky.shooting(n === 10 ? 1 : n === 25 ? 3 : 6); flowEl.classList.remove("pop"); void flowEl.offsetWidth; flowEl.classList.add("pop"); }
      },
    };
    show("is-sitting", h("header", { class: "sit-top" }, icon(ICON.x, "Leave (Esc)", out), pips, h("div", { class: "mem-tools" }, flowEl, soundButton())), star, coach, box, foot);
    esc = (k, e) => { if (k === "Escape") { e.preventDefault(); out(); return true; } return false; };
    return s;
  }
  let esc: (k: string, e: KeyboardEvent) => boolean = () => false;
  const touch = () => (hardware ? "Type" : "Tap");

  /** One pass over some words. Resolves with what needed help. */
  function pass(s: Sitting, o: Pick<Options, "lines" | "range" | "hide" | "bare" | "numbers" | "onLine">, extra: { idx: number[]; lead?: string; onHit?(h: Hit): void }): Promise<Said[]> {
    return new Promise((done) => {
      const tunes = extra.idx.map(tune), born = performance.now();
      const sf = surface({ ...o,
        onHit(x) {
          snd.note(tunes[x.line][x.word], x.recalled ? 1 : .7, Math.min(1, x.run / 40));
          if (x.recalled) sky.spark(sky.at(x.el), sky.at(s.star), Math.min(1, x.run / 30), () => { s.star.classList.remove("fed"); void s.star.offsetWidth; s.star.classList.add("fed"); });
          s.flow(x.run); extra.onHit?.(x);
        },
        onSlip(el, lost) { snd.slip(); s.flow(0); if (lost > 9) el.closest(".say")?.classList.add("soft"); navigator.vibrate?.(12); },
        onDone: (all) => { s.keys(false); done(all); },
      });
      if (extra.lead) sf.el.prepend(h("p", { class: "lead" }, extra.lead));
      const n = o.lines.reduce((a, l) => a + l.words.length, 0);
      sf.el.dataset.size = o.lines.length > 1 ? "s" : n <= 16 ? "xl" : n <= 30 ? "l" : "m";
      s.box.replaceChildren(sf.el); s.box.scrollTop = 0;
      const hint = h("button", { type: "button", class: "ghost hint", onclick: () => sf.show() }, "Show me the word", h("kbd", {}, "?"));
      s.foot.replaceChildren(hint); s.press = (k) => sf.key(k); s.help = () => sf.show(); s.keys(true);
      onKey = (k, e) => {
        if (esc(k, e)) return;
        if (k === "?" || k === "/" || k === "Tab") { e.preventDefault(); sf.show(); return; }
        if (k === " " || k === "Enter") e.preventDefault();
        if (performance.now() - born < 260) return; // the tail of what was typed before
        if (k.length === 1) { snd.wake(); sf.key(k); }
      };
    });
  }
  /** Wait for a button, Space or Enter. */
  function gate(s: Sitting, ...buttons: [string, unknown, boolean?][]): Promise<any> {
    return new Promise((ok) => {
      const born = performance.now(), els = buttons.map(([label, v, quiet]) => (quiet ? glass : light)(label, () => ok(v)));
      s.foot.replaceChildren(...els); els[0].focus({ preventScroll: true });
      onKey = (k, e) => { if (esc(k, e)) return; if (k === "Enter" || k === " ") { e.preventDefault(); if (performance.now() - born > 380) { snd.wake(); ok(buttons[0][1]); } } };
    });
  }

  async function meet(s: Sitting, i: number): Promise<"go" | "know"> {
    const line = lines[i], tn = tune(i), text = line.words.map((w) => w.raw + (w.tight ? "" : " ")).join("");
    s.coach.textContent = "Read it slowly, a breath at a time.";
    const phrases = line.phrases.map(([a, z]) => h("div", { class: "mp hush" }, line.words.slice(a, z).map((w) => w.raw + (w.tight ? "" : " ")).join("")));
    const el = h("div", { class: "say meet" }, h("div", { class: "mv" }, ...phrases)); el.dataset.size = line.words.length <= 16 ? "xl" : line.words.length <= 30 ? "l" : "m";
    s.box.replaceChildren(el); s.box.scrollTop = 0; say(text);
    let k = 0;
    const next = () => { const p = phrases[k]; if (!p) return; p.classList.remove("hush"); snd.note(tn[line.phrases[k][1] - 1], .8); k++; const r = p.getBoundingClientRect(), b = s.box.getBoundingClientRect(); if (r.bottom > b.bottom - 40) s.box.scrollBy({ top: r.bottom - b.bottom + 90, behavior: "smooth" }); };
    next();
    const hear = () => snd.canSpeak() ? h("button", { type: "button", class: "btn-glass glass", onclick: (e: Event) => { while (k < phrases.length) next(); const t = e.currentTarget as HTMLElement; t.classList.add("on"); snd.speak(text, () => t.classList.remove("on")); } }, h("span", { html: ICON.hear, style: "display:inline-flex;margin-right:.4rem" }), "Hear it") : null;
    return new Promise((ok) => {
      const go = (v: "go" | "know") => { snd.hush(); ok(v); };
      const foot = () => {
        const last = k >= phrases.length, b = last ? light("I’ve read it", () => go("go")) : light("Next line", () => { next(); foot(); });
        s.foot.replaceChildren(...([b, hear(), glass("I know this one already", () => go("know"))].filter(Boolean) as Node[])); b.focus({ preventScroll: true });
      };
      foot();
      const born = performance.now();
      onKey = (key, e) => { if (esc(key, e)) return; if (key === "Enter" || key === " ") { e.preventDefault(); if (e.repeat || performance.now() - born < 300) return; snd.wake(); if (k < phrases.length) { next(); foot(); } else go("go"); } };
    });
  }
  /** The verse in pieces, to be put back in order. */
  function order(s: Sitting, i: number): Promise<void> {
    return new Promise((done) => {
      const line = lines[i], tn = tune(i), txt = line.phrases.map(([a, z]) => line.words.slice(a, z).map((w, k) => w.raw + (w.tight || k === z - a - 1 ? "" : " ")).join(""));
      const r = seeded(Date.now() % 1e6 + i + 1); let mix = txt.map((_, k) => k);
      do { for (let k = mix.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [mix[k], mix[j]] = [mix[j], mix[k]]; } } while (mix.every((v, k) => v === k));
      s.coach.textContent = "It’s come apart. Put it back in order.";
      const built = h("div", { class: "mv" }), say = h("div", { class: "say" }, built); say.dataset.size = "m";
      let at = 0;
      const chips = mix.map((v, n) => h("button", { type: "button", class: "piece", style: `--i:${n}`, onclick: (e: Event) => {
        const b = e.currentTarget as HTMLButtonElement; snd.wake();
        if (txt[v] !== txt[at]) { b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake"); snd.slip(); s.flow(0); return; }
        snd.note(tn[line.phrases[at][1] - 1], 1, .4); sky.burst(sky.at(b), 16, .5);
        built.append(h("div", { class: "mp drop" }, txt[at])); b.classList.add("used"); b.disabled = true; at++;
        if (at === txt.length) { onKey = (k, ev) => { esc(k, ev); }; setTimeout(done, 700); }
      } }, h("kbd", {}, String(n + 1)), txt[v]));
      s.box.replaceChildren(h("div", { class: "order" }, say, h("div", { class: "pieces" }, ...chips))); s.box.scrollTop = 0; s.foot.replaceChildren();
      onKey = (k, e) => { if (esc(k, e)) return; if (/^[1-9]$/.test(k)) chips[+k - 1]?.click(); };
    });
  }

  let newToday = 0;
  async function learn(i: number) {
    const line = lines[i], seed = i * 7 + 3, linked = i > 0 && !!chap().v[i - 1]?.[0]; let begun = false;
    const s = sit(() => !begun || ask("Leave this verse? You’ll start it again from the beginning next time.", { ok: "Leave", cancel: "Keep going" }));
    type R = ReturnType<typeof roundsFor>[number] & { set?: Set<number> };
    let rounds: R[] = roundsFor(line), missed = 0, again = 0;
    const n = line.words.length, whole = (r: R) => r.kind === "type" && r.share === 1 && r.from === 0 && r.to === n;
    const pips = (at: number) => s.pips.replaceChildren(...[...rounds, ...(linked ? [0] : [])].map((_, k) => h("i", { class: k < at ? "done" : k === at ? "at" : "" })));
    let at = 0, words = 0;
    const total = () => rounds.reduce((a, r) => a + (r.kind === "type" ? r.to - r.from : 0), 0);
    const fed = () => { words++; s.charge(words / (total() + 1)); };
    const parts = partsOf(line).length;
    for (; at < rounds.length; at++) {
      const r = rounds[at]; pips(at);
      if (s.mine !== turn) return;
      if (r.kind === "meet") {
        if ((await meet(s, i)) === "know") { rounds = [r, { kind: "type", from: 0, to: n, share: 1 }]; again = -1; }
        begun = true; continue;
      }
      if (r.kind === "order") { await order(s, i); snd.lift(); continue; }
      const share = r.kind === "type" ? r.share : 1;
      s.coach.textContent = r.set ? "Only the words that slipped are dark." : again === -1 ? `Go ahead, then. ${touch()} the first letter of each word.` : share === 0 ? `${parts > 1 ? (r.from ? "The next part. " : "One part at a time. ") : ""}${touch()} the first letter of each word.` : share < .6 ? "Some words have gone dark. You know them." : share < 1 ? "Most of it is dark now. Keep going." : whole(r) ? "The whole verse, from the dark." : "This part, from the dark.";
      const gone = r.set ?? hidden(line.words, share, seed);
      const [res] = await pass(s, { lines: [line], range: [r.from, r.to], hide: (_, w) => gone.has(w) }, { idx: [i], onHit: fed });
      if (s.mine !== turn) return;
      if (whole(r)) {
        missed = res.missed;
        const rate = missed / n;
        if (again === -1 && rate > .12) { say("Nearly. Let’s learn it properly."); s.coach.textContent = "Close, but not quite yours yet. Let’s go through it."; rounds = [rounds[0], ...roundsFor(line).slice(1)]; at = 0; words = 0; again = 0; await gate(s, ["Learn it", 1]); continue; }
        if (again >= 0 && rate > .2 && again < 2) { again++; s.coach.textContent = `${many(missed, "word")} slipped. Once more over those, then try again.`; rounds.push({ kind: "type", from: 0, to: n, share: .5, set: res.slips }, { kind: "type", from: 0, to: n, share: 1 }); words = Math.round(total() * .6); await gate(s, ["Go over them", 1]); continue; }
      }
      snd.lift(); await pause(480);
    }
    // Join it to the verse before, so the chapter holds together.
    let prev: Said | null = null;
    if (linked && s.mine === turn) {
      pips(rounds.length); s.coach.textContent = `Now join it to verse ${lines[i - 1].verse}.`;
      [prev] = await pass(s, { lines: [lines[i - 1], line], hide: () => true, numbers: true }, { idx: [i - 1, i], onHit: fed });
    }
    if (s.mine !== turn) return;
    s.charge(1);
    const before = tally(chap()), was = !!chap().v[i]?.[0];
    mem = await change((m) => {
      const c = m.ch[m.cur!], shaky = missed / n > .2;
      c.v[i] = was ? recited(c.v[i]!, missed, n) : lightUp(); if (!was && shaky) c.v[i]![1] = nowMin() + 8 * 60;
      if (prev && c.v[i - 1]) c.v[i - 1] = recited(c.v[i - 1]!, prev.missed, prev.words);
      c.f = Math.max(c.f ?? 0, s.best); practised(m);
    });
    if (!was) newToday++;
    await pause(350);
    if (s.mine === turn) ceremony([i], was ? null : before.lit);
  }

  // ---------- lighting up ----------
  /** Back out to the whole sky and see it change. `before`: how many were lit, when a new star joins them. */
  async function ceremony(which: number[], before: number | null, words?: { title: string; about: string }) {
    turn++; const mine = turn; stage.classList.remove("in-session"); stage.style.setProperty("--flow", "0");
    const c = chap(), t = tally(c), fresh = before !== null, con = constellation(c, { without: new Set(which) }), holder = h("div", { class: "sky-mid" }, con.el);
    const title = h("h1", { class: "won" }), about = h("p", { class: "dock-say" }), acts = h("div", { class: "cta-row" }), dock = h("div", { class: "dock hush" }, title, about, acts);
    show("is-sky is-won", h("header", { class: "mem-head" }), holder, dock);
    // Settle the words first: the dock's height decides how much sky there is.
    const third = Math.ceil(t.total / 3), half = Math.ceil(t.total / 2), V = lines[which[0]].verse, all = t.lit === t.total;
    const what = words ?? (!fresh ? { title: which.length > 1 ? "Bright again" : `Verse ${V} is bright again`, about: `Each time you bring one back it stays lit longer.` }
      : all ? { title: con.fig.name, about: "Every star is lit, and there it is. One thing left: say the whole chapter from memory." }
      : t.lit === 1 ? { title: "First light", about: "One verse is yours. It’ll shine until tomorrow, then begin to dim. Come back and recite it, and it lasts longer." }
      : before! < half && t.lit >= half && t.total > 3 ? { title: "Halfway across the sky", about: `${t.lit} of ${t.total} verses, and the horizon is getting lighter.` }
      : before! < third && t.lit >= third && t.total > 5 ? { title: "It’s taking shape", about: `${t.lit} of ${t.total} stars. Can you tell what it is yet?` }
      : { title: `Verse ${V} is lit`, about: newToday >= 3 ? `That’s ${newToday} new verses today. Sleep on them: rest is when memory settles.` : `${many(t.total - t.lit, "star")} to go.` });
    title.textContent = what.title; about.textContent = what.about; say(`${what.title}. ${what.about}`);
    const nxt = t.next, dims = c.v.flatMap((s, i) => (isDim(s) ? [i] : []));
    const onward: [string, () => void] | null = dims.length ? [`Rekindle ${many(dims.length, "star")}`, () => review(dims)] : nxt >= 0 ? [`Light verse ${lines[nxt].verse}`, () => learn(nxt)] : all && !c.x ? ["Recite the whole chapter", () => recital()] : null;
    const rest = () => home(), btns = onward ? (fresh && newToday >= 3 && !all ? [light("Rest here", rest), glass(...onward)] : [light(...onward), glass("Look at the sky", rest)]) : [light("Look at the sky", rest)];
    acts.append(...btns);
    place(holder, con); paintNight(stage, .78 * ((fresh ? before! : t.lit) / t.total)); if (c.x) paintNight(stage, .9);
    const [x, y] = con.fig.stars[which[0]];
    if (!calm() && which.length === 1) { con.el.style.transformOrigin = `${x}% ${y}%`; con.el.animate([{ transform: "scale(3.4)", opacity: 0 }, { transform: "scale(3.2)", opacity: 1, offset: .22 }, { transform: "none" }], { duration: 1500, easing: "cubic-bezier(.3, 0, .1, 1)" }); await pause(1050); }
    else await pause(400);
    for (const i of which) {
      if (mine !== turn) return;
      const s = con.stars[i]; s.classList.add("lit", "ignite"); s.classList.remove("dim"); s.style.setProperty("--b", "1");
      sky.burst(sky.at(s), which.length > 6 ? 18 : 54, 1); if (which.length > 3) snd.note(2 + (i % 8), 1, .8); else snd.star();
      navigator.vibrate?.(18);
      [i - 1, i].forEach((k) => { if (con.links[k] && k < c.v.length - 1 && c.v[k]?.[0] && c.v[k + 1]?.[0]) con.links[k].classList.add("on"); });
      await pause(which.length > 6 ? 140 : 320);
    }
    if (mine !== turn) return;
    if (fresh) paintNight(stage, nightOf(c));
    if (t.lit === t.total && !con.el.querySelector(".shape")) con.picture();
    if (all && fresh) { if (con.fig.closed) con.links[con.links.length - 1].classList.add("on"); snd.chord(5, 5); sky.shooting(8); con.stars.forEach((s, i) => setTimeout(() => s.isConnected && sky.burst(sky.at(s), 14, .5), i * 90)); }
    else if (fresh && (t.lit === 1 || what.title.startsWith("Half") || what.title.startsWith("It’s"))) sky.shooting(4);
    dock.classList.remove("hush"); btns[0].focus({ preventScroll: true });
    const ready = performance.now(); fit();
    onKey = (k, e) => { if (k === "Escape") home(); else if ((k === "Enter" || k === " ") && performance.now() - ready > 350) { e.preventDefault(); btns[0].click(); } else if (k === " ") e.preventDefault(); };
  }

  // ---------- reciting ----------
  /** Verses recited from the dark, a few at a time; each star is updated the moment its verse is said. */
  async function reciteThese(s: Sitting, groups: number[][], bare: boolean): Promise<{ words: number; missed: number; by: Map<number, Said> } | null> {
    const by = new Map<number, Said>(), total = groups.flat().reduce((a, i) => a + lines[i].words.length, 0); let done = 0;
    for (const [g, group] of groups.entries()) {
      s.pips.replaceChildren(...(groups.length > 1 ? groups.map((_, k) => h("i", { class: k < g ? "done" : k === g ? "at" : "" })) : []));
      const p = group[0] > 0 ? lines[group[0] - 1] : null, last = p?.phrases[p.phrases.length - 1];
      await pass(s, { lines: group.map((i) => lines[i]), hide: () => true, bare: () => bare, numbers: true,
        onLine: (k, x) => { const i = group[k]; by.set(i, x); change((m) => { const c = m.ch[m.cur!]; if (c?.v[i]) c.v[i] = recited(c.v[i]!, x.missed, x.words); practised(m); }).then((m) => { mem = m; }); } },
        { idx: group, lead: p && last && !bare ? `…${p.words.slice(...last).map((w) => w.raw).join(" ")}` : undefined, onHit: () => s.charge(++done / total) });
      if (s.mine !== turn) return null;
      if (g < groups.length - 1) { snd.lift(); await pause(420); }
    }
    mem = await change((m) => { const c = m.ch[m.cur!]; c.f = Math.max(c.f ?? 0, s.best); });
    const vals = [...by.values()];
    return { by, words: vals.reduce((a, x) => a + x.words, 0), missed: vals.reduce((a, x) => a + x.missed, 0) };
  }
  async function review(which: number[]) {
    const groups: number[][] = [];
    for (const i of which) { const g = groups[groups.length - 1]; if (g && g[g.length - 1] === i - 1 && g.length < 4) g.push(i); else groups.push([i]); }
    const s = sit(() => true); s.coach.textContent = which.length === 1 ? `Verse ${lines[which[0]].verse}, from memory.` : "From memory. What comes next?";
    const r = await reciteThese(s, groups, false); if (!r) return;
    const lost = which.filter((i) => { const x = r.by.get(i)!; return x.missed > Math.max(1, x.words * .25); }), kept = which.filter((i) => !lost.includes(i));
    await pause(300); if (s.mine !== turn) return;
    if (!kept.length) return shaky(s, lost, r.missed);
    ceremony(kept, null, lost.length ? { title: `${many(kept.length, "star")} bright again`, about: `Verse ${lines[lost[0]].verse} has slipped a little. Go over it again and it’ll come back quickly.` } : r.missed === 0 ? { title: "Not a word missed", about: "Each time you bring a star back it stays lit longer." } : undefined);
  }
  async function shaky(s: Sitting, lost: number[], missed: number) {
    s.coach.textContent = `${many(missed, "word")} wouldn’t come. That’s normal, and it comes back faster than it did the first time.`;
    const v = await gate(s, [`Go over verse ${lines[lost[0]].verse}`, 1], ["Not now", 0, true]);
    if (v) learn(lost[0]); else home();
  }
  /** The whole chapter, or as far as it's been learned, with nothing on the page but the verse numbers. */
  async function recital(upTo = lines.length) {
    const full = upTo === lines.length, s = sit(() => (full ? ask("Leave the recital? What you’ve recited so far still counts for each star.", { ok: "Leave", cancel: "Keep going" }) : true));
    s.coach.textContent = full ? "All of it, from the beginning. Take your time." : `Verses 1 to ${lines[upTo - 1].verse}, from memory.`;
    const first = !chap().x, r = await reciteThese(s, [lines.slice(0, upTo).map((_, i) => i)], true); if (!r) return;
    const right = 1 - r.missed / r.words, pct = Math.floor(right * 100);
    await pause(400); if (s.mine !== turn) return;
    if (full && right >= .95) { if (first) mem = await change((m) => { m.ch[m.cur!].x = localDate(); }); return sunrise(pct, r.missed, first); }
    const weak = [...r.by].sort((a, b) => b[1].missed / b[1].words - a[1].missed / a[1].words)[0];
    if (!r.missed) return ceremony([...r.by.keys()], null, { title: "Not a word missed", about: `Verses 1 to ${lines[upTo - 1].verse}, straight through.` });
    const kept = [...r.by].filter(([, x]) => x.missed <= Math.max(1, x.words * .25)).map(([i]) => i);
    if (!kept.length) return shaky(s, [weak[0]], r.missed);
    ceremony(kept, null, { title: `${pct}% from memory`, about: full ? `The sun comes up at 95. Verse ${lines[weak[0]].verse} is the one to work on.` : `Verse ${lines[weak[0]].verse} is the one to go over.` });
  }
  async function sunrise(pct: number, missed: number, first: boolean) {
    turn++; const mine = turn; stage.classList.remove("in-session"); stage.style.setProperty("--flow", "0");
    const [b, n] = split(mem.cur!), c = chap(), con = constellation(c, {}), holder = h("div", { class: "sky-mid" }, con.el);
    const btns = [light("Learn another chapter", () => { location.hash = "#/challenge/memorize/choose"; }), glass("Stay a while", home)];
    const dock = h("div", { class: "dock hush" }, h("h1", { class: "won big" }, nameOf(b, n), h("em", {}, " by heart")), h("p", { class: "dock-say" }, `${missed ? `${pct}% word for word` : "Every word"}${first ? `, in ${many(Math.max(1, Math.round((Date.parse(localDate()) - Date.parse(c.s)) / 864e5) + 1), "day")}` : ""}. ${con.fig.name} is part of your sky now. Come back when it dims and it’s yours for good.`), h("div", { class: "cta-row" }, ...btns));
    show("is-sky is-won is-sunrise", h("header", { class: "mem-head" }), holder, dock); place(holder, con);
    say(`${nameOf(b, n)}, by heart.`);
    paintNight(stage, .8); await pause(60); snd.dawn(); stage.classList.add("is-dawn");
    const t0 = performance.now(), long = calm() ? 1 : 4200;
    const rise = (t: number) => { if (mine !== turn) return; const f = Math.min(1, (t - t0) / long), e = f * f * (3 - 2 * f); paintNight(stage, .8 + .2 * e); if (f < 1) requestAnimationFrame(rise); }; requestAnimationFrame(rise);
    con.stars.forEach((s, i) => setTimeout(() => s.isConnected && sky.burst(sky.at(s), 22, .8), 500 + i * Math.min(160, 2600 / con.stars.length)));
    await pause(calm() ? 100 : 2600); if (mine !== turn) return;
    dock.classList.remove("hush"); btns[0].focus({ preventScroll: true });
    onKey = (k) => { if (k === "Escape") home(); };
  }

  // ---------- Starfall ----------
  async function play() {
    const c = chap(), idx = c.v.flatMap((s, i) => (s?.[0] ? [i] : []));
    let game: ReturnType<typeof starfall> | null = null;
    const s = sit(() => { game?.stop(); return true; }), best = c.b ?? 0;
    ui.classList.add("is-falling"); s.star.remove();
    s.coach.textContent = "The words you know are falling, in order. Catch each one by its first letter before it lands. Catch it while it’s dark for triple points.";
    s.box.replaceChildren(); await gate(s, ["Start", 1]); if (s.mine !== turn) return;
    s.coach.textContent = ""; s.foot.replaceChildren(); (document.activeElement as HTMLElement)?.blur();
    const end = async (score: number, caught: number, dark: number) => {
      s.keys(false); onKey = (k, e) => { esc(k, e); }; snd.chord(0, 3); s.flow(0);
      const won = score > best; if (won && score) { sky.shooting(6); }
      mem = await change((m) => { const x = m.ch[m.cur!]; x.b = Math.max(x.b ?? 0, score); x.f = Math.max(x.f ?? 0, s.best); practised(m); });
      await pause(500); if (s.mine !== turn) return;
      s.box.replaceChildren(h("div", { class: "sf-end" }, h("p", { class: "sf-big" }, String(score)), h("p", {}, won && best ? `A new best. It was ${best}.` : `${many(caught, "word")} caught, ${dark} of them in the dark.${best && !won ? ` Your best is ${best}.` : ""}`)));
      if (await gate(s, ["Again", true], ["Back to the sky", false, true])) play(); else home();
    };
    game = starfall(sky, idx.map((i) => lines[i]), idx.map(tune), best, (n) => s.flow(n), end);
    s.box.replaceChildren(game.el); s.press = (k) => game!.key(k); s.help = () => game!.show(); s.keys(true);
    onKey = (k, e) => { if (esc(k, e)) return; if (k === " ") e.preventDefault(); if (k === "?") { game!.show(); return; } if (k.length === 1) game!.key(k); };
  }

  home();
}
