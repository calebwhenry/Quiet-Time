// Bullet lists in a plain textarea: "- " becomes a bullet, Enter continues the list, Tab / Shift+Tab nest it.
// Pure functions: each takes the text and selection and returns the edit to make (or null for "not a list").
export const MARKERS = ["•", "◦", "▪"];
const IND = "    ";
const MAX = 5;
export interface Edit { from: number; to: number; text: string; caret: number }

const lineStart = (v: string, pos: number) => v.lastIndexOf("\n", pos - 1) + 1;
const lineEnd = (v: string, pos: number) => { const i = v.indexOf("\n", pos); return i < 0 ? v.length : i; };
const BULLET = /^((?: {4})*)([•◦▪]) (.*)$/;
const bulletLine = (level: number, rest: string) => IND.repeat(level) + MARKERS[level % MARKERS.length] + " " + rest;

/** A continuation line inside a bullet (Shift+Enter): the bullet's indent plus two spaces, lined up with its text. */
const CONT = /^((?: {4})*) {2}(?! )(.*)$/;
export function parseCont(line: string) {
  if (BULLET.test(line)) return null;
  const m = CONT.exec(line);
  return m ? { level: m[1].length / 4, rest: m[2], prefix: m[1].length + 2 } : null;
}
/** For styling: "b<level>" for a bullet line, "c<level>" for a continuation line, "" otherwise. */
export function listAttr(line: string): string {
  const b = parseBullet(line);
  if (b) return `b${b.level}`;
  const c = parseCont(line);
  return c ? `c${c.level}` : "";
}

export function parseBullet(line: string) {
  const m = BULLET.exec(line);
  return m ? { level: m[1].length / 4, marker: m[2], rest: m[3], prefix: m[1].length + 2 } : null;
}

/** Just typed a space: "- " (optionally indented) at the start of a line becomes a bullet. */
export function onSpace(v: string, caret: number): Edit | null {
  const ls = lineStart(v, caret);
  const m = /^((?: {4})*)- $/.exec(v.slice(ls, caret));
  if (!m) return null;
  const level = Math.min(m[1].length / 4, MAX);
  const text = bulletLine(level, "");
  return { from: ls, to: caret, text, caret: ls + text.length };
}

/** Enter on a bullet: a new bullet at the same level; on an empty bullet, step out a level or end the list. */
export function onEnter(v: string, s: number, e: number): Edit | null {
  const ls = lineStart(v, s), le = lineEnd(v, s);
  // On a bullet's continuation line, Enter starts the next bullet.
  const c = parseCont(v.slice(ls, le));
  if (c && s >= ls + c.prefix) { const text = "\n" + bulletLine(c.level, ""); return { from: s, to: e, text, caret: s + text.length }; }
  const b = parseBullet(v.slice(ls, le));
  if (!b || s < ls + b.prefix) return null;
  if (!b.rest.trim() && s === e) {
    const text = b.level > 0 ? bulletLine(b.level - 1, "") : "";
    return { from: ls, to: le, text, caret: ls + text.length };
  }
  const text = "\n" + bulletLine(b.level, "");
  return { from: s, to: e, text, caret: s + text.length };
}

/** Shift+Enter in a bullet: a new line that stays inside the bullet, lined up with its text. */
export function onShiftEnter(v: string, s: number, e: number): Edit | null {
  const ls = lineStart(v, s), le = lineEnd(v, s);
  const line = v.slice(ls, le);
  const b = parseBullet(line) ?? parseCont(line);
  if (!b || s < ls + b.prefix) return null;
  const text = "\n" + IND.repeat(b.level) + "  ";
  return { from: s, to: e, text, caret: s + text.length };
}

/** Tab / Shift+Tab on a bullet: nest it one level deeper or bring it back out. */
export function onTab(v: string, s: number, shift: boolean): Edit | null {
  const ls = lineStart(v, s), le = lineEnd(v, s);
  const b = parseBullet(v.slice(ls, le));
  if (!b) return null;
  const level = Math.max(0, Math.min(MAX, b.level + (shift ? -1 : 1)));
  const text = bulletLine(level, b.rest);
  const delta = text.length - (le - ls);
  return { from: ls, to: le, text, caret: Math.max(ls + text.length - b.rest.length, s + delta) };
}

/** Backspace right after a bullet's marker: step out a level, or turn the line back into plain text. */
export function onBackspace(v: string, s: number, e: number): Edit | null {
  if (s !== e) return null;
  const ls = lineStart(v, s), le = lineEnd(v, s);
  // At the start of a continuation line: join it back onto the line above.
  const c = parseCont(v.slice(ls, le));
  if (c && ls > 0 && s === ls + c.prefix) {
    const sep = /\s$/.test(v.slice(0, ls - 1)) || !c.rest ? "" : " ";
    return { from: ls - 1, to: ls + c.prefix, text: sep, caret: ls - 1 + sep.length };
  }
  const b = parseBullet(v.slice(ls, le));
  if (!b || s !== ls + b.prefix) return null;
  const text = b.level > 0 ? bulletLine(b.level - 1, b.rest) : b.rest;
  return { from: ls, to: le, text, caret: ls + text.length - b.rest.length };
}

/** Apply an edit to a textarea, keeping the browser's undo history where it can. */
export function applyEdit(ta: HTMLTextAreaElement, ed: Edit) {
  ta.setSelectionRange(ed.from, ed.to);
  const ok = ed.text ? document.execCommand("insertText", false, ed.text) : document.execCommand("delete");
  if (!ok) {
    ta.setRangeText(ed.text, ed.from, ed.to, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  ta.setSelectionRange(ed.caret, ed.caret);
}
