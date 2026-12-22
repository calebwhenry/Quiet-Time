#!/usr/bin/env python3
"""Builds public/map/info.json: what each place on the map is known for, who was worshipped there in
each era, photos of it today, and art of how it may have looked.

Usage: python3 tools/build_place_info.py /path/to/Bible-Geocoding-Data

Text is hand-written in tools/places/notes*.txt. Places that only appear in a town list get a line
generated from their references, so nothing is invented. Photos come from OpenBible.info's curated
Wikimedia Commons list. No Bible text is used or stored.
"""
import hashlib, json, math, os, re, sys
from collections import Counter, defaultdict
from urllib.parse import unquote

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(sys.argv[1], "data")
OUT = os.path.join(HERE, "..", "public", "map")
PL = os.path.join(HERE, "places")
load = lambda p: json.load(open(p, encoding="utf-8"))
rows = lambda p: [l.rstrip("\n") for l in open(os.path.join(PL, p), encoding="utf-8") if l.strip() and l[0] != "#"]
jl = lambda n: [json.loads(l) for l in open(os.path.join(SRC, n), encoding="utf-8")]

places = load(os.path.join(OUT, "places.json"))["places"]
eras = load(os.path.join(OUT, "eras.json"))
eras = eras if isinstance(eras, list) else eras["eras"]
by_id = {p["id"]: p for p in places}
ancient = {a["id"]: a for a in jl("ancient.jsonl")}
modern = {m["id"]: m for m in jl("modern.jsonl")}
images = {i["id"]: i for i in jl("image.jsonl")}

# ---------------------------------------------------------------- text
notes = {}
for f in ("notes1.txt", "notes2.txt", "notes3.txt"):
    for l in rows(f):
        pid, known, *today = l.split("|")
        assert pid in by_id, pid
        assert pid not in notes, f"{pid} twice"
        notes[pid] = (known, today[0] if today else None)

friendly = {a["friendly_id"].lower().replace("-", " "): i for i, a in ancient.items()}
def alias_of(p):
    m = p.get("m") or ""
    if "another name for" not in m: return None
    t = friendly.get(m.split("another name for ")[1].replace("the ", "").lower().replace("-", " "))
    return t if t in by_id and t != p["id"] else None

at = defaultdict(list)
for p in places:
    for v in p["v"]: at[v].append(p)
def neighbours(p):
    """Up to three other places named in the same verse, to say where in the list it sits."""
    out = []
    for v in p["v"]:
        for q in at[v]:
            if q["n"] != p["n"] and q["n"] not in out: out.append(q["n"])
    return out[:3]
def listed(xs): return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]

JUDAH = [(1, 12, "A landmark on Judah’s border"), (21, 32, "One of Judah’s towns in the dry south"), (33, 47, "One of Judah’s towns in the western foothills"),
         (48, 60, "One of Judah’s towns in the hill country"), (61, 62, "One of Judah’s few towns in the desert by the Dead Sea")]
TRIBE19 = [(1, 9, "Simeon", "in the far south"), (10, 16, "Zebulun", "in lower Galilee"), (17, 23, "Issachar", "around the Jezreel Valley"),
           (24, 31, "Asher", "along the northern coast"), (32, 39, "Naphtali", "in upper Galilee"), (40, 48, "Dan", "toward the coast")]
