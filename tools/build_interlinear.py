"""Stage 2 of the interlinear build: write the static files the Scripture panel loads.

  python3 tools/build_interlinear.py SRC_DIR ALIGN.pkl OUT_DIR   (OUT_DIR = public/il)

Writes, without any NIV text:
  OUT_DIR/<book>/<chapter>.json  per English verse: Hebrew/Greek morphemes + links to NIV word positions,
                                 plus "different word" groups for the chapter
  OUT_DIR/lex/<bucket>.json      lexicon entries: lemma, pronunciation, definition (STEPBible TBESH/TBESG),
                                 counts, NIV renderings, occurrences, Septuagint/Hebrew equivalents
  OUT_DIR/morph.json             morphology code -> plain description
"""
import csv, glob, html, json, os, pickle, re, sys, unicodedata
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from align_interlinear import norm_en  # noqa: E402

csv.field_size_limit(1 << 30)
OCC_CAP = 2500

STOP = set("""a an the and or but nor so yet for of to in on at by with from into onto upon over under as than that this these those
it its he him his she her hers they them their theirs i me my mine we us our ours you your yours who whom whose which what when
where why how there here then thus not no all any each every some many much more most such own same other another one
be am is are was were been being have has had do does did will shall would should may might must can could also very
say said says go goes went gone come comes came make made give gave given take took taken put set get got let let's""".split())
SKIP_KEYS = {"H3068", "H3069"}
PROPER = set()  # YHWH: the NIV already marks it as LORD


def strip_heb(s):
    """Keep consonants, vowels, dagesh, shin/sin dots and maqaf; drop cantillation and meteg."""
    return "".join(ch for ch in s if not ("֑" <= ch <= "֯" or ch in "ֽ׀ׅׄ"))


def heb_cons(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if "א" <= ch <= "ת")
    return s.translate(str.maketrans("ךםןףץ", "כמנפצ"))


def grk_plain(s):
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(ch for ch in s if not unicodedata.combining(ch)).replace("ς", "σ")


G_MAP = {"α": "a", "β": "b", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "ē", "θ": "th", "ι": "i", "κ": "k", "λ": "l",
         "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "ph",
         "χ": "ch", "ψ": "ps", "ω": "ō"}


def grk_translit(word):
    """SBL-style transliteration of a Greek word."""
    d = unicodedata.normalize("NFD", word)
    letters, rough = [], set()
    for ch in d:
        if ch == "̔" and letters:
            rough.add(len(letters) - 1)
        elif not unicodedata.combining(ch):
            letters.append(ch)
    out, i = [], 0
    low = [c.lower() for c in letters]
    while i < len(low):
        c, n = low[i], low[i + 1] if i + 1 < len(low) else ""
        cap = letters[i].isupper()
        if c in "αεοη" and n == "υ":
            t = G_MAP[c] + "u"; h = (i in rough or i + 1 in rough); i += 2
        elif c == "γ" and n in "γκξχ":
            t = "n"; h = False; i += 1
        elif c == "ρ" and i in rough:
            t = "rh"; h = False; i += 1
        elif c in G_MAP:
            t = G_MAP[c]; h = i in rough; i += 1
        else:
            t = letters[i]; h = False; i += 1
        if h:
            t = "h" + t
        out.append(t[0].upper() + t[1:] if cap else t)
    return "".join(out)


def sanitize_def(s):
    """TBESH/TBESG meanings use a small HTML-ish markup. Keep b/i/br and Scripture refs; drop the rest."""
    s = s.replace("<BR />", "<br>").replace("<BR/>", "<br>").replace("<BR>", "<br>").replace("<br/>", "<br>")
    s = re.sub(r"<ref='([^']*)'>(.*?)</ref>", lambda m: "\x01" + m.group(2) + "\x02", s)
    s = re.sub(r"</?re>", "", s)
    keep = {"<b>": "\x03", "</b>": "\x04", "<i>": "\x05", "</i>": "\x06", "<br>": "\x07"}
    for k, v in keep.items():
        s = s.replace(k, v)
    s = re.sub(r"<[^>]*>", "", s)
    s = html.escape(html.unescape(s), quote=False)
    for k, v in keep.items():
        s = s.replace(v, k)
    s = s.replace("\x01", '<span class="lx-ref">').replace("\x02", "</span>")
    s = s.replace("__", " ")
    s = re.sub(r"(<br>\s*){3,}", "<br><br>", s).strip()
    return s[:6000]


