// The Bible map: an era-aware atlas built on MapLibre GL. Loaded on demand (its own chunk).
import { miles, arc, fmtMiles, fmtKm, travelText, type WPIn } from "./measure";
import maplibregl from "maplibre-gl";
import type * as GeoJSON from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import "./map.css";
import { loadPlaces, placeById, ERA_IDS, eraForVerse, type Place, type EraId, type MapOpen } from "./places";
import { h } from "./ui";
import { placeInfoView, lightboxOpen, type InfoView } from "./placeInfo";
import { BOOK_NAMES, splitId } from "./books";
import { getVerses, loadPlan, type Plan } from "./store";

// ---------------------------------------------------------------- data
interface Era {
  id: EraId; name: string; short?: string; dates: string; summary: string; passages: string; note?: string; view: [number, number, number];
  territories: GeoJSON.FeatureCollection; labels: TerrLabel[]; routes: Route[];
}
interface TerrLabel { id: string; name: string; sub?: string; vassal?: string; lon: number; lat: number; area: number; kind: string; color?: string; tribe?: boolean }
interface Route { id: string; name: string; ref: string; stops: [string, number, number][] }
interface Base { bbox: number[]; sea: GeoJSON.Geometry; lakes: GeoJSON.FeatureCollection; rivers: GeoJSON.FeatureCollection; labels: { name: string; alt?: string; lon: number; lat: number; kind: string; minz: number }[] }

const url = (p: string) => new URL(`./map/${p}`, document.baseURI).href;
const getJSON = (p: string) => fetch(url(p)).then((r) => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); });
let dataP: Promise<{ base: Base; eras: Era[]; places: Place[] }> | null = null;
function loadData() {
  dataP ??= Promise.all([getJSON("base.json"), getJSON("eras.json"), loadPlaces()]).then(([base, eras, places]) => ({ base, eras, places }))
    .catch((e) => { dataP = null; throw e; });
  return dataP;
}
let regionsP: Promise<Record<string, GeoJSON.Geometry>> | null = null;
const loadRegions = () => (regionsP ??= getJSON("regions.json").catch(() => ({})));

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const DEM = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png";
const ROUTE_COLORS = ["#a5432f", "#2f5ea5", "#2c7f55", "#80479f"];
const ERA_KEY = "qt-map-era";
const CONF = ["Location uncertain", "Location possible", "Location likely", "Location secure"];
const TYPE_LABEL: Record<string, string> = { s: "Town or city", r: "Region", m: "Mountain", w: "Water", v: "Valley", i: "Island", c: "Camp site", x: "Place" };

const isDark = () => document.documentElement.dataset.theme === "dark";
function colors(dark: boolean) {
  return dark
    ? { land: "#1b1f2a", sea: "#0f1521", coast: "#30425a", lake: "#132036", river: "#3a5670", ink: "#ebe7df", dot: "#e8e2d6", ring: "#1b1f2a", faded: "#7d7c86",
        fill: 0.3, vassal: 0.13, line: 0.6, shadow: "rgba(0,0,0,.55)", highlight: "rgba(120,130,150,.22)", accentDem: "rgba(0,0,0,.25)", hl: "#e2a96f" }
    : { land: "#efe8d8", sea: "#c3d5d9", coast: "#8fabb3", lake: "#bcd1d6", river: "#86a8b2", ink: "#2a2a33", dot: "#2a2a33", ring: "#f8f4ea", faded: "#8f8b80",
        fill: 0.2, vassal: 0.09, line: 0.55, shadow: "rgba(90,72,48,.42)", highlight: "rgba(255,252,240,.55)", accentDem: "rgba(120,100,70,.18)", hl: "#b9783f" };
}

// Visible from a per-place minimum zoom, without a filter on zoom (not allowed): one case per zoom stop.
function byMinZoom(on: any, off: any, slack = 0) {
  const stops: any[] = [];
  for (let z = 2; z <= 14; z += 0.5) stops.push(z, ["case", ["<=", ["get", "z"], z + slack], on, off]);
  return ["interpolate", ["linear"], ["zoom"], ...stops];
}

