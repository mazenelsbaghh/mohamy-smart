"""Resume rate-limited requests only after backoff. Cached documents are always reused."""

import sys
import time
from pathlib import Path

import requests

from harvest import CC, init, record, retrieve, stored


def resume(root):
    db = init(root)
    urls = [
        u
        for (u,) in db.execute(
            'SELECT url FROM jobs WHERE host=? AND status IN ("host-stop","blocked-429","pending","fetching") order by rowid',
            (CC,),
        )
    ]
    with requests.Session() as session:
        for i, u in enumerate(urls):
            if (root / "pause").exists():
                return
            p = stored(root, u)
            if p.exists():
                record(db, u, "saved", "", str(p.relative_to(root)))
                continue
            count = db.execute(
                "SELECT count(*) FROM history h JOIN jobs j ON h.url=j.url WHERE j.host=? AND h.outcome='429'",
                (CC,),
            ).fetchone()[0]
            last = (
                db.execute(
                    "SELECT max(h.at) FROM history h JOIN jobs j ON h.url=j.url WHERE j.host=? AND h.outcome='429'",
                    (CC,),
                ).fetchone()[0]
                or 0
            )
            while count <= 3:
                wait = last + 60 * 2**count - time.time()
                if wait > 0:
                    time.sleep(wait)
                time.sleep(0.82)
                _, status = retrieve(db, root, session, u)
                if i % 50 == 0 or status != "saved":
                    print(i, status, flush=True)
                if status != "blocked-429":
                    break
                count += 1
                last = time.time()
            if count > 3 or status.startswith(("blocked", "unavailable")):
                print("Stopped for host restriction", flush=True)
                return


if __name__ == "__main__":
    resume(Path(sys.argv[1]))
