// A small rich-text layer for the notebook: bold, italic, underline and two heading levels.
// Pages are stored as light Markdown (# Heading, ## Subheading, **bold**, *italic*, __underline__) so the
// text stays plain for search, tags, references and the assistant. The editor is a contenteditable whose
// DOM is read back into lines; bullets stay plain text ("    ◦ item"), handled by bullets.ts.
import { listAttr, MARKERS } from "./bullets";
export const B = 1, I = 2, U = 4, HL = 8;
export type Kind = "p" | "h1" | "h2";
export interface Run { t: string; f: number }
/** `m` ties a line to a moment in a recording ("<recording id>@<seconds>"); it lives beside the text, not in it. */
export interface Line { kind: Kind; runs: Run[]; m?: string }

const MARK: Record<number, string> = { [B]: "**", [I]: "*", [U]: "__", [HL]: "==" };

// ---------------------------------------------------------------- Markdown <-> lines (pure)
export function parseLine(src: string): Line {
  let kind: Kind = "p", s = src;
  if (s.startsWith("## ")) { kind = "h2"; s = s.slice(3); } else if (s.startsWith("# ")) { kind = "h1"; s = s.slice(2); }
  const runs: Run[] = [];
  let f = 0;
  const push = (c: string) => { const last = runs[runs.length - 1]; if (last && last.f === f) last.t += c; else runs.push({ t: c, f }); };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length && "\\*_#=".includes(s[i + 1])) { push(s[++i]); continue; }
    if (c === "=" && s[i + 1] === "=") { f ^= HL; i++; continue; }
    if (c === "*" && s[i + 1] === "*") { f ^= B; i++; continue; }
    if (c === "_" && s[i + 1] === "_") { f ^= U; i++; continue; }
    if (c === "*") { f ^= I; continue; }
    push(c);
  }
  return { kind, runs };
}
export const parseMd = (md: string): Line[] => md.split("\n").map(parseLine);

const esc = (t: string) => t.replace(/[\\*_=]/g, "\\$&");
export function lineToMd(l: Line): string {
  let out = l.kind === "h1" ? "# " : l.kind === "h2" ? "## " : "", f = 0, first = true;
  for (const r of merge(l.runs)) {
    if (!r.t) continue;
    for (const bit of [HL, B, I, U]) if ((f ^ r.f) & bit) out += MARK[bit];
    f = r.f;
    let t = esc(r.t);
    if (first && l.kind === "p" && t.startsWith("#")) t = "\\" + t;
    out += t; first = false;
  }
  for (const bit of [U, I, B, HL]) if (f & bit) out += MARK[bit];
  return out;
}
export const toMd = (lines: Line[]) => lines.map(lineToMd).join("\n");
export const lineText = (l: Line) => l.runs.map((r) => r.t).join("");
export const plainOf = (lines: Line[]) => lines.map(lineText).join("\n");
/** Markdown → plain text (for previews and search). */
export const stripMd = (md: string) => plainOf(parseMd(md));

function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) { if (!r.t) continue; const last = out[out.length - 1]; if (last && last.f === r.f) last.t += r.t; else out.push({ ...r }); }
  return out;
}

// ---------------------------------------------------------------- DOM
const TAG: Record<Kind, string> = { p: "div", h1: "h2", h2: "h3" };
const KIND: Record<string, Kind> = { H1: "h1", H2: "h1", H3: "h2", H4: "h2", H5: "h2", H6: "h2" };
const BLOCKS = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL", "BLOCKQUOTE", "PRE"]);
const FLAG: Record<string, number> = { B: B, STRONG: B, I: I, EM: I, U: U, MARK: HL };

