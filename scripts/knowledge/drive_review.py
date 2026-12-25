"""Index the selected read-only Drive copies. OCR is a locator, never citation text."""

import hashlib
import json
import re
import subprocess
import sys
import unicodedata
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from lxml import etree

from timeline import save


def normalize(t):
    t = unicodedata.normalize("NFKC", t).translate(
        str.maketrans("أإآىةؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "ااايهوي01234567890123456789")
    )
    return " ".join(re.sub("[ـً-ٟ\u200b-\u200f\u202a-\u202e]", "", t).split())


def listing(root):
    with (root / "drive-list.jsonl").open() as stream:
        return {r["id"]: r for r in map(json.loads, stream)}


def word(file):
    with zipfile.ZipFile(file) as z:
        if z.getinfo("word/document.xml").file_size > 105_000_000:
            raise ValueError(file.name)
        with z.open("word/document.xml") as data:
            for _, p in etree.iterparse(
                data,
                events=["end"],
                tag="{*}p",
                resolve_entities=False,
                no_network=True,
            ):
                s = "".join(x.text or "" for x in p.iter("{*}t")).strip()
                if s:
                    yield s
                p.clear()


def cmd(args, data=None):
    return subprocess.run(
        args, input=data, capture_output=True, check=True, timeout=70
    ).stdout


def ocr(root, path, n):
    out = root / "ocr" / f"{path.name}-{n}.txt"
    if not out.exists():
        raw = cmd(
            [
                "pdftoppm",
                "-scale-to",
                "1600",
                "-f",
                str(n),
                "-l",
                str(n),
                "-singlefile",
                "-gray",
                str(path),
            ]
        )
        out.write_bytes(
            cmd(["tesseract", "stdin", "stdout", "-l", "ara", "--psm", "6"], raw)
        )
    return out.read_text()


def content(root, r, path):
    out = root / "text" / f"{path.name}.txt"
    if not out.exists():
        if r["type"] == "application/pdf":
            body = cmd(["pdftotext", "-layout", str(path), "-"]).decode().rstrip("\f")
            count = int(
                re.search(r"(?m)^Pages:\s*(\d+)", cmd(["pdfinfo", str(path)]).decode())[
                    1
                ]
            )
            body += "\f" * max(0, count - body.count("\f") - 1)
        elif r["type"].endswith("wordprocessingml.document"):
            body = "\n".join(word(path))
        else:
            raise ValueError("unhandled type")
        out.write_text(body)
    return out.read_text().split("\f")


def examine(root, r, path):
    if path.stat().st_size != int(r["size"]):
        raise ValueError(path.name)
    pages = content(root, r, path)
    selected = []
    if r["type"] == "application/pdf" and "نقض" not in r["name"]:
        for n in sorted(
            {1, 2, len(pages) - 1, len(pages)} & set(range(1, len(pages) + 1))
        ):
            if len(normalize(pages[n - 1])) < 90:
                ocr(root, path, n)
                selected.append(str(n))
    return [
        path.name,
        r["name"],
        r["url"],
        len(pages) if r["type"] == "application/pdf" else "",
        sum(len(p.strip()) for p in pages),
        ",".join(selected),
        hashlib.sha256(path.read_bytes()).hexdigest(),
    ]


def process(root):
    info = listing(root)
    for folder in ["text", "ocr"]:
        (root / folder).mkdir(exist_ok=True)

    def one(p):
        try:
            return examine(root, info[p.name], p)
        except (ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as e:
            print(p.name, type(e).__name__, flush=True)
            return [
                p.name,
                info[p.name]["name"],
                info[p.name]["url"],
                "",
                "",
                "تعذرت القراءة",
                "",
            ]

    with ThreadPoolExecutor(3) as pool:
        rows = list(
            pool.map(
                one, sorted((root / "drive").iterdir(), key=lambda f: f.stat().st_mtime)
            )
        )
    save(
        root,
        "drive.csv",
        [
            "المعرف",
            "اسم الملف",
            "الرابط",
            "عدد الصفحات",
            "حروف مستخرجة",
            "صفحات قراءة الصورة",
            "بصمة الملف",
        ],
        rows,
    )
    print(len(rows))


if __name__ == "__main__":
    process(Path(sys.argv[1]))
