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
  const b = parseBullet(v.slice(ls, le));
  if (!b || s < ls + b.prefix) return null;
  if (!b.rest.trim() && s === e) {
    const text = b.level > 0 ? bulletLine(b.level - 1, "") : "";
    return { from: ls, to: le, text, caret: ls + text.length };
  }
  const text = "\n" + bulletLine(b.level, "");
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