def load_lexicon(src):
    lex = {}
    for path in glob.glob(os.path.join(src, "step", "TBES[GH]*.txt")):
        with open(path, encoding="utf-8-sig") as f:
            for line in f:
                p = line.rstrip("\n").split("\t")
                if len(p) < 8 or not re.match(r"^[GH]\d{4}[a-zA-Z]?$", p[0]):
                    continue
                k = p[0]
                # Main sense lines read "H1254A =" / "G0026 ="; others are "= a Name of …" / "= a Part of …".
                exact = p[1].strip().endswith("=")
                if k in lex and not (exact and not lex[k]["_exact"]):
                    continue
                lex[k] = {"_exact": exact, "l": p[3], "p": p[4].replace(".", "·"), "s": p[5].split(":")[-1],
                          "g": p[6], "d": sanitize_def(p[7])}
    return lex


def lex_entry(lex, key):
    if key in lex:
        return lex[key]
    base = re.sub(r"[a-zA-Z]$", "", key)
    for k in (base, base + "a", base + "A"):
        if k in lex:
            return lex[k]
    return None


POS_H = {"noun": "Noun", "verb": "Verb", "adjective": "Adjective", "adverb": "Adverb", "preposition": "Preposition",
         "conjunction": "Conjunction", "particle": "Particle", "pronoun": "Pronoun", "suffix": "Pronoun suffix"}
STATE = {"absolute": "absolute", "construct": "construct", "determined": "determined"}


def heb_desc(r):
    parts = [POS_H.get(r["pos"], r["pos"].title())]
    if r.get("type") and r["type"] not in ("common",):
        parts.append(r["type"])
    if r.get("stem"):
        parts.append(r["stem"].title())
    pgn = " ".join(x for x in (
        {"first": "1st", "second": "2nd", "third": "3rd"}.get(r.get("person", ""), ""),
        r.get("gender", ""), r.get("number", "")) if x)
    if pgn:
        parts.append(pgn)
    if r.get("state"):
        parts.append(STATE.get(r["state"], r["state"]))
    return " · ".join(parts)


def grk_desc(r):
    cls = {"conj": "Conjunction", "adv": "Adverb", "prep": "Preposition", "det": "Article", "pron": "Pronoun", "ptcl": "Particle",
           "intj": "Interjection", "adj": "Adjective", "num": "Numeral", "noun": "Noun", "verb": "Verb"}
    parts = [cls.get(r.get("class", ""), r.get("class", "").title() or "Word")]
    tvm = " ".join(x for x in (r.get("tense", ""), r.get("voice", ""), r.get("mood", "")) if x)
    if tvm:
        parts.append(tvm)
    pcn = " ".join(x for x in (
        {"first": "1st", "second": "2nd", "third": "3rd"}.get(r.get("person", ""), ""),
        r.get("case", ""), r.get("gender", ""), r.get("number", "")) if x)
    if pcn:
        parts.append(pcn)
    if r.get("degree"):
        parts.append(r["degree"])
    return " · ".join(parts)


def bucket(key):
    m = re.match(r"^([GH])(\d{4})", key)
    return f"{m.group(1)}{int(m.group(2)) // 100}" if m else "x"


def same_family(a, b, lang):
    """Two lemmas from one root (ἀγαπάω/ἀγάπη, אהב/אַהֲבָה) are not 'different words' for highlighting."""
    if lang == "G":
        x, y = grk_plain(a), grk_plain(b)
        n = 4
    else:
        x, y = heb_cons(a), heb_cons(b)
        # Weak letters come and go inside one root (חַי/חַיָּה, פְּרִי/פָּרָה): compare without them too.
        sk = lambda t: re.sub(r"[הא]$", "", t.replace("ו", "").replace("י", ""))
        if sk(x) and sk(x) == sk(y):
            return True
        n = 3 if min(len(x), len(y)) >= 3 else min(len(x), len(y))
    if not x or not y:
        return True
    for i in range(len(x) - n + 1):
        if x[i:i + n] in y:
            return True
    return False


