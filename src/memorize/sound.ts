// Every word is a note, and a verse always plays the same tune: the melody becomes one more way to remember it.
// Everything is synthesised here; there are no audio files.
import { seeded, type Line } from "./text";

const KEY = "qt-mem-sound";
let on = localStorage.getItem(KEY) !== "off";
export const soundOn = () => on;
export function setSound(v: boolean) { on = v; localStorage.setItem(KEY, v ? "on" : "off"); if (v) { wake(); note(4, .5); } }

let ctx: AudioContext | null = null, out: GainNode, wet: GainNode;
/** Browsers allow sound only after a tap or key press, so this is called from one. */
export function wake() {
  if (!on) return;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const cap = ctx.createDynamicsCompressor();
      out = ctx.createGain(); out.gain.value = .3; out.connect(cap); cap.connect(ctx.destination);
      const len = ctx.sampleRate * 2.4, room = ctx.createBuffer(2, len, ctx.sampleRate); // a large, quiet room
      for (let c = 0; c < 2; c++) { const d = room.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
      const hall = ctx.createConvolver(); hall.buffer = room;
      wet = ctx.createGain(); wet.gain.value = .34; wet.connect(hall); hall.connect(out);
    }
    if (ctx.state === "suspended") ctx.resume();
  } catch { ctx = null; }
}
const SCALE = [0, 2, 4, 7, 9]; // no two of these clash, whatever is played
const hz = (deg: number) => 261.63 * 2 ** ((Math.floor(deg / 5) * 12 + SCALE[((deg % 5) + 5) % 5]) / 12);

function tone(f: number, vol: number, len: number, when = 0, type: OscillatorType = "sine", attack = .006) {
  if (!ctx || !on) return;
  const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(g); g.connect(out); g.connect(wet); o.start(t); o.stop(t + len + .05);
}
/** `shine` 0–1 adds overtones as a run without slips grows. */
export function note(deg: number, vol = 1, shine = 0) {
  tone(hz(deg), .34 * vol, 1.1); tone(hz(deg) * 2, (.07 + .1 * shine) * vol, .7);
  if (shine > .35) tone(hz(deg + 2), .09 * shine * vol, .9);
  if (shine > .7) tone(hz(deg + 5) * 2, .05 * shine * vol, .6);
}
export const slip = () => { tone(110, .2, .28, 0, "triangle"); tone(104, .12, .3, 0, "triangle"); };
export const lift = () => [0, 2, 4].forEach((d, i) => tone(hz(d + 5), .14, 1, i * .07));
export function star() { [0, 2, 4, 5, 7, 9].forEach((d, i) => tone(hz(d + 2), .2, 1.9, i * .075)); tone(hz(-5), .22, 2.6, .1, "triangle", .05); }
export function chord(deg = 0, len = 4) { [-5, 0, 2, 4, 7].forEach((d, i) => tone(hz(d + deg), .15, len, i * .05, i ? "sine" : "triangle", .3)); }
export function dawn() { chord(0, 5); setTimeout(() => chord(3, 5), 1300); setTimeout(() => { chord(5, 7); star(); }, 2600); }

/** The tune of a verse: it wanders by small steps and comes to rest at the end of each phrase. */
export function tuneOf(line: Line, seed: number): number[] {
  const r = seeded(seed * 97 + line.verse), out: number[] = [];
  let d = 2 + Math.floor(r() * 3);
  const ends = new Map(line.phrases.map(([, z], i) => [z - 1, i === line.phrases.length - 1 ? 0 : [2, 5, 4][Math.floor(r() * 3)]]));
  line.words.forEach((_, i) => {
    const e = ends.get(i);
    if (e !== undefined) d = e; else d = Math.max(-1, Math.min(9, d + [-2, -1, 1, 1, 2, -1][Math.floor(r() * 6)]));
    out.push(d);
  });
  return out;
}

// ---------- hearing the verse read ----------
export const canSpeak = () => "speechSynthesis" in window;
export function speak(text: string, done?: () => void) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text), v = speechSynthesis.getVoices().filter((x) => x.lang.startsWith("en"));
  const best = v.find((x) => /natural|premium|enhanced|neural/i.test(x.name)) ?? v.find((x) => /samantha|daniel|google us/i.test(x.name)) ?? v.find((x) => x.lang === "en-US") ?? v[0];
  if (best) u.voice = best;
  u.lang = "en-US"; u.rate = .88; u.onend = u.onerror = () => done?.();
  speechSynthesis.speak(u);
}
export const hush = () => { if (canSpeak()) speechSynthesis.cancel(); };
