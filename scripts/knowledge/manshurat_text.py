"""Read the files saved by manshurat.py. Typed files give their text; scans are read page by page.

manshurat_text.py <library>

Letters are read best by the "ara" model and numbers by "script/Arabic", so both readings of each page are kept:
manshurat/ocr/<file>-<page>.txt and .numbers.txt. Resumable.
"""

import difflib
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from drive_text import pages_of, run

READINGS = {".txt": (200, "ara", "6"), ".numbers.txt": (300, "script/Arabic", "4")}


DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
TOKEN = re.compile(r"\d+|[^\W\d]+|\s+|[^\w\s]+")


def merge(letters, numbers):
    """The words of the first reading with the numbers of the second, matched by the words around them."""
    a, b = (TOKEN.findall(t.translate(DIGITS)) for t in (letters, numbers))
    ia, ib = ([i for i, t in enumerate(x) if t[0].isalnum()] for x in (a, b))
    match = difflib.SequenceMatcher(None, ["#" if a[i].isdigit() else a[i] for i in ia], ["#" if b[i].isdigit() else b[i] for i in ib], autojunk=False)
    for i, j, size in match.get_matching_blocks():
        for k in range(size):
            if a[ia[i + k]].isdigit():
                a[ia[i + k]] = b[ib[j + k]]
    return "".join(a)


def text_of(root, name):
    """(text, method) of a saved file: the transcription compared with the machine readings when there is one, else both machine readings merged."""
    checked = root / "read" / f"{name}.txt"
    if checked.exists():
        return checked.read_text(), "نقل من الصورة"
    pages = sorted((p for p in (root / "ocr").glob(f"{name}-*.txt") if ".numbers" not in p.name), key=lambda p: int(p.stem.rsplit("-", 1)[1]))
    numbers = [p.with_name(p.stem + ".numbers.txt") for p in pages]
    if not pages or not all(p.exists() for p in numbers):
        return "", ""
    return "\n".join(merge(p.read_text(), n.read_text()) for p, n in zip(pages, numbers)), "قراءة آلية"


def read(job):
    path, page, suffix = job
    out = path.parents[1] / "ocr" / f"{path.stem}-{page}{suffix}"
    if out.exists():
        return
    dpi, model, layout = READINGS[suffix]
    try:
        image = run(["pdftoppm", "-r", str(dpi), "-f", str(page), "-l", str(page), "-singlefile", "-gray", str(path)])
        text = run(["tesseract", "stdin", "stdout", "-l", model, "--psm", layout], image).decode(errors="ignore")
        out.write_text(re.sub("[\u200e\u200f\u202a-\u202e]", "", text))
    except Exception as e:  # reported per page, never hidden
        print("page failed", path.name, page, type(e).__name__, flush=True)


if __name__ == "__main__":
    os.environ["OMP_THREAD_LIMIT"] = "1"
    root = Path(sys.argv[1]) / "manshurat"
    (root / "ocr").mkdir(exist_ok=True)
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 60
    jobs, long = [], []
    for path in sorted((root / "files").glob("*.pdf")):
        n = pages_of(path)
        if n > limit:
            long.append((path.name, n))
        else:
            jobs += [(path, p, s) for p in range(1, n + 1) for s in READINGS]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(read, jobs))
    print("pages", len(jobs) // 2, "left out as too long", long)
