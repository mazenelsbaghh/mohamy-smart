"""Resolve Blogger display and tracking variants against actually retrieved articles."""

import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import requests

from archive_links import canonical
from harvest import BLOG, init, read_doc, record, retrieve


def resolve(root):
    db = init(root)
    pages = {}
    for folder in [root / "riwaq", root / "collected" / BLOG]:
        for file in sorted(folder.glob("*.gz")):
            for row in read_doc(file)[0]:
                pages.setdefault(row[0], file)
    with requests.Session() as session:
        for (raw,) in db.execute(
            "SELECT url FROM jobs WHERE status='no-text' AND host=?", (BLOG,)
        ).fetchall():
            plain = canonical(raw)
            if (
                not plain
                or plain == raw
                or not set(parse_qs(urlsplit(raw).query)) <= {"m", "fbclid"}
            ):
                continue
            if plain not in pages:
                time.sleep(0.55)
                data, status = retrieve(db, root, session, plain)
                if status.startswith(("blocked", "unavailable")):
                    break
                if not data or not any(row[0] == plain for row in data[0]):
                    continue
                pages[plain] = (
                    root
                    / db.execute(
                        "select path from jobs where url=?", (plain,)
                    ).fetchone()[0]
                )
            path = str(pages[plain].relative_to(root))
            record(db, plain, "saved", "canonical article", path)
            record(db, raw, "saved", "canonical " + plain, path)
            print(plain, flush=True)


if __name__ == "__main__":
    resolve(Path(sys.argv[1]))
