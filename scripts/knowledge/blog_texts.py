"""Save the text of the public posts chosen by blog_index.py into blog.db, one page at a time. Resumable.

blog_texts.py <library root>     recent rulings first, then the two supreme courts, then the rest
"""

import json
import sqlite3
import subprocess
import sys
import time
import zlib
from pathlib import Path

from bs4 import BeautifulSoup


def get(url):
    for delay in (0.4, 5, 30, 120, 300):
        time.sleep(delay)
        r = subprocess.run(["curl", "-sS", "-L", "--fail", "--compressed", "-m", "90", "-A", "Mozilla/5.0", url], capture_output=True)
        body = BeautifulSoup(r.stdout, "lxml").select_one(".post-body") if r.returncode == 0 else None
        if body:
            for x in body.select("script,style"):
                x.decompose()
            return str(body)
        if r.returncode == 22 and b"404" in r.stderr:
            return None
        print("retry", r.returncode, r.stderr.decode(errors="ignore")[:90].strip(), url[-60:], flush=True)
    return None


def main(root):
    rows = json.loads((root / "blog-list.json").read_text())
    rows.sort(key=lambda r: (r["day"] < "2020", r["court"] == "النقض", r["branch"] != "مدني", -int(r["day"][:4])))
    db = sqlite3.connect(root / "blog.db", timeout=60)
    db.execute("create table if not exists post(id text primary key,body blob)")
    held = {r[0] for r in db.execute("select id from post")}
    todo = [r for r in rows if r["post"] not in held]
    for n, r in enumerate(todo, 1):
        body = get(r["url"] + "?m=1")
        if body:
            db.execute("insert or replace into post values(?,?)", (r["post"], zlib.compress(body.encode(), 9)))
            db.commit()
        if n % 200 == 0:
            print(n, len(todo), r["court"], r["day"], flush=True)
    print("done", len(rows), db.execute("select count(*) from post").fetchone()[0], flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
