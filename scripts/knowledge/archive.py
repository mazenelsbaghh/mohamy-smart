"""Download the public laws catalogue and linked publications only, with bounded retries."""

import concurrent.futures
import re
import sys
import threading
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE = "https://www.mksegypt.org/ar/"
stop = threading.Event()


def load(url, path):
    if path.exists():
        return path.read_bytes()
    for delay in (0.55, 4, 15):
        if stop.wait(delay):
            return b""
        try:
            r = requests.get(url, timeout=25)
            if r.status_code in (403, 429):
                stop.set()
            r.raise_for_status()
            if "text/html" not in r.headers.get("Content-Type", ""):
                break
            path.write_bytes(r.content)
            return r.content
        except requests.RequestException as e:
            print(path.name, type(e).__name__, flush=True)
    return b""


def collect(folder):
    folder.mkdir(exist_ok=True, parents=True)
    urls = set()
    page = 1
    while not stop.is_set():
        html = load(
            BASE + f"documents/section/laws?per_page=48&page={page}",
            folder / f"catalogue-{page}.html",
        )
        soup = BeautifulSoup(html, "lxml")
        found = {
            a["href"]
            for a in soup.select('a[href*="/ar/laws/"]')
            if re.fullmatch(re.escape(BASE) + r"laws/\d+", a["href"])
        }
        if not found - urls:
            break
        urls |= found
        if not soup.select_one('a[rel="next"]') and not any(
            a.get_text(strip=True) == str(page + 1)
            for a in soup.select('a[href*="page="]')
        ):
            break
        page += 1
    print("indexed", len(urls), flush=True)

    def fetch(url):
        path = folder / (url.split("/")[-1] + ".html")
        return bool(load(url, path))

    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        print("downloaded", sum(pool.map(fetch, sorted(urls))))


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
