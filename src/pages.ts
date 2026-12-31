import { sb } from "./supabase";
import { allDocs, newDoc, getTx, todayDay, flush, saveTx, saveDoc, loadProfile, saveProfile, versionOf, type Plan, type DocRec, type TxRec } from "./store";
import * as idb from "./idb";
import { dropVersion, keepVersion, shelf, versionInfo, KEEPABLE, type Version } from "./versions";
import { verseIdsInRange, parseRefs, BOOK_NAMES, splitId, formatRange } from "./books";
import { h, fmtDate, addDays, ask } from "./ui";
import { isDesktop, saveText, SITE } from "./desktop";
import { shell } from "./home";
import { allowTranscribing, transcribing } from "./recorder";
import { securityCard, deleteAccountCard, birthdayField, ageOn, MIN_AGE } from "./auth";
import SEGMENTS from "./data/segments.json";
import { gathered, orderOf, PLANS, seasonOf } from "./retime";
import { importLayout, loadLayout } from "./layout";
import { moveSermonsToNotebook } from "./lessons";
import { docEditor, noteCard, searchNotes, bookOptions, refsText } from "./notes";



export async function notesPage(root: HTMLElement, params: URLSearchParams) {
  const text = h("input", { type: "search", placeholder: "Words…", value: params.get("q") ?? "" });
  const ref = h("input", { placeholder: "Reference (e.g. Gen 1, John 1:1-5)", value: params.get("ref") ?? "" });
  const book = h("select", {}, h("option", { value: "" }, "Any book"), ...bookOptions());
  const tagSel = h("select", {}, h("option", { value: "" }, "Any tag"));
  const results = h("div", { class: "note-list" });
  const editorSlot = h("div", { class: "editor-slot" });
  const all = await allDocs("notes");
  const tags = [...new Set(all.flatMap((n) => n.tags))].sort();
  tagSel.append(...tags.map((t) => h("option", { value: t }, t)));
  if (params.get("tag")) tagSel.value = params.get("tag")!;

  const run = async () => {
    const notes = await allDocs("notes");
    const refs = ref.value.trim() ? parseRefs(ref.value) : null;
    const res = searchNotes(notes, { text: text.value, tag: tagSel.value || undefined, ref: refs, book: book.value ? +book.value : undefined });
    results.replaceChildren(h("div", { class: "muted small" }, `${res.length} note${res.length === 1 ? "" : "s"}`), ...res.map((n) => noteCard(n, open)));
  };
  const open = (d: DocRec) => editorSlot.replaceChildren(docEditor(d, { onChange: run, onClose: () => { editorSlot.replaceChildren(); run(); } }));
  [text, ref, book, tagSel].forEach((el) => el.addEventListener("input", run));
  shell(root, "Sticky notes",
    h("div", { class: "filters" }, text, ref, book, tagSel,
      h("button", { class: "primary", onclick: () => open(newDoc("notes", { refs: parseRefs(ref.value) ?? [] })) }, "+ New note")),
    h("div", { class: "split" }, results, editorSlot));
  const id = params.get("id");
  if (id) { const d = all.find((n) => n.id === id); if (d) open(d); }
  run();
}

export function planPage(root: HTMLElement, plan: Plan | null) {
  if (!plan) { shell(root, "Plan", h("p", {}, "Plan not loaded.")); return; }
  const today = todayDay(plan);
  const segs: any[] = plan.meta?.segments ?? (SEGMENTS as any[]);
  const blocks: HTMLElement[] = [];
  let d = 1;
  for (const s of segs) {
    const season = seasonOf(s);
    const days = [];
    for (let k = d; k < d + s.days; k++) {
      days.push(h("li", { class: k === today ? "today" : "" }, h("a", { href: `#/day/${k}` },
        h("span", { class: "muted" }, `Day ${k} · ${fmtDate(addDays(plan.start_date, k - 1), { month: "short", day: "numeric" })}`), " ",
        gathered(plan.days[k - 1]).map((p) => p.label).join("; "))));
    }
    blocks.push(h("details", { class: "card seg", open: today >= d && today < d + s.days },
      h("summary", {}, h("strong", {}, season.title), season.with ? ` with ${season.with}` : null,
        h("span", { class: "muted small" }, ` · Days ${d}–${d + s.days - 1}`)),
      h("p", { class: "small" }, s.rationale), h("ol", { class: "days" }, ...days)));
    d += s.days;
  }
  shell(root, "Your plan", h("p", { class: "muted" }, `${PLANS.find((p) => p.id === orderOf(plan))!.name} · ${fmtDate(plan.start_date, { month: "long", day: "numeric", year: "numeric" })} to ${fmtDate(plan.end_date, { month: "long", day: "numeric", year: "numeric" })}`), ...blocks);
}

