"""Save the Supreme Constitutional Court's published rulings from the court's own portal.

Only what the public search page shows a visitor: the result rows and the ruling text they link to.
Anything the portal keeps behind an account is not requested. Slow and resumable."""

import json
import re
import subprocess
import sys
import time
from calendar import monthrange
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from articles import DIGITS

SEARCH = "https://www.sccourt.gov.eg/DjangoPortal/api/RulesInsert/search-in-rules-based-on-request-es"
FIELDS = """courtType ruleText ruleWarding ruleWardingText slop courtYear ruleNumber claimed defendent uploadCaseWay ruleSubjectTypeCode
ruleStatusCode ruleType lawName lawType lawNumber lawYear lawCategory lawItem partNo baseNo excludes""".split()


def curl(*args, data=None, pause=1.5):
    """One request at a time. The portal limits visitors, so a refusal means a long wait and never a faster retry.
    The server's cipher list is refused by this Python build, curl negotiates it and checks the certificate."""
    for delay in (pause, 90, 300, 900):
        time.sleep(delay)
        r = subprocess.run(["curl", "-sS", "-m", "120", "-w", "\n%{http_code}", *args], input=data, capture_output=True)
        body, _, code = r.stdout.rpartition(b"\n")
        if r.returncode == 0 and code == b"200" and b'"status": 429' not in body[:200] and b'"status":429' not in body[:200]:
            return body
        error = r.stderr.decode(errors="ignore")[:120] or code.decode() + " " + body[:60].decode(errors="ignore")
        if code == b"404":
            break  # the portal lists the ruling but holds no file for it
        print("waiting", error, flush=True)
    raise OSError(error)


MOST = 25  # rows the portal gives for one search, whatever page is asked for


def search(start, end, years=None):
    """Every ruling between two dates. A full answer may hide more, so it is asked again by half the days, then by half the court years."""
    body = dict.fromkeys(FIELDS) | dict(identical=False, ruleDateFrom=str(start), ruleDateTo=str(end), courtYear=years, pageNo=1, pageSize=50)
    answer = json.loads(curl("-H", "Content-Type: application/json", "--data-binary", "@-", SEARCH, data=json.dumps(body).encode(), pause=12))
    if not answer.get("isSucceeded"):
        raise ValueError(answer.get("errorMessage"))
    rows = answer["data"]
    if len(rows) < MOST:
        return rows
    if start < end:
        middle = start + (end - start) // 2
        parts = search(start, middle, years) + search(middle + timedelta(days=1), end, years)
    else:
        years = years or list(range(1, start.year - 1977))
        if len(years) == 1:
            return rows
        parts = search(start, end, years[: len(years) // 2]) + search(start, end, years[len(years) // 2 :])
    return list({r["ruleId"]: r for r in rows + parts}.values())


def month_of(year, month):
    return search(date(year, month, 1), date(year, month, monthrange(year, month)[1]))


def listing(root, first, last):
    """The month filter of the public search form. A list saved with exactly the most rows predates the split search and is asked again."""
    root.mkdir(parents=True, exist_ok=True)
    for year in range(last.year, first - 1, -1):
        for month in range(12, 0, -1):
            out = root / f"list-{year}-{month:02}.json"
            if date(year, month, 1) > last or (out.exists() and len(json.loads(out.read_text())) != MOST):
                continue
            rows = month_of(year, month)
            out.write_text(json.dumps(rows, ensure_ascii=False))
            print(year, month, len(rows), flush=True)


def case(text):
    m = re.search(r"(\d+)\D*?لسنة\s*(\d+)", text or "")
    return (int(m[1]), int(m[2])) if m else None


def elsewhere(root):
    """(number, year) of the rulings whose full text another public source holds."""
    held = set()
    for f in (root.parent / "laweg" / "constitutional").glob("index-*.json"):
        held |= {case(title.translate(DIGITS)) for _, title in json.loads(f.read_text())}
    blog = root.parent / "blog-list.json"
    if blog.exists():
        held |= {(int(r["number"]), int(r["year"])) for r in json.loads(blog.read_text()) if r["court"] == "الدستورية العليا"}
    return held


def texts(root):
    """The file links of a search answer expire, so each month is searched again just before its files are read.
    Texts that another source holds are left alone, to spare the court's server."""
    held, states = elsewhere(root), Counter()
    for f in sorted(root.glob("list-*.json"), reverse=True):
        wanted = {r["ruleId"] for r in json.loads(f.read_text()) if case(r["caseInfo"]) not in held and not (root / f"{r['ruleId']}.html").exists()}
        if not wanted:
            continue
        year, month = map(int, f.stem.split("-")[1:])
        fresh = month_of(year, month)
        for r in fresh:
            if r["ruleId"] not in wanted or not r.get("filePath"):
                continue
            try:
                (root / f"{r['ruleId']}.html").write_bytes(curl(r["filePath"]))
                states["saved"] += 1
            except OSError as e:
                states[str(e)[:40]] += 1
        print(f.stem, dict(states), flush=True)


if __name__ == "__main__":
    root = Path(sys.argv[1]) / "constitutional"
    listing(root, int(sys.argv[2]), date.today())
    texts(root)
