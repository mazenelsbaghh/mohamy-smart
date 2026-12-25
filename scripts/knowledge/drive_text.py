"""Extract text of the selected Drive statutes. Scanned pages go through local OCR and stay labelled as OCR."""

import hashlib
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from drive_review import word


def run(args, data=None, timeout=240):
    return subprocess.run(args, input=data, capture_output=True, check=True, timeout=timeout).stdout


def arabic(text):
    return len(re.findall(r"[ء-ي]", text))


def garbled(text):
    """Broken PDF fonts give presentation forms, isolated letters or reversed words."""
    words = re.findall(r"[ء-ي]+", text)
    if len(words) < 40:
        return True
    singles = sum(len(w) == 1 for w in words) / len(words)
    common = sum(w in {"في", "من", "على", "أو", "هذا", "القانون", "إلى", "المادة", "مادة", "التي", "عن", "ان", "أن", "فى"} for w in words) / len(words)
    return singles > 0.22 or common < 0.05


def pages_of(path):
    return int(re.search(r"(?m)^Pages:\s*(\d+)", run(["pdfinfo", str(path)]).decode(errors="ignore"))[1])


def ocr(path, n):
    raw = run(["pdftoppm", "-r", "200", "-f", str(n), "-l", str(n), "-singlefile", "-gray", str(path)])
    return run(["tesseract", "stdin", "stdout", "-l", "ara", "--psm", "6"], raw).decode(errors="ignore")


def extract(path, limit):
    head = path.read_bytes()[:8]
    if head.startswith(b"%PDF"):
        count = pages_of(path)
        body = run(["pdftotext", str(path), "-"]).decode(errors="ignore")
        import unicodedata
        body = unicodedata.normalize("NFKC", body)
        if not garbled(body) and arabic(body) / count > 250:
            return "pdf", count, body
        if count > limit:
            return "ocr-skipped", count, ""
        return "ocr", count, "\f".join(ocr(path, n) for n in range(1, count + 1))
    if head.startswith(b"PK"):
        return "docx", 0, "\n".join(word(path))
    suffix = "rtf" if head.startswith(b"{\\rtf") else "doc"
    with tempfile.TemporaryDirectory() as d:
        copy = Path(d) / ("file." + suffix)
        copy.write_bytes(path.read_bytes())
        return suffix, 0, run(["textutil", "-convert", "txt", "-stdout", str(copy)]).decode(errors="ignore")


def process(root, r, limit):
    path = root / "drive" / r["id"]
    out = root / "text" / (r["id"] + ".json")
    if out.exists() or not path.exists():
        return
    try:
        method, pages, body = extract(path, limit)
        error = ""
    except Exception as e:  # recorded per file, never hidden
        method, pages, body, error = "failed", 0, "", type(e).__name__ + " " + str(e)[:120]
    out.write_text(json.dumps(dict(method=method, pages=pages, error=error, sha=hashlib.sha256(path.read_bytes()).hexdigest(), text=body), ensure_ascii=False))


if __name__ == "__main__":
    root = Path(sys.argv[1])
    limit = int(sys.argv[2])
    (root / "text").mkdir(exist_ok=True)
    rows = json.loads((root / "drive.json").read_text())
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda r: process(root, r, limit), rows))