// ---------- Backup ----------
async function fetchAll(table: string, cols: string, order: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(cols).order(order).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/** Save an export: the Mac app asks where to put it; a browser downloads it. */
async function download(name: string, text: string, type: string): Promise<boolean> {
  if (isDesktop) return saveText(name, text);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export function settingsPage(root: HTMLElement, plan: Plan | null) {
  const status = h("p", { class: "muted", role: "status" });
  const stamp = () => new Date().toISOString().slice(0, 10);

  async function gather() {
    await flush();
    const tx = await fetchAll("transcriptions", "verse_id,typed,status,revision,updated_at,completed_at", "verse_id");
    const localTx = await idb.getAll<TxRec>("tx");
    const map = new Map(tx.map((r) => [r.verse_id, r]));
    for (const l of localTx) { const r = map.get(l.verse_id); if (!r || (l.typed !== r.typed && l.revision >= (r.revision ?? 0))) map.set(l.verse_id, { ...r, ...l, local_only: true }); }
    const notes = await fetchAll("notes", "id,title,body,refs,tags,revision,created_at,updated_at,deleted_at", "created_at");
    const sermons = await fetchAll("sermons", "id,title,body,refs,note_ids,revision,created_at,updated_at,deleted_at", "created_at");
    const notebook = await fetchAll("notebook", "id,title,body,refs,tags,meta,revision,created_at,updated_at,deleted_at", "created_at").catch(() => []);
    const { data: progress } = await sb.from("user_progress").select("*").maybeSingle();
    // Section titles belong to the translation, not to what he has written.
    if ((progress as any)?.prefs) delete (progress as any).prefs.bible_layout;
    return { app: "quiet-time", format: 1, exported_at: new Date().toISOString(),
      transcriptions: [...map.values()].sort((a, b) => a.verse_id - b.verse_id), notes, sermons, notebook, progress };
  }

  const exportJson = async () => {
    status.textContent = "Preparing…";
    try { const d = await gather();
      if (!(await download(`quiet-time-backup-${stamp()}.json`, JSON.stringify(d, null, 1), "application/json"))) { status.textContent = ""; return; }
      status.textContent = `Exported ${d.transcriptions.length} verses, ${d.notes.length} notes, ${d.notebook.length} notebook pages.`; }
    catch (e: any) { status.textContent = "Export failed: " + e.message; }
  };
  const exportMd = async () => {
    status.textContent = "Preparing…";
    try {
      const d = await gather();
      const lines: string[] = ["# My transcription", ""];
      let lastB = 0, lastC = 0;
      for (const t of d.transcriptions) {
        if (!t.typed) continue;
        const { b, c, v } = splitId(t.verse_id);
        if (b !== lastB) { lines.push("", `## ${BOOK_NAMES[b - 1]}`); lastB = b; lastC = 0; }
        if (c !== lastC) { lines.push("", `### ${BOOK_NAMES[b - 1]} ${c}`, ""); lastC = c; }
        lines.push(`${v} ${t.typed.replace(/\s*\n\s*/g, " / ")}`);
      }
      lines.push("", "# Sticky notes", "");
      for (const n of d.notes.filter((n: any) => !n.deleted_at)) {
        lines.push(`## ${n.title || "Untitled"}`, `*${refsText(n.refs)}${n.tags.length ? " · " + n.tags.map((t: string) => "#" + t).join(" ") : ""} · ${n.updated_at.slice(0, 10)}*`, "", n.body, "");
      }
      lines.push("# Notebook", "");
      const folderName = new Map<string, string>(d.notebook.filter((p: any) => p.meta?.type === "folder" && !p.deleted_at).map((f: any) => [f.id, f.title || "Untitled folder"]));
      for (const p of d.notebook.filter((p: any) => !p.deleted_at && p.meta?.type !== "folder")) {
        const m = p.meta ?? {};
        lines.push(`## ${p.title || "Untitled"}`, `*${[folderName.get(m.folder), ...(m.mode === "own" ? ["My lesson", m.passage] : [m.speaker]), m.source, m.heard_on, refsText(p.refs)].filter(Boolean).join(" · ")}*`, "", p.body, "");
      }
      if (!(await download(`quiet-time-${stamp()}.md`, lines.join("\n"), "text/markdown"))) { status.textContent = ""; return; }
      status.textContent = "Markdown exported.";
    } catch (e: any) { status.textContent = "Export failed: " + e.message; }
  };
  const file = h("input", { type: "file", accept: "application/json" });
  const restore = async () => {
    const f = file.files?.[0];
    if (!f) { status.textContent = "Choose a backup file first."; return; }
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== "quiet-time") throw new Error("Not a Quiet Time backup");
      const ids: number[] = d.transcriptions.map((t: any) => t.verse_id).sort((a: number, b: number) => a - b);
      const existing = await fetchAll("transcriptions", "verse_id,typed", "verse_id");
      const have = new Map(existing.map((r) => [r.verse_id, r.typed]));
      let added = 0, skipped = 0;
      const local = await getTx(ids);
      for (const t of d.transcriptions) {
        if (have.get(t.verse_id) || local.get(t.verse_id)?.typed) { skipped++; continue; }
        await saveTx(t.verse_id, t.typed, t.status); added++;
      }
      const docsHave = new Set((await idb.getAll<DocRec>("docs")).map((x) => x.id));
      let docs = 0;
      for (const [kind, arr] of [["notes", d.notes], ["sermons", d.sermons], ["notebook", d.notebook ?? []]] as const) {
        for (const n of arr as any[]) {
          if (docsHave.has(n.id) || n.deleted_at) continue;
          await saveDoc({ id: n.id, kind, title: n.title, body: n.body, refs: n.refs ?? [], tags: n.tags ?? [], note_ids: n.note_ids ?? [], meta: n.meta ?? undefined,
            revision: 0, deleted: false, created_at: n.created_at, updated_at: n.updated_at }); docs++;
        }
      }
      await moveSermonsToNotebook(); // older backups may hold sermon drafts
      status.textContent = `Restored ${added} verses and ${docs} notes and pages. Skipped ${skipped} verses that already have text (nothing was overwritten).`;
    } catch (e: any) { status.textContent = "Restore failed: " + e.message; }
  };

  // Paragraphs and section titles come from a private file, added once.
  const layoutMsg = h("p", { class: "small", role: "status" }, "Checking…");
  const layoutFile = h("input", { type: "file", accept: "application/json,.json", "aria-label": "Paragraphs file" });
  const layoutRow = h("div", { class: "row", hidden: true }, layoutFile);
  const layoutCard = h("section", { class: "card" }, h("h3", {}, "Paragraphs and section titles"), layoutMsg, layoutRow);
  const paintLayout = (on: boolean) => {
    layoutRow.hidden = on;
    layoutMsg.textContent = on ? "On. The NIV’s paragraphs, poetry lines and section titles show wherever you read."
      : "Add the paragraphs file once and the NIV’s paragraphs and section titles appear on all your devices.";
  };
  // Only whoever runs the app adds the file; everyone else simply has it.
  layoutCard.hidden = true;
  loadLayout().then((on) => { paintLayout(on); if (!on) sb.rpc("is_admin").then(({ data }) => { layoutCard.hidden = !data; }); });
  layoutFile.addEventListener("change", async () => {
    const f = layoutFile.files?.[0];
    if (!f) return;
    layoutMsg.textContent = "Adding…";
    try { await importLayout(await f.text()); paintLayout(true); }
    catch (e: any) { layoutMsg.textContent = e?.message ?? "That file couldn’t be added."; layoutFile.value = ""; }
  });

  // ---------- who this is ----------
  const nameIn = h("input", { type: "text", autocomplete: "name", maxlength: "80", "aria-label": "Name", required: true }) as HTMLInputElement;
  const whoMsg = h("p", { class: "small", role: "status" }), whoMail = h("p", { class: "small muted" });
  const bdaySlot = h("div", {});
  let bday = birthdayField();
  bdaySlot.append(bday.el);
  loadProfile().then((p) => { if (!p) return; nameIn.value = p.name; bday = birthdayField(p.birthday); bdaySlot.replaceChildren(bday.el); });
  sb.auth.getSession().then(({ data }) => { whoMail.textContent = data.session?.user.email ? `Logged in as ${data.session.user.email}` : ""; });
  const profileCard = h("section", { class: "card" }, h("h3", {}, "Your profile"), whoMail,
    h("form", { class: "who", novalidate: true, onsubmit: async (e: Event) => {
      e.preventDefault();
      const b = bday.value();
      if (!nameIn.value.trim()) { whoMsg.textContent = "Please enter your name."; return; }
      if (!b) { whoMsg.textContent = "That birthday doesn’t look right."; return; }
      if (ageOn(b) < MIN_AGE) { whoMsg.textContent = `You need to be at least ${MIN_AGE} to use Quiet Time.`; return; }
      try { await saveProfile({ name: nameIn.value.trim().replace(/\s+/g, " "), birthday: b }); whoMsg.textContent = "Saved."; }
      catch { whoMsg.textContent = navigator.onLine ? "That couldn’t be saved. Try again." : "You seem to be offline. Connect and try again."; }
    } }, h("label", {}, h("span", {}, "Name"), nameIn), h("div", {}, h("span", {}, "Birthday"), bdaySlot), h("button", { type: "submit" }, "Save")), whoMsg);

  // ---------- Bible versions on this device ----------
  const list = h("div", { class: "versions-list" });
  const paintVersions = async () => {
    const rows = await Promise.all(KEEPABLE.map(async ({ id }) => ({ id, s: await shelf(id) })));
    list.replaceChildren(...rows.map(({ id, s }) => {
      const inUse = !!plan && versionOf(plan) === id, ready = s.kept && s.books >= 66, name = versionInfo(id).short;
      return h("div", {}, h("div", {}, h("strong", {}, name),
          h("span", { class: "small muted", role: "status" }, s.working ? `Downloading, ${s.books} of 66 books` : s.problem ? s.problem : ready ? (inUse ? "On this device, kept for your challenge" : "On this device") : s.kept ? `${s.books} of 66 books` : "Not downloaded")),
        s.working ? null : ready ? (inUse ? null : h("button", { type: "button", class: "small", "aria-label": `Remove ${name}`, onclick: () => remove(id) }, "Remove"))
          : h("button", { type: "button", class: "small", "aria-label": `Download ${name}`, onclick: () => { keepVersion(id); } }, s.kept ? "Try again" : "Download"));
    }));
  };
  const remove = async (id: Version) => {
    if (await ask(`Remove the ${versionInfo(id).short} from this device? You can still read it with a connection, and download it again whenever you like.`, { ok: "Remove download", danger: true })) await dropVersion(id);
  };
  const onVersions = () => { if (list.isConnected) paintVersions(); else window.removeEventListener("qt-versions", onVersions); };
  paintVersions().then(() => window.addEventListener("qt-versions", onVersions));
  const versionsCard = h("section", { class: "card" }, h("h3", {}, "Bible versions"),
    h("p", { class: "small" }, "A downloaded version opens without a connection. All but the NIV 1984 need to go online at least once every 30 days to stay available. The ESV can only be read online."), list);

  shell(root, "Settings",
    profileCard, versionsCard,
    h("section", { class: "card" }, h("h3", {}, "Export"),
      h("p", { class: "small" }, "Download everything you have written: your transcription in canonical order, sticky notes and notebook pages. Keep a copy somewhere other than this app."),
      h("div", { class: "row" }, h("button", { class: "primary", onclick: exportJson }, "Full backup (JSON)"), h("button", { onclick: exportMd }, "Readable copy (Markdown)"))),
    h("section", { class: "card" }, h("h3", {}, "Restore"),
      h("p", { class: "small" }, "Adds verses, notes and notebook pages from a backup that are missing here. It never overwrites existing text."),
      h("div", { class: "row" }, file, h("button", { onclick: restore }, "Restore"))),
    layoutCard,
    status,
    isDesktop ? transcribeCard() : null,
    h("section", { class: "card desktop-only" }, h("h3", {}, "Keyboard"),
      h("ul", { class: "small" },
        h("li", {}, "Enter: next verse · Shift-Enter: line break (poetry)"),
        h("li", {}, "Backspace at the start of a verse: previous verse"),
        h("li", {}, "Option-E: jump to the first error · Option-N: new note · Option-T or Esc: back to typing"))),
    securityCard(),
    h("section", { class: "card" }, h("h3", {}, "Account"),
      h("button", { onclick: async () => { await flush(); await sb.auth.signOut(); location.hash = "#/"; location.reload(); } }, "Sign out")),
    deleteAccountCard(),
    h("p", { class: "small muted" }, h("a", { href: SITE + "privacy.html", target: "_blank", rel: "noopener", style: "text-decoration:underline" }, "Privacy policy"), " · ",
      h("a", { href: SITE + "support.html", target: "_blank", rel: "noopener", style: "text-decoration:underline" }, "Help and support")));
}

/** The Mac app asks before recordings leave for an outside service; the answer can be changed here. */
function transcribeCard() {
  const box = h("input", { type: "checkbox", onchange: () => { allowTranscribing(box.checked); } }) as HTMLInputElement;
  box.checked = transcribing();
  return h("section", { class: "card" }, h("h3", {}, "Recordings"),
    h("label", { class: "row" }, box, h("span", {}, "Transcribe recordings")),
    h("p", { class: "small" }, "Notebook recordings are sent to an outside company’s AI service to be written out. When you ask for notes, the transcript and the page’s notes are sent too. Turned off, recordings are only saved to your account."));
}

export { formatRange };
