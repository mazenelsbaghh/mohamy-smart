"""Index public catalogue records. A dated search result never authorizes quotation."""

import concurrent.futures
import gzip
import re
import sys
import threading
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE = "https://manshurat.org"
TYPES = {"laws": 23, "cases": 16, "notes": 22, "briefs": 4786}
stop = threading.Event()
local = threading.local()


def page(url, path):
    if path.exists():
        return gzip.decompress(path.read_bytes())
    path.parent.mkdir(exist_ok=True, parents=True)
    if not hasattr(local, "session"):
        local.session = requests.Session()
    for delay in (0.55, 3, 9):
        if stop.wait(delay):
            return None
        try:
            r = local.session.get(url, timeout=15)
            if r.status_code in (403, 429):
                stop.set()
            if r.status_code == 404:
                return None
            r.raise_for_status()
            if "text/html" not in r.headers.get("Content-Type", ""):
                return None
            path.write_bytes(gzip.compress(r.content, compresslevel=3, mtime=0))
            return r.content
        except requests.RequestException as exc:
            print(path.name, type(exc).__name__, flush=True)
    stop.set()
    return None


def crawl(root, groups=TYPES):
    jobs = []
    for name, term in groups.items():
        url = f"{BASE}/taxonomy/term/{term}"
        raw = page(url, root / name / "0.gz")
        if not raw:
            continue
        soup = BeautifulSoup(raw, "lxml", from_encoding="utf8")
        last = max(
            (
                int(n)
                for n in re.findall(
                    r"[?&]page=(\d+)", str(soup.select('a[href*="page="]'))
                )
            ),
            default=0,
        )
        print(name, last + 1, flush=True)
        for n in range(1, last + 1):
            jobs.append(
                (
                    n if name == "laws" or n <= 5 else n + 670,
                    url + f"?page={n}",
                    root / name / f"{n}.gz",
                )
            )

    def fetch(job):
        _, url, path = job
        return bool(page(url, path))

    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for count, valid in enumerate(pool.map(fetch, sorted(jobs)), 1):
            if stop.is_set():
                break
            if count % 50 == 0:
                print(count, "pages processed", flush=True)


if __name__ == "__main__":
    crawl(Path(sys.argv[1]))
