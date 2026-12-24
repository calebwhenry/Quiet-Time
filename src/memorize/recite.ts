// Saying a passage: one key, the first letter, for each word. Words light as they're given; a word that won't come is
// shown after a second try, so nobody is ever stuck. The same surface serves every round and every review.
import { h } from "../ui";
import type { Line, Word } from "./text";

export interface Said { words: number; missed: number; slips: Set<number> }
export interface Hit { el: HTMLElement; line: number; word: number; run: number; recalled: boolean }
export interface Options {
  lines: Line[];
  /** Only part of a verse (long ones are learned in parts). */
  range?: [number, number];
  hide(line: number, word: number): boolean;
  /** Not even a mark where the words will be. */
  bare?(line: number): boolean;
  onHit(h: Hit): void;
  onSlip(el: HTMLElement, run: number): void;
  onLine?(line: number, s: Said): void;
  onDone(all: Said[], bestRun: number): void;
  /** Numbered verses (a passage), or none (a verse on its own). */
  numbers?: boolean;
}
export interface Surface { el: HTMLElement; key(k: string): void; show(): void; readonly now: HTMLElement | null }

export function surface(o: Options): Surface {
  const [from, to] = o.range ?? [0, Infinity];
  const all: { w: Word; el: HTMLElement; line: number; i: number; dark: boolean }[] = [];
  const el = h("div", { class: `say${o.lines.length > 1 ? " is-passage" : ""}` }, ...o.lines.map((l, li) => h("div", { class: "mv" }, o.numbers ? h("span", { class: "mv-n", "aria-hidden": "true" }, String(l.verse)) : null,
    ...l.phrases.filter(([a, z]) => z > from && a < to).map(([a, z]) => h("div", { class: "mp" }, ...l.words.slice(a, z).flatMap((w, k) => {
      const i = a + k, dark = o.hide(li, i) && !w.auto, s = h("span", { class: `w ${dark ? (o.bare?.(li) ? "dark bare" : "dark") : "ghost"}` }, w.raw);
      all.push({ w, el: s, line: li, i, dark });
      return w.tight ? [s] : [s, " "];
    }))))));
  // What's said is read out as it's said; the words still to come are not given away to a screen reader.
  for (const x of all) if (x.dark) x.el.setAttribute("aria-hidden", "true");
  const said: Said[] = o.lines.map(() => ({ words: 0, missed: 0, slips: new Set<number>() }));
  let at = 0, tries = 0, run = 0, best = 0, rest = "", whole = false, over = false;

  function light(slip: boolean) {
    const x = all[at], s = said[x.line];
    x.el.className = `w lit${slip ? " slip" : ""}${x.dark ? " was-dark" : ""}`; x.el.removeAttribute("aria-hidden");
    if (!x.w.auto) s.words++;
    if (slip && x.dark) { s.missed++; s.slips.add(x.i); }
    at++; tries = 0;
    const end = at >= all.length || all[at].line !== x.line;
    if (end) { x.el.closest(".mv")?.classList.add("said"); o.onLine?.(x.line, s); }
    if (at >= all.length) { over = true; setTimeout(() => o.onDone(said, best), 420); return; }
    if (all[at].w.auto) light(false); else mark();
  }
  let slipped = false;
  function mark() {
    slipped = false;
    const x = all[at];
    x.el.classList.add("now");
    const box = el.parentElement;
    if (box && box.scrollHeight > box.clientHeight + 4) {
      const r = x.el.getBoundingClientRect(), b = box.getBoundingClientRect(), y = r.top - b.top - b.height * .42;
      if (Math.abs(y) > r.height * .9) box.scrollBy({ top: y, behavior: "smooth" });
    }
  }
  function reveal() { const x = all[at]; x.el.classList.add("shown"); slipped = true; }

  function key(k: string) {
    if (over) return;
    k = k.toLowerCase();
    if (k === " ") { rest = ""; whole = false; return; }
    if (!/^[a-z]$/.test(k)) return;
    const x = all[at];
    // Someone typing whole words: let the rest of the last word go by.
    if (whole && rest[0] === k) { rest = rest.slice(1); if (!rest) whole = false; return; }
    if (k === x.w.key) {
      const recalled = x.dark && !slipped;
      if (!slipped) { run++; best = Math.max(best, run); }
      rest = x.w.tail; whole = false;
      const hit = { el: x.el, line: x.line, word: x.i, run, recalled };
      light(slipped);
      o.onHit(hit);
      return;
    }
    if (rest[0] === k) { rest = rest.slice(1); whole = !!rest; return; }
    rest = ""; whole = false; tries++;
    const lost = run; run = 0;
    if (x.dark) slipped = true;
    x.el.classList.remove("shake"); void x.el.offsetWidth; x.el.classList.add("shake");
    if (tries >= 2) reveal();
    o.onSlip(x.el, lost);
  }
  queueMicrotask(() => { if (all[0]?.w.auto) light(false); else mark(); });
  return { el, key, show() { if (over) return; if (all[at].dark) { run = 0; reveal(); } }, get now() { return all[at]?.el ?? null; } };
}

/** Letters for a phone or tablet: always there, never covering the words, and no autocorrect to fight. */
export function letters(press: (k: string) => void, help: () => void): HTMLElement {
  const b = (label: string, fn: () => void, cls = "") => h("button", { type: "button", tabindex: "-1", class: `lk ${cls}`, onpointerdown: (e: PointerEvent) => { e.preventDefault(); fn(); const t = e.currentTarget as HTMLElement; t.classList.add("hit"); setTimeout(() => t.classList.remove("hit"), 130); } }, label);
  const rows = ["qwertyuiop", "asdfghjkl", "zxcvbnm"].map((r, i) => h("div", { class: "lk-row" }, ...[...r].map((k) => b(k, () => press(k))), i === 2 ? b("Show", help, "lk-help") : null));
  return h("div", { class: "lks", role: "group", "aria-label": "Letters" }, ...rows);
}
