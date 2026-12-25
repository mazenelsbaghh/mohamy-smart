"""Select statute texts from the shared Drive listing and download public copies. No case files or templates."""

import json
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
KEY = re.compile(
    r"(?<!\d)(\d{1,4})[)_ ]*\s*(?:لسنة|لسنه|لعام|لعـام|سنة|عام|/|-)\s*(?:[^\d]{0,40}?)((?:18|19|20)\d\d)(?!\d)"
)
LAW = re.compile(r"قانون|لائح|قرار|مرسوم|دستور|تشريع|تعديل|الائحة")
OTHER = re.compile(
    r"مذكر|صيغ|دعو[ىي]|عقد |نقض|حكم |احكام |طعن|شرح|بحث|دفوع|نموذج|[اإ]نذار|صحيفة|توكيل|استئناف|محضر|كتاب|طلب|جنح|موسوع|وسوع"
    r"|مبادئ|تظلم|[اإ]قرار|جناي|تقرير|الوسيط|الوجيز|التعليق|دروس|المواعيد|مواعيد|الايطال|اليونان|الفرنس|الدول[يى]|دراسة|الفقه|ضمانات|مسكن"
    r"|التقادم|الواجب التطبيق|عدم دستورية|محاضر|رسالة|مقال|أسئلة|اسئلة|مسئولية_"
)


def keys(name):
    text = name.translate(DIGITS).replace("ـ", "")
    return sorted({(m[1].lstrip("0"), m[2]) for m in KEY.finditer(text)})


def select(rows):
    for r in rows:
        name = r["name"]
        if r["folder"] or name.startswith(("._", "~$")):
            continue
        if not re.search(r"\.(pdf|docx?|rtf)$", name, re.I) and "document" not in (r["mime"] or "") and "pdf" not in (r["mime"] or ""):
            continue
        if not LAW.search(name) or OTHER.search(name):
            continue
        if "الصيغ وموسوعات" in r["path"] and not keys(name):
            continue
        yield r


def download(r, folder, old):
    target = folder / r["id"]
    if target.exists():
        return "kept"
    if (old / r["id"]).exists():
        target.write_bytes((old / r["id"]).read_bytes())
        return "reused"
    url = "https://drive.usercontent.google.com/download?export=download&confirm=t&id=" + r["id"]
    for delay in (0.4, 5, 20):
        time.sleep(delay)
        try:
            with urllib.request.urlopen(url, timeout=90) as f:
                body = f.read(80_000_001)
            if len(body) > 80_000_000:
                return "too large"
            if body[:5].lower().startswith((b"<!doc", b"<html")):
                return "blocked"
            target.write_bytes(body)
            return "downloaded"
        except OSError as e:
            error = type(e).__name__
    return error


if __name__ == "__main__":
    listing, root, old = map(Path, sys.argv[1:4])
    chosen = list(select(json.loads(listing.read_text())))
    print("selected", len(chosen), flush=True)
    if "--dry" in sys.argv:
        for r in chosen:
            print(r["path"][1:45], "|", r["name"][:110])
        sys.exit()
    with ThreadPoolExecutor(4) as pool:
        states = list(pool.map(lambda r: download(r, root / "drive", old), chosen))
    for r, s in zip(chosen, states, strict=True):
        r["state"] = s
    (root / "drive.json").write_text(json.dumps(chosen, ensure_ascii=False, indent=0))
    print({s: states.count(s) for s in set(states)})
