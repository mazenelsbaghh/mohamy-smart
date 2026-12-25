"""Collect additional publications listed under specific Court of Cassation panels."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from publications import crawl, page
from register import index

GROUPS = {
    "civil": 1171,
    "criminal": 1153,
    "labour": 4709,
    "family": 4485,
    "general": 1039,
    "topic": 714,
}


def collect(root):
    crawl(root / "publications", GROUPS)
    data = {row["url"]: row for row in index(root, GROUPS)}
    print("panel listings", len(data), flush=True)
    for row in data.values():
        row.update(group="cases", match="")
    (root / "panel.json").write_text(
        json.dumps(list(data.values()), ensure_ascii=False)
    )

    def fetch(r):
        return bool(page(r["url"], root / "documents" / (r["id"] + ".gz")))

    with ThreadPoolExecutor(2) as pool:
        print("covered", sum(pool.map(fetch, data.values())))


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
