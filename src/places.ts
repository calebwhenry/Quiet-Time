import { findPeople, linkPerson, type NameHit } from "./people";
// Bible places: a small index shared by the Scripture panel (to make place names clickable)
// and the map. Data: OpenBible.info Bible Geocoding Data (CC BY 4.0), built by tools/build_map.py.

export interface Place {
  id: string; n: string; x: number; y: number;
  t: string;   // s settlement · r region · m mountain · w water · v valley · i island · c campsite · x other
  ty: string;  // source type, e.g. "settlement", "river"
  c: number;   // location confidence 0–3
  z: number;   // zoom at which the label appears
  e: number;   // bit mask of eras in which the place is mentioned
  v: number[]; // verse ids (BBCCCVVV)
  f: string[]; // other name forms
  m?: string;  // modern identification
  a?: number;  // number of serious alternative identifications
}

export const ERA_IDS = ["patriarchs", "exodus", "judges", "united", "divided", "assyrian", "exile", "persian", "hellenistic", "jesus", "apostolic"] as const;
export type EraId = (typeof ERA_IDS)[number];

/** Which era a chapter narrates (mirrors tools/map_eras.py). */
export function eraFor(book: number, ch: number): EraId {
  const b = book, c = ch;
  if (b === 1 || b === 18) return "patriarchs";
  if (b >= 2 && b <= 5) return "exodus";
  if (b === 6 || b === 7 || b === 8) return "judges";
  if (b === 9) return c <= 7 ? "judges" : "united";
  if (b === 10 || b === 13) return "united";
  if (b === 11) return c <= 11 ? "united" : "divided";
  if (b === 12) return c <= 17 ? "divided" : c <= 23 ? "assyrian" : "exile";
  if (b === 14) return c <= 9 ? "united" : c <= 28 ? "divided" : c <= 35 ? "assyrian" : "exile";
  if ([15, 16, 17, 37, 38, 39].includes(b)) return "persian";
  if (b >= 19 && b <= 22) return "united";
  if (b === 23) return c <= 39 ? "assyrian" : "exile";
  if ([24, 25, 26, 31, 35].includes(b)) return "exile";
  if (b === 27) return c === 8 || c === 11 ? "hellenistic" : "exile";
  if ([28, 29, 30, 32].includes(b)) return "divided";
  if ([33, 34, 36].includes(b)) return "assyrian";
  if (b >= 40 && b <= 43) return "jesus";
  return "apostolic";
}
export const eraForVerse = (id: number) => eraFor(Math.floor(id / 1_000_000), Math.floor(id / 1000) % 1000);

let loading: Promise<Place[]> | null = null;
const patterns = new Map<string, RegExp>();
let byId = new Map<string, Place>();
let byVerse = new Map<number, Place[]>();

function index(list: Place[]) {
  byId = new Map(list.map((p) => [p.id, p]));
  byVerse = new Map();
  for (const p of list) for (const v of p.v) {
    const l = byVerse.get(v);
    if (l) l.push(p); else byVerse.set(v, [p]);
  }
  patterns.clear();
}
/** For tests. */
export const setPlacesForTest = (list: Place[]) => { index(list); loading = Promise.resolve(list); };

export function loadPlaces(): Promise<Place[]> {
  if (!loading) {
    loading = fetch(new URL("./map/places.json", document.baseURI).href)
      .then((r) => { if (!r.ok) throw new Error(`places ${r.status}`); return r.json(); })
      .then((d: { places: Place[] }) => { index(d.places); return d.places; })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}
export const placeById = (id: string) => byId.get(id);
export const placesInVerse = (id: number) => byVerse.get(id) ?? [];

// ---------- finding place names inside a verse ----------
function patternFor(p: Place): RegExp {
  let re = patterns.get(p.id);
  if (!re) {
    // Longest forms first so "Kiriath Jearim" wins over "Kiriath".
    const forms = [...new Set([p.n, ...p.f])].sort((a, b) => b.length - a.length).map((f) =>
      f.split(/[\s\-]+/).map((part, i) => {
        const e = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return i === 0 ? e : `[${e[0].toUpperCase()}${e[0].toLowerCase()}]${e.slice(1)}`;
      }).join("[\\s\\-\\u2011]+"));
    re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.join("|")})(?![\\p{L}])`, "gu");
    patterns.set(p.id, re);
  }
  re.lastIndex = 0;
  return re;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s\-\u2011]+/g, " ");
export interface PlaceHit { start: number; end: number; place: Place }

/** Place names in this verse's text, in order, without overlaps. */
export function findPlaces(text: string, verseId: number): PlaceHit[] {
  const cands = placesInVerse(verseId);
  if (!cands.length) return [];
  const hits: PlaceHit[] = [];
  for (const p of cands) {
    const re = patternFor(p);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) hits.push({ start: m.index, end: m.index + m[0].length, place: p });
  }
  // Same span claimed by two places (e.g. "Jordan" for the river and the Jordan Valley): the place whose own name it is wins.
  const own = (x: PlaceHit) => (norm(text.slice(x.start, x.end)) === norm(x.place.n) ? 0 : 1);
  hits.sort((a, b) => a.start - b.start || b.end - a.end || own(a) - own(b));
  const out: PlaceHit[] = [];
  let edge = -1;
  for (const hit of hits) if (hit.start >= edge) { out.push(hit); edge = hit.end; }
  return out;
}

/** The verse text as nodes, with each place name wrapped in a quiet link. */
export function linkedText(text: string, verseId: number): Node[] {
  const places = findPlaces(text, verseId);
  const hits: (PlaceHit | NameHit)[] = [...places];
  for (const person of findPeople(text, verseId)) {
    const overlap = places.find(p => p.start < person.end && p.end > person.start);
    if (!overlap) hits.push(person);
    else if (overlap.start === person.start && overlap.end === person.end) Object.assign(overlap, person);
  }
  hits.sort((a,b) => a.start-b.start);
  if (!hits.length) return [document.createTextNode(text)];
  const out: Node[] = [];
  let i = 0;
  for (const hit of hits) {
    if (hit.start > i) out.push(document.createTextNode(text.slice(i, hit.start)));
    const a = document.createElement("span");
    a.textContent = text.slice(hit.start, hit.end);
    if ("place" in hit) {
      a.className = "place";
      a.dataset.place = hit.place.id;
      a.setAttribute("role", "link");
      a.setAttribute("aria-label", a.textContent + ", show on map");
    }
    if ("ids" in hit) linkPerson(a, hit, verseId);
    out.push(a);
    i = hit.end;
  }
  if (i < text.length) out.push(document.createTextNode(text.slice(i)));
  return out;
}

// ---------- opening the map ----------
export interface MapOpen { place?: string; era?: EraId; verse?: number }
export async function openMapDocked(host: HTMLElement, opts: MapOpen, onClose: () => void) {
  const { createMap } = await import("./mapView");
  return createMap(host, { ...opts, mode: "docked", onClose });
}
export async function openMapOverlay(opts: MapOpen, onClose?: () => void) {
  const { mapOverlay } = await import("./mapView");
  mapOverlay(opts, onClose);
}
