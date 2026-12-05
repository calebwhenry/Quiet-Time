// Tab in the notebook: a tiny box beside the cursor for a quick question. Nothing is kept once it closes.
import { h } from "./ui";
import { askQuick, md, plainText, currentAssistantCtx } from "./assistant";

const SPARK = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5Z" fill="currentColor"/></svg>`;
let current: { close(): void } | null = null;

/** Screen position of a character offset in a textarea (mirror-element technique). */
function caretRect(ta: HTMLTextAreaElement, pos: number) {
  const cs = getComputedStyle(ta);
  const m = document.createElement("div");
  for (const p of ["boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth",
    "borderBottomWidth", "borderLeftWidth", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform",
    "wordSpacing", "textIndent", "tabSize"] as const) (m.style as any)[p] = (cs as any)[p];
  Object.assign(m.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", top: "0", left: "-9999px" });
  m.textContent = ta.value.slice(0, pos);
  const mark = document.createElement("span");
  mark.textContent = "​";
  m.append(mark);
  document.body.append(m);
  const r = ta.getBoundingClientRect();
  const x = r.left + mark.offsetLeft - ta.scrollLeft, y = r.top + mark.offsetTop - ta.scrollTop;
  const lh = parseFloat(cs.lineHeight) || 24;
  m.remove();
  return { x, y, h: lh };
}

export function openQuickAsk(ta: HTMLTextAreaElement, page: () => Record<string, string>, onInsert: (text: string, at: number) => void) {
  current?.close();
  const at = ta.selectionEnd ?? ta.value.length;
  const input = h("input", { class: "qa-input", placeholder: "Ask… (e.g. “for God so loved”)", "aria-label": "Quick question for the assistant", autocomplete: "off" }) as HTMLInputElement;
  const out = h("div", { class: "qa-out", hidden: true, "aria-live": "polite" });
  const status = h("div", { class: "qa-status", hidden: true }, h("span", { class: "ai-dots" }, h("i"), h("i"), h("i")), h("span", {}, "Thinking"));
  const insertBtn = h("button", { class: "qa-insert", type: "button", hidden: true, title: "Put this answer in your notes (Enter)" }, "↵ Insert into notes");
  const box = h("div", { class: "qa", role: "dialog", "aria-label": "Quick question" },
    h("div", { class: "qa-row" }, h("span", { class: "qa-mark", html: SPARK }), input),
    status, out, h("div", { class: "qa-act" }, insertBtn));
  document.body.append(box);

  const place = () => {
    const c = caretRect(ta, at);
    const w = Math.min(420, window.innerWidth - 24);
    box.style.width = `${w}px`;
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, c.x - 18));
    const below = c.y + c.h + 6;
    const tall = box.offsetHeight;
    box.style.left = `${left}px`;
    box.style.top = `${below + tall > window.innerHeight - 12 ? Math.max(12, c.y - tall - 6) : below}px`;
  };
  place();
  requestAnimationFrame(() => box.classList.add("in"));
  input.focus();

  let answer = "", ctrl: AbortController | null = null, closed = false;
  const close = (refocus = true) => {
    if (closed) return;
    closed = true;
    ctrl?.abort();
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("resize", place);
    box.remove();
    if (current?.close === close) current = null;
    if (refocus) { ta.focus({ preventScroll: true }); ta.setSelectionRange(at, at); }
  };
  const outside = (e: PointerEvent) => { if (!box.contains(e.target as Node)) close(false); };
  document.addEventListener("pointerdown", outside, true);
  window.addEventListener("resize", place);
  current = { close };

  const insert = () => {
    if (!answer) return;
    const text = plainText(answer);
    close(false);
    onInsert(text, at);
  };
  insertBtn.onclick = insert;

  async function ask() {
    const q = input.value.trim();
    if (!q) return;
    ctrl?.abort();
    ctrl = new AbortController();
    answer = "";
    out.hidden = true; insertBtn.hidden = true; status.hidden = false;
    status.lastElementChild!.textContent = "Thinking";
    place();
    try {
      answer = await askQuick(q, { ...currentAssistantCtx(), notebook: page() }, {
        text: (acc) => { if (!acc) { out.hidden = true; return; } status.hidden = true; out.hidden = false; out.innerHTML = md(acc); place(); },
        tool: (label) => { status.hidden = false; status.lastElementChild!.textContent = label; place(); },
      }, ctrl.signal);
      out.hidden = false; out.innerHTML = md(answer);
      insertBtn.hidden = !answer;
      status.hidden = true;
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      status.hidden = true; out.hidden = false;
      out.replaceChildren(h("p", { class: "qa-err" }, e?.message ?? "Something went wrong."));
    }
    place();
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      // Enter asks; once an answer is showing and the question hasn't changed, Enter inserts it.
      if (answer && input.dataset.asked === input.value) insert();
      else { input.dataset.asked = input.value; ask(); }
    } else if (e.key === "Tab") { e.preventDefault(); close(); }
  });
}
