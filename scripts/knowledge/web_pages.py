"""Save the public pages listed in <list>.json (title and address) into <list>/. One request at a time per site, resumable."""

import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def page(root, name, url):
    return root / name / (hashlib.sha1(url.encode()).hexdigest()[:16] + ".html")


def fetch(path, url):
    if path.exists():
        return "kept"
    for delay in (1, 8, 30):
        time.sleep(delay)
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=60) as r:
                path.write_bytes(r.read())
            return "saved"
        except urllib.error.HTTPError as e:
            if e.code in (403, 404, 410):
                return str(e.code)
            error = str(e.code)
        except OSError as e:
            error = type(e).__name__
    return error


if __name__ == "__main__":
    root, name = Path(sys.argv[1]), sys.argv[2]
    (root / name).mkdir(exist_ok=True)
    states = []
    for r in json.loads((root / f"{name}-list.json").read_text()):
        states.append(fetch(page(root, name, r["url"]), r["url"]))
        if states[-1] not in ("kept", "saved"):
            print(states[-1], r["url"], flush=True)
    print({s: states.count(s) for s in set(states)})
