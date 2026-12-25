"""Index published issue descriptions, never infer effective dates from issue dates."""

import gzip
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin

import requests
from lxml import html

from timeline import save

BASE = "https://dspace.id.com.eg"
ROOT = "/communities/cf49cec3-0be8-47d7-8bc5-d380644595f3"
CUTOFF = "2026-12-13"


def tree(v, url):
    path = v / (url.strip("/").replace("/", "_") + ".gz")
    if path.exists():
        raw = gzip.decompress(path.read_bytes()).decode()
        cached = html.fromstring(raw)
        if "/collections/" not in url or cached.xpath("//ds-item-list-element"):
            return cached
    if not re.fullmatch(
        r"/(?:collections|communities)/[0-9a-f-]{36}(?:\?cp.page=\d+&cp.rpp=100)?", url
    ):
        raise ValueError(url)
    for delay in [1, 4]:
        time.sleep(delay)
        try:
            r = requests.get(BASE + url, timeout=35)
            if r.status_code in (429, 403):
                raise RuntimeError("Request limit")
            r.raise_for_status()
            t = html.fromstring(r.content.decode())
            if not t.xpath("//ds-root") or (
                "/collections/" in url and not t.xpath("//ds-item-list-element")
            ):
                continue
            path.write_bytes(gzip.compress(r.content, mtime=0))
            return t
        except requests.RequestException as exc:
            print(type(exc).__name__, flush=True)
    print("unavailable", url, flush=True)
    return html.fromstring("<div></div>")


def group(v, year, path):
    results = {}
    for a in tree(v, path).xpath('//a[starts-with(@href,"/collections/")]'):
        if not a.text_content().strip():
            continue
        kind = a.text_content().strip()
        expected = 100
        page = 1
        while True:
            link = a.get("href") + f"?cp.page={page}&cp.rpp=100"
            t = tree(v, link)
            rows = t.xpath("//ds-item-list-element")
            print(year, kind, page, len(rows), flush=True)
            for row in rows:
                names = row.xpath('.//a[contains(@class,"item-list-title")]')
                dates = row.xpath('.//span[contains(@class,"item-list-date")]')
                if not names or not dates:
                    continue
                day = dates[0].text_content().strip()
                if not re.fullmatch(r"\d{4}-\d\d-\d\d", day) or day > CUTOFF:
                    continue
                name = names[0]
                url = urljoin(BASE, name.get("href"))
                if not url.startswith(BASE + "/items/"):
                    continue
                note = (
                    " ".join(" ".join(row.itertext()).split())
                    .partition(day)[-1]
                    .strip(" )")
                    .replace("Show more", "")
                    .strip()
                )
                results[url] = [name.text_content().strip(), day, note, url, kind]
            total = re.search(
                r"Now showing\s+[0-9]+\s*-\s*[0-9]+\s+of\s+([0-9,]+)",
                " ".join(t.xpath("//ds-pagination//text()")),
            )
            if total:
                expected = int(total[1].replace(",", ""))
            if not rows:
                print("Missing page", link, flush=True)
            if page * 100 >= expected:
                break
            page += 1
    return results


def gather(v):
    root = v / "gazette"
    root.mkdir(exist_ok=True)
    groups = {
        a.text_content().strip(): a.get("href")
        for a in tree(root, ROOT).xpath('//a[starts-with(@href,"/communities/")]')
        if a.text_content().strip().isdigit()
    }
    rows = {}
    with ThreadPoolExecutor(2) as pool:
        for data in pool.map(
            lambda x: group(root, *x), sorted(groups.items(), reverse=True)
        ):
            rows.update(data)
    save(
        v,
        "gazette.csv",
        ["العدد", "تاريخ بحسب الفهرس", "وصف المحتويات", "المرجع", "المجموعة"],
        sorted(rows.values(), key=lambda r: r[1], reverse=True),
    )
    print("dated issues", len(rows))


if __name__ == "__main__":
    gather(Path(sys.argv[1]))
