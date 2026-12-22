#!/usr/bin/env python3
"""Paragraphs, poetry lines and section titles for the NIV 1984, matched to the verse text already imported.

Usage: python3 -I tools/build_layout.py CHAPTER_HTML_DIR niv1984.xml OUT.json

The output holds section titles and character positions only, never verse text. Section titles are still part of the
NIV, so the file is private: load it once in Settings and it is kept in the owner's own Supabase row. Never commit it.

Each chapter's page is compared with the imported verses; a chapter whose wording differs is left out and reported.
Prints counts only.
"""
import base64, difflib, gzip, html, json, os, re, sys, unicodedata, urllib.parse, xml.etree.ElementTree as ET
from html.parser import HTMLParser
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from books import BOOKS

NAME = {n.lower(): i + 1 for i, (_, n, _) in enumerate(BOOKS)}
NAME.update({"psalm": 19, "song of solomon": 22})
VOID = {"br", "img", "meta", "link", "hr", "input"}


class Page(HTMLParser):
    """Turns a chapter page into a list of events: text, para, line, title, desc."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ev, self.stack, self.on, self.skip, self.cap = [], [], False, 0, None
    def handle_starttag(self, tag, attrs):
        a = dict(attrs); cl = a.get("class") or ""
        if tag == "br":
            if self.on and not self.skip and not self.cap: self.ev.append(("line", ""))
            return
        if tag in VOID: return
        kind = None
        if cl.startswith("result-text-style-normal"): self.on = True
        if "footnotes" in cl or "crossrefs" in cl: kind = "end"
        elif tag == "sup" or cl == "chapternum" or tag == "script" or tag == "style": kind = "skip"
        elif tag == "h4" and re.search(r"\d+\s*$", a.get("title", "") or "x1"): kind = "chap"
        elif tag == "h5" or tag == "h3": kind = "title"
        elif tag == "h4": kind = "chap"
        elif tag == "b": kind = "bold"
        elif tag in ("p", "div"): kind = "para" if tag == "p" or "poetry" in cl else None
        if kind == "end": self.on = False
        if self.on:
            if kind in ("skip",): self.skip += 1
            elif kind in ("title", "chap", "bold"): self.cap = [kind, ""]
            elif kind == "para": self.ev.append(("para", ""))
            m = re.match(r"indent-(\d)", cl)
            if m: self.ev.append(("indent", int(m[1])))
        self.stack.append((tag, kind if self.on else None))
    def handle_endtag(self, tag):
        while self.stack:
            t, kind = self.stack.pop()
            if kind == "skip": self.skip -= 1
            elif kind in ("title", "chap", "bold") and self.cap:
                self.ev.append((self.cap[0], re.sub(r"\s+", " ", self.cap[1]).strip())); self.cap = None
            elif kind == "para": self.ev.append(("endpara", ""))
            if t == tag: break
    def handle_data(self, d):
        if not self.on or self.skip: return
        if self.cap: self.cap[1] += d
        elif d: self.ev.append(("text", d))


keep = lambda s: [i for i, ch in enumerate(s) if ch.isalnum()]
norm = lambda s: "".join(ch for ch in unicodedata.normalize("NFC", s).lower() if ch.isalnum())


def chapter_events(path, b, c, inline=False):
    """inline: the source keeps a psalm's superscription inside verse 1, so it counts as text."""
    p = Page(); p.feed(open(path, encoding="utf-8", errors="replace").read()); p.close()
    text, marks, fresh, para = "", [], True, True   # marks: (normalised position, kind, value)
    ind = None
    for k, v in p.ev:
        if k in ("para", "endpara"): para = True; fresh = True; ind = None
        elif k == "line": fresh = True; ind = None
        elif k == "indent": ind = v
        elif k == "chap": pass
        elif k == "title":
            t = v
            if t and not re.fullmatch(r"(psalm|%s)\s*\d+" % re.escape(BOOKS[b - 1][1].lower()), t.lower()): marks.append((len(norm(text)), "h", t))
            para = fresh = True; ind = None
        elif k == "bold":
            if v:
                marks.append((len(norm(text)), "d", "" if inline else v)); para = fresh = True; ind = None
                if inline: text += " " + v + " "
        elif k == "text":
            note = re.match(r"\W*(The (?:earliest|most reliable) [^\]\)]*manuscripts[^\]\)]*)[\]\)]*", re.sub(r"\s+", " ", v))
            if note: marks.append((len(norm(text)), "n", note[1].strip())); para = fresh = True; ind = None; continue
            if fresh:
                lead = re.match(r"[\s\u00a0]*", v)[0]
                if not norm(v) and not v.strip(" \n\t\u00a0"):
                    n = v.count("\u00a0");
                    if n >= 2 and ind is None: ind = 1
                    text += " "; continue
                n = lead.count("\u00a0")
                i = ind if ind is not None else (1 if n >= 3 else 0)
                marks.append((len(norm(text)), "p" if para else "l", i))
                fresh = para = False
            text += v
    return text, marks


