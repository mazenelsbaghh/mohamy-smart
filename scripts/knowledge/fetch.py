"""Fetch public law indexes and law pages. Preserve exact bytes, never send case data."""

import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup


def fetch(root):
    base = "https://mizanai.vercel.app/laws"
    root.mkdir(exist_ok=True, parents=True)

    def get(url, path):
        if not path.exists():
            response = requests.get(url, timeout=22)
            response.raise_for_status()
            path.write_bytes(response.content)
            time.sleep(0.6)
        return BeautifulSoup(path.read_bytes(), "lxml", from_encoding="utf-8")

    pdf = root / "civil.pdf"
    if not pdf.exists():
        response = requests.get(
            "https://eta.gov.eg/sites/default/files/2024-10/law-131-1948.pdf",
            timeout=65,
        )
        response.raise_for_status()
        pdf.write_bytes(response.content)
    index = get(base, root / "catalogue.html")
    for a in index.select('a[href^="/laws/"]'):
        href = a["href"]
        if re.fullmatch(r"/laws/[a-z0-9_-]+", href):
            try:
                get(urljoin(base, href), root / (href[6:] + ".html"))
            except requests.RequestException as e:
                print(href, type(e).__name__, flush=True)
                if e.response is not None and e.response.status_code in (403, 429):
                    break


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
