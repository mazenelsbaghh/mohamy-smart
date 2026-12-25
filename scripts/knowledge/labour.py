"""Compare whole numbered articles with the promulgated text. Preserve differing wording for review."""

import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

from timeline import dbread, save

PDF = "82ed32d4f4a7076f802be2f8"


def extract(raw):
    t = unicodedata.normalize("NFKC", raw).translate(
        str.maketrans("یک٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "يك01234567890123456789")
    )
    t = "".join(
        c for c in t if unicodedata.category(c) not in ("Cf", "Co") and c != "ـ"
    )
    t = "\f".join(
        re.sub(r"(?m)^.*الجريدة الرسمية.*2025.*$", "", page) for page in t.split("\f")
    )
    header = re.compile(r"(?m)^[ \t]*مادة[ ():ـ]*(\d{1,3})[ ():ـ]*$")
    markers = list(header.finditer(t))
    d = {}
    for i, h in enumerate(markers[:-1]):
        following = markers[i + 1]
        if int(following[1]) != int(h[1]) + 1:
            continue
        body = " ".join(t[h.end() : following.start()].split())
        if h[1] in d:
            raise ValueError("Duplicate article number")
        d[h[1]] = (body, t.count("\f", 0, h.start()) + 1)
    return d


def words(s):
    return re.findall(r"\w+", unicodedata.normalize("NFKC", s))


def compare(v):
    f = v / "copies" / (PDF + ".pdf")
    govt = v / "copies" / "labour-sis.pdf"
    if (
        hashlib.sha256(govt.read_bytes()).hexdigest() != GOV_HASH
        or hashlib.sha256(f.read_bytes()).hexdigest() != PUBLISHER_HASH
    ):
        raise ValueError("Unexpected labour law edition")
    raw = subprocess.check_output(["pdftotext", "-layout", str(govt), "-"]).decode()
    if raw != subprocess.check_output(["pdftotext", "-layout", str(f), "-"]).decode():
        raise ValueError("Publisher and government copies differ")
    d = extract(raw)
    with dbread(v.parent / "laws.db") as db:
        items = list(
            db.execute(
                "select item,body,link,digest from part where edition='labour' order by cast(item as int)"
            )
        )
    notes = []
    passed = []
    for item, body, link, digest in items:
        text, n = d.get(item, ("", 0))
        state = "حدود غير مؤكدة" if not n else "تحتاج مقابلة"
        if (
            n
            and words(body) == words(text)
            and not re.search(r"الفصل |الباب |الكتاب |ملغاة|ملغى|\d{4}الجريدة", text)
        ):
            state = "تطابق الكلمات والأرقام"
            passed.append([item, n, digest, body])
        notes.append([item, n, state, link])
    save(v, "labour.csv", ["مادة", "صفحة الملف", "المقابلة", "الرابط"], notes)
    print("sha", hashlib.sha256(f.read_bytes()).hexdigest(), len(d), len(passed))
    return passed


GOV_HASH = "e14a24d896ddd91dd5033cb11c49d37e460b45c3cd2e8a056d5e1648a0ead3f5"
PUBLISHER_HASH = "c5ee0aa8c133da2d28def91bf672a545f2fa7955dae9dab5ed82222d690d9ea6"
GOV = "https://hrightsstudies.sis.gov.eg/media/29365/قانون-العمل.pdf"
HISTORY = "https://manshurat.org/content/qnwn-lml-ljdyd-rqm-14-lsn-2025"


def publish(v):
    items = compare(v)
    data = [
        dict(
            edition="labour",
            article=n,
            digest=d,
            proof=GOV + "#page=" + str(page),
            history=HISTORY,
            until="2026-12-14",
            **{"from": "2025-10-01" if 176 <= int(n) <= 187 else "2025-09-01"},
        )
        for n, page, d, _ in items
    ]
    (v / "labour-versions.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=2)
    )
    return items


if __name__ == "__main__":
    v = Path(sys.argv[1])
    entries = publish(v)
    print(" ".join(x[0] for x in entries))