def main():
    src, xml, out = sys.argv[1:4]
    root = ET.parse(xml).getroot()
    clean = lambda t: re.sub(r"[ \t\r\n]+", " ", unicodedata.normalize("NFC", t or "")).strip().replace("--", "\u2014")
    bible = {(int(b.get("bnumber")), int(c.get("cnumber"))): [(int(v.get("vnumber")), clean("".join(v.itertext()))) for v in c.iter("VERS")] for b in root.iter("BIBLEBOOK") for c in b.iter("CHAPTER")}
    files = {}
    for f in os.listdir(src):
        m = re.fullmatch(r"(.+?)\+(\d+)\.html", f)
        if m:
            n = NAME.get(urllib.parse.unquote(m[1]).lower())
            if n: files[n, int(m[2])] = os.path.join(src, f)
    low = []
    layout, bad, missing, stats = {}, [], [], {"h": 0, "d": 0, "p": 0, "l": 0, "n": 0}
    for key, verses in bible.items():
        if key not in files: missing.append(key); continue
        pos = []                                      # normalised index -> (verse, char offset)
        for v, t in verses: pos += [(v, i) for i in keep(t)]
        bt = "".join(norm(t) for _, t in verses)
        if len(bt) != len(pos): bad.append((key, "map")); continue
        best = None
        for inline in (False, True):
            text, marks = chapter_events(files[key], *key, inline)
            a = norm(text)
            blocks = [difflib.Match(0, 0, len(a))] if a == bt else difflib.SequenceMatcher(None, a, bt, autojunk=False).get_matching_blocks()
            ratio = 2 * sum(x.size for x in blocks) / max(1, len(a) + len(bt))
            if not best or ratio > best[0]: best = (ratio, blocks, marks)
            if not inline and bt.endswith(a) and len(bt) - len(a) < 220 and a != bt:
                # The page has no superscription but the imported verse 1 does.
                off = len(bt) - len(a); best = (1, [difflib.Match(0, off, len(a))], [(-1, "d", "")] + [m for m in marks if not (m[1] == "d" and m[0] == 0)]); break
            if ratio == 1 or not any(k == "d" for _, k, _ in marks): break
        ratio, blocks, marks = best
        if ratio < .975: bad.append((key, round(ratio, 3))); continue
        if ratio < 1: stats["fuzzy"] = stats.get("fuzzy", 0) + 1; low.append((round(ratio, 4), key))
        def where(i):
            for x in blocks:
                if i < x.a: return x.b
                if i < x.a + x.size: return x.b + i - x.a
            return len(bt)
        rows = []
        for i, k, val in marks:
            j = 0 if i < 0 else where(i)
            if j >= len(pos): continue
            v, off = pos[j]
            t = dict(verses)[v]
            while off > 0 and not t[off - 1].isspace() and t[off - 1] not in "\u2014": off -= 1   # include opening quotes
            if not any(ch.isalnum() for ch in t[:off]): off = 0
            if k == "h" and v == 1 and val.startswith("BOOK "): off = 0
            rows.append([v, off, k, val]); stats[k] += 1
        order = {v: n for n, (v, _) in enumerate(verses)}
        start = {}; tot = 0
        for v, t in verses: start[v] = tot; tot += len(t) + 1
        prev = 0
        for r in rows:
            here = start[r[0]] + r[1]
            if r[2] == "l" and here - prev > 125 and r[3] == 0: r[2] = "p"
            if r[2] in "pl": prev = here
            if r[2] == "p": r[3] = 0
        seen = set(); out_rows = []
        for r in sorted(rows, key=lambda r: (order[r[0]], r[1], "hdnpl".index(r[2]))):
            k = (r[0], r[1], r[2] if r[2] in "hdn" else "b")
            if k not in seen: seen.add(k); out_rows.append(r)
        layout[f"{key[0]}/{key[1]}"] = out_rows
    data = json.dumps(layout, ensure_ascii=False, separators=(",", ":"))
    json.dump({"app": "quiet-time", "type": "bible-layout", "edition": "NIV 1984", "v": 1,
               "gz": base64.b64encode(gzip.compress(data.encode(), 9, mtime=0)).decode()}, open(out, "w"))
    print(len(layout), "chapters", stats, "json KB", len(data) // 1024, "file KB", os.path.getsize(out) // 1024)
    dup = [k for k, v in layout.items() if sum(1 for m in v if m[0] == 1 and m[2] == "d") > 1 and k.startswith("19/")]
    print("doubled superscriptions", dup); print("closest calls", sorted(low)[:14]); print("missing", missing); print("left out", len(bad), bad[:60])


if __name__ == "__main__": main()
