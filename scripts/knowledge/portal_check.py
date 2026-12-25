"""Read public legislation year indexes and the linked Egyptian gazette transcriptions."""

import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin

import requests
from lxml import etree, html

from drive_review import normalize

base = "https://www.laweg.net/"


def get(root, filename, url):
    path = root / filename
    if not path.exists():
        time.sleep(0.4)
        r = requests.get(url, timeout=20)
        r.raise_for_status()
        if len(r.content) < 100:
            raise ValueError(filename)
        path.write_bytes(r.content)
    return html.fromstring(path.read_text())


def read_year(root, year, targets):
    url = base + f"Default.aspx?Year={year}&action=LegsYears"
    page = get(root, f"{year}.html", url)
    items = {}
    for a in page.xpath('//a[contains(@href,"ViewActivePages")]'):
        name = normalize(a.text_content())
        for i, n, y, *_ in targets:
            if y != year or not re.search(rf"(?<!\d){n} لسنه {y}(?!\d)", name):
                continue
            link = urljoin(base, a.get("href"))
            m = re.search(r"ItemID=(\d+)", link)
            if not m or not link.startswith(base):
                continue
            ident = m[1]
            doc = get(root, f"item{ident}.html", link)
            first = doc.xpath("//iframe/@src")
            if not first:
                continue
            nid = re.search(r"NID=(\d+)", first[0])
            if not nid:
                continue
            ref = (
                base
                + f"framePlain.aspx?ItemID={ident}&NID={nid[1]}&Type=6&action=ViewActivePages"
            )
            txt = " ".join(get(root, f"page{ident}.html", ref).text_content().split())
            items[ident] = [i, name, ref, txt]
            print(i, ident, txt[:78], flush=True)
    return items


def main(t):
    root = t / "portal"
    root.mkdir(exist_ok=True)
    targets = json.loads((t / "targets.json").read_text())["laws"]

    def scan(y):
        try:
            return read_year(root, y, targets)
        except (requests.RequestException, ValueError, etree.ParserError) as e:
            print(y, type(e).__name__, flush=True)
            return {}

    with ThreadPoolExecutor(2) as pool:
        data = {
            k: v
            for result in pool.map(scan, sorted({r[2] for r in targets}, reverse=True))
            for k, v in result.items()
        }
    (t / "portal.json").write_text(json.dumps(data, ensure_ascii=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
