"""Curated era data for the Quiet Time map.

Territories are hand-drawn, deliberately approximate polygons (lon, lat). The build
clips them to real coastlines, keeps them on the correct side of the Jordan rift
when `side` is given, rounds their corners, and resolves overlaps by list order
(earlier entries win). Ancient borders were rarely fixed lines; the map says so.

Colours follow the entity, not the era: Egypt is always the same tint, and so on.
"""

# ---------------------------------------------------------------- colours
C = {
    "israel": "#5f8a55", "judah": "#b38a2e", "egypt": "#c47f4a", "canaan": "#8e78ad",
    "philistia": "#b0605f", "phoenicia": "#4f7fa8", "aram": "#8a7650", "ammon": "#9b6f98",
    "moab": "#c0904f", "edom": "#a9604a", "assyria": "#9c4848", "babylon": "#4a68a3",
    "media": "#4f8f83", "persia": "#7863a8", "greece": "#3f8796", "seleucid": "#4f8f72",
    "rome": "#9a4560", "parthia": "#77854a", "nabatea": "#bb7448", "hittite": "#73679b",
    "mitanni": "#7f9658", "elam": "#557ea0", "urartu": "#857659", "lydia": "#ad8650",
    "phrygia": "#86688b", "kush": "#8a6848", "sheba": "#b38f3f", "amorite": "#8d7c58",
    "ur": "#4a68a3", "midian": "#a5784e", "hasmonean": "#b38a2e", "herod": "#6d8c4e",
    "minoan": "#3f8796", "anatolia": "#73679b", "neohittite": "#73679b", "pontus": "#6c7fa0",
    "armenia": "#8a7a5a", "galatia": "#8d6c8f", "bithynia": "#5a86a0", "cappadocia": "#9a8050",
}
TRIBE = ["#5f8a55", "#b38a2e", "#4f7fa8", "#a9604a", "#8e78ad", "#4f8f83"]

# Centre line of the Jordan rift, north to south (through Huleh, Galilee, the Dead Sea, the Arabah).
RIFT = [(35.66, 33.45), (35.62, 33.25), (35.61, 33.05), (35.60, 32.88), (35.59, 32.72), (35.56, 32.45),
        (35.53, 32.20), (35.55, 31.95), (35.53, 31.76), (35.49, 31.50), (35.45, 31.20), (35.42, 31.03),
        (35.30, 30.60), (35.15, 30.20), (35.00, 29.53)]

# ---------------------------------------------------------------- reusable shapes
NILE = [(29.4, 31.0), (30.0, 31.7), (31.5, 31.7), (32.6, 31.35), (32.45, 30.4), (31.7, 29.6), (31.25, 28.2),
        (31.5, 27.1), (32.4, 26.1), (32.95, 25.1), (33.1, 24.0), (32.6, 23.2), (31.95, 23.6), (32.6, 24.6),
        (32.3, 25.6), (31.6, 26.6), (30.85, 27.6), (30.65, 28.8), (30.25, 29.6), (29.35, 30.4)]
NILE_NUBIA = [(32.6, 23.2), (33.1, 24.0), (33.4, 22.6), (31.9, 21.2), (31.0, 20.0), (31.6, 18.9), (32.8, 18.6),
              (34.1, 17.3), (33.9, 16.0), (32.7, 15.4), (32.3, 16.2), (32.9, 17.0), (31.7, 18.1), (30.3, 19.3),
              (30.4, 20.6), (31.0, 21.8), (31.95, 23.6)]
CYPRUS = [(32.1, 34.45), (34.75, 34.45), (34.75, 35.8), (32.1, 35.8)]
CRETE = [(23.3, 34.75), (26.45, 34.75), (26.45, 35.75), (23.3, 35.75)]
SICILY = [(12.2, 36.5), (15.8, 36.5), (15.8, 38.45), (12.2, 38.45)]
SARDINIA = [(8.0, 38.75), (10.0, 38.75), (10.0, 43.15), (8.0, 43.15)]
ITALY = [(6.6, 44.0), (7.0, 46.0), (10.0, 47.0), (13.8, 46.5), (13.8, 45.6), (12.4, 44.2), (13.6, 43.5), (16.0, 41.7),
         (18.8, 40.3), (16.6, 37.8), (15.5, 37.8), (12.0, 41.4), (10.0, 43.8)]
GREECE = [(19.3, 39.3), (20.6, 41.0), (23.5, 41.0), (24.6, 40.8), (24.2, 38.0), (23.2, 36.3), (21.5, 36.5), (20.5, 38.5)]
ELAM = [(46.8, 33.3), (48.0, 33.7), (49.6, 32.8), (50.6, 31.4), (50.4, 30.3), (49.0, 30.2), (48.0, 30.8), (47.3, 31.8)]
EGYPT_DELTA_NOTE = "Nile valley and Delta"

PHOENICIA = [(35.15, 33.12), (35.5, 33.45), (35.85, 34.0), (36.1, 34.6), (36.0, 35.0), (35.6, 35.0), (35.2, 34.2), (34.9, 33.2)]
PHILISTIA = [(34.15, 31.25), (34.55, 31.25), (34.85, 31.58), (34.95, 31.8), (34.8, 32.0), (34.4, 31.9)]
AMMON = [(35.82, 31.72), (36.35, 31.75), (36.45, 32.15), (36.05, 32.22), (35.82, 32.0)]
MOAB = [(35.48, 31.03), (35.85, 31.0), (36.15, 31.2), (36.05, 31.55), (35.52, 31.5)]
EDOM = [(35.3, 31.05), (35.75, 31.05), (35.95, 30.85), (35.9, 30.2), (35.55, 29.6), (35.0, 29.52), (35.15, 30.2), (35.35, 30.6)]

# Kingdoms of Israel and Judah after 930 BC.
ISRAEL_N_W = [(34.75, 32.0), (35.05, 31.95), (35.25, 31.92), (35.45, 31.88), (35.6, 31.92), (35.68, 33.3), (35.4, 33.3), (35.2, 33.08), (35.0, 32.85), (34.8, 32.55)]
ISRAEL_N_E = [(35.5, 31.78), (35.9, 31.72), (36.1, 32.15), (36.3, 32.6), (35.75, 32.78), (35.6, 32.6)]
JUDAH = [(34.85, 31.83), (35.25, 31.9), (35.45, 31.86), (35.58, 31.8), (35.45, 31.15), (35.25, 30.6), (34.6, 30.55), (34.35, 30.95), (34.6, 31.3), (34.85, 31.5)]

