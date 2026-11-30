"""Stage 1 of the interlinear build: link each NIV 1984 word to the Hebrew/Greek words behind it.

No published word alignment exists for the NIV 1984, so this computes one locally:
  * source text + morphology: MACULA Hebrew (WLC) and MACULA Greek (SBLGNT), Clear Bible, CC BY 4.0
  * training signal: Clear Bible's hand-made word alignments of the Berean Standard Bible (CC BY 4.0),
    turned into lexical, jump and fertility priors for the eflomal aligner
  * the NIV and BSB are aligned together, then the two directions are merged (grow-diag-final-and).
    Links found in both directions are "sure"; links added by the merge are "probable".

Never prints verse text. Writes a pickle consumed by tools/build_interlinear.py.

  python3 tools/align_interlinear.py SRC_DIR NIV_FILE OUT.pkl [--eval]

SRC_DIR holds macula-hebrew.tsv, mg.tsv (macula-greek SBLGNT TSV) and clear/ (Clear-Bible/Alignments data dir).
"""
import csv, json, os, pickle, re, sys, tempfile, time
from collections import defaultdict, Counter

sys.path.insert(0, os.path.dirname(__file__))
from import_bible import parse, clean  # noqa: E402

import snowballstemmer
import eflomal

csv.field_size_limit(1 << 30)
STEM = snowballstemmer.stemmer("english")
# Same rule as src/interlinear.ts tokenize(): letters/digits, joined by apostrophes or hyphens.
TOKEN = re.compile(r"[^\W_]+(?:['’\-][^\W_]+)*")


def tokenize(text):
    return [(m.start(), m.end(), m.group()) for m in TOKEN.finditer(text)]


def norm_en(w):
    w = w.lower().replace("’", "'")
    w = re.sub(r"'s$|'$", "", w)
    return STEM.stemWord(w)


def heb_key(r):
    if r["pos"] == "suffix":
        return "SFX:" + (r["morph"] or "x")
    s = r["strongnumberx"].strip()
    return ("H" + s) if s else "HL:" + r["lemma"]


def grk_key(r):
    s = r["strong"].strip()
    return ("G%04d" % int(s)) if s.isdigit() else "GL:" + r["lemma"]


def load_sources(src):
    """id -> row; plus source verse -> [ids] in order."""
    toks, by_verse = {}, defaultdict(list)
    for fn, keyf in (("macula-hebrew.tsv", heb_key), ("mg.tsv", grk_key)):
        with open(os.path.join(src, fn), encoding="utf-8") as f:
            for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
                i = r["xml:id"]
                if not i or i[0] not in "on":
                    continue
                r["key"] = keyf(r)
                toks[i] = r
                by_verse[int(i[1:9])].append(i)
    for v in by_verse.values():
        v.sort()
    return toks, by_verse


def load_bsb(src):
    """BSB tokens (id -> (eng verse, word)), edges eng verse -> source verses, gold links."""
    base = os.path.join(src, "clear", "eng")
    tok, edges = {}, defaultdict(set)
    for part in ("ot", "nt"):
        with open(os.path.join(base, "targets", "BSB", f"{part}_BSB.tsv"), encoding="utf-8") as f:
            for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
                ev = int(r["id"][:8])
                if r["source_verse"]:
                    edges[ev].add(int(r["source_verse"]))
                if r["exclude"] != "y" and TOKEN.search(r["text"] or ""):
                    tok[r["id"]] = (ev, r["text"])
    gold = []
    for fn in ("WLCM-BSB-manual.json", "SBLGNT-BSB-manual.json"):
        d = json.load(open(os.path.join(base, "alignments", "BSB", fn), encoding="utf-8"))
        for rec in d["records"]:
            gold.append((rec["source"], rec["target"]))
    return tok, edges, gold


