"""Attach source historical setting and editorial event summaries by exact identity."""
from pathlib import Path
import re

def enrich(people, raw, refs):
    settings = {}
    for block in re.split(r'(?m)^\$=+ *', raw):
        if block.startswith("PERSON(s)"):
            f = block.splitlines()[1].split("\t")
            settings[f[0].split("=")[0]] = f[1]
    index = {p["key"]: p for p in people}
    for p in people:
        p["setting"] = settings[p["key"]]
        p.pop("events", None)
    for row in Path("tools/people-notes.tsv").read_text().splitlines():
        if not row or row.startswith("#"):
            continue
        key, anchors, summary = row.split("\t")
        citations = list(refs(anchors))
        assert len(citations) == len(anchors.split()), (key,anchors)
        index[key].setdefault("events", []).append([summary,citations])