// Centripetal-ish Catmull-Rom through the stops, so journeys read as journeys rather than zig-zags.
function smoothLine(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < 10; k++) {
      const t = k / 10, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function arrowImage(): ImageData {
  const s = 24, c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.beginPath(); g.moveTo(6, 5); g.lineTo(19, 12); g.lineTo(6, 19); g.lineTo(9.5, 12); g.closePath(); g.fill();
  return g.getImageData(0, 0, s, s);
}

// ---------------------------------------------------------------- labels (DOM, decluttered)
interface Cand {
  key: string; lon: number; lat: number; text: string; sub?: string; cls: string; pri: number;
  minz: number; maxz?: number; place?: string; size?: (z: number) => number | null; color?: string; anchor: "center" | "side";
}
const measureCtx = document.createElement("canvas").getContext("2d")!;
const widthCache = new Map<string, number>();
function textWidth(text: string, font: string, spacing = 0) {
  const k = font + "|" + text + "|" + spacing;
  let w = widthCache.get(k);
  if (w == null) { measureCtx.font = font; w = measureCtx.measureText(text).width + spacing * text.length; widthCache.set(k, w); }
  return w;
}

class Grid {
  cells = new Map<number, number[][]>();
  constructor(private size = 80) {}
  private keys(b: number[]) {
    const out: number[] = [];
    for (let x = Math.floor(b[0] / this.size); x <= Math.floor(b[2] / this.size); x++)
      for (let y = Math.floor(b[1] / this.size); y <= Math.floor(b[3] / this.size); y++) out.push(x * 10007 + y);
    return out;
  }
  hit(b: number[]) {
    for (const k of this.keys(b)) for (const o of this.cells.get(k) ?? [])
      if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true;
    return false;
  }
  add(b: number[]) { for (const k of this.keys(b)) { const c = this.cells.get(k); if (c) c.push(b); else this.cells.set(k, [b]); } }
}

// ---------------------------------------------------------------- measuring
interface WP extends WPIn { m: maplibregl.Marker }
const RULER = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M3.2 13.6 13.6 3.2l3.2 3.2L6.4 16.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 10.8l1.4 1.4M8.1 8.7l2.1 2.1M10.2 6.6l1.4 1.4M12.3 4.5l2.1 2.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
const I = (d: string) => `<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON = {
  walk: I("M11 3.5a1.3 1.3 0 1 1 0 .1M9.5 7l-2 3.2 2.2 1.3L9 17M9.5 7l2.4.6 1.6 2.6M11.9 7.6 11 11.5l2.4 2.2.6 3.3"),
  flock: I("M4 12c0-2.5 2-4 4.5-4S13 9.5 13 12M3.5 12h10.5c.8 0 1.5-.6 1.5-1.4 0-.6.5-1.1 1-1.1M6 12v3.5M11 12v3.5M15.5 9.5l1.5-1.3"),
  camel: I("M3 15.5V10c0-1.2.8-2 2-2 1.4 0 1.5-3 3-3s1.5 3 2.5 3 1-2 2.5-2 1.5 3 2.5 4.5l1.5-1M5 15.5V12m8 3.5V12m3 3.5v-4.5"),
  company: I("M5 7a1.5 1.5 0 1 1 0 .1M10 6a1.5 1.5 0 1 1 0 .1M15 7a1.5 1.5 0 1 1 0 .1M2.5 16v-3.5C2.5 11 3.6 10 5 10s2.5 1 2.5 2.5M7.5 16v-4.5C7.5 10 8.6 9 10 9s2.5 1 2.5 2.5V16M12.5 12.5c0-1.5 1.1-2.5 2.5-2.5s2.5 1 2.5 2.5V16"),
  army: I("M4 16 15 5m0 0h-3.5M15 5v3.5M6 5l9 9M6 5H8.5M6 5v2.5M3 17l2-2M15 15l2 2"),
  courier: I("M3 13c1.5-3 3-4.5 6-4.5l2-3 1.5.5-.5 2.5c2 .5 3.5 2 4.5 4l-2 .5-1-1.5M7 13l-1 3.5M12 12.5l1 4M9 8.5 7.5 6"),
  road: I("M7 3 4 17M13 3l3 14M10 4v2M10 9v2M10 14v2"),
  ship: I("M3 13.5h14l-2 3.5H5zM10 3v10M10 3l5 7.5h-5M10 5 6 10.5h4"),
};
interface TMode { name: string; mpd: number; hpd: number; f: number; note: string; verb: string; ground: string; icon: string }
// Miles per day are typical figures for each kind of traveller; f converts straight-line miles to miles on the ground.
const MODES: Record<string, TMode> = {
  walk: { name: "On foot", mpd: 20, hpd: 8, f: 1.25, verb: "on foot", ground: "winding paths", icon: ICON.walk,
    note: "A traveller on foot covered about 20 miles (32 km) in a day of 7–8 hours." },
  flock: { name: "With flocks & family", mpd: 8, hpd: 8, f: 1.3, verb: "with flocks and children", ground: "grazing routes", icon: ICON.flock,
    note: "Herds and little ones set the pace — Jacob kept to it rather than drive the animals hard (Gen 33:13–14). About 6–10 miles a day." },
  camel: { name: "Camel caravan", mpd: 24, hpd: 9, f: 1.2, verb: "by camel caravan", ground: "caravan routes", icon: ICON.camel,
    note: "Trading caravans like the one bound for Egypt (Gen 37:25) made roughly 20–25 miles a day between wells." },
  company: { name: "Large company", mpd: 7.5, hpd: 7, f: 1.25, verb: "as a large company", ground: "roads", icon: ICON.company,
    note: "Ezra’s company took four months to travel some 900 miles from Babylon to Jerusalem (Ezra 7:9) — about 7–8 miles a day." },
  army: { name: "Army on the march", mpd: 15, hpd: 8, f: 1.2, verb: "on the march", ground: "roads", icon: ICON.army,
    note: "An army with baggage and supply carts averaged about 12–18 miles a day." },
  courier: { name: "Mounted courier", mpd: 50, hpd: 10, f: 1.2, verb: "by mounted courier", ground: "roads", icon: ICON.courier,
    note: "Royal messengers on fast horses carried urgent word (Esth 8:10, 14). Changing horses, they could cover 50 miles or more a day." },
  road: { name: "Roman roads", mpd: 22, hpd: 8, f: 1.15, verb: "on foot along Roman roads", ground: "Roman roads", icon: ICON.road,
    note: "Paved, milestoned Roman roads let a traveller on foot keep a steady 20–25 miles a day." },
  ship: { name: "By sea", mpd: 100, hpd: 24, f: 1.1, verb: "under sail", ground: "the sailing route", icon: ICON.ship,
    note: "With fair winds a merchant ship sailed day and night at 4–5 knots, about 100 miles a day — when the wind failed, far less (Acts 27:7–8; 28:13)." },
};
const ERA_MODES: Record<string, string[]> = {
  patriarchs: ["walk", "flock", "camel"], exodus: ["company", "flock", "walk"], judges: ["walk", "flock", "army"],
  united: ["walk", "army", "courier", "ship"], divided: ["walk", "army", "courier"], assyrian: ["walk", "army", "courier"],
  exile: ["company", "walk", "army"], persian: ["walk", "company", "courier"], hellenistic: ["walk", "army", "ship"],
  jesus: ["road", "walk", "ship"], apostolic: ["road", "ship", "courier"],
};
const EMPTY_ART = `<svg viewBox="0 0 120 44" width="120" height="44" aria-hidden="true"><path d="M12 32C30 10 52 38 70 20s30-6 38 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 4" stroke-linecap="round" opacity=".55"/><circle cx="12" cy="32" r="4.5" fill="var(--panel)" stroke="currentColor" stroke-width="1.8"/><circle cx="70" cy="20" r="3.5" fill="var(--panel)" stroke="currentColor" stroke-width="1.6"/><circle cx="108" cy="24" r="4.5" fill="currentColor"/></svg>`;

function travelTime(mi: number, m: TMode): HTMLElement { return h("span", { class: "tt" }, travelText(mi, m)); }

// ---------------------------------------------------------------- the map
export interface MapHandle { el: HTMLElement; destroy(): void; select(id: string | null, fly?: boolean): void; setEra(id: EraId): void }

export async function createMap(host: HTMLElement, opts: MapOpen & { mode: "page" | "overlay" | "docked"; onClose?: () => void }): Promise<MapHandle> {
  const shell = h("div", { class: `bmap as-${opts.mode}` });
  const canvasHost = h("div", { class: "bmap-canvas" });
  const labelLayer = h("div", { class: "bmap-labels", "aria-hidden": "true" });
  const loadingEl = h("div", { class: "bmap-loading" }, h("span", { class: "spinner" }), "Unrolling the map…");
  shell.append(canvasHost, labelLayer, loadingEl);
  host.append(shell);

  let data: Awaited<ReturnType<typeof loadData>>;
  try { data = await loadData(); }
  catch {
    loadingEl.replaceChildren("The map couldn’t load. Check your connection and try again.");
    return { el: shell, destroy() { shell.remove(); }, select() {}, setEra() {} };
  }
  const { base, eras, places } = data;
  const eraById = new Map(eras.map((e) => [e.id, e]));
  let plan: Plan | null = null;
  loadPlan().then((p) => (plan = p)).catch(() => {});

  let eraId: EraId = opts.era ?? (opts.verse ? eraForVerse(opts.verse) : (localStorage.getItem(ERA_KEY) as EraId)) ?? "patriarchs";
  if (!eraById.has(eraId)) eraId = "patriarchs";
  let selected: Place | null = null;
  let measuring = false;
  const wps: WP[] = [];
  const activeRoutes = new Set<string>();
  let dark = isDark();

  // ---------- sources ----------
  const placeFeatures = (): GeoJSON.FeatureCollection => {
    const bit = 1 << ERA_IDS.indexOf(eraId);
    return {
      type: "FeatureCollection",
      features: places.map((p) => ({ type: "Feature", id: p.id, geometry: { type: "Point", coordinates: [p.x, p.y] },
        properties: { id: p.id, z: (p.e & bit) ? p.z - 0.4 : p.z + 0.6, era: (p.e & bit) ? 1 : 0, n: p.v.length, t: p.t } })),
    };
  };
  const routeData = () => {
    const era = eraById.get(eraId)!;
    const lines: GeoJSON.Feature[] = [], stops: GeoJSON.Feature[] = [];
    era.routes.forEach((r, i) => {
      if (!activeRoutes.has(r.id)) return;
      const color = ROUTE_COLORS[i % ROUTE_COLORS.length];
      lines.push({ type: "Feature", properties: { color }, geometry: { type: "LineString", coordinates: smoothLine(r.stops.map((s) => [s[1], s[2]])) } });
      r.stops.forEach((s, k) => stops.push({ type: "Feature", properties: { color, name: s[0], k }, geometry: { type: "Point", coordinates: [s[1], s[2]] } }));
    });
    return { lines: { type: "FeatureCollection", features: lines } as GeoJSON.FeatureCollection, stops: { type: "FeatureCollection", features: stops } as GeoJSON.FeatureCollection };
  };

  function style(): maplibregl.StyleSpecification {
    const c = colors(dark);
    const era = eraById.get(eraId)!;
    const rd = routeData();
    return {
      version: 8,
      sources: {
        sea: { type: "geojson", data: { type: "Feature", properties: {}, geometry: base.sea } as any },
        lakes: { type: "geojson", data: base.lakes },
        rivers: { type: "geojson", data: base.rivers },
        dem: { type: "raster-dem", tiles: [DEM], encoding: "terrarium", tileSize: 256, maxzoom: 11,
          attribution: "Terrain: <a href=\"https://registry.opendata.aws/terrain-tiles/\" target=\"_blank\" rel=\"noopener\">Mapzen / AWS Terrain Tiles</a>" },
        terr: { type: "geojson", data: era.territories },
        region: { type: "geojson", data: EMPTY },
        routes: { type: "geojson", data: rd.lines },
        stops: { type: "geojson", data: rd.stops },
        places: { type: "geojson", data: placeFeatures() },
        measure: { type: "geojson", data: measureData() },
        "measure-prev": { type: "geojson", data: EMPTY },
      },
      layers: [
        { id: "land", type: "background", paint: { "background-color": c.land } },
        { id: "relief", type: "hillshade", source: "dem", paint: { "hillshade-shadow-color": c.shadow, "hillshade-highlight-color": c.highlight,
          "hillshade-accent-color": c.accentDem, "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 3, 0.55, 8, 0.4, 12, 0.3] as any, "hillshade-illumination-direction": 315 } },
        { id: "terr-fill", type: "fill", source: "terr", paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": ["case", ["has", "vassal"], c.vassal, ["==", ["get", "group"], "rome"], c.fill * 0.85, c.fill],
          "fill-opacity-transition": { duration: 280, delay: 0 } } },
        { id: "terr-glow", type: "line", source: "terr", layout: { "line-join": "round" }, paint: {
          "line-color": ["get", "color"], "line-opacity": dark ? 0.22 : 0.18, "line-blur": 6,
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, 4, 8, 12, 11, 18] as any } },
        { id: "terr-line", type: "line", source: "terr", filter: ["!", ["has", "vassal"]], layout: { "line-join": "round" }, paint: {
          "line-color": ["get", "color"], "line-opacity": c.line, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.7, 7, 1.3, 11, 2] as any } },
        { id: "terr-line-vassal", type: "line", source: "terr", filter: ["has", "vassal"], layout: { "line-join": "round" }, paint: {
          "line-color": ["get", "color"], "line-opacity": c.line, "line-dasharray": [3, 2],
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.7, 7, 1.2, 11, 1.8] as any } },
        { id: "sea", type: "fill", source: "sea", paint: { "fill-color": c.sea } },
        { id: "coast-glow", type: "line", source: "sea", paint: { "line-color": c.coast, "line-opacity": 0.35, "line-blur": 3,
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, 2, 8, 5] as any } },
        { id: "coast", type: "line", source: "sea", paint: { "line-color": c.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.5, 8, 1, 12, 1.4] as any } },
        { id: "lakes", type: "fill", source: "lakes", paint: { "fill-color": c.lake, "fill-outline-color": c.coast } },
        { id: "rivers", type: "line", source: "rivers", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.river,
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, ["*", 0.45, ["get", "w"]], 7, ["*", 0.9, ["get", "w"]], 11, ["*", 1.6, ["get", "w"]]] as any } },
        { id: "region-fill", type: "fill", source: "region", paint: { "fill-color": c.hl, "fill-opacity": 0.16 } },
        { id: "region-line", type: "line", source: "region", paint: { "line-color": c.hl, "line-width": 2, "line-dasharray": [2, 1.5], "line-opacity": 0.9 } },
        { id: "route-casing", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: {
          "line-color": dark ? "#0f1521" : "#fbf8f1", "line-opacity": 0.75, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 3.5, 8, 6] as any } },
        { id: "route", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: {
          "line-color": ["get", "color"], "line-dasharray": [2.2, 1.4], "line-width": ["interpolate", ["linear"], ["zoom"], 3, 1.6, 8, 2.8] as any } },
        { id: "route-arrows", type: "symbol", source: "routes", layout: { "symbol-placement": "line", "symbol-spacing": 90, "icon-image": "arrow",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.45, 8, 0.7] as any, "icon-allow-overlap": true, "icon-rotation-alignment": "map" },
          paint: { "icon-color": ["get", "color"] } },
        { id: "route-stops", type: "circle", source: "stops", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2.5, 8, 4.5] as any,
          "circle-color": dark ? "#0f1521" : "#fbf8f1", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2 } },
        { id: "places", type: "circle", source: "places", paint: {
          "circle-radius": byMinZoom(["case", ["==", ["get", "era"], 1], ["case", [">=", ["get", "n"], 40], 3.6, 2.9], 2.2], 0, 0.2) as any,
          "circle-color": ["case", ["==", ["get", "era"], 1], c.dot, c.ring],
          "circle-stroke-color": ["case", ["==", ["get", "era"], 1], c.ring, c.faded],
          "circle-stroke-width": byMinZoom(["case", ["==", ["get", "era"], 1], 1.3, 1.1], 0, 0.2) as any,
          "circle-opacity": byMinZoom(1, 0, 0.2) as any, "circle-stroke-opacity": byMinZoom(1, 0, 0.2) as any } },
        { id: "measure-casing", type: "line", source: "measure", layout: { "line-cap": "round", "line-join": "round" }, paint: {
          "line-color": dark ? "#0f1521" : "#fffdf7", "line-opacity": 0.9, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 5, 10, 7.5] as any } },
        { id: "measure-hl", type: "line", source: "measure", filter: ["==", ["get", "i"], -1], layout: { "line-cap": "round" }, paint: {
          "line-color": c.hl, "line-opacity": 0.28, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 12, 10, 16] as any } },
        { id: "measure-line", type: "line", source: "measure", layout: { "line-cap": "round", "line-join": "round" }, paint: {
          "line-color": c.hl, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 2.2, 10, 3.4] as any } },
        { id: "measure-prev", type: "line", source: "measure-prev", layout: { "line-cap": "round" }, paint: {
          "line-color": c.hl, "line-opacity": 0.75, "line-dasharray": [1.4, 1.6], "line-width": ["interpolate", ["linear"], ["zoom"], 3, 2, 10, 3] as any } },
      ],
    };
  }

  // ---------- chrome ----------
  const searchInput = h("input", { type: "search", placeholder: "Find a place…", "aria-label": "Find a place", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
  const results = h("div", { class: "bmap-results", role: "listbox", hidden: true });
  const search = h("div", { class: "bmap-search card" },
    h("span", { class: "bmap-search-icon", html: `<svg viewBox="0 0 20 20" width="16" height="16"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>` }),
    searchInput, results);
  const closeBtn = opts.mode !== "page" ? h("button", { class: "bmap-close card", "aria-label": "Close map", title: "Close (Esc)", onclick: () => close() },
    h("span", { html: `<svg viewBox="0 0 20 20" width="18" height="18"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>` })) : null;
  const zoomIn = h("button", { "aria-label": "Zoom in", title: "Zoom in", onclick: () => map.zoomIn() }, "+");
  const zoomOut = h("button", { "aria-label": "Zoom out", title: "Zoom out", onclick: () => map.zoomOut() }, "−");
  const fitBtn = h("button", { "aria-label": "Show the whole era", title: "Show the whole era", onclick: () => fitEra(),
    html: `<svg viewBox="0 0 20 20" width="16" height="16"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` });
  const controls = h("div", { class: "bmap-zoom card" }, zoomIn, zoomOut, fitBtn);
  const card = h("aside", { class: "bmap-card card", hidden: true, "aria-live": "polite" });
  const attribution = h("div", { class: "bmap-attr" },
    "Places ", h("a", { href: "https://www.openbible.info/geo/", target: "_blank", rel: "noopener" }, "OpenBible.info"), " (CC BY) · ",
    h("a", { href: "https://www.naturalearthdata.com/", target: "_blank", rel: "noopener" }, "Natural Earth"), " · Terrain ",
    h("a", { href: "https://registry.opendata.aws/terrain-tiles/", target: "_blank", rel: "noopener" }, "Mapzen"), " · Borders approximate");

  // Timeline
  const slider = h("input", { type: "range", min: "0", max: String(eras.length - 1), step: "1", "aria-label": "Era", class: "bmap-slider" }) as HTMLInputElement;
  const ticks = h("div", { class: "bmap-ticks" }, ...eras.map((e, i) => h("button", { class: "bmap-tick", "data-i": String(i), title: `${e.name} · ${e.dates}`,
    onclick: () => setEra(e.id) }, h("span", { class: "dot" }), h("span", { class: "tl" }, e.short ?? e.name))));
  const eraTitle = h("div", { class: "bmap-era-title" });
  const eraBody = h("div", { class: "bmap-era-body" });
  const expand = h("button", { class: "bmap-expand ghost small", "aria-expanded": "false", onclick: () => {
    const open = timeline.classList.toggle("open"); expand.setAttribute("aria-expanded", String(open)); } }, "About this era");
  const prev = h("button", { class: "ghost bmap-step", "aria-label": "Earlier era", onclick: () => step(-1) }, "‹");
  const next = h("button", { class: "ghost bmap-step", "aria-label": "Later era", onclick: () => step(1) }, "›");
  const timeline = h("section", { class: "bmap-timeline card", "aria-label": "Timeline" },
    h("div", { class: "bmap-era-head" }, prev, eraTitle, next, expand),
    eraBody,
    h("div", { class: "bmap-track" }, slider, ticks));
  slider.addEventListener("input", () => setEra(eras[Number(slider.value)].id));

  shell.append(search, controls, card, timeline, attribution);
  shell.addEventListener("wheel", (e) => {
    const t = e.target as HTMLElement;
    const scroller = t.closest(".bmap-card, .bmap-results, .bmap-era-body") as HTMLElement | null;
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight) e.preventDefault();
  }, { passive: false });
  if (closeBtn) shell.append(closeBtn);

  // ---------- map ----------
  const era0 = eraById.get(eraId)!;
  const start = opts.place && placeById(opts.place);
  const map = new maplibregl.Map({
    container: canvasHost, style: style(), attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    center: start ? [start.x, start.y] : [era0.view[0], era0.view[1]], zoom: start ? Math.max(start.z + 2, 7) : era0.view[2],
    minZoom: 2.6, maxZoom: 13, maxBounds: [[-25, -5], [90, 58]], renderWorldCopies: false, fadeDuration: 0,
  });
  map.touchZoomRotate.disableRotation();
  map.getCanvasContainer().append(labelLayer);
  map.keyboard.disableRotation();
  map.on("styleimagemissing", (e) => { if (e.id === "arrow" && !map.hasImage("arrow")) map.addImage("arrow", arrowImage(), { sdf: true }); });
  // Terrain tiles are optional polish: if the service is unreachable, quietly drop the relief layer.
  let demErrors = 0;
  map.on("error", (e: any) => {
    if (e?.sourceId === "dem" || String(e?.error?.message ?? "").includes("terrarium")) {
      if (++demErrors > 6 && map.getLayer("relief")) map.setLayoutProperty("relief", "visibility", "none");
      return;
    }
    console.warn("map:", e?.error?.message ?? e);
  });

  const ro = new ResizeObserver(() => map.resize());
  ro.observe(shell);

  // ---------- labels ----------
  let cands: Cand[] = [];
  const labelEls = new Map<string, HTMLElement>();
  function buildCandidates() {
    const era = eraById.get(eraId)!;
    const bit = 1 << ERA_IDS.indexOf(eraId);
    const out: Cand[] = [];
    for (const l of era.labels) {
      if (l.area > 0) {
        const tribe = !!l.tribe;
        out.push({ key: `t:${eraId}:${l.id}`, lon: l.lon, lat: l.lat, text: l.name, sub: l.vassal ? `subject to ${l.vassal}` : l.sub, color: l.color,
          cls: `lt ${tribe ? "tribe" : l.kind === "people" ? "people" : "state"}`, pri: 900 + Math.min(80, l.area), minz: 0, anchor: "center",
          size: (z) => {
            const span = Math.sqrt(l.area) * 512 * 2 ** z / 360;
            if (span < (tribe ? 46 : 70) || span > 5200) return null;
            return tribe ? 12 : span > 700 ? 17 : span > 300 ? 15 : 13;
          } });
      } else {
        out.push({ key: `e:${eraId}:${l.id}`, lon: l.lon, lat: l.lat, text: l.name, cls: `lr ${l.kind}`, pri: 600, minz: l.kind === "empire" ? 2 : 4.6, maxz: 10.5, anchor: "center" });
      }
    }
    for (const l of base.labels) out.push({ key: `b:${l.name}:${l.lon}`, lon: l.lon, lat: l.lat, text: l.name, sub: l.alt, cls: `lw ${l.kind}`, pri: l.kind.startsWith("region") ? 300 : 700, minz: l.minz, maxz: l.kind === "sea" ? 9 : 11.5, anchor: "center" });
    const terrNames = new Set(era.labels.map((l) => l.name.toLowerCase()));
    for (const p of places) {
      const inEra = (p.e & bit) !== 0;
      if (p.t === "r" && terrNames.has(p.n.toLowerCase()) && selected?.id !== p.id) continue;
      const z = inEra ? p.z - 0.4 : p.z + 0.6;
      out.push({ key: `p:${p.id}`, lon: p.x, lat: p.y, text: p.n, place: p.id, minz: z, anchor: p.t === "r" ? "center" : "side",
        cls: `lp ${p.t}${inEra ? "" : " out"}`, pri: (inEra ? 400 : 100) + Math.min(250, p.v.length) });
    }
    if (activeRoutes.size) {
      const rd = routeData();
      for (const f of rd.stops.features) {
        const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
        out.push({ key: `s:${f.properties!.name}:${lon}`, lon, lat, text: f.properties!.name, cls: "lp stop", pri: 860, minz: 0, anchor: "side" });
      }
    }
    out.sort((a, b) => b.pri - a.pri);
    cands = out;
  }

  const FONTS: Record<string, string> = {
    state: "400 15px 'Instrument Serif'", tribe: "400 12px 'Instrument Serif'", people: "italic 400 15px 'Instrument Serif'",
    place: "500 12.5px 'Source Serif 4 Variable'", big: "600 13.5px 'Source Serif 4 Variable'", water: "italic 400 14px 'Instrument Serif'", region: "italic 400 13px 'Source Serif 4 Variable'",
  };
  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };
  function layout() {
    frame = 0;
    const z = map.getZoom();
    const W = canvasHost.clientWidth, H = canvasHost.clientHeight;
    const grid = new Grid();
    const shown = new Set<string>();
    const sel = selected;
    const place = (c: Cand, x: number, y: number, w: number, hgt: number, size?: number) => {
      shown.add(c.key);
      let el = labelEls.get(c.key);
      if (!el) {
        el = h("div", { class: `lbl ${c.cls}` }, h("span", { class: "t" }, c.text), c.sub ? h("span", { class: "s" }, c.sub) : null);
        if (c.color) el.style.setProperty("--c", c.color);
        if (c.place) { el.dataset.place = c.place; el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (measuring) { const p = placeById(c.place!)!; addPoint({ lon: p.x, lat: p.y, name: p.n }); } else select(c.place!, false);
        }); }
        labelLayer.append(el);
        labelEls.set(c.key, el);
      }
      if (size) el.style.setProperty("--fs", `${size}px`);
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      el.classList.toggle("sel", !!sel && c.place === sel.id);
      el.classList.toggle("withsub", !!c.sub && hgt > 22);
      el.classList.add("on");
      void w;
    };
    // The selected place always gets its label first.
    const ordered = sel ? [...cands.filter((c) => c.place === sel.id), ...cands.filter((c) => c.place !== sel.id)] : cands;
    let budget = 220;
    for (const c of ordered) {
      if (budget <= 0) break;
      const isSel = !!sel && c.place === sel.id;
      if (!isSel && (z < c.minz || (c.maxz != null && z > c.maxz))) continue;
      let size: number | undefined;
      if (c.size) { const s = c.size(z); if (s == null) continue; size = s; }
      const pt = map.project([c.lon, c.lat]);
      if (pt.x < -120 || pt.y < -40 || pt.x > W + 120 || pt.y > H + 40) continue;
      const kind = c.cls.split(" ")[1];
      let font = FONTS.place, spacing = 0, lineH = 16;
      if (c.cls.startsWith("lt")) { font = FONTS[kind] ?? FONTS.state; spacing = kind === "tribe" ? 1.6 : 2.6; lineH = (size ?? 15) + 4; if (size) font = font.replace(/\d+px/, `${size}px`); }
      else if (c.cls.startsWith("lw")) { font = kind.startsWith("region") ? FONTS.region : FONTS.water; spacing = kind === "sea" ? 2.4 : 0.6; lineH = 17; }
      else if (c.cls.startsWith("lr")) { font = FONTS.region; spacing = 1.2; lineH = 16; }
      else if (c.place) { const p = placeById(c.place)!; font = p.v.length >= 40 ? FONTS.big : FONTS.place; }
      const txt = c.cls.startsWith("lt") || kind === "sea" ? c.text.toUpperCase() : c.text;
      let w = textWidth(txt, font, spacing) + 4;
      let hgt = lineH;
      const wantSub = !!c.sub && (!c.size || (size ?? 0) >= 15 || kind === "lake" || kind === "sea");
      if (wantSub) { w = Math.max(w, textWidth(c.sub!, FONTS.region) * 0.85); hgt += 13; }
      const options: [number, number][] = c.anchor === "center"
        ? [[pt.x - w / 2, pt.y - hgt / 2]]
        : [[pt.x + 7, pt.y - lineH / 2], [pt.x - 7 - w, pt.y - lineH / 2], [pt.x - w / 2, pt.y - lineH - 5], [pt.x - w / 2, pt.y + 5]];
      let placed = false;
      for (const [x, y] of options) {
        const box = [x - 2, y - 1, x + w + 2, y + hgt + 1];
        if (!isSel && grid.hit(box)) continue;
        if (x < -w || x > W || y < -hgt || y > H) continue;
        grid.add(box);
        place(c, x, y, w, wantSub ? hgt : 0, size);
        const el = labelEls.get(c.key)!;
        el.dataset.side = c.anchor === "side" ? (x < pt.x ? "l" : "r") : "c";
        placed = true; budget--;
        break;
      }
      if (!placed) continue;
    }
    for (const [k, el] of labelEls) if (!shown.has(k)) el.classList.remove("on");
    if (labelEls.size > 600) for (const [k, el] of labelEls) if (!shown.has(k)) { el.remove(); labelEls.delete(k); }
  }
  map.on("move", schedule);
  map.on("resize", schedule);

  // ---------- era ----------
  function renderEraCard() {
    const era = eraById.get(eraId)!;
    const i = eras.indexOf(era);
    slider.value = String(i);
    slider.style.setProperty("--p", `${(i / (eras.length - 1)) * 100}%`);
    ticks.querySelectorAll<HTMLElement>(".bmap-tick").forEach((t, k) => { t.classList.toggle("cur", k === i); t.classList.toggle("past", k < i); });
    prev.toggleAttribute("disabled", i === 0);
    next.toggleAttribute("disabled", i === eras.length - 1);
    eraTitle.replaceChildren(h("span", { class: "n" }, era.name), h("span", { class: "d" }, era.dates.replace(/-/g, "–")));
    const chips = era.routes.map((r, k) => {
      const on = activeRoutes.has(r.id);
      return h("button", { class: `chip route${on ? " on" : ""}`, "aria-pressed": String(on), style: `--rc:${ROUTE_COLORS[k % ROUTE_COLORS.length]}`, title: r.ref,
        onclick: () => { if (activeRoutes.has(r.id)) activeRoutes.delete(r.id); else activeRoutes.add(r.id); refreshRoutes(true, r.id); } },
        h("span", { class: "sw" }), r.name);
    });
    eraBody.replaceChildren(...([
      h("p", { class: "sum" }, era.summary),
      h("p", { class: "psg" }, h("span", { class: "k" }, "Read "), era.passages),
      era.note ? h("p", { class: "note" }, era.note) : null,
      chips.length ? h("div", { class: "routes" }, h("span", { class: "k" }, "Journeys"), ...chips) : null] as (HTMLElement | null)[]).filter(Boolean) as HTMLElement[]);
  }
  function refreshRoutes(fit = false, routeId?: string) {
    const rd = routeData();
    (map.getSource("routes") as maplibregl.GeoJSONSource)?.setData(rd.lines);
    (map.getSource("stops") as maplibregl.GeoJSONSource)?.setData(rd.stops);
    buildCandidates(); renderEraCard(); schedule();
    if (fit && routeId && activeRoutes.has(routeId)) {
      const r = eraById.get(eraId)!.routes.find((x) => x.id === routeId)!;
      const b = new maplibregl.LngLatBounds();
      r.stops.forEach((s) => b.extend([s[1], s[2]]));
      map.fitBounds(b, { padding: pad(70), maxZoom: 8.5, duration: 900 });
    }
  }
  let eraTimer = 0;
  function setEra(id: EraId) {
    if (id === eraId && slider.value === String(eras.findIndex((e) => e.id === id))) { renderEraCard(); return; }
    eraId = id;
    try { localStorage.setItem(ERA_KEY, id); } catch {}
    activeRoutes.clear();
    renderEraCard();
    if (selected) { info?.setEra(id); for (const c of eraChips) c.classList.toggle("on", c.dataset.era === id); }
    if (measuring) renderMeasure();
    buildCandidates();
    for (const el of labelEls.values()) if (el.classList.contains("lt") || el.classList.contains("lr")) el.classList.remove("on");
    syncHash();
    if (!map.isStyleLoaded()) return;
    map.setPaintProperty("terr-fill", "fill-opacity", 0);
    clearTimeout(eraTimer);
    eraTimer = window.setTimeout(() => {
      (map.getSource("terr") as maplibregl.GeoJSONSource).setData(eraById.get(eraId)!.territories);
      (map.getSource("places") as maplibregl.GeoJSONSource).setData(placeFeatures());
      refreshRoutes();
      const c = colors(dark);
      map.setPaintProperty("terr-fill", "fill-opacity", ["case", ["has", "vassal"], c.vassal, ["==", ["get", "group"], "rome"], c.fill * 0.85, c.fill]);
      schedule();
    }, 180);
  }
  const step = (d: number) => { const i = eras.findIndex((e) => e.id === eraId) + d; if (eras[i]) setEra(eras[i].id); };
  function fitEra() { const v = eraById.get(eraId)!.view; map.flyTo({ center: [v[0], v[1]], zoom: v[2], duration: 1100, essential: true }); }

  // ---------- selection & card ----------
  const wide = () => shell.clientWidth >= 760;
  function pad(extra = 40) {
    const tl = timeline.getBoundingClientRect().height || 120;
    const side = !mpanel.hidden ? mpanel : card;
    const cardW = !side.hidden && wide() ? side.getBoundingClientRect().width + 24 : 0;
    const cardH = !side.hidden && !wide() ? Math.min(side.getBoundingClientRect().height, shell.clientHeight * 0.5) : 0;
    return { top: extra + 50, left: extra, right: extra + cardW, bottom: extra + Math.max(tl, cardH) };
  }
  let marker: maplibregl.Marker | null = null;
  let pendingSel: string | null = null;
  let selSeq = 0;
  async function select(id: string | null, fly = true) {
    const seq = ++selSeq;
    selected = id ? placeById(id) ?? null : null;
    marker?.remove(); marker = null;
    (map.getSource("region") as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY);
    syncHash();
    if (!selected) { card.hidden = true; shell.classList.remove("card-open"); schedule(); return; }
    const p = selected;
    const dot = h("div", { class: "bmap-pin" }, h("span", { class: "ring" }), h("span", { class: "core" }));
    marker = new maplibregl.Marker({ element: dot }).setLngLat([p.x, p.y]).addTo(map);
    renderCard(p);
    schedule();
    const regions = await loadRegions();
    if (seq !== selSeq) return;
    const geom = regions[p.id];
    const area = geom && (geom.type === "Polygon" || geom.type === "MultiPolygon");
    if (geom) (map.getSource("region") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: geom });
    if (!fly) return;
    map.stop();
    let cam: maplibregl.CameraOptions | undefined;
    if (area || geom?.type.includes("LineString")) {
      const b = new maplibregl.LngLatBounds();
      const walk = (c: any) => (typeof c[0] === "number" ? b.extend(c as [number, number]) : c.forEach(walk));
      walk((geom as any).coordinates);
      // Only frame the whole area when it is a sensible size and contains the place itself.
      const span = Math.max(b.getEast() - b.getWest(), b.getNorth() - b.getSouth());
      if (span < 25) {
        b.extend([p.x, p.y]);
        cam = map.cameraForBounds(b, { padding: pad(40), maxZoom: 9.5 }) ?? undefined;
      }
    }
    const framed = !!cam;
    if (!cam) {
      const zoom = Math.max(map.getZoom(), Math.min(10.5, Math.max(p.z + 2.2, 7.2)));
      cam = { center: [p.x, p.y], zoom };
    }
    // Far jumps fly; short hops glide. Either way the place ends up centred in the visible part of the map.
    const far = !map.getBounds().contains([p.x, p.y]);
    const opts2 = { ...cam, ...(framed ? {} : { padding: pad(20) }), duration: far ? 1100 : 650, essential: true };
    if (far) map.flyTo(opts2); else map.easeTo(opts2);
  }

  let info: InfoView | null = null;
  let eraChips: HTMLElement[] = [];
  function renderCard(p: Place) {
    const bit = (id: EraId) => 1 << ERA_IDS.indexOf(id);
    const inEras = eras.filter((e) => p.e & bit(e.id));
    const confDots = h("span", { class: "conf", title: CONF[p.c] }, ...[0, 1, 2].map((i) => h("i", { class: i < p.c ? "on" : "" })));
    // References grouped by book, in canonical order.
    const byBook = new Map<number, number[]>();
    for (const v of p.v) { const b = Math.floor(v / 1_000_000); (byBook.get(b) ?? byBook.set(b, []).get(b)!).push(v); }
    const verseBox = h("div", { class: "bmap-verse", hidden: true });
    let openRef: HTMLElement | null = null;
    const refBtn = (v: number, long = false) => {
      const { b: bk0, c, v: vv } = splitId(v);
      const b = h("button", { class: "ref" }, long ? `${BOOK_NAMES[bk0 - 1]} ${c}:${vv}` : `${c}:${vv}`);
      b.addEventListener("click", async () => {
        if (openRef === b) { b.classList.remove("on"); verseBox.hidden = true; openRef = null; return; }
        openRef?.classList.remove("on"); openRef = b; b.classList.add("on");
        b.after(verseBox);
        verseBox.hidden = false;
        verseBox.replaceChildren(h("span", { class: "muted" }, "…"));
        let text = "";
        try { text = (await getVerses(v, v, 1)).get(v)?.text ?? ""; } catch {}
        if (openRef !== b) return;
        const day = plan?.days.findIndex((ps) => ps.some((x) => v >= x.start_id && v <= x.end_id)) ?? -1;
        const { b: bk } = splitId(v);
        verseBox.replaceChildren(
          h("span", { class: "vref" }, `${BOOK_NAMES[bk - 1]} ${c}:${vv}`),
          text ? h("q", {}, text.replace(/--/g, "—")) : h("span", { class: "muted" }, "Verse text isn’t available offline."),
          ...(day >= 0 ? [h("a", { class: "go", href: `#/day/${day + 1}?v=${v}` }, `Day ${day + 1} in your plan ›`)] : []));
      });
      return b;
    };
    const MAX_BOOKS = 8;
    const books = [...byBook.entries()];
    const bookRows = (list: typeof books) => list.map(([b, vs]) =>
      h("div", { class: "book" }, h("span", { class: "bk" }, BOOK_NAMES[b - 1]), h("span", { class: "refs" }, ...vs.slice(0, 40).map((v) => refBtn(v)),
        vs.length > 40 ? h("span", { class: "muted small" }, ` +${vs.length - 40}`) : null)));
    const refsWrap = h("div", { class: "bmap-refs" }, ...bookRows(books.slice(0, MAX_BOOKS)));
    if (books.length > MAX_BOOKS) {
      const more = h("button", { class: "ghost small more" }, `${books.length - MAX_BOOKS} more books`);
      more.addEventListener("click", () => { more.replaceWith(...bookRows(books.slice(MAX_BOOKS))); });
      refsWrap.append(more);
    }
    const typeLine = [TYPE_LABEL[p.t] ?? "Place", p.ty && !["settlement", "region"].includes(p.ty) ? p.ty : ""].filter(Boolean).join(" · ");
    const eraName = (id: EraId) => eraById.get(id)!.name.replace(/^The /, "");
    info = placeInfoView(p.id, eraId, eraName, refBtn);
    eraChips = inEras.map((e) => h("button", { class: `chip${e.id === eraId ? " on" : ""}`, "data-era": e.id, onclick: () => setEra(e.id) }, eraName(e.id)));
    card.replaceChildren(...([
      info.hero,
      h("button", { class: "card-x ghost", "aria-label": "Close place", onclick: () => select(null) }, "×"),
      h("p", { class: "eyebrow" }, typeLine),
      h("h2", {}, p.n),
      h("p", { class: "meta" }, confDots, CONF[p.c], p.m ? ` · today ${p.m}` : "", p.a ? ` · ${p.a} other proposed site${p.a > 1 ? "s" : ""}` : ""),
      p.f.length ? h("p", { class: "aka" }, "Also ", p.f.slice(0, 4).join(", ")) : null,
      info.story,
      h("div", { class: "eras" }, ...eraChips),
      h("button", { class: "ghost small bmap-from", type: "button", onclick: () => { const pl = p; setMeasure(true); addPoint({ lon: pl.x, lat: pl.y, name: pl.n }); } },
        h("span", { html: RULER }), "Measure a journey from here"),
      h("p", { class: "count" }, `Mentioned in ${p.v.length} verse${p.v.length === 1 ? "" : "s"}`),
      refsWrap] as (HTMLElement | null)[]).filter(Boolean) as HTMLElement[]);
    card.hidden = false;
    shell.classList.add("card-open");
    card.scrollTop = 0;
  }

  // ---------- search ----------
  let hits: Place[] = [];
  let hi = 0;
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\s\-]+/g, " ");
  function runSearch() {
    const q = norm(searchInput.value.trim());
    if (!q) { results.hidden = true; return; }
    const score = (p: Place) => {
      const names = [p.n, ...p.f].map(norm);
      if (names.some((n) => n === q)) return 3;
      if (names.some((n) => n.startsWith(q))) return 2;
      if (names.some((n) => n.split(" ").some((w) => w.startsWith(q)))) return 1;
      return 0;
    };
    hits = places.map((p) => [p, score(p)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || b[0].v.length - a[0].v.length).slice(0, 8).map(([p]) => p);
    hi = 0;
    results.replaceChildren(...(hits.length ? hits.map((p, i) => h("button", { class: `res${i === hi ? " hi" : ""}`, role: "option", onclick: () => pick(p) },
      h("span", { class: "rn" }, p.n), h("span", { class: "rm" }, `${TYPE_LABEL[p.t] ?? "Place"}${p.m ? " · " + p.m : ""} · ${p.v.length} verse${p.v.length === 1 ? "" : "s"}`)))
      : [h("p", { class: "none" }, "No place by that name.")]));
    results.hidden = false;
  }
  function pick(p: Place) {
    searchInput.value = ""; results.hidden = true; searchInput.blur();
    const bit = 1 << ERA_IDS.indexOf(eraId);
    if (!(p.e & bit)) { const first = eras.find((e) => p.e & (1 << ERA_IDS.indexOf(e.id))); if (first) setEra(first.id); }
    select(p.id);
  }
  searchInput.addEventListener("input", runSearch);
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!hits.length) return;
      hi = (hi + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      results.querySelectorAll(".res").forEach((r, i) => r.classList.toggle("hi", i === hi));
    } else if (e.key === "Enter" && hits[hi]) { e.preventDefault(); pick(hits[hi]); }
    else if (e.key === "Escape") { e.stopPropagation(); searchInput.value = ""; results.hidden = true; searchInput.blur(); }
  });
  searchInput.addEventListener("blur", () => setTimeout(() => (results.hidden = true), 150));

  // ---------- interaction ----------
  map.on("click", (e) => {
    if (measuring) {
      if (suppressClick) { suppressClick = false; return; }
      addPoint(snapAt(e.point, e.lngLat));
      return;
    }
    const box: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 9, e.point.y - 9], [e.point.x + 9, e.point.y + 9]];
    const z = map.getZoom();
    const feats = map.queryRenderedFeatures(box, { layers: ["places"] }).filter((f) => (f.properties!.z as number) <= z + 0.2);
    if (feats.length) {
      const best = feats.map((f) => { const p = placeById(f.properties!.id)!; const q = map.project([p.x, p.y]); return { p, d: Math.hypot(q.x - e.point.x, q.y - e.point.y) }; })
        .sort((a, b) => a.d - b.d)[0];
      select(best.p.id, false);
      return;
    }
    if (selected) select(null);
  });
  map.on("mousemove", (e) => {
    const z = map.getZoom();
    const f = map.queryRenderedFeatures([[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]], { layers: ["places"] }).some((f) => (f.properties!.z as number) <= z + 0.2);
    map.getCanvas().style.cursor = measuring ? "crosshair" : f ? "pointer" : "";
  });

  // ---------- measure: distance and travel time ----------
  let suppressClick = false, modeId = "", hoverSeg = -1;
  const pills: maplibregl.Marker[] = [];
  const measureBtn = h("button", { class: "bmap-mbtn card", type: "button", "aria-pressed": "false", "aria-label": "Measure distance and travel time", title: "Measure distance & travel time (M)",
    onclick: () => setMeasure(!measuring), html: RULER });
  const mpanel = h("section", { class: "bmap-card bmap-measure card", hidden: true, "aria-label": "Measure a journey", "aria-live": "polite" });
  shell.append(measureBtn, mpanel);
  const cursorPill = h("div", { class: "bmap-mpill cursor", hidden: true });
  shell.append(cursorPill);

  function measureData(): GeoJSON.FeatureCollection {
    const features: GeoJSON.Feature[] = [];
    for (let i = 1; i < wps.length; i++)
      features.push({ type: "Feature", properties: { i: i - 1 }, geometry: { type: "LineString", coordinates: arc(wps[i - 1], wps[i]) } });
    return { type: "FeatureCollection", features };
  }
  const modesNow = () => (ERA_MODES[eraId] ?? ["walk"]).map((id) => ({ id, ...MODES[id] }));
  const mode = () => { const ms = modesNow(); return ms.find((m) => m.id === modeId) ?? ms[0]; };

  function snapAt(pt: maplibregl.Point, ll: maplibregl.LngLat): WPIn {
    const z = map.getZoom();
    const feats = map.queryRenderedFeatures([[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]], { layers: ["places"] }).filter((f) => (f.properties!.z as number) <= z + 0.2);
    if (feats.length) {
      const best = feats.map((f) => placeById(f.properties!.id)!).map((p) => { const q = map.project([p.x, p.y]); return { p, d: Math.hypot(q.x - pt.x, q.y - pt.y) }; }).sort((a, b) => a.d - b.d)[0].p;
      return { lon: best.x, lat: best.y, name: best.n };
    }
    return { lon: ll.lng, lat: ll.lat };
  }
  function nearName(w: WPIn): string {
    if (w.name) return w.name;
    let best: Place | null = null, bd = Infinity;
    for (const p of places) { const d = miles(w, { lon: p.x, lat: p.y }); if (d < bd) { bd = d; best = p; } }
    return best && bd < 12 ? `near ${best.n}` : `${Math.abs(w.lat).toFixed(2)}°${w.lat >= 0 ? "N" : "S"}, ${Math.abs(w.lon).toFixed(2)}°${w.lon >= 0 ? "E" : "W"}`;
  }

  function makeMarker(w: WP) {
    const el = h("div", { class: "bmap-wp", title: "Drag to move · click to remove" });
    let moved = false;
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([w.lon, w.lat]).addTo(map);
    m.on("dragstart", () => { moved = true; el.classList.add("drag"); });
    m.on("drag", () => { const ll = m.getLngLat(); w.lon = ll.lng; w.lat = ll.lat; w.name = undefined; updateMeasure(false); });
    m.on("dragend", () => {
      el.classList.remove("drag");
      const s2 = snapAt(map.project(m.getLngLat()), m.getLngLat());
      Object.assign(w, { lon: s2.lon, lat: s2.lat, name: s2.name });
      m.setLngLat([w.lon, w.lat]);
      updateMeasure();
      setTimeout(() => (moved = false), 0);
    });
    el.addEventListener("click", (ev) => { ev.stopPropagation(); if (!moved) removePoint(wps.indexOf(w)); });
    w.m = m;
  }
  function addPoint(w: WPIn) {
    const last = wps[wps.length - 1];
    if (last && Math.abs(last.lon - w.lon) < 1e-6 && Math.abs(last.lat - w.lat) < 1e-6) return;
    const wp = { ...w } as WP;
    wps.push(wp);
    makeMarker(wp);
    updateMeasure();
  }
  function removePoint(i: number) {
    if (i < 0) return;
    wps[i].m.remove();
    wps.splice(i, 1);
    updateMeasure();
  }
  function clearPoints() { for (const w of wps) w.m.remove(); wps.length = 0; updateMeasure(); }

  function updateMeasure(full = true) {
    (map.getSource("measure") as maplibregl.GeoJSONSource | undefined)?.setData(measureData());
    wps.forEach((w, i) => {
      const el = w.m.getElement();
      el.classList.toggle("first", i === 0);
      el.classList.toggle("last", i === wps.length - 1 && i > 0);
      el.dataset.n = String(i + 1);
    });
    // Distance pills at each segment's midpoint.
    while (pills.length > Math.max(0, wps.length - 1)) pills.pop()!.remove();
    for (let i = 1; i < wps.length; i++) {
      const a = wps[i - 1], b = wps[i];
      const mid = arc(a, b)[8];
      const txt = fmtMiles(miles(a, b));
      if (!pills[i - 1]) pills[i - 1] = new maplibregl.Marker({ element: h("div", { class: "bmap-mpill" }), anchor: "center" }).setLngLat(mid as [number, number]).addTo(map);
      pills[i - 1].setLngLat(mid as [number, number]);
      pills[i - 1].getElement().textContent = txt;
    }
    fitPills();
    if (full) renderMeasure();
    else renderTotals();
  }
  function fitPills() {
    pills.forEach((p, i) => {
      const a = map.project([wps[i].lon, wps[i].lat]), b = map.project([wps[i + 1].lon, wps[i + 1].lat]);
      p.getElement().classList.toggle("tight", Math.hypot(a.x - b.x, a.y - b.y) < 70);
      p.getElement().classList.toggle("hl", i === hoverSeg);
    });
  }
  map.on("zoom", () => { if (pills.length) fitPills(); });

  let totalsEl: HTMLElement | null = null;
  function totals() {
    const m = mode();
    const segs = wps.slice(1).map((w, i) => miles(wps[i], w));
    const sum = segs.reduce((a, b) => a + b, 0);
    return { m, segs, sum };
  }
  function renderTotals() {
    if (!totalsEl) return;
    const { m, sum } = totals();
    totalsEl.replaceChildren(
      h("div", { class: "mt-dist" }, h("span", { class: "big" }, fmtMiles(sum)), h("span", { class: "km" }, fmtKm(sum))),
      h("div", { class: "mt-time" }, h("span", { class: "approx" }, "≈ "), travelTime(sum, m), h("span", { class: "how" }, ` ${m.verb}`)),
      h("div", { class: "mt-sub" }, `${fmtMiles(sum * m.f)} along the way · straight-line distance × ${m.f} for ${m.ground}`));
  }
  function renderMeasure() {
    const ms = modesNow();
    if (!ms.some((x) => x.id === modeId)) modeId = ms[0].id;
    const { m, segs } = totals();
    const era = eraById.get(eraId)!;
    const head = h("div", { class: "mh" },
      h("span", { class: "mh-ic", html: RULER }),
      h("div", { class: "mh-t" }, h("p", { class: "eyebrow" }, `Travel in ${era.name.replace(/^The /, "the ")}`), h("h2", {}, "Measure a journey")),
      h("button", { class: "card-x ghost", "aria-label": "Stop measuring", title: "Done (Esc)", onclick: () => setMeasure(false) }, "×"));
    const modeRow = h("div", { class: "mm", role: "radiogroup", "aria-label": "How they travelled" }, ...ms.map((x) =>
      h("button", { class: `chip${x.id === m.id ? " on" : ""}`, role: "radio", "aria-checked": String(x.id === m.id), title: `${x.mpd} miles a day`,
        onclick: () => { modeId = x.id; renderMeasure(); } }, h("span", { class: "mm-ic", html: x.icon }), x.name)));
    const note = h("p", { class: "mnote" }, m.note);
    const kids: (HTMLElement | null)[] = [head, modeRow, note];
    if (wps.length < 2) {
      kids.push(h("div", { class: "mempty" },
        h("div", { class: "mempty-art", html: EMPTY_ART }),
        h("p", {}, wps.length ? "Now click where they travelled next." : "Click a town on the map to start."),
        h("p", { class: "muted" }, "Keep clicking to trace a route, or drag from one town to another. Drag a point to move it; click it to remove it.")));
    } else {
      totalsEl = h("div", { class: "mt" });
      kids.push(totalsEl);
      const list = h("ol", { class: "msegs" }, ...segs.map((d, i) => {
        const li = h("li", { onpointerenter: () => hl(i), onpointerleave: () => hl(-1) },
          h("span", { class: "ms-n" }, String(i + 1)),
          h("span", { class: "ms-r" }, h("span", { class: "a" }, nearName(wps[i])), h("span", { class: "arr" }, " → "), h("span", { class: "b" }, nearName(wps[i + 1]))),
          h("span", { class: "ms-d" }, fmtMiles(d)),
          h("span", { class: "ms-t" }, travelTime(d, m)));
        return li;
      }));
      kids.push(h("p", { class: "eyebrow mseg-h" }, `${segs.length} leg${segs.length === 1 ? "" : "s"}`), list,
        h("div", { class: "mact" },
          h("button", { class: "ghost small", type: "button", onclick: () => removePoint(wps.length - 1) }, "Undo last point"),
          h("button", { class: "ghost small", type: "button", onclick: () => { clearPoints(); } }, "Clear"),
          h("button", { class: "ghost small", type: "button", title: "Fit the whole route", onclick: () => fitPath() }, "Show all")));
    }
    kids.push(h("p", { class: "mfoot" }, "Estimates for planning and imagination: real routes followed roads, valleys and water, and pace varied with weather, terrain and Sabbath rest."));
    mpanel.replaceChildren(...kids.filter(Boolean) as HTMLElement[]);
    renderTotals();
  }
  function hl(i: number) {
    hoverSeg = i;
    if (map.getLayer("measure-hl")) map.setFilter("measure-hl", ["==", ["get", "i"], i]);
    fitPills();
  }
  function fitPath() {
    if (wps.length < 2) return;
    const b = new maplibregl.LngLatBounds();
    wps.forEach((w) => b.extend([w.lon, w.lat]));
    map.fitBounds(b, { padding: pad(60), maxZoom: 10, duration: 800 });
  }
  function setMeasure(on: boolean) {
    if (on === measuring) return;
    measuring = on;
    measureBtn.setAttribute("aria-pressed", String(on));
    shell.classList.toggle("measuring", on);
    if (on) {
      if (selected) select(null);
      mpanel.hidden = false;
      shell.classList.add("card-open");
      renderMeasure();
    } else {
      clearPoints();
      mpanel.hidden = true;
      cursorPill.hidden = true;
      (map.getSource("measure-prev") as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY);
      if (card.hidden) shell.classList.remove("card-open");
      map.getCanvas().style.cursor = "";
    }
  }

  // Live preview from the last point (or a dragged-from town) to the pointer.
  let dragFrom: WPIn | null = null, dragStart: maplibregl.Point | null = null;
  function preview(from: WPIn | null, e: maplibregl.MapMouseEvent) {
    const src = map.getSource("measure-prev") as maplibregl.GeoJSONSource | undefined;
    if (!from) { src?.setData(EMPTY); cursorPill.hidden = true; return; }
    const to = snapAt(e.point, e.lngLat);
    src?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: arc(from, to) } } as any);
    const d = miles(from, to);
    const { sum, m } = totals();
    const add = dragFrom && wps[wps.length - 1] !== (dragFrom as any) ? 0 : sum;
    cursorPill.replaceChildren(...[h("div", {}, h("strong", {}, fmtMiles(d)), h("span", {}, ` · ${travelText(d, m)}`)),
      wps.length > 1 && add ? h("span", { class: "tot" }, `total ${fmtMiles(add + d)}`) : null, to.name ? h("span", { class: "to" }, to.name) : null].filter((x): x is HTMLElement => !!x));
    cursorPill.style.transform = `translate(${Math.round(e.point.x + 16)}px, ${Math.round(e.point.y + 14)}px)`;
    cursorPill.hidden = false;
  }
  map.on("mousedown", (e) => {
    if (!measuring || e.originalEvent.button !== 0) return;
    if ((e.originalEvent.target as HTMLElement).closest?.(".bmap-wp, .lbl")) return; // moving a point / clicking a label
    const s2 = snapAt(e.point, e.lngLat);
    if (!s2.name) return; // plain drags still pan the map
    e.preventDefault();
    dragFrom = s2; dragStart = e.point;
  });
  map.on("mousemove", (e) => {
    if (!measuring) return;
    if (dragFrom) { preview(dragFrom, e); return; }
    const last = wps[wps.length - 1];
    preview(last ?? null, e);
  });
  map.on("mouseup", (e) => {
    if (!dragFrom) return;
    const from = dragFrom; dragFrom = null;
    if (dragStart && Math.hypot(e.point.x - dragStart.x, e.point.y - dragStart.y) > 6) {
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 50);
      addPoint(from);
      addPoint(snapAt(e.point, e.lngLat));
    }
  });
  map.getCanvas().addEventListener("mouseleave", () => { cursorPill.hidden = true; (map.getSource("measure-prev") as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY); });

  function syncHash() {
    if (opts.mode !== "page") return;
    const q = new URLSearchParams({ era: eraId });
    if (selected) q.set("place", selected.id);
    history.replaceState(null, "", `#/map?${q}`);
  }

  const onKey = (e: KeyboardEvent) => {
    if (lightboxOpen()) return;
    // Docked beside the writing column, the map only listens while it has focus.
    if (opts.mode === "docked" && !shell.contains(document.activeElement)) return;
    const typing = (e.target as HTMLElement)?.matches?.("input, textarea, [contenteditable]");
    if (e.key === "Escape") {
      if (measuring) { setMeasure(false); e.preventDefault(); e.stopPropagation(); return; }
      if (selected) { select(null); e.preventDefault(); e.stopPropagation(); return; }
      if (opts.mode !== "page") { close(); e.preventDefault(); e.stopPropagation(); }
      return;
    }
    if (typing) return;
    if (e.key === "/") { e.preventDefault(); searchInput.focus(); }
    else if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey && !e.altKey) setMeasure(!measuring);
    else if (measuring && (e.key === "Backspace" || e.key === "Delete") && wps.length) { e.preventDefault(); removePoint(wps.length - 1); }
    else if (e.key === "[") step(-1);
    else if (e.key === "]") step(1);
  };
  window.addEventListener("keydown", onKey, true);

  // Follow the app's light/dark switch.
  const themeObs = new MutationObserver(() => {
    const d = isDark();
    if (d === dark) return;
    dark = d;
    map.setStyle(style(), { diff: false });
    map.once("styledata", () => updateMeasure());
    if (selected) select(selected.id, false);
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  map.once("load", () => {
    loadingEl.remove();
    buildCandidates();
    renderEraCard();
    schedule();
    if (pendingSel) select(pendingSel, true);
    else if (start) select(start.id, true);
    syncHash();
    shell.classList.add("ready");
  });
  document.fonts?.ready.then(() => { widthCache.clear(); schedule(); });

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    destroy();
    opts.onClose?.();
  }
  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener("keydown", onKey, true);
    themeObs.disconnect(); ro.disconnect();
    for (const w of wps) w.m.remove();
    cancelAnimationFrame(frame);
    map.remove();
    shell.remove();
  }
  return {
    el: shell, destroy, setEra,
    select: (id, fly = true) => { if (shell.classList.contains("ready")) select(id, fly); else pendingSel = id; },
  };
}

