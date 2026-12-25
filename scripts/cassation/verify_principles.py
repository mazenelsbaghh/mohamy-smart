"""Compare the exported review ledger to both original SQLite and CSV representations."""

import csv
import json
import sys
from pathlib import Path

from principle_report import NOTES, SHORT
from principle_rules import COURT, DUP, clean_quote, compact
from wave_report import readonly


def read_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream)
        next(rows)
        yield from rows


def check_sources(db):
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert not db.execute("PRAGMA foreign_key_check").fetchone()
    for query in [
        """SELECT p.Id FROM lib.LegalPrinciple p JOIN lib.Assessment a ON a.DocumentId=p.DocumentId
        WHERE a.Trust<>'isolated' EXCEPT SELECT pid FROM audit""",
        """SELECT a.pid FROM audit a JOIN lib.LegalPrinciple p ON p.Id=a.pid WHERE p.DocumentId<>a.doc
        OR p.StartOffset<>a.start OR p.EndOffset<>a.original_end OR a.quote<>substr(p.Quote,1,a.end-a.start)
        OR (a.original_end>a.end AND substr(p.Quote,length(a.quote)+1)<>' ا')""",
        """SELECT d.pid FROM decisions d JOIN decisions l ON d.leader=l.pid
        WHERE d.eid<>l.eid OR d.wording<>l.wording OR l.pid<>l.leader""",
        """SELECT d.pid FROM decisions d JOIN sources s ON d.matched=s.doc
        WHERE d.eid<>s.eid OR s.kind NOT IN ('reasons','inspected') OR (d.doc=s.doc AND d.end>d.lo)""",
    ]:
        assert not db.execute(query + " LIMIT 1").fetchone(), query


def check_passage(db, r):
    if not r[28]:
        return
    body = db.execute(
        "SELECT Body FROM lib.DocumentText WHERE Id=?", (r[28],)
    ).fetchone()[0]
    lo, hi = int(r[29]), int(r[30])
    assert COURT.search(body[:lo]), r[0]
    assert r[21] == body[lo:hi], r[0]
    assert compact(r[21]) == compact(clean_quote(r[7]).strip(" .،؛•")), r[0]


def check_files(db, base, dest):
    expected = json.loads((base / "counts.json").read_text())["eligiblePrinciples"]
    ids = set()
    for old, new in zip(
        read_rows(base / "principles.csv"), read_rows(dest / "all.csv"), strict=True
    ):
        assert len(new) == 32
        assert old[:3] == new[1:4] and old[4:7] == new[8:11]
        assert old[7:] == [new[24], new[25], new[27]]
        assert old[3] in (new[7], new[7] + " ا"), new[0]
        check_passage(db, new)
        ids.add(int(new[0]))
    assert (
        len(ids) == expected == db.execute("SELECT count(*) FROM audit").fetchone()[0]
    )
    print("Verified all original records, corrections, and matched spans", len(ids))


def check_desk(db, dest):
    html = (dest / "index.html").read_text()
    (_, short, records), _ = json.JSONDecoder().raw_decode(
        html.split("const [stats,short,rows]=", 1)[1]
    )
    priority = {int(r[0]) for r in read_rows(dest / "priority.csv")}
    assert set(short) == set(SHORT)
    assert priority == {
        r[0]
        for r in db.execute("SELECT pid FROM decisions WHERE decision IN (?,?)", SHORT)
    }
    assert {r[0] for r in records} == priority | NOTES.keys()
    assert {int(r[0]) for r in read_rows(dest / "examples.csv")} == NOTES.keys()
    assert {int(r[0]) for r in read_rows(dest / "duplicates.csv")} == {
        r[0] for r in db.execute("SELECT pid FROM decisions WHERE decision=?", (DUP,))
    }
    print("Verified review set", len(priority), "Individual examples", len(NOTES))


def verify(base, dest):
    with readonly(dest / "review.db") as db:
        db.execute(
            "ATTACH DATABASE ? AS lib",
            ((base / "library.db").resolve().as_uri() + "?mode=ro",),
        )
        check_sources(db)
        check_files(db, base, dest)
        check_desk(db, dest)


if __name__ == "__main__":
    verify(*map(Path, sys.argv[1:3]))