def groups_for(eng_verses, edges, src_verses):
    """Union English verses with the source verses they translate; each component is one alignment unit."""
    parent = {}

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        parent[find(a)] = find(b)

    for ev in eng_verses:
        targets = edges.get(ev) or ({ev} if ev in src_verses else set())
        find(("e", ev))
        for sv in targets:
            if sv in src_verses:
                union(("e", ev), ("s", sv))
    comps = defaultdict(lambda: ([], []))
    for node in list(parent):
        k = find(node)
        comps[k][0 if node[0] == "e" else 1].append(node[1])
    out = []
    for evs, svs in comps.values():
        if evs and svs:
            out.append((sorted(evs), sorted(svs)))
    out.sort()
    return out


def gdfa(fwd, rev):
    """grow-diag-final-and. fwd/rev: sets of (i, j). Returns {(i,j): 2 sure | 1 probable}."""
    inter, union = fwd & rev, fwd | rev
    al = set(inter)
    nb = [(-1, 0), (0, -1), (1, 0), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]
    added = True
    while added:
        added = False
        for (i, j) in sorted(al):
            for di, dj in nb:
                p = (i + di, j + dj)
                if p in union and p not in al:
                    if all(a[0] != p[0] for a in al) or all(a[1] != p[1] for a in al):
                        al.add(p); added = True
    for p in sorted(union):
        if p not in al and all(a[0] != p[0] for a in al) and all(a[1] != p[1] for a in al):
            al.add(p)
    return {p: (2 if p in inter else 1) for p in al}


def keep_links(links, sk, tk, lex):
    """Sure links stay. A probable link stays only if the hand-made BSB alignments make the same
    word pairing at least twice; otherwise it is too often wrong to show."""
    out = {}
    for (i, j), c in links.items():
        if c == 2 or lex.get((sk[i], tk[j]), 0) >= 2:
            out[(i, j)] = c
    return out


def read_links(path):
    out = []
    with open(path) as f:
        for line in f:
            out.append({tuple(map(int, x.split("-"))) for x in line.split()})
    return out


