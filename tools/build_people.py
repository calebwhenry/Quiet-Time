"""Build the reference-only record. Run from the repository root with TIPNR and Bible-kjv paths."""
from collections import Counter, defaultdict
from pathlib import Path
from functools import lru_cache
import gzip
import json
import re
import sys

BOOKS = """Gen Exo Lev Num Deu Jos Jdg Rut 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro
Ecc Sng Isa Jer Lam Ezk Dan Hos Jol Amo Oba Jon Mic Nam Hab Zep Hag Zec Mal Mat Mrk Luk Jhn
Act Rom 1Co 2Co Gal Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jn 2Jn 3Jn Jud Rev""".split()
structure = json.loads(Path("src/data/structure.json").read_text())
valid = {b*1000000+c*1000+v for b, book in enumerate(structure["chapters"], 1)
         for c, n in enumerate(book, 1) for v in range(1, n+1)} - set(structure["omitted"])
ref = re.compile(r'\b([123A-Z][a-zA-Z]{2})\.(\d+)\.(\d+)')

def refs(s):
    for book, c, v in ref.findall(s):
        if book in BOOKS:
            n = (BOOKS.index(book)+1)*1000000 + int(c)*1000 + int(v)
            if n in valid:
                yield n

# Screen shared occurrences for family vocabulary. Never publish text, even from this corpus.
def cues(folder):
    if folder.is_file():
        return {int(k): v for k, v in json.loads(folder.read_text()).items()}
    patterns = [r"sons?|daughters?|fathers?|mothers?|children|begat|bare|born|begotten|begot|seed|descendants?|genealog\w*",
                r"wi[fv]e[s]?|husbands?|marri\w*|concubines?|spouse|espoused",
                r"brothers?|sisters?|brethren|siblings?"]
    result = {}
    for b, name in enumerate(json.loads((folder/"Books.json").read_text()), 1):
        book = json.loads((folder/(name.replace(" ", "")+".json")).read_text())
        for chapter in book["chapters"]:
            for verse in chapter["verses"]:
                v = b*1000000 + int(chapter["chapter"])*1000 + int(verse["verse"])
                result[v] = sum(1 << i for i, pat in enumerate(patterns)
                                if re.search(r"\b("+pat+r")\b", verse["text"], re.I))
    return result

cue = cues(Path(sys.argv[2]))
people, fields, index = [], [], {}
names = defaultdict(lambda: defaultdict(set))
raw = Path(sys.argv[1]).read_text(encoding="utf-8-sig")
for block in re.split(r'(?m)^\$=+ *', raw):
    if not block.startswith("PERSON(s)"):
        continue
    _, header, *lines = block.splitlines()
    f = header.rstrip().split("\t")
    if f[-1] not in ("Male", "Female", "Group"):
        continue
    key = f[0].split("=")[0]
    base = key.split("@")[0].replace("_", " ")
    if base.startswith("Unnamed#") or key.startswith("wife_of_Heli@"):
        continue
    forms, mentions, bio = set(), set(), ""
    for line in lines:
        if line.startswith("@Brief="):
            bio = line.split("=", 1)[1].strip()
        row = line.rstrip().split("\t")
        if len(row) < 5 or not line.startswith("– ") or row[0] in ("– Total", "– LXX addition"):
            continue
        vs = set(refs(row[4]))
        if not vs:
            continue
        if row[0]=="– Group" or ("alt. meaning" in row[0] and "NIV" not in row[3].split(";")[0]):
            continue
        mentions.update(vs)
        if row[0]=="– Mentioned":
            continue
        candidates = {row[1].split("@")[0].split("|")[0].replace("_", " ")}
        for form in row[3].split(";"):
            candidates.update(form.split("=")[0].strip().split(","))
        for form in candidates:
            form = form.strip()
            if not re.fullmatch(r"[A-Z][a-zA-Z' -]+", form) or form in ("God", "Lord", "Father", "Son", "King"):
                continue
            forms.add(form)
            for v in vs:
                names[v][form].add(len(people))
    if not mentions:
        mentions = set(refs(key))
    if not mentions:
        continue
    if key.startswith("Israel@Gen.25.26"):
        forms.add(base)
        base = "Jacob"
    forms.discard(base)
    group = f[6].strip() if f[6].startswith("Tribe of ") else ""
    index[key] = len(people)
    fields.append(f)
    people.append(dict(name=base, aliases=sorted(forms), bio=bio or f[1], group=group,
                       sex=f[-1], verses=sorted(mentions), key=key, setting=f[1]))

