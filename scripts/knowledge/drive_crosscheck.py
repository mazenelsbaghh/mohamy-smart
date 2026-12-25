"""Locate amendment references without treating every mention as a source of law."""

import re
import sys
from pathlib import Path

from drive_review import normalize
from register_search import read
from timeline import save


def compare(w):
    keys = {(r[0], r[1]) for r in read(w, "conflicts.csv")}
    found = []
    for id, name, url, pages, size, ocr, digest in read(w, "drive.csv"):
        raw = (w / "text" / (id + ".txt")).read_text()
        seen = set()
        for page, t in enumerate(raw.split("\f"), 1):
            body = normalize(t).replace("ی", "ي")
            for m in re.finditer(
                r"(?<!\d)(\d{1,3})\s*\)?\s*(?:لسنه|سنه|لس)\s*\(?(\d{4})(?!\d)", body
            ):
                if m.groups() not in keys or m.groups() in seen:
                    continue
                seen.add(m.groups())
                segment = body[max(m.start() - 55, 0) : m.end() + 100]
                found.append(
                    [*m.groups(), name, url, page if pages else "", segment, digest]
                )
    save(
        w,
        "internal-mentions.csv",
        ["رقم", "سنة", "الملف", "رابط", "صفحة", "للمراجعة", "البصمة"],
        found,
    )
    print(len(found), len({tuple(r[:2]) for r in found}))


if __name__ == "__main__":
    compare(Path(sys.argv[1]))