def run(src, niv_file, out_path, evaluate=False):
    t0 = time.time()
    toks, by_verse = load_sources(src)
    src_verses = set(by_verse)
    print(f"sources: {len(toks)} tokens, {len(src_verses)} verses ({time.time()-t0:.0f}s)")
    bsb_tok, edges, gold = load_bsb(src)
    print(f"BSB: {len(bsb_tok)} tokens, {len(gold)} gold links")

    niv = {}
    for b, c, v, text in parse(niv_file):
        if b and str(v).isdigit():
            niv[b * 1_000_000 + c * 1000 + int(v)] = clean(text)
    print(f"NIV: {len(niv)} verses")

    groups = groups_for(sorted(niv), edges, src_verses)
    print(f"alignment units: {len(groups)}")

    # BSB tokens per English verse, in order.
    bsb_by_v = defaultdict(list)
    for tid in sorted(bsb_tok):
        bsb_by_v[bsb_tok[tid][0]].append(tid)

    units = []
    for evs, svs in groups:
        sids = [i for sv in svs for i in by_verse[sv]]
        niv_t = [(ev, k, w) for ev in evs for k, (_, _, w) in enumerate(tokenize(niv[ev]))]
        bsb_t = [tid for ev in evs for tid in bsb_by_v.get(ev, [])]
        units.append({"evs": evs, "svs": svs, "sids": sids, "niv": niv_t, "bsb": bsb_t})

    # Gold links, keyed by unit for the BSB side.
    sid_unit, bsb_unit = {}, {}
    for ui, u in enumerate(units):
        for k, s in enumerate(u["sids"]):
            sid_unit[s] = (ui, k)
        for k, t in enumerate(u["bsb"]):
            bsb_unit[t] = (ui, k)
    gold_by_unit = defaultdict(set)
    for ss, ts in gold:
        for s in ss:
            if s not in sid_unit:
                continue
            ui, i = sid_unit[s]
            for t in ts:
                if t in bsb_unit and bsb_unit[t][0] == ui:
                    gold_by_unit[ui].add((i, bsb_unit[t][1]))

    def src_line(u):
        return " ".join(toks[s]["key"].replace(" ", "_") for s in u["sids"])

    def niv_line(u):
        return " ".join(norm_en(w) for _, _, w in u["niv"]) or "∅"

    def bsb_line(u):
        return " ".join(norm_en(bsb_tok[t][1]) for t in u["bsb"]) or "∅"

    def priors_from(unit_ids):
        s_l, t_l, f_l = [], [], []
        for ui in unit_ids:
            u = units[ui]
            if not u["bsb"] or not gold_by_unit[ui]:
                continue
            s_l.append(src_line(u)); t_l.append(bsb_line(u))
            f_l.append(" ".join(f"{i}-{j}" for i, j in sorted(gold_by_unit[ui])))
        pri, hf, hr, ff, fr = eflomal.calculate_priors(s_l, t_l, f_l, f_l)
        fd, path = tempfile.mkstemp(suffix=".priors")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            eflomal.write_priors(f, pri, hf, hr, ff, fr)
        return path, pri

    def align(src_lines, trg_lines, priors):
        d = tempfile.mkdtemp()
        fw, rv = os.path.join(d, "fwd"), os.path.join(d, "rev")
        al = eflomal.Aligner()
        al.align(src_lines, trg_lines, links_filename_fwd=fw, links_filename_rev=rv,
                 priors_input=open(priors, encoding="utf-8") if priors else None)
        return read_links(fw), read_links(rv)

    if evaluate:
        # Honest accuracy estimate: priors from half the books, measured on the other half against BSB gold.
        books = lambda u: u["evs"][0] // 1_000_000
        train = [ui for ui, u in enumerate(units) if books(u) % 2 == 0]
        test = [ui for ui, u in enumerate(units) if books(u) % 2 == 1 and u["bsb"] and gold_by_unit[ui]]
        pr, lex = priors_from(train)
        sl = [src_line(units[ui]) for ui in test] + [src_line(u) for u in units]
        tl = [bsb_line(units[ui]) for ui in test] + [niv_line(u) for u in units]
        fw, rv = align(sl, tl, pr)
        stats = {2: [0, 0], 1: [0, 0]}
        gold_n = found = 0
        for k, ui in enumerate(test):
            g = gold_by_unit[ui]
            sk, tk = src_line(units[ui]).split(), bsb_line(units[ui]).split()
            links = keep_links(gdfa(fw[k], rv[k]), sk, tk, lex)
            gold_n += len(g)
            for p, c in links.items():
                stats[c][0] += 1; stats[c][1] += p in g
            found += sum(1 for p in g if p in links)
        for c, (n, ok) in stats.items():
            print(f"eval {'sure' if c == 2 else 'probable'} links: {n}  precision {ok / max(n, 1):.3f}")
        print(f"eval recall {found / gold_n:.3f}  (gold links {gold_n})")
        os.unlink(pr)

    pr, lex = priors_from(range(len(units)))
    sl = [src_line(u) for u in units] * 2
    tl = [niv_line(u) for u in units] + [bsb_line(u) for u in units]
    print(f"aligning {len(sl)} units… ({time.time()-t0:.0f}s)")
    fw, rv = align(sl, tl, pr)
    os.unlink(pr)
    n = len(units)
    for ui, u in enumerate(units):
        u["links"] = keep_links(gdfa(fw[ui], rv[ui]), src_line(u).split(), niv_line(u).split(), lex)
        del u["bsb"]
    # Source-token rows the builder needs.
    keep = ("xml:id", "text", "transliteration", "after", "lemma", "morph", "pos", "gloss", "english", "key", "greek", "greekstrong", "stem", "ref")
    rows = {i: {k: r.get(k, "") for k in keep} for i, r in toks.items()}
    with open(out_path, "wb") as f:
        pickle.dump({"units": units, "rows": rows, "niv_counts": {v: len(tokenize(t)) for v, t in niv.items()}}, f)
    sure = sum(1 for u in units for c in u["links"].values() if c == 2)
    prob = sum(1 for u in units for c in u["links"].values() if c == 1)
    print(f"done: {sure} sure + {prob} probable links in {time.time()-t0:.0f}s")


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    run(a[0], a[1], a[2], evaluate="--eval" in sys.argv)
