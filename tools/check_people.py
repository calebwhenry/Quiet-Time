"""Check the shipped assets against the app inventory, without credentials."""
from collections import Counter
import gzip
import json
from pathlib import Path

def load(name):
    with gzip.open("public/people/"+name+".json.gz") as f:
        return json.load(f)

s = json.loads(Path("src/data/structure.json").read_text())
valid = {b*1000000+c*1000+v for b,book in enumerate(s["chapters"],1)
         for c,n in enumerate(book,1) for v in range(1,n+1)} - set(s["omitted"])
data, names = load("record"), load("names")
people = data["people"]
layout, regions = data["layout"], data["regions"]
assert len(people) == len(layout) == len({(x,y) for x,y,z in layout})
assert Counter(z for x,y,z in layout) == {i:r[3] for i,r in enumerate(regions)}
assert all(isinstance(v,int) for row in layout for v in row)
assert all(layout[e["a"]][2] == layout[e["b"]][2] for e in data["links"])
assert len(set(p["key"] for p in people)) == len(people) > 3000
assert sorted(p["portrait"] for p in people if "portrait" in p) == list(range(16))
for p in people:
    assert p["setting"]
    for summary,refs in p.get("events",[]):
        assert summary and refs and set(refs) <= valid
    assert p["name"] and p["bio"] and p["verses"] and set(p["verses"]) <= valid
for v, pairs in names.items():
    for form,ids in pairs:
        assert form and ids and all(int(v) in people[i]["verses"] for i in ids)
links = data["links"]
seen = set()
for edge in links:
    a,b,k = edge["a"],edge["b"],edge["kind"]
    assert 0 <= a < len(people) and 0 <= b < len(people) and a != b
    assert edge["refs"] and set(edge["refs"]) <= valid
    assert (a,b,k) not in seen
    seen.add((a,b,k))
def identify(v,name):
    ids = dict(names[str(v)])[name]
    assert len(ids)==1
    return ids[0]

assert identify(1025026,"Jacob") != identify(40001016,"Jacob")
assert identify(1011026,"Abram") == identify(1021003,"Abraham")
assert identify(40001016,"Joseph") != identify(1030024,"Joseph")
joseph = identify(40001016,"Joseph")
assert {people[l["a"]]["name"] for l in links if l["b"]==joseph and l["status"]=="disputed"} == {"Jacob","Heli"}
assert (joseph, identify(40001016,"Jesus"),"parent") not in seen
assert (identify(42003023,"Heli"),identify(40001016,"Mary"),"parent") not in seen
for chain in (data["matthew"],data["luke"][::-1]):
    for i,v in chain:
        assert v in people[i]["verses"]
    for (a,_),(b,_) in zip(chain,chain[1:]):
        assert any((a,b,k) in seen for k in ["parent","ancestor","lineage","household"])
print(len(people),"records,",len(names),"indexed verses,",len(links),"links",Counter(e["status"] for e in links))
