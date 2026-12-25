"""Fetch the full text of articles that the law index pages of the publisher cut at 420 characters.

The index page of a law shows only the start of each long article; the article's own page has all of it.
Saves one page per article, slow and resumable: full_articles.py output/legal-knowledge output/legal-library
"""

import hashlib
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote


def page_path(root, link):
    return root / "mizan" / (hashlib.sha256(link.encode()).hexdigest()[:24] + ".html")


def cut_articles(old):
    db = sqlite3.connect((old / "laws.db").resolve().as_uri() + "?mode=ro", uri=True)
    rows = db.execute("select edition,item,body,link from part where edition not like 'mks-%' and rtrim(body) like '%…'").fetchall()
    db.close()
    return rows


def fetch(job):
    root, link = job
    path = page_path(root, link)
    if path.exists():
        return "kept"
    error = ""
    for delay in (0.5, 6, 25):
        time.sleep(delay)
        try:
            request = urllib.request.Request(quote(link, safe=":/%"), headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=45) as r:
                path.write_bytes(r.read())
            return "saved"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return "404 " + link
            error = str(e.code)
        except OSError as e:
            error = type(e).__name__
    return error + " " + link


if __name__ == "__main__":
    old, root = Path(sys.argv[1]), Path(sys.argv[2])
    (root / "mizan").mkdir(exist_ok=True)
    links = list(dict.fromkeys(link for *_, link in cut_articles(old)))
    with ThreadPoolExecutor(3) as pool:
        states = list(pool.map(fetch, [(root, link) for link in links]))
    print({s: states.count(s) for s in set(states)})