// ---------------------------------------------------------------- entry points
let overlayOpen: MapHandle | null = null;
export function mapOverlay(opts: MapOpen, onClose?: () => void) {
  overlayOpen?.destroy();
  const back = document.activeElement as HTMLElement | null;
  const wrap = h("div", { class: "bmap-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Bible map" });
  document.body.append(wrap);
  document.documentElement.classList.add("map-open");
  const finish = () => {
    overlayOpen = null;
    window.removeEventListener("hashchange", onHash);
    wrap.classList.add("closing");
    document.documentElement.classList.remove("map-open");
    setTimeout(() => wrap.remove(), 220);
    back?.focus?.({ preventScroll: true });
    onClose?.();
  };
  const onHash = () => { overlayOpen?.destroy(); finish(); };
  window.addEventListener("hashchange", onHash);
  createMap(wrap, { ...opts, mode: "overlay", onClose: finish }).then((m) => { overlayOpen = m; });
}

export async function mapPage(root: HTMLElement, params: URLSearchParams, header: HTMLElement) {
  const holder = h("main", { class: "map-page" });
  root.replaceChildren(header, holder);
  root.classList.add("fill-root");
  const era = params.get("era") as EraId | null;
  const m = await createMap(holder, { mode: "page", place: params.get("place") ?? undefined, era: era && (ERA_IDS as readonly string[]).includes(era) ? era : undefined });
  const leave = () => { if (!location.hash.startsWith("#/map")) { m.destroy(); window.removeEventListener("hashchange", leave); } };
  window.addEventListener("hashchange", leave);
}