def main(src, pkl, out):
    data = pickle.load(open(pkl, "rb"))
    units, rows, niv_counts = data["units"], data["rows"], data["niv_counts"]
    lex = load_lexicon(src)
    print(f"lexicon entries: {len(lex)}")
    # Extra per-row morphology fields straight from the TSVs (not kept in the alignment pickle).
    morph_desc = {}
    for fn, desc in (("macula-hebrew.tsv", heb_desc), ("mg.tsv", grk_desc)):
        with open(os.path.join(src, fn), encoding="utf-8") as f:
            for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
                i = r["xml:id"]
                if i in rows:
                    code = ("H" if i[0] == "o" else "G") + (r["morph"] or ("-" + r.get("pos", r.get("class", ""))))
                    rows[i]["mcode"] = code
                    if code not in morph_desc:
                        morph_desc[code] = desc(r)
                    if r.get("type") == "proper":
                        PROPER.add(rows[i]["key"])

    chapters = defaultdict(dict)          # (b, c) -> verse id -> payload
    occ = defaultdict(list)               # key -> [(verse, tok, len)]
    renders = defaultdict(Counter)        # key -> rendering (lower) -> n
    render_form = defaultdict(Counter)    # (key, rendering lower) -> raw form counts
    counts = Counter()
    lemma_of, translit_of = {}, {}
    equiv = defaultdict(Counter)          # key -> Counter(other-testament key)
    verse_text_lens = {}

    for r in rows.values():
        counts[r["key"]] += 1
        lemma_of.setdefault(r["key"], r["lemma"])
        if r["xml:id"][0] == "o" and r.get("greekstrong", "").strip().isdigit():
            gk = "G%04d" % int(r["greekstrong"])
            equiv[r["key"]][gk] += 1
            equiv[gk][r["key"]] += 1

    stem_render = defaultdict(Counter)  # key -> english stem -> n (for the different-word filter)
    for u in units:
        sids, niv, links = u["sids"], u["niv"], u["links"]
        niv_word = {(e2, k2): w for e2, k2, w in niv}
        by_src = defaultdict(list)
        for (i, j), c in links.items():
            if c == 2 and j < len(niv):  # only links both alignment directions agree on (~86% precise); "probable" ones are too often wrong
                by_src[i].append((j, c))
        # Which English verse does each source morpheme belong to?
        ev_of = [None] * len(sids)
        for i in range(len(sids)):
            vs = Counter(niv[j][0] for j, _ in by_src.get(i, []))
            if vs:
                ev_of[i] = vs.most_common(1)[0][0]
        last = None
        for i in range(len(sids)):
            if ev_of[i] is None:
                ev_of[i] = last
            last = ev_of[i]
        nxt = None
        for i in range(len(sids) - 1, -1, -1):
            if ev_of[i] is None:
                ev_of[i] = nxt
            nxt = ev_of[i]
        if ev_of and ev_of[0] is None:
            ev_of = [u["evs"][0]] * len(sids)

        per_v = defaultdict(lambda: {"m": [], "k": []})
        for i, sid in enumerate(sids):
            ev = ev_of[i]
            r = rows[sid]
            pv = per_v[ev]
            mi = len(pv["m"])
            heb = sid[0] == "o"
            text = strip_heb(r["text"]) if heb else r["text"]
            tl = r["transliteration"] if heb else grk_translit(r["text"])
            pv["m"].append([text, tl, r["key"], r.get("mcode", ""), r["after"].strip() if heb else r["after"].strip(), r["gloss"] or r.get("english", "")])
            if heb and r["after"] == "":
                pv["m"][-1][4] = "+"  # joined to the next morpheme in the same written word
            toks = sorted((niv[j][1], c) for j, c in by_src.get(i, []) if niv[j][0] == ev)
            for k, _ in toks:
                stem_render[r["key"]][norm_en(niv_word[(ev, k)])] += 1
            for k, c in toks:
                pv["k"] += [k, mi, c]
            if toks:
                # Contiguous run starting at the first linked word = how the NIV renders it here.
                ks = [k for k, _ in toks]
                run = [ks[0]]
                for k in ks[1:]:
                    if k == run[-1] + 1:
                        run.append(k)
                    else:
                        break
                words = [w for (e2, k2, w) in niv if e2 == ev and k2 in run]
                phrase = " ".join(words)
                renders[r["key"]][phrase.lower()] += 1
                render_form[(r["key"], phrase.lower())][phrase] += 1
                occ[r["key"]].append((ev, run[0], len(run)))
            else:
                occ[r["key"]].append((ev, -1, 0))
        for ev, pv in per_v.items():
            b, c = ev // 1_000_000, (ev // 1000) % 1000
            payload = {"n": niv_counts.get(ev, 0), "m": pv["m"], "k": pv["k"]}
            if ev in chapters[(b, c)]:
                prev = chapters[(b, c)][ev]
                off = len(prev["m"])
                prev["m"] += pv["m"]
                prev["k"] += [x + off if idx % 3 == 1 else x for idx, x in enumerate(pv["k"])]
            else:
                chapters[(b, c)][ev] = payload

    # "Different original word" groups per chapter.
    total_groups = 0
    for (b, c), verses in chapters.items():
        verses_needed = set(verses)
        groups_out = []
        stems = defaultdict(list)
        for u in units_by_verse_get(units, verses_needed):
            for (ev, k, w) in u["niv"]:
                if ev not in verses_needed:
                    continue
                st = norm_en(w)
                if st in STOP or not re.search(r"[a-z]", w.lower()) or (w[0].isupper() and k > 0 and w.lower() not in ("god", "lord")):
                    continue
                stems[st].append((ev, k))
        for st, toks in stems.items():
            if len(toks) < 2:
                continue
            fam = []  # list of (rep key, lang, [(ev,k,key)])
            for ev, k in toks:
                key = content_key(verses[ev], k)
                if not key:
                    continue
                # Only count it if this English word is a usual NIV rendering of that Hebrew/Greek word;
                # a one-off pairing is more likely an alignment slip than an insight.
                sr = stem_render[key]
                if sr[st] < 3 or sr[st] < 0.05 * sum(sr.values()):
                    continue
                lang = key[0]
                for f in fam:
                    if f[1] == lang and (f[0][:5] == key[:5] or same_family(lemma_of.get(f[0], ""), lemma_of.get(key, ""), lang)):
                        f[2].append((ev, k, key)); break
                else:
                    fam.append((key, lang, [(ev, k, key)]))
            if len(fam) >= 2:
                items = [x for f in fam for x in f[2]]
                groups_out.append({"o": sorted([[ev, k, key] for ev, k, key in items])})
        groups_out.sort(key=lambda g: (-len(g["o"]), g["o"][0]))
        groups_out = groups_out[:8]
        total_groups += len(groups_out)
        verses["_d"] = groups_out

    # Write chapters.
    os.makedirs(out, exist_ok=True)
    nfiles = 0
    for (b, c), verses in chapters.items():
        d = verses.pop("_d", [])
        lang = "he" if b <= 39 else "el"
        doc = {"lang": lang, "v": {str(ev): p for ev, p in sorted(verses.items())}, "d": d}
        os.makedirs(os.path.join(out, str(b)), exist_ok=True)
        with open(os.path.join(out, str(b), f"{c}.json"), "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        nfiles += 1

    # Lexicon.
    buckets = defaultdict(dict)
    for key, n in counts.items():
        e = lex_entry(lex, key) if key[0] in "GH" and key[1:2].isdigit() else None
        lemma = lemma_of.get(key, "")
        heb = key.startswith(("H", "SFX"))
        entry = {"l": strip_heb(e["l"] if e else lemma) if heb else (e["l"] if e else lemma),
                 "p": (e["p"] if e else "") or ("" if heb else grk_translit(lemma)),
                 "s": e["s"] if e else "", "g": e["g"] if e else "", "d": e["d"] if e else "", "c": n}
        rs = renders.get(key)
        if rs:
            tot = sum(rs.values())
            keep = []
            for low, k in rs.most_common(30):
                # Rare or function-word renderings are mostly alignment noise; keep the real ones.
                if k < max(2, 0.01 * tot) or (all(w in STOP for w in low.split()) and k < 0.1 * tot):
                    continue
                forms = render_form[(key, low)]
                caps = sum(n for f, n in forms.items() if f[:1].isupper())
                keep.append([forms.most_common(1)[0][0] if caps >= 0.8 * k else low, k])
                if len(keep) == 10:
                    break
            if keep:
                entry["r"] = keep
        o = occ.get(key, [])
        if len(o) <= OCC_CAP:
            flat, prev = [], 0
            for ev, k, ln in sorted(o):
                flat += [ev - prev, k, ln]; prev = ev
            entry["o"] = flat
        eq = equiv.get(key)
        if eq:
            entry["x"] = [[k2, lemma_of.get(k2, ""), m] for k2, m in eq.most_common(4) if lemma_of.get(k2)]
        buckets[bucket(key)][key] = entry
    os.makedirs(os.path.join(out, "lex"), exist_ok=True)
    for bk, entries in buckets.items():
        with open(os.path.join(out, "lex", f"{bk}.json"), "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "morph.json"), "w", encoding="utf-8") as f:
        json.dump(morph_desc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"chapters: {nfiles}, different-word groups: {total_groups}, lexicon files: {len(buckets)}, morph codes: {len(morph_desc)}")


_uv = None


def units_by_verse_get(units, verses):
    global _uv
    if _uv is None:
        _uv = defaultdict(list)
        for u in units:
            for ev in u["evs"]:
                _uv[ev].append(u)
    seen = []
    for ev in sorted(verses):
        for u in _uv.get(ev, []):
            if not any(u is s for s in seen):
                seen.append(u)
    return seen


def content_key(payload, tok):
    """The content-word lexeme a NIV word is surely linked to, or None."""
    ks = payload["k"]
    for x in range(0, len(ks), 3):
        if ks[x] != tok or ks[x + 2] != 2:
            continue
        m = payload["m"][ks[x + 1]]
        key, code = m[2], m[3]
        if key.startswith(("SFX", "HL", "GL")) or key in SKIP_KEYS:
            continue
        if key in PROPER:
            continue
        heb_ok = code.startswith(("HN", "HV", "HA"))
        grk_ok = code.startswith(("GN-", "GV-", "GA-", "GADV"))
        if heb_ok or grk_ok:
            return key
    return None


if __name__ == "__main__":
    main(*sys.argv[1:4])
