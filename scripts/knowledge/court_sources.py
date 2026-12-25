"""Resolve public law publications by the exact case key. Keep sources isolated."""

import csv
import gzip
import hashlib
import json
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import requests

from timeline import dbread, save

BLOG = "ahmedazimelgamel.blogspot.com"
BAR = "egyls.com"


def targets(w):
    with (w.parent / "expansion/cassation.csv").open(encoding="utf-8-sig") as stream:
        return {
            tuple(row[:3]): row
            for row in csv.reader(stream)
            if row[7] == "قيد جديد للفحص"
        }


def safe(url):
    u = urlsplit(url)
    if u.scheme != "https" or u.username or u.port:
        return ""
    if (
        u.hostname == BLOG
        and re.fullmatch(r"/\d{4}/\d\d/[a-zA-Z_0-9.-]+\.html", u.path)
        or u.hostname == BAR
        and len(u.path) > 10
    ):
        return urlunsplit(("https", u.hostname, u.path, "", ""))
    return ""


def find_urls(w, keys):
    db = dbread(w.parents[1] / "cassation-wave3/library.db")
    urls = defaultdict(set)
    for table in [
        "ReviewQueue",
        "CandidatePublication",
        "LibraryEntry e join ReferenceLink l on e.Id=l.EntryId join Publication p on p.Id=l.PublicationId",
    ]:
        col = "Url" if table == "CandidatePublication" else "SourceUrl"
        for n, y, day, url in db.execute(
            f"select Appeal,JudicialYear,SessionDay,{col} from {table}"
        ):
            key = str(n), str(y), day
            if key in keys and (link := safe(url)):
                urls[key].add(link)
    db.close()
    for key in keys:
        f = w / "court-search" / ("-".join(key) + ".json")
        alt = w / "search" / ("case" + "-".join(key) + ".json")
        if alt.exists():
            from drive_review import normalize

            for title, url, *_ in json.loads(alt.read_text()):
                if (link := safe(url)) and re.search(
                    rf"(?<!\d)0*{key[0]} لسنه {key[1]}(?!\d)", normalize(title)
                ):
                    urls[key].add(link)
        if not f.exists():
            continue
        for r in json.loads(f.read_text())["results"]:
            link = safe(r["url"])
            if link and r["adjacent"]:
                urls[key].add(link)
    return urls


def path_for(w, url):
    return w / "publications" / (hashlib.sha256(url.encode()).hexdigest() + ".gz")


def download(w, urls):
    seen = set()
    for url in urls:
        if url in seen:
            continue
        seen.add(url)
        p = path_for(w, url)
        if p.exists():
            continue
        time.sleep(0.65)
        try:
            r = requests.get(url, timeout=15, allow_redirects=False)
            if r.status_code in [403, 429]:
                print("limit", urlsplit(url).hostname, flush=True)
                break
            if (
                r.status_code == 200
                and len(r.content) < 6_000_000
                and "html" in r.headers.get("Content-Type", "")
            ):
                p.write_bytes(gzip.compress(r.content, mtime=0))
        except requests.RequestException as e:
            print(type(e).__name__, urlsplit(url).hostname, flush=True)


def collect(w):
    (w / "publications").mkdir(exist_ok=True)
    urls = find_urls(w, targets(w))
    flat = sorted({u for group in urls.values() for u in group})
    print(len(urls), len(flat), Counter(urlsplit(u).hostname for u in flat), flush=True)
    save(
        w,
        "court-links.csv",
        ["رقم", "سنة", "الجلسة", "المصدر"],
        ([*k, url] for k in urls for url in sorted(urls[k])),
    )
    with ThreadPoolExecutor(2) as pool:
        list(
            pool.map(
                lambda host: download(
                    w, [u for u in flat if urlsplit(u).hostname == host]
                ),
                [BLOG, BAR],
            )
        )
    print(sum(path_for(w, u).exists() for u in flat))


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
