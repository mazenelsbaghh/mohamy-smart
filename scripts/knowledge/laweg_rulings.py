"""Save the Supreme Administrative and Supreme Constitutional Court rulings that laweg.net publishes from the official volumes.

The index comes from the site's own search form, one judicial year at a time. A ruling listed under several subjects
is read once. One request at a time, resumable."""

import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

from bs4 import BeautifulSoup

SITE = "https://www.laweg.net/"
COURTS = {"administrative": "13124", "constitutional": "13125"}
FIELD = "ctl00$ContentPlaceHolder1$ctl00$"
CASE = re.compile(r"الحكم رقم\s*(.+?)\s*لسنة\s*(\d+)\s*ق\s*(?:\((.*)\))?\s*$")


def curl(url, jar, data=None, pause=0.7):
    for delay in (pause, 15, 60, 300):
        time.sleep(delay)
        args = ["curl", "-sS", "-L", "--fail", "-m", "120", "-b", jar, "-c", jar, url]
        r = subprocess.run(args + (["--data-binary", "@-"] if data else []), input=data, capture_output=True)
        if r.returncode == 0 and len(r.stdout) > 500:
            return r.stdout
    raise OSError(url + " " + r.stderr.decode(errors="ignore")[:120])


def form(page):
    out = {}
    for i in page.select("input[name],select[name]"):
        if i.name == "select":
            o = i.select_one("option[selected]") or i.select_one("option")
            out[i["name"]] = o.get("value", "") if o else ""
        elif i.get("type") in ("hidden", "text"):
            out[i["name"]] = i.get("value", "")
    return out


def years(url, jar):
    page = BeautifulSoup(curl(url, jar), "lxml")
    return sorted((int(o["value"]) for o in page.select(f'select[name="{FIELD}ddlMainSearchYear"] option') if o["value"] != "0"), reverse=True)


def index(url, year, jar):
    page = BeautifulSoup(curl(url, jar), "lxml")
    rows, number, last = [], 1, 1
    while number <= last:
        if number == 1:
            data = form(page) | {FIELD + "ddlMainSearchYear": str(year), FIELD + "btnMainSearch": "إبحث"}
        else:
            data = form(page) | {"__EVENTTARGET": FIELD + "ddlMainSearchPaging", "__EVENTARGUMENT": "", FIELD + "ddlMainSearchPaging": str(number)}
        page = BeautifulSoup(curl(url, jar, urllib.parse.urlencode(data).encode()), "lxml")
        found = [(re.search(r"JID=(\d+)", a["href"])[1], " ".join(a.get_text(" ").split())) for a in page.select('a[href*="JID="]')]
        rows += [r for r in found if r not in rows]
        last = max([int(o["value"]) for o in page.select(f'select[name="{FIELD}ddlMainSearchPaging"] option')] or [1])
        number += 1
    return rows


def save(root, jid, jar):
    path = root / f"{jid}.html"
    if path.exists():
        return "kept"
    frame = BeautifulSoup(curl(f"{SITE}Default.aspx?action=LawEg&Type=16&JID={jid}", jar), "lxml").select_one('iframe[src*="NID="]')
    if not frame:
        return "no text"
    query = frame["src"].split("?", 1)[1]
    path.write_bytes(f"<!-- {SITE}framePlain.aspx?{query} -->\n".encode() + curl(SITE + "framePlain.aspx?" + query, jar))
    return "saved"


def court(root, name, jar):
    folder = root / "laweg" / name
    folder.mkdir(parents=True, exist_ok=True)
    url = f"{SITE}Default.aspx?action=LawEg&Type=12&PFIID={COURTS[name]}&SP=1"
    listed = years(url, jar)
    for year in listed:
        out = folder / f"index-{year}.json"
        if not out.exists():
            rows = index(url, year, jar)
            out.write_text(json.dumps(rows, ensure_ascii=False))
            print(name, year, len(rows), flush=True)
    seen, states = set(), []
    for year in listed:
        for jid, title in json.loads((folder / f"index-{year}.json").read_text()):
            m = CASE.search(title)
            key = (re.sub(r"\D+", "-", m[1]), m[2]) if m else jid
            if key in seen:
                continue
            seen.add(key)
            try:
                states.append(save(folder, jid, jar))
            except OSError as e:
                states.append("failed")
                print(e, flush=True)
    print(name, {s: states.count(s) for s in set(states)}, "rulings", len(seen), flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as d:
        for name in sys.argv[2:] or COURTS:
            court(Path(sys.argv[1]), name, d + "/jar")
