"""Pick from a public legal blog's feed index the Egyptian rulings the library does not hold yet.

blog_index.py <feed folder> <library root>   writes blog-list.json: court, number, year, day, title, post id, address
"""

import glob
import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

from articles import DIGITS

TITLE = re.compile(r"^\s*(?:الطعن(?:ان|ين)?|الطعون|القضي[ةه]|الدعوى|طعن)\s*(?:رقم|رقما|أرقام)?\s*(\d+)(.*?)(?:لسن[ةه]|لسنوات)\s*(\d{1,2})\b(.*)$")
DAY = re.compile(r"(\d{1,2})\s*[/\-]\s*(\d{1,2})\s*[/\-]\s*(\d{4})")
FOREIGN = re.compile("تمييز|دبي|ظبي|الاتحادي|الشارقة|الكويت|رأس الخيمة|قطر|عمان|البحرين|اتحادية")
CIVIL, CRIMINAL = {"نقض مدني", "نقض تجاري", "نقض عمال"}, {"نقض جزائي", "نقض جنائي"}


def court(title, labels):
    if FOREIGN.search(title) or any("مارات" in x for x in labels):
        return None, None
    if re.search("دستوري", title):
        return "الدستورية العليا", None
    if re.search("[إا]داري[ةه]\\s+(?:ال)?عليا|الإدارية العليا", title):
        return "الإدارية العليا", None
    if labels & CIVIL and not labels & CRIMINAL:
        return "النقض", "مدني"
    if labels & CRIMINAL and not labels & CIVIL:
        return "النقض", "جنائي"
    # Early posts carry both labels. The technical office volume or the title may still name the chamber.
    if re.search("جنائي|جنح|جنايات", title):
        return "النقض", "جنائي"
    if re.search("مدني|تجاري|عمال|أحوال شخصية", title):
        return "النقض", "مدني"
    return "النقض", None


def entries(folder):
    seen = {}
    for name in glob.glob(str(folder / "*.json")):
        for e in json.loads(Path(name).read_text())["feed"].get("entry", []):
            seen[e["id"]["$t"].rsplit("-", 1)[1]] = e
    return seen


if __name__ == "__main__":
    folder, root = Path(sys.argv[1]), Path(sys.argv[2])
    held = {(a, y) for a, y in sqlite3.connect(root / "rulings.db").execute("select appeal,year from hearing where eid<1000000")}
    rows, stats, seen = [], Counter(), set()
    for post, e in sorted(entries(folder).items(), key=lambda x: x[1]["published"]["$t"], reverse=True):
        title = " ".join(e["title"]["$t"].translate(DIGITS).split())
        m = TITLE.match(title)
        if not m:
            continue
        name, branch = court(title, {c["term"] for c in e.get("category", [])})
        day = DAY.search(m[4])
        if not name or not day or not (1 <= int(day[2]) <= 12 and 1 <= int(day[1]) <= 31 and 1925 <= int(day[3]) <= 2026):
            stats["skipped"] += 1
            continue
        number, year = int(m[1]), int(m[3])
        key = (name, number, year, f"{day[3]}-{int(day[2]):02}-{int(day[1]):02}")
        if key in seen:
            continue
        seen.add(key)
        if name == "النقض" and (number, year) in held:
            stats["held"] += 1
            continue
        link = next(x["href"] for x in e["link"] if x["rel"] == "alternate")
        rows.append({"court": name, "branch": branch, "number": number, "year": year, "day": key[3], "title": title, "post": post, "url": link})
        stats[name, branch] += 1
    (root / "blog-list.json").write_text(json.dumps(rows, ensure_ascii=False, indent=0))
    print(dict(stats))
    print(sorted(Counter(r["day"][:3] + "0" for r in rows if r["court"] == "النقض").items()))
