"""Pin a complete word/number match between a government PDF and an article edition.
Punctuation is not proof of identity. Citations always copy the selected HTML edition verbatim.
"""

import csv
import hashlib
import itertools
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from pathlib import Path

from retrieve import read_db

CIVIL_PDF = "4dacf6a1f9fe56c46ef21d0cf1bfd1e86388d8fb56f9f346fff6aa3c1ba5310c"
GOV = "https://eta.gov.eg/sites/default/files/2024-10/law-131-1948.pdf"
HEADER = re.compile(r"مادة\s*(?:\(1\)\s*)?[-–]\s*(\d+)")


def words(s):
    return re.findall(r"\w+", unicodedata.normalize("NFKC", s))


def compare(root):
    pdf = root / "sources/civil.pdf"
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != CIVIL_PDF:
        raise ValueError("PDF edition")
    pages = (
        subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"])
        .decode()
        .split("\f")
    )
    clean = [
        " ".join(
            "".join(
                c
                for c in unicodedata.normalize("NFKC", p)
                if unicodedata.category(c) != "Cf"
            ).split()
        )
        for p in pages
    ]
    text = "\f".join(clean)
    heads = list(HEADER.finditer(text))
    count = Counter(h[1] for h in heads)
    parts = {}
    for a, b in itertools.pairwise(heads):
        if count[a[1]] != 1 or int(b[1]) != int(a[1]) + 1:
            continue
        parts[a[1]] = (
            text[a.end() : b.start()].strip(),
            text.count("\f", 0, a.start()) + 1,
        )
    history = {}
    with (root / "history.csv").open(encoding="utf-8-sig") as stream:
        for edition, n, status, link in csv.reader(stream):
            if edition == "civil":
                history[n] = (
                    (status, link) if n not in history else ("تكرار في الفهرس", "")
                )
    versions = []
    with (
        read_db(root) as db,
        (root / "reconciliation.csv").open("w", encoding="utf-8-sig") as f,
    ):
        out = csv.writer(f)
        out.writerow(
            [
                "المادة",
                "حالة الفهرس المساند",
                "نتيجة المقارنة",
                "النسخة المنقول عنها",
                "المقابلة",
                "سجل السريان",
            ]
        )
        for r in db.execute("select * from part where edition='civil' order by rowid"):
            n = r["item"]
            status, link = history.get(n, ("", ""))
            body, page = parts.get(n, ("", 0))
            proof = GOV + "#page=" + str(page) if page else ""
            reason = "تطابق الكلمات والأرقام"
            if status != "سارية منذ الإصدار":
                reason = "تاريخ أو تعديل غير محسوم"
            elif not page:
                reason = "تعذر عزل حدود المادة"
            elif words(r["body"].removeprefix("(1)")) != words(body):
                reason = "تحتاج مقابلة يدوية"
            elif re.search(r"ملغا|ملغي|ألغيت|حذف", body):
                reason = "إشارة إلى إلغاء"
            elif n in {"202", "465", "481", "654", "1055"}:
                reason = "تطابق مع عنوان ملحق بالمادة"
            elif n in {"158", "208", "218", "461"}:
                reason = "تطابق مع اشتباه في لفظ النص"
            else:
                versions.append(
                    dict(
                        edition="civil",
                        article=n,
                        digest=r["digest"],
                        proof=proof,
                        history=link,
                        until="2026-12-14",
                        **{"from": "1949-10-15"},
                    )
                )
            out.writerow([n, status, reason, r["link"], proof, link])
    (root / "versions.json").write_text(
        json.dumps(versions, ensure_ascii=False, indent=2)
    )
    print("matched", len(versions))


if __name__ == "__main__":
    compare(Path(sys.argv[1]))