# Roman provinces, mid first century.
R_ASIA = [(26.0, 37.0), (26.2, 40.3), (27.5, 40.45), (29.5, 40.0), (30.6, 39.0), (30.9, 38.5), (30.6, 37.6), (29.9, 37.2), (29.3, 36.75), (28.0, 36.5)]
R_BITHYNIA = [(27.5, 40.45), (29.0, 41.3), (31.5, 41.6), (34.5, 42.1), (36.6, 41.7), (36.3, 40.9), (33.5, 40.9), (31.0, 40.4), (29.5, 40.0)]
R_GALATIA = [(30.6, 39.0), (31.0, 40.4), (33.5, 40.9), (36.3, 40.9), (37.4, 40.3), (36.9, 39.1), (35.0, 38.8), (34.0, 38.0), (33.5, 37.3), (32.5, 37.0), (31.3, 37.5), (30.9, 38.5)]
R_CAPPADOCIA = [(34.0, 38.0), (35.0, 38.8), (36.9, 39.1), (37.4, 40.3), (39.6, 40.1), (39.3, 38.5), (37.7, 37.8), (36.0, 37.6)]
R_LYCIA = [(28.6, 36.55), (29.3, 36.75), (29.9, 37.2), (30.6, 37.6), (31.3, 37.5), (32.5, 37.0), (32.6, 36.3), (31.0, 36.6), (30.4, 36.1), (29.4, 36.1)]
R_CILICIA = [(32.5, 37.0), (33.5, 37.3), (34.0, 38.0), (36.0, 37.6), (36.6, 37.1), (36.25, 36.55), (35.5, 36.6), (34.5, 36.7), (33.5, 36.15), (32.6, 36.05)]
R_SYRIA = [(36.25, 36.55), (36.6, 37.1), (37.7, 37.3), (38.6, 37.0), (39.6, 36.0), (39.3, 34.7), (38.2, 33.6), (37.2, 32.85), (36.6, 32.85), (36.3, 33.4), (35.7, 33.42), (35.25, 33.12), (35.12, 32.85), (34.95, 32.6), (34.6, 32.7), (35.2, 34.0), (35.5, 35.0), (35.6, 36.0)]
R_MACEDONIA = [(19.3, 40.0), (19.5, 41.5), (21.0, 42.2), (23.5, 41.8), (25.0, 41.4), (26.0, 40.9), (24.0, 40.0), (23.0, 39.45), (21.0, 39.35)]
R_ACHAIA = [(19.5, 38.0), (20.0, 39.6), (21.0, 39.35), (23.0, 39.45), (24.6, 38.5), (24.7, 37.4), (23.2, 36.3), (21.5, 36.5)]
R_THRACE = [(25.0, 41.4), (23.5, 41.85), (24.0, 42.6), (28.0, 42.7), (29.3, 41.2), (26.5, 40.4), (26.0, 40.9)]
R_MOESIA = [(21.0, 42.2), (22.5, 44.6), (26.0, 44.2), (29.8, 45.2), (28.8, 43.0), (28.0, 42.7), (24.0, 42.6), (23.5, 41.85)]
R_ILLYRICUM = [(13.8, 45.6), (15.0, 46.1), (19.0, 45.3), (22.5, 44.6), (21.0, 42.2), (19.5, 41.5), (19.3, 42.0), (16.5, 43.5), (14.5, 45.1)]
R_AFRICA = [(8.0, 37.0), (11.3, 37.3), (11.0, 33.6), (15.5, 31.0), (16.5, 31.4), (16.0, 30.0), (12.0, 30.8), (9.5, 32.5), (8.0, 34.5)]
R_CYRENE = [(16.5, 31.4), (19.5, 30.3), (20.0, 32.0), (23.0, 32.9), (25.1, 31.7), (25.1, 30.6), (22.0, 31.0), (19.0, 29.8), (16.0, 30.0)]
R_SPAIN = [(-9.6, 36.9), (-9.6, 43.9), (-1.8, 43.4), (3.3, 42.4), (3.3, 41.9), (0.3, 38.5), (-1.5, 36.8), (-5.5, 35.9)]
R_GAUL = [(-1.8, 43.4), (-1.5, 46.5), (-4.8, 48.6), (1.5, 51.0), (6.5, 50.0), (8.0, 48.5), (7.0, 45.8), (7.5, 43.8), (3.3, 42.4)]
PARTHIA = [(39.6, 36.0), (40.0, 37.3), (42.5, 37.8), (44.5, 38.5), (47.0, 38.5), (50.0, 37.3), (53.0, 38.5), (56.0, 38.5), (60.0, 38.0),
           (62.5, 36.0), (63.5, 32.0), (61.8, 29.0), (58.5, 25.5), (56.0, 27.0), (52.0, 27.5), (50.0, 29.5), (48.0, 30.0), (46.5, 30.2),
           (44.0, 31.2), (41.5, 33.5), (40.0, 34.5)]
ARMENIA = [(38.6, 38.6), (40.0, 40.6), (43.0, 41.3), (46.2, 40.6), (46.2, 39.0), (44.5, 38.4), (42.5, 37.9), (40.0, 37.6), (39.3, 38.0)]
NABATEA_1C = [(34.4, 30.8), (35.4, 31.0), (35.6, 31.6), (36.1, 31.6), (36.6, 32.4), (37.3, 33.0), (37.8, 32.0), (38.6, 28.5),
              (38.3, 26.3), (37.5, 26.3), (36.0, 28.0), (35.0, 29.0), (34.4, 29.9)]


def T(id, name, ent, poly, **kw):
    d = {"id": id, "name": name, "color": C.get(ent, ent), "ent": ent, "poly": poly}
    d.update(kw)
    return d


def roman_provinces(include_lycia=True):
    out = [
        T("r-asia", "Asia", "rome", R_ASIA, group="rome"),
        T("r-bithynia", "Bithynia & Pontus", "rome", R_BITHYNIA, group="rome"),
        T("r-galatia", "Galatia", "rome", R_GALATIA, group="rome"),
        T("r-cappadocia", "Cappadocia", "rome", R_CAPPADOCIA, group="rome"),
        T("r-cilicia", "Cilicia", "rome", R_CILICIA, group="rome", note="governed with Syria"),
        T("r-macedonia", "Macedonia", "rome", R_MACEDONIA, group="rome"),
        T("r-achaia", "Achaia", "rome", R_ACHAIA, group="rome"),
        T("r-thrace", "Thrace", "rome", R_THRACE, group="rome"),
        T("r-moesia", "Moesia", "rome", R_MOESIA, group="rome"),
        T("r-illyricum", "Illyricum", "rome", R_ILLYRICUM, group="rome"),
        T("r-italia", "Italia", "rome", ITALY, group="rome"),
        T("r-sicilia", "Sicilia", "rome", SICILY, group="rome"),
        T("r-sardinia", "Sardinia & Corsica", "rome", SARDINIA, group="rome"),
        T("r-africa", "Africa", "rome", R_AFRICA, group="rome"),
        T("r-cyrene", "Crete & Cyrene", "rome", [R_CYRENE, CRETE], group="rome"),
        T("r-cyprus", "Cyprus", "rome", CYPRUS, group="rome"),
        T("r-egypt", "Egypt", "rome", NILE, group="rome", note="Roman province of Aegyptus"),
        T("r-spain", "Hispania", "rome", R_SPAIN, group="rome"),
        T("r-gaul", "Gaul", "rome", R_GAUL, group="rome"),
    ]
    if include_lycia:
        out.insert(5, T("r-lycia", "Lycia & Pamphylia", "rome", R_LYCIA, group="rome"))
    else:
        out.insert(5, T("r-lycia", "Lycia & Pamphylia", "rome", R_LYCIA, group="rome", note="client league until AD 43"))
    return out


