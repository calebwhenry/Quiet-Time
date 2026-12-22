// The Sermons section is gone: its drafts live on as "My lesson" pages in the notebook.
import * as idb from "./idb";
import { saveDoc, newDoc, type DocRec } from "./store";

/** The same draft always becomes the same page, so two devices never make two copies. */
export function lessonId(sermon: string): string {
  const n = (parseInt(sermon.slice(0, 8), 16) ^ 0x1e550a5e) >>> 0;
  return n.toString(16).padStart(8, "0") + sermon.slice(8);
}
export function toLesson(s: DocRec, noteTitle: (id: string) => string | undefined): DocRec {
  const linked = s.note_ids.map(noteTitle).filter(Boolean);
  return newDoc("notebook", {
    id: lessonId(s.id), title: s.title, refs: s.refs, created_at: s.created_at,
    body: s.body + (linked.length ? `\n\n## Linked notes\n${linked.map((t) => `• ${t}`).join("\n")}` : ""),
    meta: { mode: "own", heard_on: s.created_at.slice(0, 10) },
  });
}
/** Runs after the cloud copies have been read. The original drafts are left in place, untouched, as a safety copy. */
export async function moveSermonsToNotebook() {
  const docs = await idb.getAll<DocRec>("docs");
  const have = new Set(docs.map((d) => d.id)); // deleted pages count too: a page he deletes stays deleted
  const title = (id: string) => { const n = docs.find((d) => d.id === id && !d.deleted); return n ? n.title || n.body.slice(0, 60) : undefined; };
  let moved = 0;
  for (const s of docs) {
    if (s.kind !== "sermons" || s.deleted || have.has(lessonId(s.id)) || !(s.title.trim() || s.body.trim())) continue;
    await saveDoc(toLesson(s, title)); moved++;
  }
  if (moved) window.dispatchEvent(new CustomEvent("qt-docs-changed"));
}
