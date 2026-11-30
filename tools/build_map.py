#!/usr/bin/env python3
"""Build the static map data in public/map/ from open sources.

Inputs (download once into a scratch folder, see README "Map data"):
  ne_10m_land.geojson, ne_10m_lakes.geojson, ne_10m_rivers_lake_centerlines.geojson  (Natural Earth, public domain)
  Bible-Geocoding-Data/  (OpenBible.info, CC BY 4.0)

Usage: python3 tools/build_map.py /path/to/mapsrc
Outputs public/map/{base,eras,places,regions}.json. No Bible text is involved.
"""
import json, math, re, sys, collections
from pathlib import Path
from shapely.geometry import shape, mapping, Polygon, MultiPolygon, LineString, box, Point
from shapely.ops import unary_union, polylabel
from shapely.validation import make_valid
from shapely import set_precision

sys.path.insert(0, str(Path(__file__).parent))
from map_eras import ERAS, STATIC_LABELS, RIFT, era_for

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "../mapsrc")
OUT = Path(__file__).resolve().parent.parent / "public" / "map"
OUT.mkdir(parents=True, exist_ok=True)
BBOX = box(-12, 4, 77, 50)
LEVANT = box(33.5, 29.0, 37.5, 34.5)


def rnd(geom, nd=3):
    """Round coordinates to keep the JSON small (3 dp ≈ 100 m)."""
    def r(c):
        if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
            return [round(c[0], nd), round(c[1], nd)]
        return [r(x) for x in c]
    g = mapping(geom)
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def polys(g):
    if g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    if isinstance(g, MultiPolygon): return list(g.geoms)
    return [p for x in getattr(g, "geoms", []) for p in polys(x)]


def mp(parts):
    parts = [p for p in parts if not p.is_empty and p.area > 0]
    return MultiPolygon(parts) if len(parts) > 1 else (parts[0] if parts else Polygon())


# ---------------------------------------------------------------- basemap
def load(name):
    return json.load(open(SRC / f"{name}.geojson"))["features"]


print("land…")
land_parts = []
for f in load("ne_10m_land"):
    g = make_valid(shape(f["geometry"])).intersection(BBOX)
    for p in polys(g):
        if p.area < 0.0004: continue
        tol = 0.002 if p.intersects(LEVANT) else 0.006
        s = p.simplify(tol, preserve_topology=True)
        if not s.is_empty: land_parts.append(s)
land = unary_union(land_parts)
# Natural Earth land omits some large lakes' shores; keep as is.

print("lakes…")
lakes = []
for f in load("ne_10m_lakes"):
    g = make_valid(shape(f["geometry"])).intersection(BBOX)
    if g.is_empty: continue
    name = f["properties"].get("name") or ""
    if g.area < 0.01 and not g.intersects(LEVANT): continue
    tol = 0.001 if g.intersects(LEVANT) else 0.005
    lakes.append({"type": "Feature", "properties": {"name": name}, "geometry": rnd(g.simplify(tol, preserve_topology=True))})
lake_union = unary_union([shape(l["geometry"]) for l in lakes])

print("rivers…")
rivers = []
for f in load("ne_10m_rivers_lake_centerlines"):
    p = f["properties"]
    g = shape(f["geometry"]).intersection(BBOX)
    if g.is_empty: continue
    sr = p.get("scalerank", 10)
    name = p.get("name") or ""
    lev = g.intersects(LEVANT)
    if sr > 6 and not lev: continue
    tol = 0.002 if lev else 0.008
    w = 3 if sr <= 2 else 2 if sr <= 5 else 1
    if name in ("Nile", "Euphrates", "Tigris", "Jordan"): w = max(w, 2)
    rivers.append({"type": "Feature", "properties": {"name": name, "w": w}, "geometry": rnd(g.simplify(tol))})

sea = BBOX.difference(land)
base = {
    "bbox": [-12, 4, 77, 50],
    "sea": rnd(sea),
    "lakes": {"type": "FeatureCollection", "features": lakes},
    "rivers": {"type": "FeatureCollection", "features": rivers},
    "labels": [{"name": n, "alt": a, "lon": x, "lat": y, "kind": k, "minz": z} for (n, a, x, y, k, z) in STATIC_LABELS],
}
json.dump(base, open(OUT / "base.json", "w"), separators=(",", ":"))

