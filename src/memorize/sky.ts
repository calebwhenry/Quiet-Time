// The night behind it all: small stars, sparks that fly from each word, bursts and shooting stars. One canvas.
import { seeded } from "./text";

type RGB = [number, number, number];
const KEYS: { p: number; c: [RGB, RGB, RGB] }[] = [
  { p: 0, c: [[6, 9, 26], [14, 20, 50], [30, 36, 80]] },
  { p: .45, c: [[10, 16, 46], [32, 36, 92], [70, 58, 120]] },
  { p: .8, c: [[18, 28, 78], [74, 62, 130], [170, 104, 136]] },
  { p: .93, c: [[28, 50, 116], [120, 92, 146], [232, 150, 122]] },
  { p: 1, c: [[62, 116, 184], [238, 178, 142], [255, 224, 172]] },
];
/** From deep night (0) to sunrise (1). */
export function paintNight(el: HTMLElement, p: number) {
  const i = Math.max(1, KEYS.findIndex((k) => k.p >= p)), a = KEYS[i - 1], b = KEYS[i], f = Math.min(1, Math.max(0, (p - a.p) / (b.p - a.p)));
  a.c.forEach((c, k) => el.style.setProperty(`--n${k}`, `rgb(${c.map((v, j) => Math.round(v + (b.c[k][j] - v) * f)).join(" ")})`));
  el.style.setProperty("--night", String(1 - Math.max(0, (p - .9) * 10)));
}
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Bit { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; hue: string; to?: { x: number; y: number; cx: number; cy: number; sx: number; sy: number }; done?: () => void; trail?: boolean }
export class Sky {
  readonly el = document.createElement("canvas");
  private g = this.el.getContext("2d")!;
  private bits: Bit[] = [];
  private field: { x: number; y: number; r: number; a: number; w: number; s: number }[] = [];
  private w = 0; private h = 0; private dpr = 1; private last = 0; private dead = false; private quiet = calm(); private still = false;
  /** Drawn over the stars each frame (Starfall uses it). */
  layer: ((g: CanvasRenderingContext2D, dt: number, w: number, h: number) => void) | null = null;
  constructor() {
    this.el.className = "mem-cv"; this.el.setAttribute("aria-hidden", "true");
    const r = seeded(4242);
    this.field = Array.from({ length: 240 }, () => ({ x: r(), y: r() ** 1.35, r: .35 + r() ** 3 * 1.5, a: .25 + r() * .6, w: r() * 6.28, s: .4 + r() * 1.4 }));
    // Thicker along the Milky Way, which the page draws as a faint slanted glow.
    for (let i = 0; i < 260; i++) { const t = r(), off = (r() + r() + r() - 1.5) * .17; this.field.push({ x: -.05 + t * 1.1, y: .86 - t * .78 + off, r: .25 + r() ** 4 * .9, a: .16 + r() * .42, w: r() * 6.28, s: .3 + r() }); }
  }
  start() { this.size(); this.last = performance.now(); requestAnimationFrame(this.frame); }
  stop() { this.dead = true; }
  size() {
    const r = this.el.getBoundingClientRect(); this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height; this.el.width = Math.round(r.width * this.dpr); this.el.height = Math.round(r.height * this.dpr); this.still = false;
  }
  private frame = (t: number) => {
    if (this.dead || !this.el.isConnected) { this.dead = true; return; }
    requestAnimationFrame(this.frame);
    const dt = Math.min(.05, (t - this.last) / 1000); this.last = t;
    if (this.quiet && this.still && !this.bits.length && !this.layer) return;
    const { g, w, h } = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.fillStyle = "#fff";
    for (const s of this.field) { g.globalAlpha = s.a * (this.quiet ? .8 : .62 + .38 * Math.sin(s.w + (t / 1000) * s.s)); g.beginPath(); g.arc(s.x * w, s.y * h, s.r, 0, 6.283); g.fill(); }
    g.globalAlpha = 1; this.still = true;
    this.layer?.(g, dt, w, h);
    g.globalCompositeOperation = "lighter";
    this.bits = this.bits.filter((b) => {
      b.life += dt; const k = b.life / b.max;
      if (k >= 1) { b.done?.(); return false; }
      if (k < 0) return true;
      const px = b.x, py = b.y;
      if (b.to) { const e = k * k * (3 - 2 * k), u = 1 - e; b.x = u * u * b.to.sx + 2 * u * e * b.to.cx + e * e * b.to.x; b.y = u * u * b.to.sy + 2 * u * e * b.to.cy + e * e * b.to.y; }
      else { b.x += b.vx * dt; b.y += b.vy * dt; if (!b.trail) { b.vx *= 1 - 1.9 * dt; b.vy = b.vy * (1 - 1.9 * dt) + 26 * dt; } }
      const a = b.to ? Math.min(1, k * 6) * (1 - k * .25) : (1 - k) ** 1.4;
      g.globalAlpha = a; g.fillStyle = g.strokeStyle = b.hue;
      if (b.trail || b.to) { const n = b.trail ? .1 : 2.6; g.lineWidth = b.r; g.lineCap = "round"; g.globalAlpha = a * .5; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.trail ? b.x - b.vx * n : b.x - (b.x - px) * n, b.trail ? b.y - b.vy * n : b.y - (b.y - py) * n); g.stroke(); g.globalAlpha = a; }
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, 6.283); g.fill();
      g.globalAlpha = a * .22; g.beginPath(); g.arc(b.x, b.y, b.r * 3.4, 0, 6.283); g.fill();
      return true;
    });
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  };
  /** A point on the page, in this canvas's own measure. */
  at(el: Element, fx = .5, fy = .5) { const r = el.getBoundingClientRect(), c = this.el.getBoundingClientRect(); return { x: r.left - c.left + r.width * fx, y: r.top - c.top + r.height * fy }; }
  /** A word's light travels to the star it belongs to. */
  spark(from: { x: number; y: number }, to: { x: number; y: number }, bright = 0, done?: () => void) {
    if (this.quiet) { done?.(); return; }
    const side = (Math.random() - .5) * 160;
    this.bits.push({ ...from, vx: 0, vy: 0, life: 0, max: .62 + Math.random() * .16, r: 1.5 + bright * 1.3, hue: bright > .6 ? "#ffe6ad" : "#ffd9a0", done, to: { ...to, sx: from.x, sy: from.y, cx: (from.x + to.x) / 2 + side, cy: Math.min(from.y, to.y) + Math.abs(from.y - to.y) * .35 } });
  }
  burst(p: { x: number; y: number }, n = 40, power = 1, hues = ["#fff3d6", "#ffd28c", "#ffb37a", "#cfe0ff"]) {
    if (this.quiet) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = (40 + Math.random() * 240) * power; this.bits.push({ ...p, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: .7 + Math.random() * 1.1, r: .7 + Math.random() * 1.9, hue: hues[i % hues.length] }); }
  }
  shooting(n = 1) {
    if (this.quiet) return;
    for (let i = 0; i < n; i++) this.bits.push({ x: this.w * (.2 + Math.random() * .8), y: this.h * Math.random() * .3, vx: -(520 + Math.random() * 260), vy: 210 + Math.random() * 120, life: -i * .28 - Math.random() * .2, max: 1 + Math.random() * .4, r: 1.5, hue: "#fff", trail: true });
  }
}
