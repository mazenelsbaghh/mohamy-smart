"""Index public materials selected in Drive using text layers and locally saved OCR."""

import hashlib
import json
import sys
import unicodedata
from pathlib import Path

from drive_cases import DAY, PAIR, day
from drive_review import content, normalize, ocr
from timeline import save


def scan(t):
    sel = json.loads((t / "selected.json").read_text())
    tasks = json.loads((t / "targets.json").read_text())
    cases = {tuple(k.split("-", 2)): i for i, k, _, _ in tasks["cases"]}
    laws = {(n, y): i for i, n, y, *_ in tasks["laws"]}
    pairs = {k[:2] for k in cases} | set(laws)
    days = {k[2] for k in cases}
    records = []
    hits = []
    for f in sorted((t / "drive").iterdir()):
        x = sel[f.stem]
        if f.stat().st_size != int(x["size"]):
            raise ValueError(f)
        pages = content(t, x, f)
        sha = hashlib.sha256(f.read_bytes()).hexdigest()
        count = 0
        for n, s in enumerate(pages, 1):
            if f.suffix == ".pdf" and len(s.strip()) < 90:
                s = ocr(t, f, n)
                count += 1
            text = normalize(
                "".join(
                    c
                    for c in unicodedata.normalize("NFKC", s)
                    if unicodedata.category(c) != "Cf"
                )
            )
            for m in PAIR.finditer(text):
                k = tuple(str(int(z)) for z in m.groups())
                if k not in pairs:
                    continue
                part = text[max(0, m.start() - 80) : m.end() + 135]
                hits.append([f.stem, n, "pair", *k, part])
            for m in DAY.finditer(text):
                if day(m) in days:
                    hits.append(
                        [
                            f.stem,
                            n,
                            "date",
                            day(m),
                            "",
                            text[max(0, m.start() - 80) : m.end() + 110],
                        ]
                    )
        records.append([x["id"], x["name"], x["url"], len(pages), count, sha, f.name])
    save(
        t,
        "volumes.csv",
        [
            "الملف",
            "الاسم",
            "الرابط",
            "الصفحات أو وحدات النص",
            "صفحات القراءة الآلية",
            "بصمة",
            "النسخة المحلية",
        ],
        records,
    )
    save(t, "hits.csv", ["file", "page", "kind", "n", "y", "text"], hits)
    print(
        len(records), len(hits), sum(r[3] for r in records), sum(r[4] for r in records)
    )


if __name__ == "__main__":
    scan(Path(sys.argv[1]))
