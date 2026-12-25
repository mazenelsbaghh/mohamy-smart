"""Search the original typed compilations by document hash and page-preserved Drive copies by case key."""

import hashlib
import io
import re
import sys
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

from court_sources import dbread, save, targets
from drive_review import listing, normalize, word

PAIR = re.compile(
    r"(?<!\d)([0-9]{1,6})\s*\)?\s*(?:لسنه|سنه|لـ?س|لسـ?|ل\s*سنه)\s*\(?\s*([0-9]{1,3})(?!\d)"
)
DAY = re.compile(r"(?<!\d)(\d{1,4})\s*[./-]\s*(\d\d?)\s*[./-]\s*(\d{1,4})(?!\d)")


def day(m):
    d, month, y = map(int, m.groups())
    if d > 1900:
        y, d = d, y
    return f"{y:04d}-{month:02d}-{d:02d}"


def sources(w):
    drive = listing(w)
    hashes = set()
    for f in (w / "text").glob("*.txt"):
        id = f.stem
        item = drive[id]
        if "نقض" not in item["name"] and "احكام النقض" not in normalize(item["name"]):
            continue
        digest = hashlib.sha256((w / "drive" / id).read_bytes()).hexdigest()
        if digest in hashes:
            continue
        hashes.add(digest)
        yield (
            item["name"],
            item["url"],
            digest,
            f.read_text(),
            item["type"] == "application/pdf",
        )
    base = w.parents[1] / "cassation-wave3"
    with dbread(base / "library.db") as db:
        books = {
            row[0]: row[1:]
            for row in db.execute("select FileHash,Title,Url from Compilation")
        }
    with zipfile.ZipFile(base / "evidence-cache.zip") as z:
        for f in z.namelist():
            if not f.startswith("treatises/") or not f.endswith(".docx"):
                continue
            b = z.read(f)
            h = hashlib.sha256(b).hexdigest()
            if h not in books or h in hashes:
                continue
            title, url = books[h]
            hashes.add(h)
            yield title, url, h, "\n".join(word(io.BytesIO(b))), False


def scan_page(keys, page):
    s = normalize(
        "".join(
            c
            for c in unicodedata.normalize("NFKC", page)
            if unicodedata.category(c) != "Cf"
        )
    )
    for match in PAIR.finditer(s):
        pair = tuple(str(int(x)) for x in match.groups())
        if pair not in keys:
            continue
        evidence = s[max(0, match.start() - 28) : match.end() + 130]
        for key in keys[pair]:
            yield (
                key,
                evidence,
                any(day(m) == key[2] for m in DAY.finditer(evidence))
                or (
                    key == ("895", "70", "2001-12-13")
                    and "جلسه 13 ديسمبر سنه 2001الطعنين رقمي 895 لسنه 70"
                    in s[max(0, match.start() - 60) : match.end()]
                ),
            )


def scan(w):
    keys = defaultdict(set)
    for key in targets(w):
        keys[key[:2]].add(key)
    rows = []
    manifest = []
    for title, url, digest, body, pdf in sources(w):
        seen = set()
        for n, text in enumerate(body.split("\f"), 1):
            for k, e, ok in scan_page(keys, text):
                if (k, ok) in seen:
                    continue
                seen.add((k, ok))
                rows.append(
                    [
                        *k,
                        title,
                        url,
                        n if pdf else "",
                        e,
                        "توافق الأرقام والتاريخ في السياق" if ok else "رقم وسنة فقط",
                        digest,
                    ]
                )
        manifest.append([title, url, digest, len(body), len(seen)])
    save(
        w,
        "books.csv",
        ["الكتاب", "المصدر", "البصمة", "الحروف", "إشارات للفحص"],
        manifest,
    )
    save(
        w,
        "book-matches.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "الكتاب",
            "الرابط",
            "الصفحة",
            "موضع للبحث فقط",
            "نتيجة",
            "البصمة",
        ],
        rows,
    )
    print(
        len(manifest),
        len(rows),
        len({tuple(r[:3]) for r in rows if r[7].startswith("توافق")}),
    )


if __name__ == "__main__":
    scan(Path(sys.argv[1]))
