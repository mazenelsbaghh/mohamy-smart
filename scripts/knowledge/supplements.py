"""Cross-check extra publisher links for the unresolved portion of the snapshot."""

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from court_sources import BLOG, download, safe, targets
from drive_review import normalize
from timeline import save


def candidates(w):
    extra = json.loads((w / "search/lastCases.json").read_text())
    keys = targets(w)
    for n, y, day in keys:
        k = f"{n}-{y}-{day}"
        f = w / "search" / f"case{k}.json"
        found = extra.get(k, []) + (json.loads(f.read_text()) if f.exists() else [])
        first = json.loads((w / "court-search" / (k + ".json")).read_text())
        found += [[r["title"], r["url"]] for r in first["results"]]
        used = set()
        for t, u, *_ in found:
            u = safe(u) or u
            if u in used:
                continue
            used.add(u)
            t = normalize(t)
            if not re.search(rf"(?<!\d)0*{n} لسنه {y}(?!\d)", t):
                continue
            m = re.search(r"جلسه\s*(\d+)\s*/\s*(\d+)\s*/\s*(\d{4})", t)
            if not m:
                continue
            dt = f"{m[3]}-{int(m[2]):02d}-{int(m[1]):02d}"
            if (
                re.fullmatch(r"https://lawhub.info/eg-j/\?p=\d+", u)
                or (safe(u) and urlsplit(u).hostname == BLOG)
                or u.startswith("https://www.eastlaws.com/")
            ):
                yield [k, dt, u, dt == day]


def run(w):
    links = list(candidates(w))
    save(
        w,
        "additional.csv",
        ["المفتاح", "الجلسة لدى الناشر الآخر", "المرجع", "متساويان"],
        links,
    )
    for host in [BLOG]:
        urls = [u for k, dt, u, same in links if urlsplit(u).hostname == host]
        print(host, len(urls), flush=True)
        download(w, urls)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
