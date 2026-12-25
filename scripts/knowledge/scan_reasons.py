"""Read the reasons on scanned copies. OCR is for locating passages, never quotations."""

import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from drive_review import cmd, ocr
from register_search import read


def scan(w):
    v = w.parent / "expansion"
    d = json.loads((w / "court-check.json").read_text())
    rows = [
        r
        for r in read(v, "identities.csv")
        if r[4].startswith("قر")
        and (case := d.get("-".join(r[:3])))
        and not case["best"]
    ]

    def process(r):
        path = v / "copies" / (r[-1] + ".pdf")
        n = int(
            re.search(r"(?m)^Pages:\s*(\d+)", cmd(["pdfinfo", str(path)]).decode())[1]
        )
        for j in range(max(2, n - 2), n + 1):
            try:
                ocr(w, path, j)
            except subprocess.SubprocessError:
                print("تعذر", r[0], j)

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(process, rows))


if __name__ == "__main__":
    scan(Path(sys.argv[1]))