ERAS = [
    {
        "id": "patriarchs", "short": "Patriarchs", "name": "The Patriarchs", "dates": "c. 2100–1800 BC",
        "summary": "Abraham leaves Ur for Haran and Canaan. Isaac and Jacob live as sojourners among Canaan's city-states, and Joseph's family settles in Egypt.",
        "passages": "Genesis 11–50; Job",
        "view": [38.5, 32.5, 4.4],
        "territories": [
            T("canaan", "Canaan", "canaan", [(34.0, 30.9), (34.4, 30.6), (35.3, 30.6), (35.55, 31.0), (35.62, 32.0), (35.68, 33.2), (36.2, 34.0), (36.3, 34.7), (35.7, 34.8), (34.5, 33.0)], kind="people", sub="city-states"),
            T("egypt", "Egypt", "egypt", NILE, sub="Middle Kingdom"),
            T("ur", "Ur", "ur", [(43.6, 33.6), (44.8, 33.8), (45.8, 33.0), (47.2, 31.5), (47.8, 30.6), (47.2, 30.0), (46.0, 30.6), (45.0, 31.4), (44.0, 32.3), (43.5, 33.0)], sub="Sumer and Akkad"),
            T("ashur", "Ashur", "assyria", [(42.8, 35.2), (43.8, 35.2), (43.9, 36.6), (42.9, 36.7)], sub="city-state"),
            T("amorites", "Amorite Kingdoms", "amorite", [(36.3, 33.3), (37.5, 33.5), (39.0, 34.0), (41.5, 34.0), (42.0, 35.0), (40.5, 36.3), (38.0, 36.6), (36.6, 36.6), (36.3, 35.5), (36.4, 34.5)], kind="people", sub="Mari, Yamhad"),
            T("elam", "Elam", "elam", ELAM),
            T("anatolia", "Anatolian Kingdoms", "anatolia", [(31.5, 39.0), (33.0, 41.5), (36.5, 41.5), (38.5, 40.0), (38.0, 38.5), (35.5, 37.5), (33.0, 37.5)], kind="people"),
            T("caphtor", "Caphtor", "minoan", CRETE, sub="Minoan Crete"),
        ],
        "labels": [("Paddan Aram", 39.6, 36.95, "region"), ("Negev", 34.85, 30.85, "region"), ("Goshen", 31.75, 30.72, "region"), ("Shinar", 44.6, 32.0, "region")],
        "routes": [
            {"id": "abraham", "name": "Abraham’s journey", "ref": "Gen 11:31–13:4", "stops": [
                ("Ur", 46.10, 30.96), ("Babylon region", 44.42, 32.6), ("Mari", 40.89, 34.55), ("Haran", 39.03, 36.86), ("Aleppo", 37.16, 36.2),
                ("Damascus", 36.3, 33.51), ("Shechem", 35.28, 32.21), ("Bethel", 35.24, 31.93), ("Negev", 34.8, 31.0), ("Egypt", 31.5, 30.6),
                ("Negev", 34.85, 30.9), ("Bethel", 35.24, 31.93), ("Hebron", 35.1, 31.53)]},
            {"id": "jacob", "name": "Jacob’s flight and return", "ref": "Gen 28–35", "stops": [
                ("Beersheba", 34.8, 31.24), ("Bethel", 35.24, 31.93), ("Damascus", 36.3, 33.51), ("Haran", 39.03, 36.86), ("Gilead", 35.9, 32.45),
                ("Mahanaim", 35.68, 32.2), ("Peniel", 35.66, 32.18), ("Succoth", 35.58, 32.18), ("Shechem", 35.28, 32.21), ("Bethel", 35.24, 31.93),
                ("Bethlehem", 35.2, 31.7), ("Hebron", 35.1, 31.53)]},
        ],
    },
    {
        "id": "exodus", "short": "Exodus", "name": "The Exodus", "dates": "c. 1446–1406 BC",
        "summary": "Israel leaves Egypt, receives the law at Sinai, and wanders forty years before camping on the plains of Moab across the Jordan from Jericho.",
        "passages": "Exodus – Deuteronomy",
        "note": "Dates follow the traditional early chronology; many scholars date the Exodus c. 1260 BC. The crossing point and Mount Sinai are debated.",
        "view": [34.0, 30.4, 5.6],
        "territories": [
            T("ammon", "Ammon", "ammon", AMMON, side="E"),
            T("amorites-sihon", "Sihon", "amorite", [(35.55, 31.47), (35.55, 32.15), (35.85, 32.2), (36.0, 31.95), (35.95, 31.47)], side="E", sub="Amorite kingdom"),
            T("bashan", "Bashan", "aram", [(35.6, 32.15), (35.65, 32.9), (35.75, 33.25), (36.5, 33.2), (36.7, 32.6), (36.3, 32.2)], side="E", sub="kingdom of Og"),
            T("moab", "Moab", "moab", MOAB, side="E"),
            T("edom", "Edom", "edom", EDOM, side="E"),
            T("canaan", "Canaan", "egypt", [(34.0, 30.9), (34.4, 30.6), (35.3, 30.6), (35.55, 31.0), (35.62, 32.0), (35.68, 33.2), (36.2, 34.0), (36.3, 34.7), (35.7, 34.8), (34.5, 33.0)], side="W", vassal="Egypt", sub="city-states"),
            T("midian", "Midian", "midian", [(35.0, 29.45), (36.0, 29.6), (37.5, 28.5), (37.0, 27.0), (35.6, 27.5), (34.8, 28.2)], kind="people"),
            T("egypt", "Egypt", "egypt", [NILE, NILE_NUBIA], sub="New Kingdom"),
            T("hittites", "Hittites", "hittite", [(30.5, 38.0), (31.5, 39.5), (33.0, 41.5), (36.5, 41.5), (38.5, 40.0), (37.5, 38.0), (36.0, 37.0), (34.0, 36.5), (32.5, 37.0)]),
            T("mitanni", "Mitanni", "mitanni", [(36.6, 36.0), (38.0, 35.7), (40.0, 35.3), (42.0, 35.0), (43.5, 36.0), (43.5, 37.3), (41.0, 38.0), (38.5, 37.8), (36.8, 37.2)]),
            T("babylonia", "Babylonia", "babylon", [(43.6, 34.0), (45.0, 34.2), (46.0, 33.2), (47.6, 31.0), (47.8, 30.0), (46.5, 30.3), (45.0, 31.3), (43.8, 32.6)], sub="Kassite dynasty"),
            T("elam", "Elam", "elam", ELAM),
        ],
        "labels": [("Wilderness of Sinai", 33.95, 28.75, "region"), ("Wilderness of Paran", 34.45, 30.05, "region"), ("Wilderness of Zin", 34.95, 30.75, "region"),
                   ("Goshen", 31.75, 30.72, "region"), ("Amalekites", 34.2, 30.6, "people"), ("Plains of Moab", 35.62, 31.86, "region")],
        "routes": [
            {"id": "exodus", "name": "The Exodus (traditional route)", "ref": "Ex 12 – Num 33", "stops": [
                ("Rameses", 31.83, 30.8), ("Succoth", 32.1, 30.55), ("Etham", 32.35, 30.3), ("Crossing of the sea", 32.55, 29.9), ("Marah", 32.85, 29.3),
                ("Elim", 33.1, 29.0), ("Wilderness of Sin", 33.3, 28.75), ("Rephidim", 33.65, 28.7), ("Mount Sinai", 33.97, 28.54), ("Hazeroth", 34.4, 28.95),
                ("Kadesh Barnea", 34.42, 30.65), ("Ezion Geber", 34.98, 29.55), ("around Edom", 35.6, 29.9), ("Zered", 35.75, 30.95), ("Arnon", 35.95, 31.45),
                ("Mount Nebo", 35.73, 31.77)]},
            {"id": "spies", "name": "The twelve spies", "ref": "Num 13", "stops": [
                ("Kadesh Barnea", 34.42, 30.65), ("Negev", 34.8, 31.1), ("Hebron", 35.1, 31.53), ("Valley of Eshcol", 35.1, 31.56), ("Rehob", 35.6, 33.2), ("Lebo Hamath", 36.4, 34.3)]},
        ],
    },
    {
        "id": "judges", "short": "Judges", "name": "Conquest & the Judges", "dates": "c. 1406–1050 BC",
        "summary": "Joshua leads Israel into Canaan and divides the land among the twelve tribes. Judges rise and fall as the tribes struggle with their neighbours.",
        "passages": "Joshua; Judges; Ruth; 1 Samuel 1–7",
        "note": "Tribal boundaries follow Joshua 13–19 and are approximate. Dan’s first allotment lay on the coast; the tribe later moved north (Judges 18).",
        "view": [35.4, 31.9, 7.3],
        "territories": [
            T("philistia", "Philistines", "philistia", PHILISTIA, kind="people"),
            T("phoenicia", "Sidonians", "phoenicia", PHOENICIA, kind="people", sub="Phoenicia"),
            T("simeon", "Simeon", TRIBE[2], [(34.5, 31.12), (34.9, 31.12), (35.08, 31.3), (34.95, 31.42), (34.7, 31.42), (34.45, 31.3)], side="W", tribe=True),
            T("dan", "Dan", TRIBE[5], [[(34.7, 31.85), (34.95, 31.78), (35.1, 31.8), (35.08, 31.95), (34.85, 32.15), (34.7, 32.1)], [(35.55, 33.15), (35.78, 33.15), (35.78, 33.36), (35.55, 33.36)]], side="W", tribe=True),
            T("benjamin", "Benjamin", TRIBE[3], [(35.1, 31.78), (35.25, 31.76), (35.45, 31.78), (35.56, 31.8), (35.52, 31.94), (35.15, 31.92)], side="W", tribe=True),
            T("judah", "Judah", C["judah"], [(34.55, 31.7), (34.9, 31.78), (35.1, 31.78), (35.25, 31.76), (35.45, 31.78), (35.56, 31.8), (35.45, 31.15), (35.3, 30.6), (34.6, 30.6), (34.35, 30.95), (34.6, 31.3), (34.75, 31.55)], side="W", tribe=True),
            T("ephraim", "Ephraim", TRIBE[4], [(34.8, 31.95), (35.15, 31.92), (35.52, 31.94), (35.6, 32.05), (35.6, 32.18), (35.0, 32.15), (34.75, 32.1)], side="W", tribe=True),
            T("manasseh-w", "Manasseh", TRIBE[1], [(34.8, 32.15), (35.05, 32.12), (35.6, 32.18), (35.6, 32.48), (35.3, 32.55), (35.0, 32.78), (34.85, 32.6)], side="W", tribe=True),
            T("issachar", "Issachar", TRIBE[0], [(35.2, 32.55), (35.4, 32.47), (35.6, 32.48), (35.6, 32.72), (35.45, 32.72), (35.3, 32.65)], side="W", tribe=True),
            T("zebulun", "Zebulun", TRIBE[5], [(35.12, 32.66), (35.3, 32.65), (35.45, 32.72), (35.4, 32.88), (35.22, 32.86)], side="W", tribe=True),
            T("naphtali", "Naphtali", TRIBE[2], [(35.35, 32.92), (35.45, 32.72), (35.62, 32.72), (35.65, 33.15), (35.55, 33.3), (35.35, 33.28)], side="W", tribe=True),
            T("asher", "Asher", TRIBE[3], [(34.9, 32.72), (35.12, 32.66), (35.22, 32.86), (35.38, 32.92), (35.35, 33.28), (35.3, 33.3), (35.0, 33.1)], side="W", tribe=True),
            T("reuben", "Reuben", TRIBE[0], [(35.5, 31.47), (35.95, 31.47), (36.05, 31.78), (35.55, 31.85)], side="E", tribe=True),
            T("gad", "Gad", TRIBE[4], [(35.5, 31.85), (36.05, 31.78), (36.15, 32.2), (35.8, 32.45), (35.6, 32.6), (35.55, 32.2)], side="E", tribe=True),
            T("manasseh-e", "Manasseh", TRIBE[1], [(35.6, 32.45), (36.15, 32.2), (36.75, 32.6), (36.6, 33.2), (35.75, 33.25), (35.65, 32.9)], side="E", tribe=True, sub="east of the Jordan"),
            T("ammon", "Ammon", "ammon", [(36.0, 31.7), (36.5, 31.75), (36.55, 32.15), (36.2, 32.25)], side="E"),
            T("moab", "Moab", "moab", MOAB, side="E"),
            T("edom", "Edom", "edom", EDOM, side="E"),
            T("aram", "Aram", "aram", [(35.9, 33.3), (36.7, 33.25), (37.5, 34.0), (38.5, 35.5), (38.0, 36.5), (36.7, 36.5), (36.4, 35.0), (36.2, 34.2)], kind="people", sub="Aramean states"),
            T("neohittite", "Neo-Hittite States", "neohittite", [(35.8, 36.6), (37.0, 36.5), (38.2, 36.6), (38.8, 37.5), (37.0, 38.0), (35.8, 37.3)]),
            T("egypt", "Egypt", "egypt", NILE, sub="New Kingdom"),
            T("assyria", "Assyria", "assyria", [(42.6, 35.0), (44.2, 35.0), (44.6, 36.5), (43.8, 37.3), (42.2, 37.3), (41.5, 36.3)]),
            T("babylonia", "Babylonia", "babylon", [(43.6, 34.0), (45.0, 34.2), (46.0, 33.2), (47.6, 31.0), (47.8, 30.0), (46.5, 30.3), (45.0, 31.3), (43.8, 32.6)]),
        ],
        "labels": [("Midianites", 36.6, 29.3, "people"), ("Amalekites", 34.3, 30.4, "people"), ("Negev", 34.85, 30.85, "region"), ("Jezreel Valley", 35.28, 32.6, "region")],
        "routes": [
            {"id": "joshua", "name": "Joshua’s campaigns", "ref": "Josh 3–11", "stops": [
                ("Plains of Moab", 35.65, 31.85), ("Gilgal", 35.47, 31.87), ("Jericho", 35.44, 31.87), ("Ai", 35.26, 31.92), ("Gilgal", 35.47, 31.87),
                ("Gibeon", 35.18, 31.85), ("Makkedah", 34.92, 31.62), ("Libnah", 34.86, 31.65), ("Lachish", 34.85, 31.56), ("Eglon", 34.75, 31.53),
                ("Hebron", 35.1, 31.53), ("Debir", 34.98, 31.4), ("Gilgal", 35.47, 31.87), ("Waters of Merom", 35.45, 33.0), ("Hazor", 35.57, 33.02)]},
        ],
    },
    {
        "id": "united", "short": "Kingdom", "name": "The United Kingdom", "dates": "c. 1050–930 BC",
        "summary": "Saul, David and Solomon reign over all Israel. David makes Jerusalem his capital; Solomon builds the temple and rules from the Euphrates to the border of Egypt.",
        "passages": "1 Samuel 8 – 1 Kings 11; 1 Chronicles; 2 Chronicles 1–9; Psalms; Proverbs; Ecclesiastes; Song of Songs",
        "view": [36.2, 32.3, 6.0],
        "territories": [
            T("phoenicia", "Phoenicia", "phoenicia", PHOENICIA, sub="Tyre and Sidon, allied"),
            T("philistia", "Philistia", "philistia", PHILISTIA, vassal="Israel"),
            T("israel", "Israel", "israel", [(34.75, 31.85), (34.85, 32.6), (35.05, 32.85), (35.2, 33.1), (35.4, 33.3), (35.6, 33.45), (36.0, 33.3), (36.5, 33.2), (36.7, 32.6), (36.3, 32.1),
                                             (36.0, 31.55), (35.55, 31.5), (35.45, 31.1), (35.25, 30.6), (34.6, 30.55), (34.3, 30.95), (34.6, 31.3), (34.8, 31.55)], sub="David and Solomon"),
            T("ammon", "Ammon", "ammon", AMMON, side="E", vassal="Israel"),
            T("moab", "Moab", "moab", MOAB, side="E", vassal="Israel"),
            T("edom", "Edom", "edom", EDOM, side="E", vassal="Israel"),
            T("hamath", "Hamath", "neohittite", [(36.2, 34.4), (37.4, 34.4), (37.8, 35.6), (36.5, 35.9), (36.0, 35.2)], sub="allied"),
            T("aram", "Aram", "aram", [(35.7, 33.35), (36.6, 33.2), (37.5, 33.6), (38.6, 34.8), (38.5, 35.9), (37.4, 35.6), (36.2, 34.4), (35.95, 33.8)], vassal="Israel", sub="Zobah and Damascus"),
            T("egypt", "Egypt", "egypt", NILE),
            T("neohittite", "Neo-Hittite States", "neohittite", [(35.8, 36.6), (37.0, 36.4), (38.2, 36.6), (38.8, 37.5), (37.0, 38.0), (35.8, 37.3)]),
            T("assyria", "Assyria", "assyria", [(42.0, 35.0), (44.2, 35.0), (44.6, 36.5), (43.8, 37.3), (42.0, 37.3), (40.8, 36.6)]),
            T("babylonia", "Babylonia", "babylon", [(43.6, 34.0), (45.0, 34.2), (46.0, 33.2), (47.6, 31.0), (47.8, 30.0), (46.5, 30.3), (45.0, 31.3), (43.8, 32.6)]),
            T("sheba", "Sheba", "sheba", [(43.3, 13.0), (44.0, 16.5), (46.0, 17.0), (47.5, 15.0), (45.0, 12.8)]),
        ],
        "labels": [("Arabian Desert", 40.5, 30.0, "region"), ("Negev", 34.85, 30.85, "region")],
        "routes": [
            {"id": "david", "name": "David’s flight from Saul", "ref": "1 Sam 19–27", "stops": [
                ("Gibeah", 35.23, 31.82), ("Ramah", 35.23, 31.85), ("Nob", 35.24, 31.79), ("Gath", 34.85, 31.7), ("Cave of Adullam", 34.97, 31.65),
                ("Mizpah in Moab", 35.75, 31.5), ("Forest of Hereth", 35.05, 31.55), ("Keilah", 35.0, 31.61), ("Desert of Ziph", 35.15, 31.48),
                ("Maon", 35.12, 31.42), ("En Gedi", 35.39, 31.46), ("Gath", 34.85, 31.7), ("Ziklag", 34.79, 31.38)]},
        ],
    },
    {
        "id": "divided", "short": "Divided", "name": "The Divided Kingdom", "dates": "930–722 BC",
        "summary": "After Solomon the kingdom splits: Israel in the north with its capital at Samaria, Judah in the south at Jerusalem. Elijah, Elisha, Amos and Hosea prophesy as Assyria rises.",
        "passages": "1 Kings 12 – 2 Kings 17; 2 Chronicles 10–28; Amos; Hosea; Jonah; Joel",
        "view": [36.6, 32.6, 5.6],
        "territories": [
            T("phoenicia", "Phoenicia", "phoenicia", PHOENICIA),
            T("philistia", "Philistia", "philistia", PHILISTIA),
            T("israel", "Israel", "israel", [ISRAEL_N_W, ISRAEL_N_E], sub="Northern Kingdom"),
            T("judah", "Judah", "judah", JUDAH, side="W"),
            T("ammon", "Ammon", "ammon", AMMON, side="E"),
            T("moab", "Moab", "moab", MOAB, side="E"),
            T("edom", "Edom", "edom", EDOM, side="E"),
            T("aram", "Aram", "aram", [(35.7, 33.3), (36.0, 33.3), (36.3, 32.7), (36.8, 32.7), (37.4, 33.2), (37.4, 34.0), (36.6, 34.3), (36.0, 34.0), (35.8, 33.6)], sub="kingdom of Damascus"),
            T("hamath", "Hamath", "neohittite", [(36.2, 34.4), (37.4, 34.4), (37.8, 35.6), (36.5, 35.9), (36.0, 35.2)]),
            T("neohittite", "Neo-Hittite States", "neohittite", [(35.8, 36.6), (37.0, 36.4), (38.0, 36.8), (38.5, 37.8), (36.5, 38.3), (35.5, 37.3)]),
            T("assyria", "Assyria", "assyria", [(38.0, 36.8), (40.0, 37.5), (42.0, 37.8), (44.5, 37.3), (45.5, 35.5), (46.5, 33.5), (47.5, 31.5), (47.8, 30.2), (46.5, 30.4), (45.0, 31.5), (43.0, 33.5), (41.0, 34.4), (39.0, 35.8)], sub="rising empire"),
            T("urartu", "Urartu", "urartu", [(40.5, 38.5), (42.0, 37.95), (44.5, 37.65), (45.5, 39.0), (44.5, 40.5), (42.0, 40.5), (40.5, 39.7)], sub="Ararat"),
            T("phrygia", "Phrygia", "phrygia", [(29.5, 38.5), (30.0, 40.0), (32.5, 40.8), (34.5, 40.0), (33.5, 38.3), (31.0, 37.8)]),
            T("egypt", "Egypt", "egypt", NILE),
            T("kush", "Cush", "kush", NILE_NUBIA),
            T("elam", "Elam", "elam", ELAM),
        ],
        "labels": [("Media", 48.5, 35.8, "region"), ("Arabian Desert", 40.5, 30.0, "region")],
        "routes": [
            {"id": "elijah", "name": "Elijah’s journeys", "ref": "1 Kings 17–19", "stops": [
                ("Tishbe", 35.68, 32.36), ("Kerith Ravine", 35.6, 32.3), ("Zarephath", 35.29, 33.46), ("Mount Carmel", 35.07, 32.67),
                ("Jezreel", 35.33, 32.56), ("Beersheba", 34.8, 31.24), ("Horeb", 33.97, 28.54), ("Damascus wilderness", 36.2, 33.4), ("Abel Meholah", 35.55, 32.37)]},
            {"id": "jonah", "name": "Jonah’s flight", "ref": "Jonah 1", "stops": [("Gath Hepher", 35.32, 32.74), ("Joppa", 34.75, 32.05), ("toward Tarshish", 25.0, 34.6)]},
        ],
    },
    {
        "id": "assyrian", "short": "Assyria", "name": "Judah under Assyria", "dates": "722–605 BC",
        "summary": "Samaria falls and Israel is deported. Judah survives as a vassal; Hezekiah resists Sennacherib, and Josiah reforms worship before Assyria collapses.",
        "passages": "2 Kings 18–23; 2 Chronicles 29–35; Isaiah 1–39; Micah; Nahum; Zephaniah",
        "view": [40.5, 33.5, 4.6],
        "territories": [
            T("judah", "Judah", "judah", JUDAH, side="W", vassal="Assyria"),
            T("philistia", "Philistia", "philistia", PHILISTIA, vassal="Assyria"),
            T("ammon", "Ammon", "ammon", AMMON, side="E", vassal="Assyria"),
            T("moab", "Moab", "moab", MOAB, side="E", vassal="Assyria"),
            T("edom", "Edom", "edom", EDOM, side="E", vassal="Assyria"),
            T("assyria", "Assyria", "assyria", [(34.75, 31.95), (34.85, 32.6), (35.1, 33.2), (35.5, 33.6), (35.9, 34.6), (35.8, 35.6), (36.0, 36.4), (35.0, 36.75), (33.5, 36.2), (32.8, 36.1),
                                               (34.0, 36.45), (35.5, 36.85), (36.5, 37.3), (38.5, 38.0), (40.5, 38.2), (42.5, 37.9), (44.5, 37.7), (46.0, 36.0), (47.0, 34.5), (47.4, 33.0),
                                               (48.0, 31.0), (48.2, 30.0), (46.5, 30.3), (44.8, 31.2), (43.0, 33.3), (40.5, 34.2), (38.5, 33.8), (37.0, 32.5), (36.4, 31.9), (35.6, 31.88), (35.25, 31.92)], sub="at its height"),
            T("egypt", "Egypt", "egypt", [NILE, NILE_NUBIA], sub="Cushite dynasty"),
            T("media", "Media", "media", [(45.5, 35.5), (47.5, 37.0), (49.5, 36.5), (51.5, 36.0), (51.0, 34.0), (49.0, 33.8), (47.0, 34.3)], kind="people", sub="Medes"),
            T("elam", "Elam", "elam", ELAM),
            T("urartu", "Urartu", "urartu", [(40.5, 38.6), (42.0, 38.1), (44.5, 37.9), (45.5, 39.0), (44.5, 40.5), (42.0, 40.5), (40.5, 39.7)], sub="Ararat"),
            T("lydia", "Lydia", "lydia", [(26.5, 38.0), (27.0, 39.5), (28.5, 40.0), (30.0, 39.7), (30.5, 38.3), (28.5, 37.4), (27.0, 37.5)]),
            T("phrygia", "Phrygia", "phrygia", [(30.0, 38.3), (30.0, 40.0), (32.5, 40.8), (34.5, 40.0), (33.5, 38.3), (31.0, 37.8)]),
        ],
        "labels": [("Samaria (Assyrian province)", 35.2, 32.35, "region"), ("Arabs of Kedar", 38.5, 30.6, "people"), ("Arabian Desert", 41.5, 29.0, "region")],
        "routes": [
            {"id": "exile-israel", "name": "Israel deported to Assyria", "ref": "2 Kings 17:6", "stops": [
                ("Samaria", 35.19, 32.28), ("Damascus", 36.3, 33.51), ("Hamath", 36.75, 35.13), ("Haran", 39.03, 36.86), ("Gozan", 40.08, 36.84), ("Halah", 43.3, 36.6), ("Media", 48.5, 34.8)]},
            {"id": "sennacherib", "name": "Sennacherib’s campaign", "ref": "2 Kings 18–19", "stops": [
                ("Nineveh", 43.15, 36.36), ("Carchemish", 38.0, 36.83), ("Sidon", 35.37, 33.56), ("Tyre", 35.2, 33.27), ("Joppa", 34.75, 32.05),
                ("Ekron", 34.85, 31.78), ("Lachish", 34.85, 31.56), ("Libnah", 34.86, 31.65), ("Jerusalem (besieged)", 35.23, 31.78), ("Nineveh", 43.15, 36.36)]},
        ],
    },
    {
        "id": "exile", "short": "Exile", "name": "The Exile", "dates": "605–539 BC",
        "summary": "Babylon defeats Egypt at Carchemish, destroys Jerusalem in 586 BC and carries Judah into exile. Daniel serves in Babylon; Ezekiel prophesies by the Kebar River.",
        "passages": "2 Kings 24–25; Jeremiah; Lamentations; Ezekiel; Daniel; Habakkuk; Obadiah; Isaiah 40–66",
        "view": [41.0, 33.2, 4.6],
        "territories": [
            T("tema", "Tema", "babylon", [(37.0, 26.5), (39.5, 26.5), (40.0, 28.5), (38.5, 29.0), (37.2, 28.3)], vassal="Babylon", sub="Nabonidus’s residence"),
            T("babylon", "Babylon", "babylon", [(34.2, 31.2), (34.5, 31.9), (34.85, 32.6), (35.1, 33.2), (35.5, 33.6), (35.9, 34.6), (35.8, 35.6), (36.0, 36.6), (37.5, 36.9), (39.0, 37.2), (40.5, 36.9),
                                               (42.0, 36.2), (43.5, 35.3), (45.5, 34.5), (46.8, 33.2), (47.8, 31.2), (48.2, 30.0), (46.5, 30.3), (44.0, 31.0), (42.5, 33.0), (40.5, 34.4),
                                               (38.5, 34.2), (37.5, 32.6), (36.6, 30.2), (35.6, 29.5), (35.0, 29.5), (34.3, 30.6)], sub="Neo-Babylonian Empire"),
            T("media", "Media", "media", [(33.8, 38.5), (34.2, 41.5), (38.0, 41.3), (41.5, 41.6), (45.0, 41.5), (48.5, 39.5), (52.0, 38.5), (56.0, 37.5), (58.0, 35.0), (55.0, 33.5), (51.0, 32.5),
                                          (48.5, 32.8), (46.5, 33.5), (45.0, 35.0), (42.5, 36.3), (40.5, 37.0), (38.0, 37.4), (35.8, 37.2), (34.5, 37.4)], sub="Median Empire"),
            T("persis", "Persia", "persia", [(48.5, 32.5), (50.5, 32.5), (53.5, 31.5), (55.0, 29.0), (54.0, 27.0), (51.5, 27.8), (50.0, 29.5), (48.5, 30.5)], vassal="Media"),
            T("lydia", "Lydia", "lydia", [(26.3, 38.0), (26.8, 40.0), (28.5, 41.0), (31.0, 41.2), (34.0, 41.5), (33.8, 38.5), (33.0, 37.0), (30.0, 36.6), (28.0, 36.6), (26.8, 37.3)]),
            T("cilicia", "Cilicia", "phrygia", [(33.0, 36.1), (34.5, 36.6), (36.0, 36.8), (36.4, 37.4), (35.0, 37.6), (33.5, 37.0)]),
            T("egypt", "Egypt", "egypt", NILE, sub="Saite dynasty"),
            T("kush", "Cush", "kush", NILE_NUBIA),
        ],
        "labels": [("Judah (in ruins)", 35.15, 31.6, "region"), ("Kebar River", 45.4, 32.1, "region"), ("Arabian Desert", 41.5, 29.0, "region")],
        "routes": [
            {"id": "exile-judah", "name": "Judah taken to Babylon", "ref": "2 Kings 25; Jer 52", "stops": [
                ("Jerusalem", 35.23, 31.78), ("Damascus", 36.3, 33.51), ("Riblah", 36.55, 34.45), ("Hamath", 36.75, 35.13), ("Aleppo", 37.16, 36.2), ("Carchemish", 38.0, 36.83),
                ("Euphrates", 38.6, 35.95), ("Mari", 40.89, 34.55), ("Babylon", 44.42, 32.54)]},
            {"id": "jeremiah-egypt", "name": "The flight to Egypt", "ref": "Jer 41–43", "stops": [
                ("Mizpah", 35.22, 31.88), ("Geruth Kimham", 35.2, 31.7), ("Tahpanhes", 32.17, 30.87)]},
        ],
    },
    {
        "id": "persian", "short": "Return", "name": "Return & the Persian Era", "dates": "539–332 BC",
        "summary": "Cyrus lets the exiles return. The temple is rebuilt under Zerubbabel, Ezra teaches the law, Nehemiah rebuilds Jerusalem’s walls, and Esther intercedes at Susa.",
        "passages": "Ezra; Nehemiah; Esther; Haggai; Zechariah; Malachi",
        "view": [44.0, 32.0, 3.7],
        "territories": [
            T("yehud", "Judah", "judah", [(34.95, 31.68), (35.1, 31.92), (35.3, 31.96), (35.52, 31.9), (35.46, 31.58), (35.2, 31.55), (35.0, 31.6)], vassal="Persia", sub="province of Yehud"),
            T("samaria", "Samaria", "israel", [(34.88, 31.98), (35.55, 32.0), (35.56, 32.45), (35.0, 32.48)], vassal="Persia", sub="province"),
            T("greece", "Greek City-States", "greece", GREECE, kind="people"),
            T("persia", "Persia", "persia", [[(26.0, 38.0), (26.2, 40.5), (29.0, 41.3), (33.0, 42.0), (37.0, 41.2), (41.5, 41.6), (44.5, 43.0), (48.0, 42.0), (50.0, 40.0), (53.0, 40.5), (56.0, 40.0), (60.0, 41.5),
                                              (64.0, 41.0), (68.0, 40.5), (72.0, 39.0), (73.5, 36.0), (74.5, 32.5), (72.0, 29.0), (69.0, 24.5), (66.5, 25.0), (61.5, 25.0), (57.0, 26.0), (56.5, 27.5),
                                              (52.0, 27.5), (50.0, 29.5), (48.0, 30.0), (46.0, 30.0), (44.0, 31.0), (42.0, 32.0), (39.0, 31.5), (37.5, 30.0), (36.0, 29.3), (34.9, 29.4), (34.2, 28.6),
                                              (33.6, 27.9), (32.6, 29.9), (31.0, 31.6), (32.0, 33.0), (34.5, 36.0), (30.0, 36.3), (27.5, 36.6)], NILE, [(29.0, 30.6), (25.0, 31.0), (21.0, 32.0), (20.0, 32.9), (23.0, 32.9), (25.1, 31.7)]],
               sub="Achaemenid Empire"),
            T("kush", "Cush", "kush", NILE_NUBIA),
        ],
        "labels": [("Beyond the River", 37.6, 34.6, "region"), ("Idumea", 34.95, 31.25, "region"), ("Arabs", 41.0, 28.5, "people"), ("India", 72.0, 27.0, "region"), ("Macedonia", 22.3, 40.8, "region")],
        "routes": [
            {"id": "return", "name": "The return from Babylon", "ref": "Ezra 1–2; 7–8", "stops": [
                ("Babylon", 44.42, 32.54), ("Ahava Canal", 43.9, 33.2), ("Mari", 40.89, 34.55), ("Euphrates", 38.6, 35.95), ("Aleppo", 37.16, 36.2), ("Hamath", 36.75, 35.13),
                ("Damascus", 36.3, 33.51), ("Jerusalem", 35.23, 31.78)]},
        ],
    },
    {
        "id": "hellenistic", "short": "Greeks", "name": "Between the Testaments", "dates": "332–63 BC",
        "summary": "Alexander’s conquests spread Greek culture. His successors, the Ptolemies and Seleucids, fight over Judea (Daniel 11); the Maccabees win independence in 164 BC.",
        "passages": "Daniel 8; Daniel 11",
        "note": "Shown c. 100 BC, after the Maccabean revolt, when the Hasmonean kingdom was at its widest.",
        "view": [34.0, 35.0, 4.3],
        "territories": [
            T("hasmonean", "Judea", "hasmonean", [(34.5, 31.25), (34.7, 31.75), (34.8, 32.1), (34.9, 32.5), (35.1, 32.9), (35.4, 33.1), (35.6, 33.05), (35.6, 32.7), (35.55, 32.5),
                                                  (35.75, 32.3), (35.8, 31.7), (35.55, 31.3), (35.4, 31.0), (35.0, 30.9), (34.6, 31.0)], sub="Hasmonean kingdom"),
            T("nabatea", "Nabatea", "nabatea", [(34.4, 30.9), (35.4, 31.05), (35.8, 31.45), (36.3, 31.6), (37.0, 32.0), (37.5, 31.0), (38.5, 28.5), (38.3, 26.5), (37.5, 26.5), (36.0, 28.0), (35.0, 29.0), (34.6, 30.0)]),
            T("seleucid", "Seleucid Kingdom", "seleucid", [(33.0, 36.1), (34.5, 36.6), (36.0, 36.9), (37.0, 37.3), (38.5, 37.0), (39.5, 36.0), (39.0, 34.6), (38.0, 33.8), (36.8, 33.0), (35.9, 32.9),
                                                          (35.6, 33.25), (35.2, 33.2), (34.9, 33.2), (35.3, 34.5), (35.6, 35.6)]),
            T("ptolemaic", "Ptolemaic Kingdom", "egypt", [NILE, CYPRUS, [(20.0, 32.9), (23.0, 32.95), (25.1, 31.7), (25.1, 30.6), (21.0, 31.6), (19.8, 31.9)]]),
            T("parthia", "Parthia", "parthia", PARTHIA),
            T("armenia", "Armenia", "armenia", ARMENIA),
            T("pontus", "Pontus", "pontus", [(34.5, 41.9), (37.5, 41.4), (41.5, 41.6), (40.5, 40.2), (37.0, 40.0), (35.0, 40.5)]),
            T("cappadocia", "Cappadocia", "cappadocia", [(33.5, 38.0), (34.0, 39.5), (37.0, 40.0), (38.5, 39.0), (37.0, 37.8), (35.0, 37.6)]),
            T("galatia", "Galatia", "galatia", [(31.5, 39.5), (32.5, 40.5), (34.5, 40.6), (34.0, 39.3), (32.5, 38.8)], kind="people", sub="Celtic tribes"),
            T("bithynia", "Bithynia", "bithynia", [(29.0, 40.8), (29.5, 41.3), (32.5, 41.9), (32.5, 40.5), (30.0, 40.2)]),
            T("rome", "Rome", "rome", [ITALY, SICILY, SARDINIA, [(19.3, 39.5), (19.5, 41.2), (21.5, 42.0), (24.5, 41.3), (26.0, 40.8), (24.0, 38.0), (23.2, 36.4), (21.5, 36.6), (20.5, 38.5)],
                                       [(26.0, 37.0), (26.3, 40.2), (28.5, 40.0), (30.5, 39.0), (30.0, 37.0), (28.0, 36.5)], [(8.5, 36.9), (11.3, 37.3), (11.2, 35.0), (10.0, 34.0), (8.5, 35.0)],
                                       [(-7.0, 36.8), (-5.5, 36.0), (-1.5, 36.8), (0.3, 38.5), (3.3, 41.9), (1.0, 42.5), (-1.0, 41.0), (-4.0, 40.0), (-7.0, 38.5)],
                                       [(3.0, 42.8), (7.5, 43.8), (6.5, 45.0), (4.5, 44.5), (3.0, 43.5)]], sub="Roman Republic"),
        ],
        "labels": [("Idumea", 35.0, 31.2, "region"), ("Galilee", 35.35, 32.85, "region"), ("Arabian Desert", 41.5, 29.0, "region")],
        "routes": [
            {"id": "alexander", "name": "Alexander’s conquests", "ref": "Dan 8:5–8", "stops": [
                ("Pella", 22.52, 40.76), ("Hellespont", 26.4, 40.2), ("Granicus", 27.3, 40.2), ("Sardis", 28.04, 38.49), ("Gordium", 31.99, 39.65), ("Issus", 36.2, 36.85),
                ("Tyre", 35.2, 33.27), ("Gaza", 34.45, 31.5), ("Alexandria", 29.92, 31.2), ("Memphis", 31.25, 29.85), ("Tyre", 35.2, 33.27), ("Gaugamela", 43.45, 36.55),
                ("Babylon", 44.42, 32.54), ("Susa", 48.25, 32.19), ("Persepolis", 52.89, 29.93), ("Ecbatana", 48.52, 34.8)]},
        ],
    },
    {
        "id": "jesus", "short": "Jesus", "name": "The Life of Jesus", "dates": "c. 6 BC – AD 30",
        "summary": "Jesus is born in Bethlehem under Herod the Great, grows up in Nazareth, ministers around the Sea of Galilee, and is crucified and raised in Jerusalem under Pontius Pilate.",
        "passages": "Matthew; Mark; Luke; John",
        "note": "Shown c. AD 30: Judea under a Roman prefect, Galilee and Perea under Herod Antipas, the north-east under Philip.",
        "view": [35.45, 32.35, 7.4],
        "territories": [
            T("galilee", "Galilee", "herod", [(35.02, 32.68), (35.15, 32.5), (35.3, 32.46), (35.55, 32.47), (35.6, 32.85), (35.62, 33.1), (35.5, 33.15), (35.25, 33.1), (35.18, 32.9)], side="W", sub="Herod Antipas"),
            T("judea", "Judea", "rome", [(34.35, 31.3), (34.7, 31.85), (34.85, 32.3), (34.95, 32.55), (35.3, 32.47), (35.55, 32.42), (35.55, 31.8), (35.45, 31.2), (35.35, 31.0), (34.9, 31.0), (34.5, 31.15)],
               side="W", sub="Roman prefecture"),
            T("perea", "Perea", "herod", [(35.5, 31.55), (35.75, 31.58), (35.85, 31.95), (35.8, 32.35), (35.58, 32.42)], side="E", sub="Herod Antipas"),
            T("decapolis", "Decapolis", "greece", [(35.45, 32.45), (35.58, 32.42), (35.85, 32.32), (35.9, 31.95), (36.1, 31.9), (36.3, 32.3), (36.6, 32.7), (36.0, 32.85), (35.7, 32.85), (35.6, 32.6)],
               sub="league of cities"),
            T("philip", "Iturea & Trachonitis", "herod", [(35.62, 32.75), (36.0, 32.87), (36.6, 32.75), (36.9, 33.2), (36.3, 33.45), (35.9, 33.5), (35.65, 33.3)], sub="tetrarchy of Philip"),
            T("nabatea", "Nabatea", "nabatea", NABATEA_1C),
            T("r-syria", "Syria", "rome", R_SYRIA, group="rome"),
            *roman_provinces(include_lycia=False),
            T("parthia", "Parthia", "parthia", PARTHIA),
            T("armenia", "Armenia", "armenia", ARMENIA),
        ],
        "labels": [("Samaria", 35.2, 32.25, "region"), ("Idumea", 35.0, 31.2, "region"), ("Phoenicia", 35.62, 33.72, "region"), ("Roman Empire", 21.0, 34.2, "empire"),
                   ("Arabian Desert", 41.5, 29.0, "region")],
        "routes": [
            {"id": "nativity", "name": "Nazareth to Bethlehem, Egypt and back", "ref": "Luke 2; Matt 2", "stops": [
                ("Nazareth", 35.3, 32.7), ("Jordan valley", 35.55, 32.2), ("Jericho", 35.44, 31.87), ("Jerusalem", 35.23, 31.78), ("Bethlehem", 35.2, 31.7),
                ("Gaza", 34.45, 31.5), ("Egypt", 31.5, 30.6), ("Gaza", 34.45, 31.5), ("Joppa", 34.75, 32.05), ("Nazareth", 35.3, 32.7)]},
            {"id": "jesus-last", "name": "The last journey to Jerusalem", "ref": "Luke 9:51 – 19:28", "stops": [
                ("Capernaum", 35.57, 32.88), ("Nazareth", 35.3, 32.7), ("Samaria", 35.28, 32.21), ("Perea", 35.65, 32.0), ("Jericho", 35.44, 31.87), ("Bethany", 35.26, 31.77), ("Jerusalem", 35.23, 31.78)]},
        ],
    },
    {
        "id": "apostolic", "short": "Church", "name": "The Early Church", "dates": "AD 30–100",
        "summary": "The gospel spreads from Jerusalem to Judea and Samaria and on to Rome. Paul plants churches across Galatia, Asia, Macedonia and Achaia; John writes to the seven churches of Asia.",
        "passages": "Acts; the Epistles; Revelation",
        "note": "Shown c. AD 60, the time of Paul’s journeys.",
        "view": [28.0, 37.0, 4.6],
        "territories": [
            T("judea", "Judea", "rome", [(34.35, 31.3), (34.7, 31.85), (34.85, 32.3), (34.95, 32.55), (35.15, 32.6), (35.2, 32.9), (35.25, 33.1), (35.5, 33.15), (35.6, 32.85),
                                         (35.55, 32.45), (35.55, 31.8), (35.45, 31.2), (35.35, 31.0), (34.9, 31.0), (34.5, 31.15)], side="W", sub="Roman province"),
            T("perea", "Perea", "rome", [(35.5, 31.55), (35.75, 31.58), (35.85, 31.95), (35.8, 32.35), (35.58, 32.42)], side="E", sub="part of Judea"),
            T("decapolis", "Decapolis", "greece", [(35.45, 32.45), (35.58, 32.42), (35.85, 32.32), (35.9, 31.95), (36.1, 31.9), (36.3, 32.3), (36.6, 32.7), (36.0, 32.85), (35.7, 32.85), (35.6, 32.6)]),
            T("agrippa", "Kingdom of Agrippa II", "herod", [(35.62, 32.75), (36.0, 32.87), (36.6, 32.75), (36.9, 33.2), (36.3, 33.45), (35.9, 33.5), (35.65, 33.3)], vassal="Rome"),
            T("nabatea", "Nabatea", "nabatea", NABATEA_1C),
            T("r-syria", "Syria", "rome", R_SYRIA, group="rome"),
            *roman_provinces(include_lycia=True),
            T("parthia", "Parthia", "parthia", PARTHIA),
            T("armenia", "Armenia", "armenia", ARMENIA, sub="contested"),
        ],
        "labels": [("Samaria", 35.2, 32.25, "region"), ("Phoenicia", 35.62, 33.72, "region"), ("Roman Empire", 21.0, 34.2, "empire"), ("Arabian Desert", 41.5, 29.0, "region")],
        "routes": [
            {"id": "paul-1", "name": "Paul’s first journey", "ref": "Acts 13–14", "stops": [
                ("Antioch", 36.16, 36.2), ("Seleucia", 35.93, 36.12), ("Salamis", 33.9, 35.18), ("Paphos", 32.41, 34.76), ("Perga", 30.85, 36.96), ("Pisidian Antioch", 31.19, 38.3),
                ("Iconium", 32.49, 37.87), ("Lystra", 32.37, 37.58), ("Derbe", 33.36, 37.35), ("Lystra", 32.37, 37.58), ("Iconium", 32.49, 37.87), ("Pisidian Antioch", 31.19, 38.3),
                ("Perga", 30.85, 36.96), ("Attalia", 30.7, 36.88), ("Seleucia", 35.93, 36.12), ("Antioch", 36.16, 36.2)]},
            {"id": "paul-2", "name": "Paul’s second journey", "ref": "Acts 15:36 – 18:22", "stops": [
                ("Antioch", 36.16, 36.2), ("Tarsus", 34.9, 36.92), ("Derbe", 33.36, 37.35), ("Lystra", 32.37, 37.58), ("Iconium", 32.49, 37.87), ("Pisidian Antioch", 31.19, 38.3),
                ("Phrygia and Galatia", 31.5, 39.3), ("Mysia", 28.5, 39.8), ("Troas", 26.16, 39.75), ("Samothrace", 25.53, 40.47), ("Neapolis", 24.4, 40.94), ("Philippi", 24.29, 41.01),
                ("Amphipolis", 23.85, 40.82), ("Apollonia", 23.5, 40.68), ("Thessalonica", 22.94, 40.64), ("Berea", 22.2, 40.52), ("Athens", 23.73, 37.98), ("Corinth", 22.93, 37.91),
                ("Cenchreae", 22.99, 37.88), ("Ephesus", 27.34, 37.94), ("Caesarea", 34.89, 32.5), ("Jerusalem", 35.23, 31.78), ("Antioch", 36.16, 36.2)]},
            {"id": "paul-3", "name": "Paul’s third journey", "ref": "Acts 18:23 – 21:17", "stops": [
                ("Antioch", 36.16, 36.2), ("Tarsus", 34.9, 36.92), ("Derbe", 33.36, 37.35), ("Lystra", 32.37, 37.58), ("Iconium", 32.49, 37.87), ("Pisidian Antioch", 31.19, 38.3),
                ("Ephesus", 27.34, 37.94), ("Troas", 26.16, 39.75), ("Philippi", 24.29, 41.01), ("Thessalonica", 22.94, 40.64), ("Berea", 22.2, 40.52), ("Corinth", 22.93, 37.91),
                ("Berea", 22.2, 40.52), ("Philippi", 24.29, 41.01), ("Neapolis", 24.4, 40.94), ("Troas", 26.16, 39.75), ("Assos", 26.34, 39.49), ("Mitylene", 26.55, 39.1),
                ("Chios", 26.1, 38.4), ("Samos", 26.9, 37.7), ("Miletus", 27.28, 37.53), ("Cos", 27.29, 36.89), ("Rhodes", 28.22, 36.44), ("Patara", 29.32, 36.26),
                ("Tyre", 35.2, 33.27), ("Ptolemais", 35.07, 32.92), ("Caesarea", 34.89, 32.5), ("Jerusalem", 35.23, 31.78)]},
            {"id": "paul-rome", "name": "Paul’s voyage to Rome", "ref": "Acts 27–28", "stops": [
                ("Caesarea", 34.89, 32.5), ("Sidon", 35.37, 33.56), ("lee of Cyprus", 34.3, 35.75), ("Myra", 29.98, 36.25), ("Cnidus", 27.38, 36.69), ("lee of Crete", 26.3, 35.2),
                ("Fair Havens", 24.77, 34.93), ("Cauda", 24.08, 34.84), ("adrift", 18.5, 35.2), ("Malta", 14.4, 35.95), ("Syracuse", 15.28, 37.08), ("Rhegium", 15.65, 38.11),
                ("Puteoli", 14.1, 40.82), ("Forum of Appius", 13.08, 41.38), ("Three Taverns", 12.92, 41.6), ("Rome", 12.48, 41.9)]},
        ],
    },
]