export function blockFor(l: Line): HTMLElement {
  const el = document.createElement(TAG[l.kind]);
  for (const r of merge(l.runs)) {
    let node: Node = document.createTextNode(r.t);
    if (r.f & U) { const u = document.createElement("u"); u.append(node); node = u; }
    if (r.f & I) { const i = document.createElement("i"); i.append(node); node = i; }
    if (r.f & B) { const b = document.createElement("b"); b.append(node); node = b; }
    if (r.f & HL) { const m = document.createElement("mark"); m.append(node); node = m; }
    el.append(node);
  }
  if (!el.childNodes.length) el.append(document.createElement("br"));
  if (l.m) markBlock(el, l.m);
  const li = listAttr(lineText(l));
  if (li) el.dataset.li = li;
  return el;
}
export function markBlock(el: HTMLElement, m: string) {
  el.dataset.m = m;
  const t = Math.floor(Number(m.split("@")[1]) || 0);
  el.dataset.ts = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
export function render(root: HTMLElement, lines: Line[]) {
  root.replaceChildren(...(lines.length ? lines : [{ kind: "p" as Kind, runs: [] }]).map(blockFor));
}

interface Mark { node: Node; line: number; col: number }
/** Read the editor's DOM back into lines, noting where each text node (and each empty line) sits. */
export function scan(root: Node): { lines: Line[]; marks: Mark[] } {
  const lines: Line[] = [], marks: Mark[] = [];
  let cur: Line | null = null, curEl: Node | null = null;
  const open = (kind: Kind, el: Node) => { cur = { kind, runs: [] }; curEl = el; lines.push(cur); };
  const close = () => { if (cur && !lineText(cur)) marks.push({ node: curEl!, line: lines.length - 1, col: 0 }); cur = null; };
  const inline = (n: Node, f: number, kind: Kind, blockEl: Node) => {
    if (n.nodeType === 3) {
      const t = (n.nodeValue ?? "").replace(/ /g, " ").replace(/​/g, "");
      if (!cur) open(kind, blockEl);
      marks.push({ node: n, line: lines.length - 1, col: lineText(cur!).length });
      if (t) cur!.runs.push({ t, f });
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    if (el.tagName === "BR") {
      // A trailing <br> is only the browser's placeholder for an empty line.
      const isLast = !nextMeaningful(el, blockEl);
      if (!cur) open(kind, blockEl);
      if (!isLast) { close(); open(kind === "p" ? "p" : "p", blockEl); }
      return;
    }
    if (BLOCKS.has(el.tagName)) { close(); block(el); return; }
    const ff = f | (FLAG[el.tagName] ?? 0);
    el.childNodes.forEach((c) => inline(c, ff, kind, blockEl));
  };
  const block = (el: HTMLElement) => {
    const kind = KIND[el.tagName] ?? "p";
    open(kind, el);
    if (el.dataset?.m) cur!.m = el.dataset.m;
    el.childNodes.forEach((c) => inline(c, 0, kind, el));
    close();
  };
  root.childNodes.forEach((n) => {
    if (n.nodeType === 1 && BLOCKS.has((n as HTMLElement).tagName)) { close(); block(n as HTMLElement); }
    else inline(n, 0, "p", root);
  });
  close();
  if (!lines.length) lines.push({ kind: "p", runs: [] });
  return { lines, marks };
}
function nextMeaningful(el: Node, stop: Node): boolean {
  for (let n: Node | null = el; n && n !== stop; n = n.parentNode) {
    for (let s = n.nextSibling; s; s = s.nextSibling) if (s.nodeType === 1 || (s.nodeValue ?? "").length) return true;
  }
  return false;
}

const offsets = (lines: Line[]) => { const o: number[] = []; let x = 0; for (const l of lines) { o.push(x); x += lineText(l).length + 1; } return o; };

/** Caret / selection → offsets in the plain text (lines joined by "\n"). */
export function getSel(root: HTMLElement): { s: number; e: number } | null {
  const sel = getSelection();
  if (!sel || !sel.rangeCount || !root.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0);
  return { s: pointOffset(root, r.startContainer, r.startOffset), e: pointOffset(root, r.endContainer, r.endOffset) };
}
function pointOffset(root: HTMLElement, node: Node, off: number): number {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, off);
  const { lines } = scan(range.cloneContents());
  let n = plainOf(lines).length;
  if (node === root && off > 0 && off < root.childNodes.length) n += 1;
  return n;
}
/** A DOM point for a plain-text offset. */
function pointAt(root: HTMLElement, pos: number): [Node, number] {
  const { lines, marks } = scan(root);
  const o = offsets(lines);
  let li = o.length - 1;
  while (li > 0 && o[li] > pos) li--;
  const col = Math.min(pos - o[li], lineText(lines[li]).length);
  let best: [Node, number] | null = null;
  for (const m of marks) {
    if (m.line !== li) continue;
    if (m.node.nodeType === 3) {
      const len = (m.node.nodeValue ?? "").replace(/​/g, "").length;
      if (col >= m.col && col <= m.col + len) { best = [m.node, col - m.col]; if (col < m.col + len) break; }
    } else if (!best) best = [m.node, 0];
  }
  return best ?? [root, root.childNodes.length];
}
export function rangeAt(root: HTMLElement, s: number, e = s): Range {
  const r = document.createRange();
  const [a, ao] = pointAt(root, s), [b, bo] = pointAt(root, e);
  r.setStart(a, ao); r.setEnd(b, bo);
  return r;
}
export function setSel(root: HTMLElement, s: number, e = s) {
  const sel = getSelection(); if (!sel) return;
  sel.removeAllRanges(); sel.addRange(rangeAt(root, s, e));
}

/** True when the DOM has drifted from the shapes we render (pasted markup, Chrome's styled spans, stray text). */
export function needsTidy(root: HTMLElement): boolean {
  if (!root.childNodes.length) return true;
  for (const n of Array.from(root.childNodes)) {
    if (n.nodeType !== 1) return true;
    const t = (n as HTMLElement).tagName;
    if (t !== "DIV" && t !== "H2" && t !== "H3") return true;
  }
  return !!root.querySelector(":scope > * :is(div, p, h1, h2, h3, h4, h5, h6, li, ul, ol), span, font, [style], :scope > * br:not(:last-child)");
}

/** Change the kind of the line(s) under the selection, keeping the caret where it was. */
export function setKind(root: HTMLElement, kind: Kind | "toggle-h1" | "toggle-h2") {
  const sel = getSel(root); if (!sel) return;
  const { lines } = scan(root);
  const o = offsets(lines);
  const first = lineAt(o, sel.s), last = lineAt(o, sel.e);
  const want: Kind = kind === "toggle-h1" ? (lines[first].kind === "h1" ? "p" : "h1") : kind === "toggle-h2" ? (lines[first].kind === "h2" ? "p" : "h2") : kind;
  for (let i = first; i <= last; i++) lines[i] = { ...lines[i], kind: want, runs: want === "p" ? lines[i].runs : lines[i].runs.map((r) => ({ ...r, f: r.f & ~B })) };
  render(root, lines);
  setSel(root, sel.s, sel.e);
  root.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "formatBlock" }));
}
export const lineAt = (o: number[], pos: number) => { let i = o.length - 1; while (i > 0 && o[i] > pos) i--; return i; };
export const lineOffsets = offsets;
export function kindAt(root: HTMLElement): Kind {
  const sel = getSel(root); if (!sel) return "p";
  const { lines } = scan(root);
  return lines[lineAt(offsets(lines), sel.s)].kind;
}

