"""Validate an isolated reader, preserve source files and package the two tiers separately."""

import csv
import json
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

from bundle3 import compress, fingerprint
from complete_pages import pdf_text
from complete_report import acceptable
from scan_pages import render
from wave_report import readonly


def readrows(dest, name):
    with (dest / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))[1:]


def verify(base, dest):
    stats = json.loads((dest / "counts.json").read_text())
    html = (dest / "index.html").read_text()
    records = readrows(dest, "complete.csv")
    pending = readrows(dest, "unresolved.csv")
    publications = readrows(dest, "published.csv")
    trail = readrows(dest, "external.csv")
    ids = [int(r[0]) for r in records + pending]
    with readonly(base / "library.db") as db:
        keys = {
            i: (str(a), str(y), s)
            for i, a, y, s in db.execute(
                "SELECT Id,Appeal,JudicialYear,SessionDay FROM LibraryEntry"
            )
        }
    assert len(set(ids)) == len(ids) == len(keys) == stats["entries"]
    assert all(
        keys[int(r[0])] == tuple(r[1:4]) for r in records + pending + publications
    )
    assert len(records) == stats["pdfEntries"] and len(pending) == stats["excluded"]
    pending_ids = {r[0] for r in pending}
    assert len(publications) == stats["otherPublished"]
    assert all(
        r[0] in pending_ids and fingerprint(dest / r[-2]) == r[-1] for r in publications
    )
    assert {dest / r[-2] for r in publications} == set(
        (dest / "published").glob("*.txt")
    )
    assert {dest / r[6] for r in records} == set((dest / "pdf").glob("*.pdf"))
    assert len({r[13] for r in records}) == stats["uniquePDFs"]
    assert len(trail) == stats["reviewedLinks"]
    assert sum(t[6] == "مستوفٍ للفحص" for t in trail) == len(records) - 1
    for r in records:
        assert all(acceptable(r[i]) for i in (11, 12, 15))
        assert len(r) == 19 and urlsplit(r[11]).hostname != urlsplit(r[15]).hostname
        assert r[6] in html and r[13] in html
        assert "بصرية" in r[8]
        path = dest / r[6]
        assert fingerprint(path) == r[13]
        assert len(pdf_text(path)) == int(r[7])
        for n in range(1, int(r[7]) + 1):
            bitmap = render(path, n, 620)
            assert bitmap.startswith(b"P5") and len(bitmap) > 30000, (path, n)
            assert sum(v < 155 for v in bitmap) > 140, (path, n)
    print(
        "Verified",
        len(ids),
        "records,",
        stats["pdfPages"],
        "rendered pages,",
        len(trail),
        "checks",
        flush=True,
    )


def package(base, folder, dest):
    if (
        "Catalog finished" not in (folder / "collect.log").read_text()
        or "Second pass" not in (folder / "identity.log").read_text()
    ):
        raise ValueError("Unfinished")
    verify(base, dest)
    code = Path(__file__).resolve().parent
    raw = {}
    for pattern in (
        "case-*",
        "item-*.html",
        "1153-*.html",
        "1171-*.html",
        "30411.pdf",
        "matches.jsonl",
        "visual.jsonl",
        "structure.csv",
        "robots.txt",
        "listing.json",
        "collect.log",
        "pages.log",
        "identity.log",
        "tests.log",
        "gather.log",
        "listing.log",
    ):
        for f in folder.glob(pattern):
            if f.is_file() and f.suffix not in (".tmp", ".partial"):
                raw[f.name] = f
    for pattern in ("*.py", "complete*.tpl", "check_complete.cjs", "requirements.txt"):
        for f in code.glob(pattern):
            raw["code/" + f.name] = f
    raw["baseline.sha256"] = base / "SHA256SUMS"
    for r in readrows(dest, "external.csv"):
        if r[-1]:
            assert r[-1] in raw and fingerprint(raw[r[-1]]) == r[-2]
    compress(dest / "evidence.zip", raw)
    files = {
        f.relative_to(dest).as_posix(): f
        for f in dest.rglob("*")
        if folder not in f.parents
        and f.is_file()
        and f.name not in ("evidence.zip", "SHA256SUMS")
    }
    (dest / "SHA256SUMS").write_text(
        "".join(f"{fingerprint(f)}  {k}\n" for k, f in sorted(files.items()))
    )
    files["SHA256SUMS"] = dest / "SHA256SUMS"
    compress(dest.with_suffix(".zip"), files)
    with zipfile.ZipFile(dest.with_suffix(".zip")) as z:
        assert not z.testzip() and set(z.namelist()) == set(files)


if __name__ == "__main__":
    package(*map(Path, sys.argv[1:4]))
