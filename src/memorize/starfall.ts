// Starfall: the words come down as lights, in order. Say each one (its first letter) before it lands. The word fades
// in as it falls, so catching it while it's still dark means it was remembered, and counts three times over.
import { h } from "../ui";
import type { Sky } from "./sky";
import type { Line, Word } from "./text";
import * as snd from "./sound";

interface Drop { w: Word; i: number; x: number; y: number; hue: string; shown: boolean }
export interface Falling { el: HTMLElement; key(k: string): void; show(): void; stop(): void }
const LANTERN = `<svg viewBox="0 0 16 20" width="16" height="20" aria-hidden="true"><path d="M8 1v2M4.6 5.2h6.8l1.4 3v6.4l-1.4 2.6H4.6l-1.4-2.6V8.2z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path class="lf" d="M8 8.2c1.7 2 2.2 3 2.2 4.2A2.2 2.2 0 0 1 8 14.7a2.2 2.2 0 0 1-2.2-2.3C5.8 11.2 6.3 10.2 8 8.2z"/></svg>`;

export function starfall(sky: Sky, lines: Line[], tunes: number[][], best: number, onRun: (run: number) => void, onEnd: (score: number, caught: number, dark: number) => void): Falling {
  const words = lines.flatMap((l, li) => l.words.map((w, wi) => ({ w, tune: tunes[li][wi], first: wi === 0 ? l.verse : 0 })));
  const lamps = Array.from({ length: 5 }, () => h("span", { class: "lamp", html: LANTERN }));
  const scoreEl = h("strong", {}, "0"), said = h("p", { class: "sf-said", "aria-hidden": "true" });
  const el = h("div", { class: "sf" }, h("div", { class: "sf-top" }, h("div", { class: "sf-lamps", role: "img", "aria-label": "Five lanterns" }, ...lamps), h("div", { class: "sf-score" }, scoreEl, best ? h("span", {}, `Best ${best}`) : h("span", {}, "points"))), h("div", { class: "grow" }), said);
  let drops: Drop[] = [], next = 0, left = 5, score = 0, run = 0, caught = 0, dark = 0, pace = 1, wait = .8, over = false, size = { w: 0, h: 0 };
  const font = (px: number) => `400 ${px}px "Source Serif 4 Variable", Georgia, serif`;
  const put = (w: Word, ok: boolean) => { said.append(h("span", { class: ok ? "" : "miss" }, w.raw), w.tight ? "" : " "); while (said.childNodes.length > 24) said.firstChild!.remove(); };
  const spawn = () => {
    const k = next % words.length, { w } = words[k];
    if (k === 0 && next) { pace *= 1.15; snd.lift(); said.replaceChildren(); }
    next++;
    if (w.auto) return;
    const t = next * .72, x = .5 + .33 * Math.sin(t) + .06 * Math.sin(t * 2.7);
    drops.push({ w, i: k, x, y: -.04, hue: ["#ffdfa6", "#ffc98a", "#cfe0ff", "#ffd3c2"][next % 4], shown: false });
  };
  sky.layer = (g, dt, W, H) => {
    if (over) return;
    size = { w: W, h: H };
    const floor = H - Math.max(120, el.parentElement?.querySelector(".lks")?.clientHeight ?? 0) - 74, speed = (floor / 7.5) * pace;
    wait -= dt;
    if (wait <= 0 && drops.length < 4) { spawn(); wait = drops.length ? 1.55 / pace : .1; }
    if (!drops.length && wait > .25) wait = .1;
    const px = W < 600 ? 22 : 30;
    for (const [n, d] of [...drops].entries()) {
      d.y += (speed * dt) / floor;
      const x = d.x * W, y = d.y * floor, see = d.shown ? 1 : Math.min(1, Math.max(0, (d.y - .38) / .3));
      const grd = g.createRadialGradient(x, y, 0, x, y, n ? 20 : 34); grd.addColorStop(0, d.hue); grd.addColorStop(.18, d.hue); grd.addColorStop(1, "rgba(255,220,160,0)");
      g.globalAlpha = n ? .55 : 1; g.fillStyle = grd; g.beginPath(); g.arc(x, y, n ? 20 : 34, 0, 6.283); g.fill();
      const tail = g.createLinearGradient(x, y - 90, x, y); tail.addColorStop(0, "rgba(255,226,170,0)"); tail.addColorStop(1, "rgba(255,226,170,.5)"); g.strokeStyle = tail; g.lineWidth = n ? 1.5 : 2.5; g.beginPath(); g.moveTo(x, y - 90); g.lineTo(x, y); g.stroke();
      if (see > 0) { g.globalAlpha = see * (n ? .4 : 1); g.font = font(px); g.textAlign = "center"; g.fillStyle = "#fff"; g.fillText(d.w.raw, Math.min(W - 60, Math.max(60, x)), y + 38 + px * .3); }
      if (!n && d.y > .8) { g.globalAlpha = (d.y - .8) * 3; g.strokeStyle = "#ff9d7a"; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 30, 0, 6.283); g.stroke(); }
    }
    g.globalAlpha = 1;
    const d = drops[0];
    if (d && d.y >= 1) { // landed
      drops.shift(); put(d.w, false); run = 0; onRun(0); snd.slip(); pace = Math.max(.7, pace * .88);
      left--; lamps[left].classList.add("out"); sky.burst({ x: d.x * W, y: floor }, 14, .35, ["#8fa0d8"]);
      if (!left) { over = true; sky.layer = null; onEnd(score, caught, dark); }
    }
  };
  return {
    el,
    key(k) {
      const d = drops[0];
      if (over || !d || !/^[a-z]$/i.test(k)) return;
      if (k.toLowerCase() !== d.w.key) { run = 0; onRun(0); d.shown = true; snd.slip(); return; }
      drops.shift(); caught++; run++; onRun(run);
      const early = !d.shown && d.y < .5; if (early) dark++;
      score += (early ? 3 : 1) * (run >= 25 ? 3 : run >= 10 ? 2 : 1); scoreEl.textContent = String(score);
      if (caught % 10 === 0) pace *= 1.05;
      put(d.w, true); snd.note(words[d.i].tune, 1, Math.min(1, run / 40));
      sky.burst({ x: d.x * size.w, y: d.y * (size.h - 190) }, early ? 26 : 12, early ? .75 : .45);
    },
    show() { if (drops[0]) { drops[0].shown = true; run = 0; onRun(0); } },
    stop() { over = true; sky.layer = null; },
  };
}