# ---------------------------------------------------------------- eras
print("eras…")
rift = list(RIFT)
WEST = Polygon(rift + [(25.0, 29.53), (25.0, 33.45)])
EAST = Polygon(rift + [(45.0, 29.53), (45.0, 33.45)])
# North of the rift line nothing is constrained; extend each side with a generous box.
WEST = unary_union([WEST, box(25.0, 33.44, 35.66, 40)])
EAST = unary_union([EAST, box(35.6, 33.44, 45, 40)])
# Territories only need a coarse coastline: the precise sea and lake layers are drawn over them.
land_no_lakes = land.simplify(0.02).buffer(0.035, join_style=1).difference(lake_union.buffer(-0.01))


def chaikin(ring, n=3):
    pts = list(ring)
    for _ in range(n):
        out = []
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            out += [(0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]), (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1])]
        pts = out
    return pts


def smooth(g, area_hint):
    s = 0.015 if area_hint < 2 else 0.04 if area_hint < 40 else 0.08
    return g.buffer(s, join_style=1, quad_segs=4).buffer(-2 * s, join_style=1, quad_segs=4).buffer(s, join_style=1, quad_segs=4)


eras_out = []
for era in ERAS:
    taken = Polygon()
    feats, labels = [], []
    for t in era["territories"]:
        raw = t["poly"]
        rings = raw if isinstance(raw[0], list) else [raw]
        g = make_valid(unary_union([Polygon(chaikin(r, 2 if Polygon(r).area < 1 else 3)) for r in rings]))
        g = smooth(g, g.area)
        if t.get("side") == "W": g = g.intersection(WEST)
        if t.get("side") == "E": g = g.intersection(EAST)
        g = g.intersection(land_no_lakes).difference(taken)
        parts = [p for p in polys(g) if p.area > 0.0006]
        if not parts:
            print("  ! empty territory", era["id"], t["id"]); continue
        main = max(parts, key=lambda p: p.area)
        parts = [p for p in parts if p.area > main.area * 0.02 or p.area > 0.05]
        g = mp(parts)
        taken = unary_union([taken, g])
        lp = polylabel(main, tolerance=0.01)
        area = sum(p.area for p in parts)
        props = {k: t[k] for k in ("id", "name", "color", "ent", "kind", "sub", "vassal", "group", "note", "tribe") if k in t}
        props["area"] = round(area, 3)
        feats.append({"type": "Feature", "properties": props, "geometry": rnd(g.simplify(0.006, preserve_topology=True))})
        labels.append({"id": t["id"], "name": t["name"], "sub": t.get("sub"), "vassal": t.get("vassal"), "lon": round(lp.x, 3), "lat": round(lp.y, 3),
                       "area": round(area, 3), "kind": t.get("kind", "state"), "color": props["color"], "tribe": bool(t.get("tribe"))})
    for (n, x, y, k) in era.get("labels", []):
        labels.append({"id": "l-" + re.sub(r"\W+", "-", n.lower()), "name": n, "lon": x, "lat": y, "kind": k, "area": 0})
    routes = [{"id": r["id"], "name": r["name"], "ref": r["ref"], "stops": [[s[0], s[1], s[2]] for s in r["stops"]]} for r in era.get("routes", [])]
    eras_out.append({k: era.get(k) for k in ("id", "name", "short", "dates", "summary", "passages", "note", "view")} |
                    {"territories": {"type": "FeatureCollection", "features": feats}, "labels": labels, "routes": routes})
    print(f"  {era['id']}: {len(feats)} territories")
json.dump(eras_out, open(OUT / "eras.json", "w"), separators=(",", ":"))

# ---------------------------------------------------------------- places
print("places…")
ERA_IDS = [e["id"] for e in ERAS]
TYPE = {"settlement": "s", "region": "r", "mountain": "m", "mountain range": "m", "hill": "m", "river": "w", "body of water": "w", "spring": "w",
        "well": "w", "pool": "w", "valley": "v", "island": "i", "campsite": "c", "natural area": "r", "people group": "r"}
GENERIC = {"Plain", "Valley", "Sea", "River", "Mount", "Mountain", "City", "Wilderness", "Desert", "Hill", "Land", "South", "North", "East", "West", "Brook", "Lake", "Gate", "Island", "Coast", "Spring", "Well", "Pool", "Tower", "Field", "Garden", "Rock", "Ravine", "Gorge", "Stream", "Road", "Way", "Arabah"}
GENTILIC = re.compile(r"(ites?|ians?|ites'|ite's|ians'|ian's)$")


def niv_name(n):
    # NIV writes compound place names without hyphens: Beth-shemesh -> Beth Shemesh.
    return " ".join(p[:1].upper() + p[1:] for p in n.split("-")) if "-" in n else n


