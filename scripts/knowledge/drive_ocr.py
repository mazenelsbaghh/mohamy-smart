"""OCR only scanned statutes whose text is not held elsewhere. Books and duplicate files are skipped."""

import json
import re
import sqlite3
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from drive_laws import keys
from drive_text import ocr

BOOK = re.compile(r"سقوط_|عدم_فعالية|والجزاء|عناصر_التنفيذ|نظريه|تسبيب|دور قانون|جريمة-|السعيد|التقنين|الشركات التجارية في|الالتزامات|المرصفاوي|[اأ]سئلة|سؤال|لائحة المخازن|لائحة جزاءات")


def wanted(root, library):
    db = sqlite3.connect(library.resolve().as_uri() + "?mode=ro", uri=True)
    held = {(n, y) for n, y in db.execute("select number,year from edition where id not like 'mks-%' and (select count(*) from part where edition=edition.id)>4")}
    rows = json.loads((root / "drive.json").read_text())
    data = {}
    for r in rows:
        f = root / "text" / (r["id"] + ".json")
        if f.exists():
            data[r["id"]] = json.loads(f.read_text())
    typed = {k for r in rows if data.get(r["id"], {}).get("text") for k in keys(r["name"])}
    seen = set()
    for r in rows:
        d = data.get(r["id"])
        if not d or d["method"] != "ocr-skipped" or d["sha"] in seen or BOOK.search(r["name"]):
            continue
        seen.add(d["sha"])
        first = keys(r["name"])[:1]
        if "لائح" not in r["name"] and "لتنفيذية" not in r["name"] and "تعديل" not in r["name"] and first and (first[0] in held or first[0] in typed):
            continue
        yield r, d


if __name__ == "__main__":
    root, library = map(Path, sys.argv[1:3])
    todo = list(wanted(root, library))
    print(len(todo), "files", sum(d["pages"] for _, d in todo), "pages", flush=True)
    if "--dry" in sys.argv:
        sys.exit()
    (root / "ocr").mkdir(exist_ok=True)

    def page(job):
        r, n = job
        out = root / "ocr" / f"{r['id']}-{n}.txt"
        if not out.exists():
            try:
                out.write_text(ocr(root / "drive" / r["id"], n))
            except Exception as e:
                print("page failed", r["name"][:50], n, type(e).__name__, flush=True)

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(page, [(r, n) for r, d in sorted(todo, key=lambda x: x[1]["pages"]) for n in range(1, d["pages"] + 1)]))
    print("done", flush=True)
