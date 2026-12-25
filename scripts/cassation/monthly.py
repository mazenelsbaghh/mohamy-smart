"""Walk public monthly archives until the requested links are found or the month ends."""

import hashlib
import re
import sqlite3
import sys
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

import requests

from harvest import BLOG, init, read_doc, record, retrieve, stored

stop = threading.Event()
pace = threading.Lock()


def known(root):
    for part in sorted((root / "riwaq").glob("*.gz")):
        for row in read_doc(part)[0]:
            yield row[0], part


def visit(root, period, targets):
    db = init(root)
    start = f"https://{BLOG}/{period}/"
    url = start
    seen = set()
    with requests.Session() as session:
        while targets and url and url not in seen and urlsplit(url).hostname == BLOG:
            if stop.is_set() or (root / "pause").exists():
                break
            seen.add(url)
            old = (
                root / "riwaq" / (hashlib.sha256(url.encode()).hexdigest()[:20] + ".gz")
            )
            path = stored(root, url)
            if old.exists():
                path = old
                rows, nxt = read_doc(old)
            else:
                if not path.exists():
                    with pace:
                        time.sleep(0.32)
                result, status = retrieve(db, root, session, url)
                if not result:
                    print(period, status, flush=True)
                    if status.startswith(("blocked", "unavailable")):
                        stop.set()
                    break
                rows, nxt = result
            for row in rows:
                if row[0] in targets:
                    record(db, row[0], "saved", "archive", str(path.relative_to(root)))
                    targets.remove(row[0])
            if not rows or all(r[0] < start for r in rows):
                break
            url = nxt
        for link in sorted(targets):
            if stop.is_set() or (root / "pause").exists():
                break
            with pace:
                time.sleep(0.32)
            _, status = retrieve(db, root, session, link)
            if status.startswith(("blocked", "unavailable")):
                stop.set()
                break
    print(period, len(seen), len(targets), flush=True)
    db.close()


def run(root, base):
    db = init(root)
    old = sqlite3.connect(base.resolve().as_uri() + "?mode=ro", uri=True)
    indexed = {
        u.split("#")[0]
        for (u,) in old.execute(
            "SELECT SourceUrl FROM Publication WHERE SourceHost=?", (BLOG,)
        )
    }
    old.close()
    with db:
        db.executemany(
            "INSERT OR IGNORE INTO jobs VALUES(?,?,'pending',0,'','',0)",
            [(u, BLOG) for u in indexed],
        )
    for u, f in known(root):
        if u in indexed:
            record(db, u, "saved", "cache", str(f.relative_to(root)))
    periods = defaultdict(set)
    for (url,) in db.execute(
        "SELECT url FROM jobs WHERE host=? AND status in ('pending','fetching')",
        (BLOG,),
    ):
        m = re.match(r"^https://ahmedazimelgamel\.blogspot\.com/(\d{4}/\d{2})/", url)
        if m:
            periods[m[1]].add(url)
        else:
            record(db, url, "unsupported")
    db.close()
    print("Monthly groups", len(periods), flush=True)
    with ThreadPoolExecutor(5) as pool:
        jobs = [
            pool.submit(visit, root, p, periods[p])
            for p in sorted(periods, key=lambda p: -len(periods[p]))
        ]
        for j in jobs:
            j.result()
    if stop.is_set():
        db = init(root)
        with db:
            db.execute(
                "UPDATE jobs SET status='host-stop',detail='archive interrupted' WHERE host=? AND status='pending'",
                (BLOG,),
            )
        db.close()


if __name__ == "__main__":
    run(Path(sys.argv[1]), Path(sys.argv[2]))
