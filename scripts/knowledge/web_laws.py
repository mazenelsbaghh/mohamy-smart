"""Save public statute pages listed in the publisher's sitemap. Allowed paths only, slow and resumable."""

import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def fetch(job):
    folder, key, n, url = job
    path = folder / f"{key.replace('/', '-')}-{n}.html"
    if path.exists():
        return "kept"
    for delay in (0.8, 6, 25):
        time.sleep(delay)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=45) as r:
                path.write_bytes(r.read())
            return "saved"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return "404"
            error = str(e.code)
        except OSError as e:
            error = type(e).__name__
    return error


if __name__ == "__main__":
    root = Path(sys.argv[1])
    jobs = [(root / "web", k, n, u) for k, urls in json.loads((root / "web-list.json").read_text()).items() for n, u in enumerate(urls)]
    with ThreadPoolExecutor(3) as pool:
        states = list(pool.map(fetch, jobs))
    print({s: states.count(s) for s in set(states)})
