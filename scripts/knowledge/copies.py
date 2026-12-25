"""Preserve publication copies and their hashes without feeding extracted text to inference."""

import hashlib
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

from timeline import docs, judgment, save


def acquire(v, r, session):
    url = r.get("pdf", "")
    target = v / "copies" / (r["id"] + ".pdf")
    if not target.exists():
        for delay in (1, 5):
            time.sleep(delay)
            try:
                with session.get(url, timeout=24, stream=True) as resp:
                    if resp.status_code in (403, 429):
                        return "stop"
                    resp.raise_for_status()
                    if urlparse(resp.url).hostname != "manshurat.org":
                        return "redirect"
                    data = bytearray()
                    for chunk in resp.iter_content(65536):
                        data.extend(chunk)
                        if len(data) > 28_000_000:
                            return "large"
                    if b"%PDF-" not in data[:64]:
                        return "not-pdf"
                    target.write_bytes(data)
                    break
            except requests.RequestException as ex:
                print(r["id"], type(ex).__name__, flush=True)
    if not target.exists():
        return "unavailable"
    try:
        info = subprocess.run(
            ["pdfinfo", str(target)],
            capture_output=True,
            text=True,
            timeout=15,
            check=True,
        )
        pages = next(
            x.split(":")[-1].strip()
            for x in info.stdout.splitlines()
            if x.startswith("Pages:")
        )
        body = v / "text" / (r["id"] + ".txt")
        if not body.exists():
            subprocess.run(
                ["pdftotext", "-layout", str(target), str(body)],
                capture_output=True,
                timeout=40,
                check=True,
            )
        return [
            r["id"],
            r["title"],
            r["url"],
            url,
            hashlib.sha256(target.read_bytes()).hexdigest(),
            pages,
            len(body.read_text().strip()),
        ]
    except (subprocess.SubprocessError, StopIteration):
        return "unreadable"


def keep(r):
    return (
        r["group"] in ("briefs", "notes")
        or judgment(r)
        or r["match"]
        in (
            "crpc2025",
            "penal",
            "cpc",
            "crpc",
            "evidence",
            "civil",
            "labour",
            "commercial",
            "family_courts",
            "arbitration",
            "child",
            "civil_service",
            "consumer",
            "economic",
            "investment",
            "cyber",
            "rent",
            "guardianship",
        )
    )


def collect(v, offline=False):
    for name in ["copies", "text"]:
        (v / name).mkdir(exist_ok=True)
    rows = [r for r in docs(v) if keep(r) and r.get("pdf")]
    print(len(rows), flush=True)
    results = []
    failures = 0
    with requests.Session() as session:
        for r in rows:
            if offline and not (v / "copies" / (r["id"] + ".pdf")).exists():
                continue
            result = acquire(v, r, session)
            failures = failures + 1 if result == "unavailable" else 0
            if result == "stop" or failures >= 3:
                break
            if isinstance(result, list):
                results.append(result)
            else:
                print(r["id"], result, flush=True)
            if len(results) % 10 == 0:
                print(len(results), flush=True)
    save(
        v,
        "copies.csv",
        [
            "معرف",
            "الاسم",
            "بيانات النشر",
            "الملف",
            "بصمة الملف",
            "الصفحات",
            "حروف النص المستخرج",
        ],
        results,
    )


if __name__ == "__main__":
    collect(Path(sys.argv[1]), "--offline" in sys.argv)
