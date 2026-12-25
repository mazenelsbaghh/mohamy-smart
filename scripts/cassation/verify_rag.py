"""Acceptance checks on the actual archive, the vector index and both retrieval paths."""

import csv
import hashlib
import json
import sys
import zlib
from collections import defaultdict
from pathlib import Path

import numpy as np

from rag_overlap import locate
from rag_search import Library, Query


def verify_db(db):
    assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
    assert not db.execute("pragma foreign_key_check").fetchall()
    assert not db.execute(
        """select h.eid from hearing h left join publication p using(eid) where doc is null"""
    ).fetchall()
    for table, n in [
        ("hearing", 22661),
        ("audit", 75784),
        ("publication", 56385),
        ("library", 56385),
    ]:
        assert db.execute("select count(*)from " + table).fetchone()[0] == n
    assert not db.execute(
        "select id from passage except select rowid from words"
    ).fetchall()
    assert not db.execute(
        "select doc from publication except select rowid from library"
    ).fetchall()
    assert not db.execute(
        "select a.pid from audit a join audit b on a.leader=b.pid where a.eid<>b.eid"
    ).fetchall()
    assert not db.execute(
        "select q.id from passage q join publication d using(doc) where level='quote' and (d.status!='publisher' or d.kind!='reasons' or d.support is null or d.support=d.url)"
    ).fetchall()
    assert not db.execute(
        "select q.id from passage q join publication d using(doc) where level='summary' and d.status not in ('court_rule','court_summary')"
    ).fetchall()
    print("Integrity, scope, isolated tiers and complete FTS index passed")


def verify_text(db):
    spans = defaultdict(list)
    for doc, lo, hi in db.execute("select doc,lo,hi from audit"):
        spans[doc].append((lo, hi))
    for doc, sha, blob, url in db.execute("select doc,sha,body,url from publication"):
        raw = zlib.decompress(blob)
        assert hashlib.sha256(raw).hexdigest() == sha and url.startswith("https://")
        body = raw.decode()
        assert all(
            0 <= lo < hi <= len(body) and body[lo:hi].strip() for lo, hi in spans[doc]
        )
    for text, second, lo, hi, body in db.execute(
        "select q.body,c.body,c.lo,c.hi,s.body from corroboration c join passage q using(id,eid) join publication s on c.doc=s.doc and c.eid=s.eid"
    ):
        assert zlib.decompress(body).decode()[lo:hi] == second and locate(second, text)
    print("All source hashes, spans and parallel publications passed")


def verify_exports(folder, lib):
    ids = set()
    for name in ("quote", "summary"):
        for line in (folder / (name + ".jsonl")).read_text().splitlines():
            row = json.loads(line)
            idx = row["source_id"]
            assert idx not in ids and row == lib.evidence(idx)
            assert row["level"] == name and row["approved"] is False
            assert lib.validates(row) == (name == "quote")
            assert not lib.validates(dict(row, year=row["year"] + 1))
            ids.add(idx)
    assert ids == {idx for idx in lib.records if idx > 0}
    with (folder / "catalog.csv").open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        next(reader)
        assert {int(r[0]) for r in reader} == {-idx for idx in lib.records if idx < 0}
    print("Checked exports", len(ids), "and rejected altered citations")


def semantic(lib):
    probes = [
        "انتفاء القصد الجنائي في جريمة القتل العمد",
        "انتفاء قصد إزهاق الروح",
        "الدفاع الشرعي",
        "شهادة الشهود",
        "بطلان التفتيش لانتفاء حالة التلبس",
        "بطلان بيع ملك الغير",
        "القصور في التسبيب",
        "حجية الأمر المقضي",
        "الاعتراف تحت الإكراه",
        "تقدير التعويض",
        "التقادم",
        "عبء الإثبات",
    ]
    for phrase in probes:
        hits = lib.context(Query(phrase, limit=3))["evidence"]
        assert hits and all(lib.validates(r) for r in hits), phrase
        assert len({r["entry"] for r in hits}) == len(hits)
        if "قتل" in phrase or "الروح" in phrase:
            assert all("قتل" in r["quote"] or "زهاق" in r["quote"] for r in hits)
        print(phrase, [r["source_id"] for r in hits])
    assert set(lib.ids) == set(lib.records)
    assert np.isfinite(lib.matrix).all() and np.allclose(
        np.linalg.norm(lib.matrix, axis=1), 1
    )
    assert lib.search(Query("العقود الذكية في المريخ")) == []
    print("Normalized finite vectors", len(lib.ids))


def filters(lib):
    for phrase in ("١١٢٣٨ / ٥٩", "الطعن رقم 11238 لسنة 59 ق"):
        hits = lib.context(Query(phrase, branch="جنائي", day="1990-05-17"))["evidence"]
        assert hits and all(r["entry"] == 25757 for r in hits)
        assert not lib.search(Query(phrase, day="1990-05-18"))
        assert not lib.search(Query(phrase, branch="مدني"))
    assert not lib.search(Query(""))
    for mode in ("summary", "explore"):
        query = Query("التفتيش", mode=mode)
        hits = lib.search(query)
        assert hits and all("quote" not in row for row in hits)
        try:
            lib.context(query)
        except ValueError:
            pass
        else:
            raise AssertionError(mode)
    a, y = lib.db.execute(
        "select appeal,year from hearing group by appeal,year having count(*)>1 limit 1"
    ).fetchone()
    assert not lib.context(Query(f"{a}/{y}"))["evidence"]
    print("Numeric references, date, branch, abstention and isolation passed")


def verify(folder):
    lib = Library(folder)
    try:
        verify_db(lib.db)
        verify_text(lib.db)
        verify_exports(folder, lib)
        semantic(lib)
        filters(lib)
    finally:
        lib.close()


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