def strip_tags(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


rows = [json.loads(l) for l in open(SRC / "Bible-Geocoding-Data" / "data" / "ancient.jsonl")]
places, regions = [], {}
PRIMARY = {niv_name(re.sub(r"\s+\d+$", "", r["friendly_id"])) for r in rows}
counts = collections.Counter()
for r in rows:
    idents = r.get("identifications") or []
    if not idents: counts["no-ident"] += 1; continue
    best = idents[0]
    res = (best.get("resolutions") or [{}])[0]
    ll = res.get("lonlat")
    if not ll: counts["no-lonlat"] += 1; continue
    lon, lat = (float(x) for x in ll.split(","))
    verses = sorted({int(v["sort"]) for v in r.get("verses", []) if v.get("sort")})
    if not verses: counts["no-verses"] += 1; continue
    name = niv_name(re.sub(r"\s+\d+$", "", r["friendly_id"]))
    typ = (r.get("types") or ["settlement"])[0]
    score = (best.get("score") or {}).get("vote_total", 0)
    alts = sum(1 for i in idents[1:] if (i.get("score") or {}).get("vote_total", 0) >= max(40, score * 0.35))
    conf = 3 if score >= 500 and not alts else 2 if score >= 200 else 1 if score >= 60 else 0
    forms = set()
    for f in [name, *r.get("translation_name_counts", {}).keys()]:
        if not f or not f[0].isupper() or len(f) < 2 or GENTILIC.search(f): continue
        f = niv_name(f)
        # Skip forms that are really another place, a people, or a poetic title ("Daughter Zion").
        if f != name and (f in GENERIC or f.startswith("Daughter") or f in ("Jews", "Israel", "Hebrews") or f.endswith("s") and not name.endswith("s")): continue
        forms.add(f)
    n = len(verses)
    kind = TYPE.get(typ, "x")
    if kind in ("s", "c", "x", "v", "i"):
        minz = 4 if n >= 120 else 5 if n >= 45 else 6 if n >= 18 else 7 if n >= 7 else 8 if n >= 3 else 9
    else:
        minz = 4 if n >= 60 else 5.5 if n >= 15 else 7 if n >= 4 else 8.5
    if typ in ("gate", "room", "hall", "structure", "district in settlement", "pool", "tower", "fortification", "altar", "tree", "rock", "field", "garden", "road"):
        minz = max(minz, 11)
    if conf == 0: minz += 0.7
    emask = 0
    for v in verses:
        emask |= 1 << ERA_IDS.index(era_for(v // 1000000, (v // 1000) % 1000))
    modern = strip_tags(best.get("description"))
    p = {"id": r["id"], "n": name, "x": round(lon, 4), "y": round(lat, 4), "t": kind, "ty": typ, "c": conf, "z": minz, "e": emask, "v": verses,
         "f": sorted(forms - {name})}
    if modern and modern.lower() != name.lower(): p["m"] = modern
    if alts: p["a"] = alts
    places.append(p)
    counts["ok"] += 1
    # Optional area/line geometry for regions, rivers and the like.
    if kind in ("r", "w", "m", "v") or typ in ("road",):
        gf = SRC / "Bible-Geocoding-Data" / "geometry" / r["geojson_file"]
        try:
            gj = json.load(open(gf))
            for feat in gj.get("features", []):
                gt = feat["geometry"]["type"]
                if gt in ("MultiPolygon", "Polygon", "LineString", "MultiLineString"):
                    g = make_valid(shape(feat["geometry"]))
                    tol = 0.003 if g.intersects(LEVANT) else 0.01
                    g = g.simplify(tol, preserve_topology=True)
                    if g.geom_type == "GeometryCollection":
                        ps = polys(g)
                        g = mp(ps) if ps else Polygon()
                    if not g.is_empty:
                        regions[r["id"]] = rnd(g)
                    break
        except FileNotFoundError:
            pass

places.sort(key=lambda p: -len(p["v"]))
json.dump({"source": "OpenBible.info Bible Geocoding Data (CC BY 4.0)", "eras": ERA_IDS, "places": places}, open(OUT / "places.json", "w"), separators=(",", ":"))
json.dump(regions, open(OUT / "regions.json", "w"), separators=(",", ":"))
print(" ", dict(counts), "regions:", len(regions))
for f in sorted(OUT.glob("*.json")):
    print(f"  {f.name}: {f.stat().st_size / 1024:.0f} KB")
