"""Resolve internal hyperlinks in published volume indexes without inferring missing URLs."""

import hashlib
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup

from harvest import BLOG, fetch, init, read_doc, record, write_doc
from monthly import run
from wave_report import readonly


def canonical(link):
    parts = urlsplit(link.strip())
    if parts.scheme not in ("http", "https") or parts.hostname not in (
        BLOG,
        "ahmedazimelgamel.blogspot.ae",
        "ahmedazimelgamel.blogspot.com.eg",
    ):
        return None
    if not re.fullmatch(r"/\d{4}/\d{2}/[a-zA-Z0-9_-]+\.html", parts.path):
        return None
    return "https://" + BLOG + parts.path


def collect(root, base):
    db = init(root)
    with readonly(base) as prev:
        urls = [
            u
            for (u,) in prev.execute(
                """SELECT p.SourceUrl FROM Publication p JOIN ReferenceLink r ON p.Id=r.PublicationId WHERE p.SourceHost=? GROUP BY p.SourceUrl HAVING count(distinct r.EntryId)>=5 ORDER BY p.SourceUrl""",
                (BLOG,),
            )
        ]
    targets = set()
    with requests.Session() as session:
        for i, url in enumerate(urls):
            if (root / "pause").exists():
                return
            saved = (
                root / "indexes" / (hashlib.sha256(url.encode()).hexdigest() + ".gz")
            )
            if not saved.exists():
                path = root / "probes" / url.split("/")[-1]
                if (
                    url.split("/")[-1] in ("2_9419.html", "34-1983.html")
                    and path.exists()
                ):
                    data = path.read_bytes()
                else:
                    time.sleep(0.55)
                    data, status = fetch(db, session, url)
                    if not data:
                        print(i, status, flush=True)
                        if status.startswith(("blocked", "unavailable")):
                            return
                        continue
                body = BeautifulSoup(data, "lxml", from_encoding="utf8").select_one(
                    ".post-body"
                )
                if body is None:
                    continue
                links = [
                    (u, a.get_text(" ", strip=True))
                    for a in body.select("a[href]")
                    if (u := canonical(a["href"]))
                ]
                write_doc(saved, [url, links])
            targets.update(href for href, label in read_doc(saved)[1] if href != url)
            if i % 25 == 0:
                print(i, len(targets), flush=True)
    with db:
        db.executemany(
            "INSERT OR IGNORE INTO jobs VALUES(?,?,'pending',0,'','',0)",
            [(u, BLOG) for u in sorted(targets)],
        )
    for path in sorted((root / "collected" / BLOG).glob("*.gz")):
        for row in read_doc(path)[0]:
            if row[0] in targets:
                record(db, row[0], "saved", "archive", str(path.relative_to(root)))
    print(
        "linked",
        len(targets),
        "remaining",
        db.execute(
            "SELECT count(*) FROM jobs WHERE host=? AND status='pending'", (BLOG,)
        ).fetchone()[0],
        flush=True,
    )
    db.close()
    run(root, base)


if __name__ == "__main__":
    collect(Path(sys.argv[1]), Path(sys.argv[2]))