/** Keep each line's list styling current while typing (bullets and their continuation lines). */
export function paintLists(root: HTMLElement) {
  for (const el of Array.from(root.children) as HTMLElement[]) {
    const li = listAttr((el.textContent ?? "").replace(/\u00a0/g, " "));
    if (li) { if (el.dataset.li !== li) el.dataset.li = li; } else if (el.dataset.li) delete el.dataset.li;
  }
}
/** Hanging indents: wrapped lines of a bullet line up with its text, measured in the editor's own font. */
export function measureHang(root: HTMLElement) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return;
  const cs = getComputedStyle(root);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  for (let n = 0; n <= 5; n++) {
    const ind = "    ".repeat(n);
    root.style.setProperty(`--hb${n}`, `${ctx.measureText(`${ind}${MARKERS[n % MARKERS.length]} `).width.toFixed(2)}px`);
    root.style.setProperty(`--hc${n}`, `${ctx.measureText(`${ind}  `).width.toFixed(2)}px`);
  }
}

/** Turn a flag on for the selected text, or off if all of it already has it (used for highlighting). */
export function toggleFlag(root: HTMLElement, flag: number): boolean {
  const sel = getSel(root);
  if (!sel || sel.s === sel.e) return false;
  const { lines } = scan(root);
  const o = offsets(lines);
  const chars = lines.map((l) => l.runs.flatMap((r) => [...r.t].map((c) => ({ c, f: r.f }))));
  const each = (fn: (ch: { c: string; f: number }) => void) => lines.forEach((_, i) => chars[i].forEach((ch, j) => {
    const at = o[i] + j; if (at >= sel.s && at < sel.e) fn(ch);
  }));
  let all = true;
  each((ch) => { if (!(ch.f & flag)) all = false; });
  each((ch) => { ch.f = all ? ch.f & ~flag : ch.f | flag; });
  const next = lines.map((l, i) => ({ ...l, runs: merge(chars[i].map((ch) => ({ t: ch.c, f: ch.f }))) }));
  render(root, next);
  setSel(root, sel.s, sel.e);
  return true;
}
/** Is the caret (or all of the selection) highlighted? */
export function flagAt(root: HTMLElement, flag: number): boolean {
  const sel = getSel(root); if (!sel) return false;
  const { lines } = scan(root);
  const o = offsets(lines);
  let any = false, all = true;
  lines.forEach((l, i) => { let x = o[i]; for (const r of l.runs) for (const _ of r.t) {
    const inside = sel.s === sel.e ? x === sel.s - 1 : x >= sel.s && x < sel.e;
    if (inside) { any = true; if (!(r.f & flag)) all = false; }
    x++;
  } });
  return any && all;
}
