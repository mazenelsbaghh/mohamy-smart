"""Verify catalogue identities on PDF first pages. OCR output is research evidence only."""

import hashlib
import re
import subprocess
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from timeline import MONTHS, docs, judgment, norm, save


def line(text):
    text = unicodedata.normalize("NFKC", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Cf")
    return " ".join(norm(text).split())


def has_numbers(text, n, y):
    return bool(
        re.search(
            rf"الطعن\s*(?:المقيد\s*)?(?:برقم|رقم)?\s*[(]?\s*{n}\s*[)]?\s*لسن[هة]\s*[(]?\s*{y}(?!\d)",
            line(text),
        )
    )


def has_date(text, day):
    d = date.fromisoformat(day)
    month = norm(MONTHS[d.month - 1])
    return bool(
        re.search(
            rf"(?<!\d)0?{d.day}\s*(?:من\s*)?{month}\s*(?:سنه|عام)?\s*{d.year}(?!\d)|(?<!\d)0?{d.day}\s*/\s*0?{d.month}\s*/\s*{d.year}(?!\d)",
            line(text),
        )
    )


def first_page(v, p):
    out = v / "ocr" / f"{p.stem}.txt"
    if not out.exists():
        image = subprocess.run(
            [
                "pdftoppm",
                "-scale-to",
                "1750",
                "-gray",
                "-singlefile",
                "-f",
                "1",
                "-l",
                "1",
                str(p),
            ],
            capture_output=True,
            timeout=28,
            check=True,
        )
        ocr = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "ara+eng", "--psm", "6"],
            input=image.stdout,
            capture_output=True,
            timeout=48,
            check=True,
        )
        out.write_bytes(ocr.stdout)
    return out.read_text()


def inspect(v, r):
    n, y, day = judgment(r)
    p = v / "copies" / (r["id"] + ".pdf")
    text = v / "text" / (r["id"] + ".txt")
    if not p.exists() or not text.exists():
        return None
    raw = text.read_text().split("\f")[0]
    mode = "نص ملف الناشر"
    if not (has_numbers(raw, n, y) and has_date(raw, day)):
        mode = "قراءة آلية للصورة"
        try:
            raw = first_page(v, p)
        except subprocess.SubprocessError:
            return [n, y, day, r["url"], "خطأ قراءة", "", "", "", ""]
    return [
        n,
        y,
        day,
        r["url"],
        mode,
        int(has_numbers(raw, n, y)),
        int(has_date(raw, day)),
        hashlib.sha256(p.read_bytes()).hexdigest(),
        r["id"],
    ]


def check(v):
    (v / "ocr").mkdir(exist_ok=True)
    rows = [r for r in docs(v) if judgment(r)]
    with ThreadPoolExecutor(2) as pool:
        results = [r for r in pool.map(lambda r: inspect(v, r), rows) if r]
    save(
        v,
        "identities.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "المرجع",
            "الطريقة",
            "تطابق الرقم والسنة",
            "تطابق الجلسة",
            "بصمة الملف",
            "المعرف",
        ],
        results,
    )
    print(len(results), sum(1 for r in results if r[5] == r[6] == 1))


if __name__ == "__main__":
    check(Path(sys.argv[1]))
