"""Read the print on court publications independently of website metadata."""

import hashlib
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

from complete_pages import COURT_MARK, FACT, ORDER, compact, printed_date
from scan_pages import render

SWAP = str.maketrans("یکہۀ", "يكهة")
REPLACE = (
    ("يولية", "يوليو"),
    ("يونية", "يونيو"),
    ("اكتوير", "اكتوبر"),
    ("نوفمير", "نوفمبر"),
    ("نوفمېر", "نوفمبر"),
    ("ديسمير", "ديسمبر"),
    ("فيْراير", "فبراير"),
    ("سنه", "سنة"),
    ("المحكمه", "المحكمة"),
    ("االسباب", "الاسباب"),
)
MOTIVE = re.compile(
    r"بعدالاطلاع|بعدالاطالع|بعدسماع|الاطلاععلي|بعدمطالعة|وحيثان|منحيثان"
)
ACTION = re.compile(
    r"الطع[ون]|الطاعن|حكمال|المطعون|النقض|نقض|الرفض|برفض|الزام|الجنائية|المصروف|مصادرة|قبول|المصاريف|بالغاء|الاعاد|احالة|بالبراءة|التعويض|الغاء|بعدمجواز"
)
RESOLUTION = re.compile(
    r"(?:ف?لهذهالاسباب|لذلك|فلهذهاالسباب|لهذا|ومنثم|لماتقدم|لماسلف)?(?:ف?حكمت|نقضت|قضت|قررت|تقضي|رفضت|قبلت)(?:هذه)?(?:المحكمة|الهيئة|محكمةالنقض)(?:اولا|ثانيا)?(?:بنقض|الحكم|نقض|بالغاء|بقبول|برفض|براءة|ببراءة|بالرفض|باثبات|بعدم|بابطال|بانقضاء|بوقف|فيالطعن|بسقوط|باعتبار|بتصحيح|بالزام|بالاجماع|فيموضوع|بصحة|باستبعاد)"
)
BAD = re.compile(
    "الابتدائية|الاستئنافية|الادارية|الدستورية|الجزئية|مصدرةالحكم|الاقتصادية"
)


def clean(raw):
    raw = compact(raw.translate(SWAP))
    for x, y in REPLACE:
        raw = raw.replace(x, y)
    return raw


def docket(head, a, y):
    # Accept an explicit list of joined appeals, bounded by the common year.
    for m in re.finditer(
        r"(?:الطعن|الطعنان|الطعون|الطعنين|الطعني|الطعت|الطعن[اي]ن|الطعنرقم)[^0-9]{0,42}([0-9]{1,7}(?:(?:،|/|و|:|-|،و|و،)[0-9]{1,7}){0,10})(?:لسنة|سنة|للسنة|لسن[هة]|/|س)([0-9]{1,3})(?!\d)",
        head,
    ):
        if int(m[2]) == y and a in map(int, re.findall(r"\d+", m[1])):
            return True
    return False


def header(raw, row):
    s = clean(raw)[:1750]
    return docket(s, row[0], row[1]), printed_date(s, row[6]) or printed_date(
        s.replace("سنة.", "سنة"), row[6]
    )


def ending(s):
    s = re.sub(r"[،.:؛/-]", "", s)
    for match in sorted(
        [*ORDER.finditer(s), *RESOLUTION.finditer(s)],
        key=lambda m: m.start(),
        reverse=True,
    ):
        after = s[match.end() :]
        if (
            not BAD.match(after)
            and len(after) > 16
            and ACTION.search(s[match.start() :])
        ):
            return True
    return False


def read_image(path, n, size, lang):
    return subprocess.check_output(
        ["tesseract", "stdin", "stdout", "-l", lang, "--psm", "6"],
        input=render(path, n, size),
        timeout=70,
        stderr=subprocess.DEVNULL,
        env=dict(os.environ, OMP_THREAD_LIMIT="1"),
    ).decode()


def structure(pages):
    text = [clean(x) for x in pages]
    combined = "".join(text)
    last = (
        text[-1]
        if len(text[-1]) > 430 or len(text) == 1
        else text[-2][-650:] + text[-1]
    )
    facts = FACT.search(combined)
    reasons = COURT_MARK.search(combined) or MOTIVE.search(combined)
    return {
        "facts": bool(facts),
        "court": bool(reasons),
        "order": ending(last[-1250:]),
        "short": [i for i, s in enumerate(text, 1) if len(s) < 35],
        "duplicate": any(v > 1 for v in Counter(text).values()),
        "volume": sum(len(t) for t in text),
    }


def record(folder, row):
    path = folder / row[-1]
    src = path.with_suffix(".json")
    if not src.exists():
        return False
    dest = path.with_suffix(".audit")
    if dest.exists():
        return True
    base = json.loads(src.read_text())
    if hashlib.sha256(path.read_bytes()).hexdigest() != base["sha"]:
        raise ValueError(path)
    pages = path.with_suffix(".txt").read_text().split("\f")
    if len(pages) != base["count"]:
        raise ValueError(path)
    heads = [pages[0]]
    checks = [header(pages[0], row)]
    for scale, lang in (
        (2150, "fas"),
        (1610, "fas"),
        (2600, "fas"),
        (1920, "script/Arabic"),
        (2400, "ara"),
    ):
        if any(c[0] for c in checks) and any(c[1] for c in checks):
            break
        heads.append(read_image(path, 1, scale, lang))
        checks.append(header(heads[-1], row))
    stats = structure(pages)
    ends = []
    if not stats["order"]:
        for scale in [2100, 2650]:
            ends.append(read_image(path, len(pages), scale, "ara"))
            if structure(pages[:-1] + [ends[-1]])["order"]:
                stats["order"] = True
                break
    if not stats["court"] or not stats["facts"]:
        second = [read_image(path, i + 1, 1960, "ara") for i in range(len(pages))]
        new = structure(second)
        for k in ["facts", "court", "order"]:
            stats[k] |= new[k]
        path.with_suffix(".retry").write_text("\f".join(second))
    result = dict(
        stats,
        appeal=any(c[0] for c in checks),
        date=any(c[1] for c in checks),
        sha=base["sha"],
        count=base["count"],
        heads=heads[1:],
        ends=ends,
        checks=checks,
    )
    dest.with_suffix(".tmp").write_text(json.dumps(result, ensure_ascii=False))
    dest.with_suffix(".tmp").rename(dest)
    return True


def run(folder):
    done = set()
    while True:
        last = "PDFs inspected" in (folder / "pages.log").read_text()
        for line in (folder / "matches.jsonl").read_text().splitlines():
            if not line.endswith("]"):
                continue
            row = json.loads(line)
            if row[5] != "saved" or row[-1] in done:
                continue
            try:
                if record(folder, row):
                    done.add(row[-1])
            except subprocess.SubprocessError as err:
                print(row[-1], type(err).__name__, flush=True)
                done.add(row[-1])
        if last or (folder / "pause").exists():
            break
        time.sleep(15)
    print("Second pass", len(done), flush=True)


if __name__ == "__main__":
    run(Path(sys.argv[1]))