def generated(p):
    refs = [(v // 1_000_000, v // 1000 % 1000, v % 1000) for v in p["v"]]
    kind = {"w": "water source", "m": "hill", "v": "valley", "r": "area", "c": "camp", "x": "landmark"}.get(p["t"], "town")
    s = None
    levite = any(b == 6 and c == 21 or b == 13 and c == 6 for b, c, _ in refs)
    for b, c, v in refs:
        if b == 6 and c == 15:
            s = next((t for a, z, t in JUDAH if a <= v <= z), None)
            if s and any(q[:2] == (6, 19) and q[2] <= 9 for q in refs): s = "A town in the dry south, listed for Judah and then given to Simeon"
        elif b == 6 and c == 19:
            t = next(((n, w) for a, z, n, w in TRIBE19 if a <= v <= z), None)
            if t: s = f"One of the towns given to {t[0]}, {t[1]}" if kind == "town" else f"A {kind} on the edge of {t[0]}’s land, {t[1]}"
        elif b == 6 and c == 18: s = "A landmark on Benjamin’s border" if v < 21 else "One of the towns given to Benjamin, just north of Jerusalem"
        elif b == 6 and c == 16: s = "A town on the border of Ephraim’s land" if kind == "town" else f"A {kind} on the border of Ephraim’s land"
        elif b == 6 and c == 17: s = f"A {kind} on the border between Ephraim and Manasseh"
        elif b == 6 and c == 13: s = "One of the towns given to the tribe of Gad, east of the Jordan" if v >= 24 else "One of the towns given to Reuben, east of the Jordan"
        elif b == 6 and c == 12: s = "A Canaanite town whose king Joshua defeated"
        elif b == 6 and c == 21 or b == 13 and c == 6: s = "One of the towns set apart for the Levites"
        elif b == 4 and c == 33: s = "One of Israel’s camps on the forty-year journey"
        elif b == 4 and c == 34 or b == 26: s = "A marker on the border of the promised land"
        elif b == 13 and c == 4 and v >= 24: s = "A town of the tribe of Simeon"
        elif b == 13 and c in (2, 4): s = "A place in Judah’s family lists"
        elif b == 16 and c == 11: s = "A town resettled after the exile"
        elif b == 4 and c == 32: s = "A town east of the Jordan, settled by Gad and Reuben"
        if s: break
    if not s: s = f"A {kind} named {'once' if len(refs) == 1 else 'only a few times'} in Scripture"
    if levite and "Levite" not in s: s += ", and later a town for the Levites"
    n = neighbours(p)
    return s + (f". It is listed beside {listed(n)}." if n else ".")

info, gen = {}, 0
for p in places:
    tgt = alias_of(p)
    known, today = notes.get(p["id"], (None, None))
    if not known:
        if tgt and tgt in notes:
            known = f"Another name for {by_id[tgt]['n']}." if by_id[tgt]["n"] != p["n"] else ""
            known = (known + " " + notes[tgt][0]).strip()
        else: known, gen = generated(p), gen + 1
    if not today and tgt in notes: today = notes[tgt][1]
    info[p["id"]] = {"k": known, **({"t": today} if today else {})}

# ---------------------------------------------------------------- who was worshipped, by era
gods, cultures = load(os.path.join(PL, "gods.json")), load(os.path.join(PL, "cultures.json"))
def inside(x, y, geom):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    for poly in polys:
        hit = False
        for r, ring in enumerate(poly):
            c, j = False, len(ring) - 1
            for i in range(len(ring)):
                (xi, yi), (xj, yj) = ring[i][:2], ring[j][:2]
                if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
                j = i
            if r == 0: hit = c
            elif c and _hole(ring): hit = False
        if hit: return True
    return False
def _hole(ring):  # small lakes cut out of a territory still belong to it
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    return (max(xs) - min(xs)) * (max(ys) - min(ys)) > 1.5
def dist(x, y, geom):
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    k = math.cos(math.radians(y))
    return min(math.hypot((a[0] - x) * k, a[1] - y) for poly in polys for a in poly[0]) * 111

T = {
 "patriarchs": dict(amorites="amorite", anatolia="hittite", ashur="assyria", canaan="canaan", caphtor=None, egypt="egypt", elam="elam", ur="ur"),
 "exodus": dict(ammon="ammon", babylonia="babylon", bashan="amorite", canaan="canaan", edom="edom", egypt="egypt", elam="elam", hittites="hittite", midian="midian", mitanni="mitanni", moab="moab", **{"amorites-sihon": "amorite"}),
 "judges": dict(ammon="ammon", aram="aram", assyria="assyria", babylonia="babylon", edom="edom", egypt="egypt", moab="moab", neohittite="hittite", philistia="philistia", phoenicia="phoenicia",
   **{t: "israel-early" for t in "asher benjamin dan ephraim gad issachar judah manasseh-e manasseh-w naphtali reuben simeon zebulun".split()}),
 "united": dict(ammon="ammon", aram="aram", assyria="assyria", babylonia="babylon", edom="edom", egypt="egypt", hamath="aram", israel="israel-united", moab="moab", neohittite="hittite", philistia="philistia", phoenicia="phoenicia", sheba="sheba"),
 "divided": dict(ammon="ammon", aram="aram", assyria="assyria", edom="edom", egypt="egypt", elam="elam", hamath="aram", israel="israel-north", judah="judah", kush="kush", moab="moab", neohittite="hittite", philistia="philistia", phoenicia="phoenicia", phrygia="phrygia", urartu="urartu"),
 "assyrian": dict(ammon="ammon", assyria="assyria", edom="edom", egypt="egypt", elam="elam", judah="judah", lydia="phrygia", media="media", moab="moab", philistia="philistia", phrygia="phrygia", urartu="urartu"),
 "exile": dict(babylon="babylon", cilicia="hittite", egypt="egypt", kush="kush", lydia="phrygia", media="media", persis="media", tema="arabia"),
 "persian": dict(greece="greece", kush="kush", persia="persia", samaria="samaritans", yehud="jews"),
 "hellenistic": dict(armenia="armenia", bithynia="anatolia-greek", cappadocia="anatolia-greek", galatia="anatolia-greek", hasmonean="jews", nabatea="nabatea", parthia="parthia", pontus="anatolia-greek", ptolemaic="ptolemaic", rome="rome", seleucid="seleucid"),
}
R = dict(armenia="armenia", decapolis="decapolis", galilee="jews", judea="jews", nabatea="nabatea", parthia="parthia", perea="jews", philip="philip", agrippa="philip",
  **{"r-" + k: v for k, v in dict(achaia="r-greece", africa="r-africa", asia="r-asia", bithynia="r-asia", cappadocia="r-galatia", cilicia="r-galatia", cyprus="r-cyprus", cyrene="r-africa", egypt="r-egypt", galatia="r-galatia",
     gaul="r-west", illyricum="r-west", italia="rome", lycia="r-galatia", macedonia="r-greece", moesia="r-west", sardinia="r-west", sicilia="rome", spain="r-west", syria="r-syria", thrace="r-greece").items()})
T["jesus"] = R; T["apostolic"] = {**R, "judea": "jews-church", "galilee": "jews-church"}

order = ["patriarchs", "exodus", "judges", "united", "divided", "assyrian", "exile", "persian", "hellenistic", "jesus", "apostolic"]
west = lambda x, y: x < 42 and not (x < 34.2 and y < 31.6)          # lands an empire ruled but did not convert
def elsewhere(p, eid, prev):
    """Peoples outside the mapped territories."""
    x, y, i = p["x"], p["y"], order.index(eid)
    if y < 18.8 and x > 40: return "sheba"
    if y < 23.5 and x < 38: return "kush"
    if 32.6 < x < 35 and 27.4 < y < 30.9: return "desert"
    if 34.3 < x < 52 and y < 31.2: return "midian" if p["n"] in ("Midian", "Cushan", "Ephah") and i < 3 else "arabia"
    if 19 < x < 29 and 34.5 < y < 41.5 and i >= 4: return "greece"
    if p["n"] == "Malta": return "phoenicia" if i < 9 else "r-africa"
    return prev if prev in ("arabia", "sheba", "greece", "kush") else None
def culture(p, era, prev):
    x, y = p["x"], p["y"]
    feats = era["territories"]["features"]
    hit = [f for f in feats if inside(x, y, f["geometry"])]
    if era["id"] == "exodus" and not hit and 32.4 < x < 35.4 and 27.4 < y < 30.9 and (p["t"] == "c" or p["n"] in ("Mount Sinai", "Mount Horeb", "Wilderness of Sinai")): return "israel-desert"
    if hit: f = min(hit, key=lambda f: f["properties"].get("area") or 99)
    else:
        f = min(feats, key=lambda f: dist(x, y, f["geometry"]))
        if dist(x, y, f["geometry"]) > 60: return elsewhere(p, era["id"], prev)
    tid = f["properties"]["id"]
    c = T[era["id"]].get(tid)
    if era["id"] == "exodus" and (p["t"] == "c" or p["n"] in ("Mount Sinai", "Mount Horeb", "Wilderness of Sinai", "Kadesh Barnea")): c = "israel-desert"
    if tid == "neohittite" and x > 38: c = "aram"
    if p["t"] == "i" and tid == "r-cyrene": c = "r-greece"
    if tid == "rome" and x > 19: c = "greece" if x < 25 else "anatolia-greek"
    if era["id"] in ("assyrian", "exile", "persian") and tid in ("assyria", "babylon", "persia") and prev and west(x, y):
        c = {"israel-north": "samaria-assyrian", "judah": "judah-exile", "judah-exile": "jews"}.get(prev, prev)
        if c == "samaria-assyrian" and era["id"] != "assyrian" and 31.95 < y < 32.6 and x < 35.6: c = "samaritans"
        if era["id"] == "persian" and prev == "judah-exile" and y < 31.55: c = "edom"
    # Samaria kept its own worship under every later ruler.
    if era["id"] in ("hellenistic", "jesus", "apostolic") and c in ("jews", "jews-church") and 32.03 < y < 32.42 and 35.0 < x < 35.5: c = "samaritans"
    return c

ISRAELITE = {"israel-early", "israel-united", "israel-north", "judah", "judah-exile", "jews", "jews-church"}
CHURCH = set("a5feb15 a6f437a a49e1d0 afa9d8e a62fe31 a1fe6e7 ae41ab4 afc8e7a a4e5a69 a83fb1e a11bbbe a2e65fb a75d2c1 a94b661 aab4a5f a1c7cc1 a91c509 ae425aa af0719d aa401a9 a6c704a aa31dd3 a55027d a4488e9 a69c1d4 ae023a9 a58735e a160272 a98e4d7 abc2af0 a81cdb5 a666ea0 aff04b8 a314765 a26aa94 af43cde a0f440a a197f19 aef4242 a69e1b8 a15257a".split())
leads = {}
for l in rows("lead.txt"):
    pid, gs = l.split("|"); leads[pid] = gs.split()

codes = {c: i for i, c in enumerate(cultures)}
B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
stats = Counter()
era_by = {e["id"]: e for e in eras}
assert [e["id"] for e in eras] == order
for p in places:
    big_sea = p["t"] == "w" and p["n"] in ("Great Sea", "Adriatic Sea", "Red Sea", "Salt Sea", "Syrtis", "Sea of Egypt", "Suph")
    prev, s = None, ""
    for e in order:
        c = None if big_sea else culture(p, era_by[e], prev)
        prev = c or prev
        s += B64[codes[c]] if c else "-"
        stats[c] += 1
    d = info[p["id"]]
    if s.strip("-"): d["g"] = s
    ld = leads.get(p["id"]) or leads.get(alias_of(p) or "")
    if ld: d["l"] = ld
    if p["id"] in CHURCH or alias_of(p) in CHURCH: d["ch"] = 1

# ---------------------------------------------------------------- photos of today
LIC = {"CC-Zero": "CC0", "CC-PD-Mark": "Public domain", "PD": "Public domain", "attribution": "Attribution", "GFDL": "GFDL", "FAL": "Free Art License", "GPL": "GPL", "OGL-1.0": "OGL 1.0"}
def lic(s): return LIC.get(s) or re.sub(r"^CC BY SA", "CC BY-SA", s.replace("-", " "))
photos, pix = [], {}
# Gone from Commons, or not a view of the place (maps, airports, military posts, stock scenery).
DROP = {n.replace(" ", "_") for n in """CanaanMap.jpg|Antiochia su Oronte.PNG|Ajrud.jpg|Roman provinces of Illyricum, Macedonia, Dacia, Moesia, Pannonia and Thracia.jpg|Valle di Betania - panoramio.jpg|Nella Valle - panoramio (1).jpg|CanaanMap.jpg|Roman provinces of Illyricum, Macedonia, Dacia, Moesia, Pannonia and Thracia.jpg|Ancient and contemporary cities in Dalmatia.jpg|Landfill, where once stood the village Benei Barak.jpg|Ben Gurion International Airport Terminal 4.jpg|Brockhaus and Efron Jewish Encyclopedia e14 213-0.jpg|قذائف تم تحويلها لأصيص نباتات في عربين بريف دمشق.jpg|Carcom IDF military post in south Lebanon 1998.jpg|LATRUN ARMOURED CORPS MUSEUM.JPG|704-609 phosphates train to Dimona.JPG|Meso2mil.JPG|Tuscany Landscape Volterra Italy Landscape Photography (158574951).jpeg|Герметрия сквера - panoramio.jpg|סיני.jpg|سيناء في مربع.jpg|Katif Reservoir.jpg|Hotzvimview.jpg|Ramot, Beersheba IMG 5834.jpg|Jiftlik Police Station8245.JPG|The Jiftlik Police Station - photo -15.jpg|Highway 35 in Jordan 1.jpg|Berrak Deniz... - panoramio.jpg""".split("|")}
SKIP = re.compile(r"\b(map|plan|diagram|logo|flag|coat of arms|chart|scheme|locator)\b", re.I)
def photo(img):
    if img["id"] in pix: return pix[img["id"]]
    u = img.get("file_url") or ""
    m = re.match(r"https://upload\.wikimedia\.org/wikipedia/commons/([0-9a-f]/[0-9a-f]{2})/(.+)$", u)
    if not m or not re.search(r"\.(jpe?g|png)$", m[2], re.I) or SKIP.search(re.sub(r"[_%\d]+", " ", m[2])): return None
    if (img.get("width") or 0) < 400 or unquote(m[2]) in DROP: return None
    w, h = img["width"], img["height"]
    if w / h > 4.5: return None
    col = next((t["placeholder"].split(",")[1] for t in (img.get("thumbnails") or {}).values() if t.get("placeholder")), "")
    pix[img["id"]] = len(photos)
    photos.append([unquote(u.split("/commons/")[1]), w, h, re.sub(r"\s+", " ", img.get("author") or img.get("credit") or "").strip()[:60], lic(img["license"]), col])
    return pix[img["id"]]

by_loc = defaultdict(list)
for img in images.values():
    if "wikimedia" in (img.get("file_url") or ""):
        for k in img.get("descriptions") or {}: by_loc[k].append(img)
strip = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()
cap = lambda s: s[:1].upper() + s[1:]

direct = {}
for p in places:
    a = ancient[p["id"]]
    keys, first = [p["id"]], []
    def thumb(o):
        t = ((o or {}).get("media") or {}).get("thumbnail") or {}
        if t.get("image_id") and t.get("role") != "satellite": first.append(t["image_id"])
    thumb(a)
    for idn in a["identifications"][:1]:
        thumb(idn)
        keys.append(idn["id"])
        for r in idn.get("resolutions", [])[:1]:
            thumb(r)
            if r.get("modern_basis_id"): keys.append(r["modern_basis_id"]); thumb(modern.get(r["modern_basis_id"]))
    cand = {}
    for k in keys:
        for img in by_loc[k]: cand.setdefault(img["id"], (img, img["descriptions"][k]))
    ranked = sorted(cand.values(), key=lambda c: (c[0]["id"] not in first, first.index(c[0]["id"]) if c[0]["id"] in first else 0, c[0].get("color") != "color", -min(c[0].get("width") or 0, 3000)))
    out, authors = [], Counter()
    for img, desc in ranked:
        i = photo(img)
        if i is None or authors[img.get("author")] >= 3: continue
        authors[img.get("author")] += 1
        out.append([i, cap(strip(desc))])
        if len(out) == 6: break
    direct[p["id"]] = out

extra_ix = {}
for l in rows("photos.txt"):
    pids, f, dim, li, who, caption = l.split("|")
    name = f.replace(" ", "_"); hx = hashlib.md5(name.encode()).hexdigest()
    w, h = map(int, dim.split("x"))
    enc = f"{hx[0]}/{hx[:2]}/{name}"
    known = next((i for i, q in enumerate(photos) if q[0] == enc), None)
    if known is None: known = len(photos); photos.append([enc, w, h, who, li, ""])
    for pid in pids.split(","):
        direct[pid] = [q for q in direct[pid] if q[0] != known]
        k = extra_ix[pid] = extra_ix.get(pid, -1) + 1
        direct[pid].insert(k, [known, caption])
for pid in direct: direct[pid] = direct[pid][:6]

km = lambda a, b: math.hypot((a["x"] - b["x"]) * math.cos(math.radians(a["y"])), a["y"] - b["y"]) * 111.2
with_photo = [p for p in places if direct[p["id"]] and p["t"] in "sxmvwc"]
near = 0
for p in places:
    ph = direct[p["id"]]
    if not ph and alias_of(p): ph = direct[alias_of(p)]
    if ph: info[p["id"]]["p"] = ph; continue
    q = min((q for q in with_photo if q["n"] != p["n"]), key=lambda q: km(p, q))
    d = km(p, q)
    if d <= 25:
        near += 1
        info[p["id"]]["n"] = [direct[q["id"]][0], q["n"], round(d)]

# ---------------------------------------------------------------- art of then
art, aix = [], {}
meta = {}
for l in rows("artmeta.txt"):
    f, dim, li, who, h = l.split("|")
    assert hashlib.md5(f.replace(" ", "_").encode()).hexdigest().startswith(h[2:]), f
    w, hh = map(int, dim.split("x"))
    meta[f] = [f"{h}/{f.replace(' ', '_')}", w, hh, who, {"PD": "Public domain"}.get(li, li)]
def art_ix(f, caption, kind):
    key = (f, caption)
    if key not in aix: aix[key] = len(art); art.append(meta[f] + [caption, kind])
    return aix[key]
for l in rows("art.txt"):
    pids, f, kind, caption = l.split("|")
    for pid in pids.split(","): info[pid].setdefault("a", []).append(art_ix(f, caption, kind))
for p in places:
    t = alias_of(p)
    if t and "a" in info[t] and "a" not in info[p["id"]]: info[p["id"]]["a"] = info[t]["a"]
god_out = {}
ABBR = {b: i + 1 for i, b in enumerate("Ge Ex Le Nu Dt Jos Jdg Ru 1S 2S 1K 2K 1C 2C Ezr Ne Es Job Ps Pr Ec So Is Je La Eze Da Ho Joe Am Ob Jon Mi Na Hab Zep Hag Zec Mal Mt Mk Lk Jn Ac Ro 1Co 2Co Ga Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1P 2P 1J 2J 3J Jude Re".split())}
def vid(s):
    m = re.match(r"(\w+) (\d+):(\d+)$", s); return ABBR[m[1]] * 1_000_000 + int(m[2]) * 1000 + int(m[3])
for k, g in gods.items():
    god_out[k] = {"n": g["n"], "k": g["k"], "t": g["t"], "v": [vid(v) for v in g["v"]]}
    if "i" in g: god_out[k]["i"] = art_ix(g["i"], g["c"], "o")

out = {"cultures": [[c, *cultures[c]] for c in cultures], "gods": god_out, "photos": photos, "art": art, "places": info}
path = os.path.join(OUT, "info.json")
json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(f"{len(info)} places ({gen} generated lines), {len(photos)} photos, {len(art)} artworks, {os.path.getsize(path)//1024} KB")
print("own photos", sum('p' in i for i in info.values()), "nearby", near, "none", sum('p' not in i and 'n' not in i for i in info.values()), "with art", sum('a' in i for i in info.values()))
print("no worship line", sum('g' not in i for i in info.values()), stats.most_common(8))
