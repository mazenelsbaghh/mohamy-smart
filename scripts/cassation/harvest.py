"""Paced public-source retrieval with durable per-URL results and host backoff."""

import gzip
import hashlib
import json
import re
import sqlite3
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import requests
from bs4 import BeautifulSoup

CC = "cc.gov.eg"
LAW = "www.laweg.net"
BLOG = "ahmedazimelgamel.blogspot.com"
MKS = "mksegypt.org"
MAAL = "maalem-alqanoon.github.io"
BLOCKED = {"lawhub.info", "fahmqanon.com"}
HOSTS = {
    CC,
    LAW,
    BLOG,
    MKS,
    MAAL,
    "sadaalqanun.com",
    "redaomranlaw.blogspot.com",
    "azizavocate.com",
} | BLOCKED
DELAYS = (2, 6, 15)


def init(root):
    root.mkdir(exist_ok=True, parents=True)
    db = sqlite3.connect(root / "jobs.db", timeout=60)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute(
        """CREATE TABLE IF NOT EXISTS jobs(url TEXT PRIMARY KEY,host TEXT,status TEXT,attempts INT,detail TEXT,path TEXT,last INT)"""
    )
    db.execute("""CREATE TABLE IF NOT EXISTS history(url TEXT,at INT,outcome TEXT)""")
    db.commit()
    return db


def record(db, url, status, detail="", file=""):
    with db:
        db.execute(
            """INSERT INTO jobs VALUES(?,?,?,0,?,?,unixepoch())
           ON CONFLICT(url) DO UPDATE SET status=excluded.status,detail=excluded.detail,path=excluded.path,last=excluded.last""",
            (url, urlsplit(url).hostname, status, detail, file),
        )


def fetch(db, session, url):
    host = urlsplit(url).hostname
    if host not in HOSTS or urlsplit(url).scheme != "https":
        return None, "unsupported"
    for n in range(4):
        if n:
            time.sleep(DELAYS[n - 1])
        response = None
        try:
            response = session.get(url, timeout=(6, 17), allow_redirects=False)
            outcome = str(response.status_code)
        except requests.RequestException as e:
            outcome = type(e).__name__
        with db:
            db.execute("INSERT INTO history VALUES(?,unixepoch(),?)", (url, outcome))
            db.execute(
                "UPDATE jobs SET attempts=attempts+1,last=unixepoch() WHERE url=?",
                (url,),
            )
        if response is not None:
            if outcome == "200":
                return response.content, "ok"
            if outcome in ("401", "403", "429", "451"):
                return None, "blocked-" + outcome
            if response.status_code < 500 and outcome not in ("408", "425"):
                return None, "http-" + outcome
    return None, "unavailable-" + outcome


def article_rows(soup, url):
    for post in soup.select(".post"):
        h = post.select_one(".post-title")
        body = post.select_one(".post-body")
        if not h or not body:
            continue
        link = h.select_one("a[href]")
        if not link and not url.endswith(".html"):
            continue
        dest = link["href"] if link else url
        if urlsplit(dest).hostname != BLOG:
            continue
        yield [
            dest,
            h.get_text(" ", strip=True),
            body.get_text(" ", strip=True),
            [t.get_text(strip=True) for t in post.select(".post-labels a")],
        ]


def parse(data, url):
    host = urlsplit(url).hostname
    soup = BeautifulSoup(data, "lxml", from_encoding=None if host == LAW else "utf8")
    if host == CC:
        tag = soup.select_one("script[data-page]")
        if not tag:
            return None
        props = json.loads(tag.string)["props"]
        if "/heritage/books/" in url:
            if (
                str(props["book"]["id"]) == url.rsplit("/", 1)[-1]
                and props["documents"]["data"]
            ):
                return {"book": props["book"], "documents": props["documents"]}
            return None
        doc = props.get("doc")
        if not doc or str(doc["id"]) != url.split("/")[-1]:
            return None
        return {"doc": doc, "book": props["book"]}
    if host == BLOG:
        older = soup.select_one(".blog-pager-older-link")
        rows = list(article_rows(soup, url))
        return [rows, older.get("href", "") if older else ""] if rows else None
    main = (
        soup.select_one(".document-content")
        if host == MKS
        else soup.select_one("article,main,.post-body,body")
    )
    if host == LAW:
        main = BeautifulSoup(data, "html.parser")
    if not main:
        return None
    text = main.get_text(" ", strip=True)
    if len(text) < 200 or not re.search("[ء-ي]", text):
        return None
    return [url, text, soup.title.get_text(strip=True) if soup.title else ""]