# Water and geographic labels shown in every era: (name, alt name or None, lon, lat, kind, min zoom)
STATIC_LABELS = [
    ("Mediterranean Sea", "the Great Sea", 18.5, 34.3, "sea", 3),
    ("Mediterranean Sea", "the Great Sea", 32.3, 33.2, "sea", 5.6),
    ("Red Sea", None, 38.6, 20.8, "sea", 3),
    ("Persian Gulf", None, 51.2, 27.0, "sea", 3),
    ("Black Sea", None, 34.0, 43.2, "sea", 3),
    ("Caspian Sea", None, 51.0, 41.2, "sea", 3.5),
    ("Aegean Sea", None, 25.0, 38.7, "sea", 4.5),
    ("Adriatic Sea", None, 16.2, 42.7, "sea", 4.5),
    ("Gulf of Suez", None, 32.85, 28.95, "sea", 6.2),
    ("Gulf of Aqaba", None, 34.72, 28.6, "sea", 6.2),
    ("Dead Sea", "Salt Sea", 35.49, 31.42, "lake", 7.2),
    ("Sea of Galilee", "Sea of Kinnereth", 35.59, 32.82, "lake", 8.2),
    ("Nile", None, 31.0, 27.4, "river", 5),
    ("Euphrates", None, 41.6, 34.35, "river", 4.6),
    ("Tigris", None, 43.75, 34.6, "river", 4.6),
    ("Jordan", None, 35.565, 32.1, "river", 8.6),
    ("Arabia", None, 44.5, 23.5, "region", 3),
    ("Asia Minor", None, 32.5, 39.2, "region-far", 3),
    ("Mesopotamia", None, 42.2, 34.9, "region-far", 3),
    ("Sinai", None, 33.9, 29.3, "region", 5.4),
    ("Arabah", None, 35.18, 30.3, "region", 7.8),
]


def era_for(book: int, chapter: int) -> str:
    """Which era a chapter narrates; used to emphasise places on the map and pick the default era."""
    b, c = book, chapter
    if b == 1 or b == 18: return "patriarchs"
    if 2 <= b <= 5: return "exodus"
    if b in (6, 7, 8): return "judges"
    if b == 9: return "judges" if c <= 7 else "united"
    if b == 10: return "united"
    if b == 11: return "united" if c <= 11 else "divided"
    if b == 12: return "divided" if c <= 17 else ("assyrian" if c <= 23 else "exile")
    if b == 13: return "united"
    if b == 14: return "united" if c <= 9 else ("divided" if c <= 28 else ("assyrian" if c <= 35 else "exile"))
    if b in (15, 16, 17, 37, 38, 39): return "persian"
    if 19 <= b <= 22: return "united"
    if b == 23: return "assyrian" if c <= 39 else "exile"
    if b in (24, 25, 26, 31, 35): return "exile"
    if b == 27: return "hellenistic" if c in (8, 11) else "exile"
    if b in (28, 29, 30, 32): return "divided"
    if b in (33, 34, 36): return "assyrian"
    if 40 <= b <= 43: return "jesus"
    return "apostolic"
