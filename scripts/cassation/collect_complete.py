"""Paced retrieval of matching public case publications, keyed by the frozen library."""

import hashlib
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

from sources import arabic_date, normal
from wave_report import readonly

ROOT = "https://manshurat.org"
CATEGORIES = (1171, 1153)
PAIR = re.compile(r"رقم الدعوي:?\s*(\d+).*?السنة القضائية:?\s*(\d+)")
DELAY = 10.5


class Archive:
    def __init__(self, folder):
        self.folder = folder
        self.last = time.time()
        self.session = requests.Session()

    def read(self, url, name):
        path = self.folder / name
        if path.is_file():
            return path.read_bytes()
        if urlsplit(url).hostname not in (
            "manshurat.org",
            "www.manshurat.org",
        ) or not url.startswith("https://"):
            return None
        for retry in range(3):
            if (self.folder / "pause").exists():
                raise SystemExit("Paused")
            time.sleep(max(0, self.last + DELAY * (retry + 1) - time.time()))
            try:
                reply = self.session.get(url, timeout=(8, 38), allow_redirects=False)
            except requests.RequestException as exc:
                self.last = time.time()
                print(name, type(exc).__name__, flush=True)
                continue
            self.last = time.time()
            print(name, reply.status_code, len(reply.content), flush=True)
            if reply.status_code in (429, 401, 403, 451):
                raise SystemExit("Access limited")
            if reply.status_code == 200:
                path.with_suffix(".partial").write_bytes(reply.content)
                path.with_suffix(".partial").rename(path)
                return reply.content
            if reply.status_code < 500:
                break
        return None


def teaser(tag):
    match = PAIR.search(normal(tag.get_text(" ", strip=True)))
    heading = tag.select_one("h2 a[href]")
    if match and heading:
        return (
            *map(int, match.groups()),
            urljoin(ROOT, heading["href"]),
            heading.get_text(strip=True),
        )


def catalog(archive, category):
    slug = "/taxonomy/term/" + str(category)
    page = 0
    while True:
        url = ROOT + slug + ("?page=" + str(page) if page else "")
        page_bytes = archive.read(url, f"{category}-{page}.html")
        if not page_bytes:
            raise RuntimeError(url)
        parsed = BeautifulSoup(page_bytes, "lxml", from_encoding="utf-8")
        for tag in parsed.select(".node-teaser"):
            if rec := teaser(tag):
                yield (*rec, category)
        page += 1
        if not any(
            a["href"] == slug + "?page=" + str(page) for a in parsed.select("a[href]")
        ):
            return


def metadata(page_bytes, expected):
    parsed = BeautifulSoup(page_bytes, "lxml", from_encoding="utf-8")
    words = normal(parsed.get_text(" ", strip=True))
    pair = PAIR.search(words.replace("رقم الوثيقة/الدعوي", "رقم الوثيقة/رقم الدعوي"))
    if (
        not pair
        or tuple(map(int, pair.groups())) != expected
        or "محكمة النقض" not in words
    ):
        return "identity", None
    dt = arabic_date(words.split("تاريخ اصدار الوثيقة / الحكم")[-1])
    link = parsed.select_one('a[href*="/download"]')
    if not dt or not link:
        return "metadata", None
    return dt, urljoin(ROOT, link["href"])


def download(archive, row, dates):
    a, y, url, _title, category = row
    key = hashlib.sha256(url.encode()).hexdigest()[:16]
    stem = (
        f"{a}-{y}-{category}" if (a, y) == (4394, 87) else f"{a}-{y}-{category}-{key}"
    )
    page = archive.read(url, f"item-{stem}.html")
    if not page:
        return ["unavailable", "", "", ""]
    dt, download_url = metadata(page, (a, y))
    if not download_url or dt not in dates:
        return ["no-match", dt, download_url, ""]
    name = "case-" + stem + ".pdf"
    pdf = archive.read(download_url, name)
    if not pdf or not pdf.startswith(b"%PDF"):
        return ["missing-pdf", dt, download_url, ""]
    return ["saved", dt, download_url, name]


def candidates(db, archive):
    dates = {}
    for a, y, day, branch in db.execute(
        "SELECT Appeal,JudicialYear,SessionDay,Branch FROM LibraryEntry"
    ):
        cat = 1153 if branch == "جنائي" else 1171
        for key in [cat] if branch else CATEGORIES:
            dates.setdefault((a, y, key), set()).add(day)
    seen = set()
    for category in CATEGORIES:
        for row in catalog(archive, category):
            a, y, url, _, c = row
            if (a, y, c) in dates and url not in seen:
                seen.add(url)
                yield row, dates[a, y, c]


def gather(base, folder):
    archive = Archive(folder)
    with readonly(base / "library.db") as db:
        todo = list(candidates(db, archive))
    print("Matching pairs", len(todo), flush=True)
    with (folder / "matches.jsonl").open("w") as out:
        for row, dates in todo:
            rec = download(archive, row, dates)
            print(json.dumps([*row, *rec], ensure_ascii=False), file=out, flush=True)
    print("Catalog finished", flush=True)


if __name__ == "__main__":
    gather(*map(Path, sys.argv[1:3]))
