"""Download public dated Library of Congress gazette issues for the conflict register."""

import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

from drive_review import ocr
from register_search import read
from timeline import save


def loc_url(code):
    if not re.fullmatch(r"eg\d{8}_\d\d", code):
        raise ValueError(code)
    return f"https://tile.loc.gov/storage-services/service/ll/llscd/{code}/{code}.pdf"


def fetch(root, code):
    p = root / (code + ".pdf")
    if p.exists():
        return "ok"
    time.sleep(0.55)
    try:
        with requests.get(loc_url(code), timeout=(8, 24), stream=True) as r:
            if r.status_code != 200:
                return str(r.status_code)
            data = bytearray()
            for part in r.iter_content(65536):
                data.extend(part)
                if len(data) > 45000000:
                    return "large"
            if data.startswith(b"%PDF") and b"%%EOF" in data[-2048:]:
                p.write_bytes(data)
                return "ok"
            return "wrong type"
    except requests.RequestException as e:
        return type(e).__name__


def run(w):
    root = w / "recheck/loc"
    root.mkdir(parents=True, exist_ok=True)
    # Some issue supplements are archived with the following week's issue.
    for line in Path(__file__).with_name("gazette_scans.tsv").read_text().splitlines():
        code = line.split("\t")[1]
        if fetch(root, code) != "ok":
            raise RuntimeError(code)
    dates = sorted(
        {t for r in read(w, "conflicts.csv") if not r[5] for t in r[11:13] if t}
    )
    results = []

    def get(t):
        out = []
        for n in range(4):
            code = "eg" + t.replace("-", "") + f"_{n:02d}"
            mark = fetch(root, code)
            out.append([t, code, mark])
            if mark in ("403", "429"):
                raise RuntimeError(mark)
            if mark == "404" and n >= 1:
                break
        return out

    with ThreadPoolExecutor(2) as pool:
        for log in pool.map(
            get, sorted(dates, key=lambda t: not "1990" <= t[:4] <= "1993")
        ):
            results.extend(log)
            save(
                w / "recheck", "gazette-fetch.csv", ["day", "issue", "status"], results
            )
            print(log[0][0], ",".join(x[2] for x in log), flush=True)


def headers(w):
    root = w / "recheck"
    (root / "ocr").mkdir(exist_ok=True)

    def scan(f):
        for n in (1, 2):
            try:
                ocr(root, f, n)
            except subprocess.SubprocessError:
                continue

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(scan, (root / "loc").glob("*.pdf")))


if __name__ == "__main__":
    w = Path(sys.argv[1])
    if "--headers" not in sys.argv:
        run(w)
    headers(w)
