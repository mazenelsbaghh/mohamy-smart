"""Inspect every page of a supplied court PDF. OCR is kept separate from publication text."""

import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from scan_pages import render
from sources import MONTHS, normal

FACT = re.compile(
    r"الوقا[يئ]ع|الواقع[ةه]حسبما|تتحص[لـ]|تتلخص|اتهمتالنياب|رفعتالنياب|اقام[ت]?الدعوي"
)
COURT_MARK = re.compile(
    r"المحكم[ةه]بعد|بعدا[ال][لا]?طلا?ع|حيثانالطعن|بعدسماعالتقرير|وحيثانالطعن|بعدمطالعة|وحيثانحاصل"
)
ORDER = re.compile(
    r"(?:ف?لهذهالاسباب|لذلك|فلهذهاالسباب|ومنثم|لماتقدم|لماسلف)[،.:؛-]*(?:(?:اولا|ثانيا)[،.:؛-]*)?(?:(?:ف?حكمت|نقضت|قضت|قررت|تقضي|رفضت|قبلت)(?:هذه)?(?:المحكمة|الهيئة|محكمةالنقض))|(?:حكمتالمحكمة|قضتالمحكمة|نقضتالمحكمة|حكمتالهيئة|تقضيالمحكمة)[.،:؛-]*(?:(?:اولا|ثانيا)[،.:؛-]*)?(?:برفض|فيالطعن|بقبول|بالغاء|بنقض|بنظر|ببراءة|بعدمقبول|باثبات|بعدمجواز)"
)
FINAL = re.compile(
    r"نقضالحكم|نقضه|نقضا|رفضالطعن|الرفض|الاعادة|غيرمقبول|بعدمقبول|مصروفات|المصاريف|بالتاييد|برفض|براءة|احالة|غيراساس|نقضالحكم|باطلا|سقوط|بعدمجواز|بطلان|بقبول|الطعنشكلا|الغاء|نقضوالغاء|نقضجزئيا"
)


def pdf_text(path):
    command = ["pdftotext", "-layout", str(path), "-"]
    return (
        subprocess.check_output(command, timeout=90, stderr=subprocess.DEVNULL)
        .decode()
        .split("\f")[:-1]
    )


def ocr_page(path, n):
    return subprocess.check_output(
        ["tesseract", "stdin", "stdout", "-l", "ara", "--psm", "6"],
        input=render(path, n),
        timeout=60,
        stderr=subprocess.DEVNULL,
        env=dict(os.environ, OMP_THREAD_LIMIT="1"),
    ).decode()


def read_pages(path):
    original = pdf_text(path)
    if not original or len(original) > 250:
        raise ValueError("page count")
    ocr = {}
    for n, page in enumerate(original, 1):
        if len(re.findall("[ء-ي]", page)) < 45:
            ocr[n] = ocr_page(path, n)
    return [ocr.get(i, p) for i, p in enumerate(original, 1)], list(ocr)


def compact(s):
    return re.sub(r"[^ء-ي0-9،.:؛/-]", "", normal(s))


def printed_date(header, day):
    yr, m, d = map(int, day.split("-"))
    header = header.replace("يونيه", "يونيو").replace("يوليه", "يوليو")
    return bool(
        re.search(
            rf"(?<!\d)0?{d}(?:من)?{MONTHS[m - 1]}(?:لسنة|سنة|عام)?{yr}|(?<!\d)0?{d}[-/.]0?{m}[-/.]{yr}|{yr}[-/.]0?{m}[-/.]0?{d}(?!\d)",
            header,
        )
    )


def flags(pages, row):
    a, y, _, _, _, _, dt, _, _ = row
    text = [compact(p) for p in pages]
    raw = " ".join(text)
    header = text[0][:1800]
    ref = re.search(
        rf"(?:الطعن|الطع[نو]رقم|الطعنالمقيد)[^0-9]{{0,24}}0*{a}(?:لسنة|سنة|للسنة|لسن[هة]|/|س)0*{y}(?!\d)",
        header,
    )
    last = text[-1][-1300:]
    return {
        "count": len(text),
        "appeal": bool(ref),
        "date": printed_date(header, dt),
        "facts": bool(FACT.search(raw)),
        "court": bool(COURT_MARK.search(raw)),
        "order": bool(ORDER.search(last)),
        "conclusion": bool(FINAL.search(last)),
        "empty": [i for i, p in enumerate(text, 1) if len(p) < 35],
    }


def analyze(folder, row):
    path = folder / row[-1]
    target = path.with_suffix(".json")
    if target.exists():
        return
    try:
        pages, ocr = read_pages(path)
    except (ValueError, subprocess.SubprocessError) as exc:
        print(path.name, type(exc).__name__, flush=True)
        return
    audit = dict(
        flags(pages, row), ocr=ocr, sha=hashlib.sha256(path.read_bytes()).hexdigest()
    )
    path.with_suffix(".txt").write_text("\f".join(pages))
    target.write_text(json.dumps(audit))


def run(folder):
    done = set()
    while True:
        finished = (folder / "collect.log").exists() and "Catalog finished" in (
            folder / "collect.log"
        ).read_text()
        if (folder / "matches.jsonl").exists():
            for line in (folder / "matches.jsonl").read_text().splitlines():
                if not line.endswith("]"):
                    continue
                row = json.loads(line)
                if row[5] == "saved" and row[8] not in done:
                    analyze(folder, row)
                    done.add(row[8])
        if finished or (folder / "pause").exists():
            break
        time.sleep(8)
    print("PDFs inspected", len(done), flush=True)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