@lru_cache(None)
def resolve(prefix):
    matches = [i for key, i in index.items() if key.split("-")[0] == prefix or
               key.split("@")[0] == prefix]
    assert len(matches) == 1, (prefix, matches)
    return matches[0]

# TIPNR is an identity index, not a verse-by-verse assertion database.
# Keep contextual candidates separate from manually referenced links.
links = {}
misses = Counter()
def add(a, b, kind, citations, status="cited", note=""):
    assert a != b and citations and set(citations) <= valid, (a,b,kind,citations)
    if kind in ("partner","sibling","relative","cousin","in-law","half-sibling"):
        a,b = sorted([a,b])
    links[a,b,kind] = dict(a=a,b=b,kind=kind,refs=sorted(set(citations)),status=status,note=note)

verses = [set(p["verses"]) for p in people]
for i, f in enumerate(fields):
    for col, kind, bit in [(2,"parent",1),(4,"partner",2),(3,"sibling",4),(5,"parent",1)]:
        for part in re.split(r"\s*[+,]\s*",f[col]):
            token = part.strip().split("(")[0].split("=")[0]
            if not token or token == ">":
                continue
            if token not in index:
                misses["unresolved"] += 1
                continue
            j = index[token]
            a,b = (j,i) if col == 2 else (i,j)
            if a == b or (kind!="parent" and a>b and (b,a,kind) in links):
                continue
            k = "ancestor" if kind=="parent" and re.search(r"\([adf]",part) else kind
            if (a,b,k) in links:
                continue
            disputed = "?" in part or any("?" in fields[x][0] for x in (a,b))
            shared = sorted(v for v in verses[a] & verses[b] if cue.get(v,0) & bit)
            if shared:
                add(a,b,k,shared[:2],"disputed" if disputed else "context")
                continue
            near = [(abs(v-w),v,w) for v in verses[a] for w in verses[b]
                    if v//1000==w//1000 and abs(v-w)<=4 and (cue.get(v,0)|cue.get(w,0)) & bit]
            if near:
                _,v,w = min(near)
                add(a,b,k,[v,w],"disputed" if disputed else "context")
            else:
                misses["no passage"] += 1

# A sibling inference requires evidence for both parent links. Do not link every
# member of a tribe, or assume that sharing one parent means sharing both.
children = defaultdict(list)
for edge in links.values():
    if edge["kind"]=="parent" and edge["status"]!="disputed":
        children[edge["a"]].append(edge)
for parent, group in children.items():
    if people[parent]["sex"] == "Group":
        continue
    for x in group:
        for y in group:
            a,b = x["b"],y["b"]
            if a<b and (a,b,"sibling") not in links and fields[b][0].split("=")[0] in fields[a][3]:
                add(a,b,"sibling",x["refs"][:1]+y["refs"][:1],"inferred","Shared parent in STEP · "+people[parent]["name"])

# Use the verse plus the specific name to distinguish namesakes in each genealogy.
def lineage(first, rows, reverse=False):
    chain = []
    for offset, row in enumerate(rows.split("/")):
        v = first+offset
        for name in row.split():
            matches = [i for i,p in enumerate(people) if p["name"]==name and v in verses[i]]
            if len(matches)!=1:
                print("Check lineage",name,v,matches)
                raise ValueError()
            i = matches[0]
            chain.append([i,v])
    for (i,v),(j,w) in zip(chain,chain[1:]):
        a,b = (j,i) if reverse else (i,j)
        if people[b]["name"]=="Jesus":
            continue
        if (a,b,"parent") in links and b!=resolve("Joseph@Mat.1.16"):
            continue
        add(a,b,"lineage",[v,w],"disputed" if people[b]["name"] in ("Joseph","Zerubbabel","Shealtiel","Cainan") else "cited",
            "Luke’s genealogy" if reverse else "Matthew’s genealogy")
    return chain

matthew = lineage(40001002,"Abraham Isaac Jacob Judah/Perez Hezron Ram/Amminadab Nahshon Salmon/Boaz Obed Jesse/David Solomon/Rehoboam Abijah Asa/Jehoshaphat Jehoram Uzziah/Jotham Ahaz Hezekiah/Manasseh Amon Josiah/Jehoiachin/Shealtiel Zerubbabel/Abiud Eliakim Azor/Zadok Achim Eliud/Eleazar Matthan Jacob/Joseph Jesus")
luke = lineage(42003023,"Jesus Joseph Heli/Matthat Levi Melchi Jannai Joseph/Mattathias Amos Nahum Esli Naggai/Maath Mattathias Semein Josech Joda/Joanan Rhesa Zerubbabel Shealtiel Neri/Melchi Addi Cosam Elmadam Er/Joshua Eliezer Jorim Matthat Levi/Simeon Judah Joseph Jonam Eliakim/Melea Menna Mattatha Nathan David/Jesse Obed Boaz Salmon Nahshon/Amminadab Ram Hezron Perez Judah/Jacob Isaac Abraham Terah Nahor/Serug Reu Peleg Eber Shelah/Cainan Arpachshad Shem Noah Lamech/Methuselah Enoch Jared Mahalalel Kenan/Enosh Seth Adam",True)

# Editorial overrides use qualified identity keys, never a best match by spelling.
for key in list(links):
    a,b,k = key
    if (a==resolve("Nahash@2Sa.17.25") or
        (b==resolve("Joseph@Mat.1.16") and k=="parent") or
        (a==resolve("Joseph@Mat.1.16") and k=="parent") or
        (a==resolve("Mary@Mat.1.16") and k=="parent" and b!=resolve("Jesus"))):
        del links[key]
    elif resolve("Jesus") in (a,b) and k=="sibling":
        links[key].update(status="disputed",refs=[40013055,41006003],note="Called brothers in the Gospels. The precise kinship is debated.")
    elif resolve("Sarah") in (a,b) and k=="sibling":
        del links[key]

def connect(a,b,kind,source,status="cited",note=""):
    add(resolve(a),resolve(b),kind,list(refs(source)),status,note)

jacob = "Israel@Gen.25.26"
mary = "Mary@Mat.1.16"
joseph = "Joseph@Mat.1.16"
people[resolve("Heli")]["bio"] = "Luke traces Joseph’s ancestry through Heli. Matthew names Jacob instead."
people[resolve("Nahash@2Sa.17.25")]["bio"] = "Named in Abigail’s family. The identity of this Nahash is debated."
people[resolve("Jacob@Mat.1.15")]["bio"] = "Matthew traces Joseph’s ancestry through Jacob. Luke names Heli instead."
people[resolve(mary)]["group"] = ""
people[resolve("Shealtiel@1Ch.3.17")]["bio"] = "Named in the royal line during the exile."
for a,b,source in [
    ("Adam","Eve","Gen.3.20"),("Abraham","Sarah","Gen.11.29"),("Abraham","Hagar","Gen.16.3"),
    ("Abraham","Keturah","Gen.25.1"),("Isaac","Rebekah","Gen.24.67"),
    (jacob,"Rachel","Gen.29.28"),(jacob,"Leah","Gen.29.23 Gen.29.25"),
    (jacob,"Bilhah","Gen.30.4"),(jacob,"Zilpah","Gen.30.9"),
    ("Ruth","Boaz","Rut.4.13"),("Ruth","Mahlon","Rut.4.10"),
    ("David","Bathsheba","2Sa.11.26 2Sa.11.27"),(mary,joseph,"Mat.1.16"),
    ("Zechariah@Luk.1.5","Elizabeth","Luk.1.5"),("Amram@Exo.6.18","Jochebed","Exo.6.20")]:
    connect(a,b,"partner",source)
for parents,kids,source in [
    ("Adam Eve","Cain","Gen.4.1"),("Adam Eve","Abel","Gen.4.1 Gen.4.2"),
    ("Adam Eve","Seth","Gen.4.25"),("Noah@Gen.5.29","Shem Ham@Gen.5.32 Japheth","Gen.5.32"),
    ("Terah","Abraham Nahor@Gen.11.26 Haran@Gen.11.26","Gen.11.27"),
    ("Haran@Gen.11.26","Lot","Gen.11.27"),("Abraham Sarah","Isaac","Gen.21.2 Gen.21.3"),
    ("Abraham Hagar","Ishmael@Gen.16.11","Gen.16.15"),("Bethuel","Rebekah","Gen.22.23"),
    ("Isaac Rebekah",jacob+" Esau","Gen.25.21 Gen.25.25 Gen.25.26"),
    ("Laban","Rachel Leah","Gen.29.16"),
    (jacob+" Leah","Reuben Simeon@Gen.29.33 Levi@Gen.29.34 Judah@Gen.29.35 Issachar@Gen.30.18 Zebulun","Gen.35.23"),
    (jacob+" Rachel","Joseph@Gen.30.24 Benjamin@Gen.35.18","Gen.35.24"),
    (jacob+" Bilhah","Dan Naphtali","Gen.35.25"),(jacob+" Zilpah","Gad@Gen.30.11 Asher","Gen.35.26"),
    (jacob+" Leah","Dinah","Gen.30.21 Gen.34.1"),
    ("Judah@Gen.29.35 Tamar@Gen.38.6","Perez Zerah@Gen.38.30","Mat.1.3"),
    ("Amram@Exo.6.18 Jochebed","Moses Aaron Miriam@Exo.15.20","Num.26.59"),
    ("Boaz Ruth","Obed@Rut.4.17","Mat.1.5"),("Obed@Rut.4.17","Jesse","Rut.4.22"),
    ("Jesse","David","Rut.4.22"),("David Bathsheba","Solomon","2Sa.12.24"),
    (mary,"Jesus","Mat.1.16"),("Elizabeth Zechariah@Luk.1.5","John@Mat.3.1","Luk.1.13 Luk.1.63"),
    ("Eunice","Timothy","2Ti.1.5")]:
    for a in parents.split():
        for b in kids.split():
            connect(a,b,"parent",source)
connect("Terah","Sarah","parent","Gen.11.27 Gen.20.12","inferred","Based on Abraham’s account of their shared father.")
connect("Abraham","Sarah","half-sibling","Gen.20.12","cited","Abraham describes Sarah as his half-sister.")
connect("Abraham","Lot","uncle","Gen.14.12")
connect("Laban",jacob,"uncle","Gen.29.10")
connect("Rachel","Leah","sibling","Gen.29.16")
connect(jacob,"Esau","sibling","Gen.25.24 Gen.25.26")
connect("Ruth","Naomi","in-law","Rut.1.22")
connect("Mark","Barnabas","cousin","Col.4.10")
connect("Peter","Andrew","sibling","Mat.4.18")
connect(mary,"Elizabeth","relative","Luk.1.36","cited","The degree of kinship is unspecified.")
connect("Lois","Timothy","grandparent","2Ti.1.5")
connect("Mordecai@Est.2.5","Esther","cousin","Est.2.7")
connect("Mordecai@Est.2.5","Esther","adoption","Est.2.7 Est.2.15")
connect("Abihail@Est.2.15","Esther","parent","Est.2.15")
connect("Zebedee","James@Mat.4.21","parent","Mat.4.21")
connect("Zebedee","John@Mat.4.21","parent","Mat.4.21")
connect("James@Mat.4.21","John@Mat.4.21","sibling","Mat.4.21")
connect("Moses","Zipporah","partner","Exo.2.21")
connect("Hannah","Elkanah@1Sa.1.1","partner","1Sa.1.1 1Sa.1.2")
connect("Saul@1Sa.9.2","Jonathan@1Sa.13.2","parent","1Sa.14.49")
connect("Jonathan@1Sa.13.2","Mephibosheth@2Sa.4.4","parent","2Sa.4.4")
connect("Joseph@Gen.30.24","Asenath","partner","Gen.41.45")
connect("Aaron","Moses","sibling","Exo.4.14")
connect("Aaron","Miriam@Exo.15.20","sibling","Exo.15.20")
connect("Moses","Miriam@Exo.15.20","sibling","Num.26.59")
for parents,kids,source in [
    ("Moses Zipporah","Gershom@Exo.2.22 Eliezer@Exo.18.4","Exo.18.2 Exo.18.3 Exo.18.4"),
    ("Elkanah@1Sa.1.1 Hannah","Samuel","1Sa.1.19 1Sa.1.20"),
    ("Joseph@Gen.30.24 Asenath","Manasseh@Gen.41.51 Ephraim@Gen.41.52","Gen.41.50 Gen.41.51 Gen.41.52"),
    ("Abraham Keturah","Zimran Jokshan Medan Midian@Gen.25.2 Ishbak Shuah@Gen.25.2","Gen.25.1 Gen.25.2")]:
    for a in parents.split():
        for b in kids.split():
            connect(a,b,"parent",source)
connect("daughter_of_Pharaoh@Exo.2.5","Moses","adoption","Exo.2.10")
connect(joseph,"Jesus","household","Mat.1.16 Mat.1.25 Luk.3.23","cited","Joseph raised Jesus. Luke qualifies the fatherhood attributed to him.")
connect("Jacob@Mat.1.15",joseph,"lineage","Mat.1.16","disputed","Matthew lists Jacob. Luke lists Heli.")
connect("Heli",joseph,"lineage","Luk.3.23","disputed","Luke lists Heli. Matthew lists Jacob.")
for key,edge in links.items():
    if edge["kind"]=="parent" and people[edge["b"]]["name"] in ("Shealtiel","Zerubbabel","Cainan"):
        edge.update(status="disputed",note="Compare the different genealogical traditions.")
    if edge["kind"]=="parent" and people[edge["a"]]["name"]=="Shealtiel" and people[edge["b"]]["name"]=="Zerubbabel":
        edge.update(status="disputed")
for chain in (matthew,luke):
    for (a,v),(b,w) in zip(chain,chain[1:]):
        if chain is luke:
            a,b=b,a
        if (a,b,"parent") in links:
            edge=links[a,b,"parent"]
            if edge["status"]=="context":
                edge.update(status="cited",refs=sorted({v,w}),note="Genealogical link. Generations may be omitted.")

# Parent pairs do not establish marriage. Keep this distinction even for royal households.
parents = defaultdict(list)
for edge in links.values():
    if edge["kind"]=="parent" and edge["status"]!="disputed":
        parents[edge["b"]].append(edge)
for child,pair in parents.items():
    if len(pair)!=2:
        continue
    x,y=pair
    a,b=sorted([x["a"],y["a"]])
    if (a,b,"partner") not in links and fields[b][0].split("=")[0] in fields[a][4]:
        add(a,b,"co-parent",x["refs"]+y["refs"],"inferred","Shared child in STEP · "+people[child]["name"])

# Mark collective uses, which STEP also indexes under the eponymous ancestor.
for p in people:
    if p["key"].startswith(("Israel@Gen.","Judah@Gen.","Benjamin@Gen.","Levi@Gen.","Ephraim@Gen.","Manasseh@Gen.","Dan@Gen.","Asher@Gen.","Naphtali@Gen.","Gad@Gen.","Reuben@Gen.","Simeon@Gen.","Issachar@Gen.","Zebulun@Gen.")):
        p["collective"]=True
portraits = "Adam Eve Noah@Gen.5.29 Abraham Sarah Isaac Rebekah Israel@Gen.25.26 Leah Rachel Joseph@Gen.30.24 Moses David Solomon Mary@Mat.1.16 Jesus"
for n,key in enumerate(portraits.split()):
    people[resolve(key)]["portrait"]=n
for v,forms in names.items():
    for form,ids in forms.items():
        assert all(v in verses[i] for i in ids)

out = Path("public/people")
out.mkdir(parents=True, exist_ok=True)
def write(name, value):
    data = json.dumps(value, ensure_ascii=False, separators=(",",":")).encode()
    (out/(name+".json.gz")).write_bytes(gzip.compress(data, mtime=0))

# Import via an explicit path because the documented command uses Python -I.
import runpy
runpy.run_path("tools/enrich_people.py")["enrich"](people, raw, refs)
write("record",dict(people=people,links=list(links.values()),matthew=matthew,luke=luke))
write("names",{v:[[form,sorted(ids)] for form,ids in row.items()] for v,row in names.items()})
print(len(people),"records,",len(names),"indexed verses,",len(links),"links",Counter(e["status"] for e in links.values()))
