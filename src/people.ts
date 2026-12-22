// Verse-specific aliases are intentionally independent of the larger family graph.
export type NameIndex = Record<string, [string, number[]][]>;
export interface NameHit { start: number; end: number; ids: number[] }
let names: NameIndex = {};
let pending: Promise<void> | undefined;

export async function readPeople<T>(file: "record" | "names"): Promise<T> {
  const response = await fetch(new URL("./people/" + file + ".json.gz", document.baseURI));
  if (!response.ok) throw new Error("People data unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Some servers decompress .gz files when serving them.
  if (bytes[0] !== 31 || bytes[1] !== 139) return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
}

export function loadNames() {
  return pending ??= readPeople<NameIndex>("names").then(data => { names = data; })
    .catch(error => { pending = undefined; throw error; });
}

export function findPeople(text: string, verse: number, index = names): NameHit[] {
  const hits: NameHit[] = [];
  for (const [name, ids] of index[verse] ?? []) {
    const form = name.split(/[\s-]+/).map(s => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")).join("[\\s\\-\\u2011]+");
    const pattern = new RegExp("(?<![\\p{L}\\p{N}])" + form + "(?![\\p{L}\\p{N}])", "gu");
    for (const match of text.matchAll(pattern)) {
      const start = match.index!, end = start + match[0].length;
      const old = hits.find(h => h.start === start && h.end === end);
      if (old) old.ids = [...new Set([...old.ids, ...ids])];
      else hits.push({ start, end, ids });
    }
  }
  let edge = 0;
  return hits.sort((a,b) => a.start-b.start || b.end-a.end).filter(hit => {
    if (hit.start < edge) return false;
    edge = hit.end;
    return true;
  });
}

export function linkPerson(el: HTMLElement, hit: NameHit, verse: number) {
  el.classList.add("person-link");
  el.setAttribute("role", "button");
  el.tabIndex = 0;
  el.setAttribute("aria-label", el.textContent + ", open family tree");
  el.onclick = event => {
    if (window.getSelection()?.toString()) return;
    event.stopPropagation();
    void import("./record").then(m => m.recordDrawer(hit.ids, verse, el.dataset.place));
  };
  el.onkeydown = event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      el.click();
    }
  };
}
