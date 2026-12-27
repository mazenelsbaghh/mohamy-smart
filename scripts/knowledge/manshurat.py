"""Manshurat Qanunya (public archive of the American University in Cairo): the list of laws, then the files of chosen ones.

manshurat.py <library> index [regulations [n]]  saves every page (or n new ones) of the law or regulation list
manshurat.py <library> laws|oil|budgets      saves the record page and file of each listed law the library lacks, of that sort
manshurat.py <library> files <wanted>        the same for a JSON list of pages (node/67522)

The site asks for 10 seconds between requests and closes /search; both are kept. Resumable.
"""

import hashlib
import html
import json
import re
import sqlite3
import sys
import time
import urllib.request
from pathlib import Path

SITE = "https://manshurat.org"
PAUSE = 10
TERMS = {"laws": 23, "regulations": 25}
BUDGET = re.compile("مواز[ني]|ميزاني|حساب ختام|الحساب الختام|حسابات ختام|اعتماد[ا]? [إا]ضاف|فتح اعتماد|ربط |اعتماد خطة التنمية")
OIL = re.compile("بترول|تنقيب|التعدين")
last = 0.0


def ask(path):
    global last
    for wait in (0, 60, 300):
        time.sleep(wait + max(0, PAUSE - (time.time() - last)))
        try:
            with urllib.request.urlopen(urllib.request.Request(SITE + path, headers={"User-Agent": "Mozilla/5.0"}), timeout=90) as r:
                return r.read(), r.headers
        except OSError as e:
            error = e
        finally:
            last = time.time()
    raise error


def plain(text):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())


def records(text):
    """(page, title, number, year) of each law on a list page."""
    found = []
    parts = re.split(r'<h2[^>]*>\s*<a[^>]*href="/((?:node|content)/[^"]+)"[^>]*>', text)
    for node, rest in zip(parts[1::2], parts[2::2]):
        body = plain(rest)
        number = re.search(r"رقم الوثيقة/رقم الدعوى:\s*(\d+)", body)
        year = re.search(r"سنة الإصدار/السنة القضائية:\s*(\d{4})", body)
        found.append([node, plain(rest.split("</a>")[0]), number and number[1], year and year[1]])
    return found


def name_of(address):
    """File name of a page: its node number, or a short digest of its address."""
    return address[5:] if address.startswith("node/") else hashlib.sha1(address.encode()).hexdigest()[:16]


def index(root, name, more=None):
    """Saves the pages of the list; with `more`, at most that many new ones, so files can be fetched in between."""
    folder = root / ("list" if name == "laws" else name)
    folder.mkdir(parents=True, exist_ok=True)
    pages, n, new = None, 0, 0
    while pages is None or n <= pages:
        path = folder / f"{n}.html"
        if not path.exists():
            if new == more:
                return print("more pages left", n, pages, flush=True)
            new += 1
            path.write_bytes(ask(f"/taxonomy/term/{TERMS[name]}?page={n}")[0])
        if pages is None:
            pages = max([0] + [int(p) for p in re.findall(rf"term/{TERMS[name]}\?page=(\d+)", path.read_text(errors="ignore"))])
        n += 1
        if n % 25 == 0:
            print(n, pages, flush=True)
    print(name, len(listed(root, name)), flush=True)


# The archive's own list is wrong here; the number and year are those printed on the gazette page.
PRINTED = {"63908": ("233", "1988"), "30928": ("122", "1987"), "31019": ("87", "1974"), "31781": ("6", "1969"), "32419": ("88", "1968"), "13810": ("92", "1959"), "33366": ("163", "1963"), "34168": ("180", "1961")}


def listed(root, name="laws"):
    """Every record saved so far, newest first; also written to <name>.json."""
    folder = root / ("list" if name == "laws" else name)
    paths = sorted(folder.glob("*.html"), key=lambda p: int(p.stem))
    rows = {r[0]: r for p in paths for r in records(p.read_text(errors="ignore"))}
    (root / f"{name}.json").write_text(json.dumps(list(rows.values()), ensure_ascii=False, indent=0))
    return [(*r[:2], *PRINTED.get(r[0].rstrip("/").split("/")[-1], r[2:])) for r in rows.values()]


def missing(root, sort):
    """Pages of the listed laws whose number and year the library does not hold."""
    db = sqlite3.connect((root.parent / "statutes.db").resolve().as_uri() + "?mode=ro", uri=True)
    held = {(n.lstrip("0"), y) for n, y in db.execute("select number,year from edition where kind!='قرار'")}
    db.close()
    for address, title, number, year in listed(root):
        kind = "budgets" if BUDGET.search(title) else "oil" if OIL.search(title) else "laws"
        if kind == sort and number and year and (number.lstrip("0"), year) not in held:
            yield address


def files(root, wanted):
    folder = root / "files"
    folder.mkdir(parents=True, exist_ok=True)
    for n, address in enumerate(wanted, 1):
        node = name_of(address)
        page = folder / f"{node}.html"
        if not page.exists():
            page.write_bytes(ask("/" + address)[0])
        if any(p.suffix != ".html" for p in folder.glob(f"{node}.*")):
            continue
        link = re.search(r'href="(?:https://manshurat\.org)?(/file/\d+/download[^"]*)"', page.read_text(errors="ignore"))
        if not link:
            print("no file", node, flush=True)
            continue
        try:
            data, headers = ask(html.unescape(link[1]))
        except OSError as e:
            print("failed", node, e, flush=True)
            continue
        kind = ".pdf" if data[:4] == b"%PDF" else ".docx" if data[:2] == b"PK" else ".doc" if data[:4] == b"\xd0\xcf\x11\xe0" else ".bin"
        (folder / f"{node}{kind}").write_bytes(data)
        if n % 10 == 0:
            print(n, len(wanted), flush=True)
    print("done", len(wanted))


if __name__ == "__main__":
    here, task = Path(sys.argv[1]) / "manshurat", sys.argv[2]
    if task == "index":
        index(here, sys.argv[3] if len(sys.argv) > 3 else "laws", int(sys.argv[4]) if len(sys.argv) > 4 else None)
    elif task == "files":
        files(here, json.loads(Path(sys.argv[3]).read_text()))
    else:
        files(here, list(missing(here, task)))
