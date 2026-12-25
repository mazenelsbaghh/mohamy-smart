"""Recover image-only pages as leads. Never turn OCR text into approved evidence."""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def missing_pages(root):
    for folder in ("more", "pdf", "extra", "drive"):
        for path in sorted((root / folder).glob("*.txt")):
            if folder == "drive" and not path.with_suffix(".json").exists():
                continue
            for n, text in enumerate(path.read_text().split("\f")[:-1], 1):
                if len(text.strip()) < 10:
                    yield path.with_suffix(""), n


def render(path, n, scale=1540):
    return subprocess.check_output(
        [
            "pdftoppm",
            "-gray",
            "-scale-to",
            str(scale),
            "-f",
            str(n),
            "-l",
            str(n),
            "-singlefile",
            str(path),
        ],
        timeout=35,
        stderr=subprocess.DEVNULL,
    )


def recognize(job):
    path, n, language = job
    result = (
        path.parents[1]
        / ("ocr" if language == "ara" else "digits")
        / path.parent.name
        / path.name
        / f"{n}.txt"
    )
    if result.exists():
        return True
    result.parent.mkdir(parents=True, exist_ok=True)
    try:
        data = subprocess.check_output(
            ["tesseract", "stdin", "stdout", "-l", language, "--psm", "6"],
            input=render(path, n),
            env=dict(os.environ, OMP_THREAD_LIMIT="1"),
            timeout=70,
            stderr=subprocess.DEVNULL,
        )
        result.with_suffix(".tmp").write_bytes(data)
        result.with_suffix(".tmp").replace(result)
        return True
    except subprocess.SubprocessError as error:
        print(path.name, n, str(error)[:130], flush=True)
        return False


if __name__ == "__main__":
    lang = sys.argv[2] if len(sys.argv) > 2 else "ara"
    jobs = [(p, n, lang) for p, n in missing_pages(Path(sys.argv[1]))]
    print("Pages", len(jobs), flush=True)
    with ThreadPoolExecutor(5) as pool:
        print("Processed", sum(pool.map(recognize, jobs)))
