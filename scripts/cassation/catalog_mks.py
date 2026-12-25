import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup

from harvest import MKS, collect_host, fetch, init, read_doc, record, stored, write_doc


def catalog(root):
    db = init(root)
    links = set()
    page = 1
    last = 1
    with requests.Session() as client:
        while page <= last:
            url = f"https://{MKS}/ar/documents/section/court-of-cassation-rulings?per_page=48&page={page}"
            path = stored(root, url)
            if path.exists():
                last, items = read_doc(path)
            else:
                time.sleep(0.85)
                record(db, url, "fetching")
                data, status = fetch(db, client, url)
                if status != "ok":
                    record(db, url, status)
                    return
                soup = BeautifulSoup(data, "lxml", from_encoding="utf8")
                items = [
                    a["href"]
                    for a in soup.select('a[href*="/ar/court-of-cassation-rulings/"]')
                    if urlsplit(a["href"]).hostname == MKS
                ]
                if not items:
                    record(db, url, "no-text")
                    return
                pages = [
                    int(x)
                    for a in soup.select('a[href*="page="]')
                    for x in re.findall(r"[?&]page=(\d+)", a["href"])
                ]
                last = max([last] + pages)
                write_doc(path, [last, items])
                record(db, url, "saved", "index", str(path.relative_to(root)))
            links.update(items)
            print(page, last, len(links), flush=True)
            page += 1
    with db:
        db.executemany(
            "INSERT OR IGNORE INTO jobs VALUES(?,?,'pending',0,'','',0)",
            [(u, MKS) for u in sorted(links)],
        )
    db.close()
    collect_host(root, MKS, sorted(links))


if __name__ == "__main__":
    catalog(Path(sys.argv[1]))