def stored(root, url):
    host = urlsplit(url).hostname
    if host == CC:
        num = url.rsplit("/", 1)[-1]
        if num.isdecimal():
            kind = "books" if "/heritage/books/" in url else "documents"
            return root / "cc" / f"{kind}-{num}.json"
    if host == LAW:
        jid = parse_qs(urlsplit(url).query).get("JID", [""])[0]
        if jid.isdecimal():
            return root / "laweg" / f"{jid}.json"
    return (
        root / "collected" / host / (hashlib.sha256(url.encode()).hexdigest() + ".gz")
    )


def write_doc(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    data = json.dumps(value, ensure_ascii=False).encode()
    if path.suffix == ".gz":
        data = gzip.compress(data, compresslevel=3, mtime=0)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def read_doc(path):
    return json.loads(
        gzip.decompress(path.read_bytes())
        if path.suffix == ".gz"
        else path.read_bytes()
    )


def retrieve(db, root, session, u):
    path = stored(root, u)
    if path.exists():
        record(db, u, "saved", "", str(path.relative_to(root)))
        return read_doc(path), "saved"
    record(db, u, "fetching")
    data, status = fetch(db, session, u)
    if not data:
        record(db, u, status)
        return None, status
    try:
        value = parse(data, u)
    except (ValueError, KeyError, TypeError) as exc:
        record(db, u, "parse", type(exc).__name__)
        return None, "parse"
    if not value:
        record(db, u, "no-text")
        return None, "no-text"
    if urlsplit(u).hostname == LAW:
        value = value[:2]
    write_doc(path, value)
    record(db, u, "saved", "", str(path.relative_to(root)))
    return value, "saved"


def collect_host(root, host, urls):
    db = init(root)
    failures = 0
    with requests.Session() as session:
        for i, u in enumerate(urls):
            if (root / "pause").exists():
                break
            if stored(root, u).exists():
                record(db, u, "saved", "", str(stored(root, u).relative_to(root)))
                continue
            past = db.execute("SELECT status FROM jobs WHERE url=?", (u,)).fetchone()
            if past and past[0] not in ("pending", "fetching"):
                continue
            time.sleep(0.38)
            _, status = retrieve(db, root, session, u)
            if i % 50 == 0 or status != "saved":
                print(host, i, status, flush=True)
            failures = failures + 1 if status.startswith("unavailable") else 0
            if status.startswith("blocked") or failures >= 2:
                with db:
                    db.executemany(
                        "UPDATE jobs SET status=?,detail=?,last=unixepoch() WHERE url=? and status='pending'",
                        [("host-stop", status, v) for v in urls[i + 1 :]],
                    )
                break
    db.close()
    print("finished", host, flush=True)


def run(root, base):
    db = init(root)
    groups = defaultdict(list)
    old = sqlite3.connect(base.resolve().as_uri() + "?mode=ro", uri=True)
    for (u,) in old.execute("SELECT SourceUrl FROM Publication ORDER BY Id"):
        u = u.split("#")[0]
        h = urlsplit(u).hostname
        if h in HOSTS and h != BLOG:
            groups[h].append(u)
    old.close()
    contents = (root / "probes/maalem").read_bytes()
    groups[MAAL] = [
        "https://" + MAAL + a["href"]
        for a in BeautifulSoup(contents, "lxml").select(
            'main a[href^="/library/ahkam/"]'
        )
    ]
    for host in groups:
        groups[host] = list(dict.fromkeys(groups[host]))
        with db:
            db.executemany(
                "INSERT OR IGNORE INTO jobs VALUES(?,?,'pending',0,'','',0)",
                [(url, host) for url in groups[host]],
            )
    db.close()
    with ThreadPoolExecutor(len(groups)) as pool:
        tasks = [pool.submit(collect_host, root, h, urls) for h, urls in groups.items()]
        for t in tasks:
            t.result()


if __name__ == "__main__":
    run(Path(sys.argv[1]), Path(sys.argv[2]))
