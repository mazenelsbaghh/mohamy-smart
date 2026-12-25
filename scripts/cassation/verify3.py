"""Fail the deliverable on unresolved jobs, lost source texts, unsafe joins or reader drift."""

import base64
import csv
import gzip
import hashlib
import json
import sys
from pathlib import Path

from sources import digest
from verify import verify_provenance
from wave_report import readonly


def check_baseline(db, baseline):
    db.execute("ATTACH DATABASE ? AS prev", (baseline.resolve().as_uri() + "?mode=ro",))
    for table, cols in [
        ("LibraryEntry", "*"),
        ("ReferenceLink", "*"),
        ("DocumentText", "Id,EntryId,ReferenceId,Kind,BodyHash,Approved"),
        ("LegalPrinciple", "Id,DocumentId,StartOffset,EndOffset"),
        ("SourceBook", "Id,FileHash,Title,Pages,SourceUrl"),
    ]:
        assert not db.execute(
            f"SELECT {cols} FROM prev.{table} EXCEPT SELECT {cols} FROM main.{table} LIMIT 1"
        ).fetchone(), table
    assert db.execute("SELECT count(*) FROM prev.LibraryEntry").fetchone() == (39383,)
    assert db.execute("SELECT sum(PrevLead) FROM CandidateReview").fetchone() == (663,)
    for table in ("DocumentText", "PendingText"):
        for text, sha in db.execute(f"SELECT Body,BodyHash FROM {table}"):
            assert digest(text) == sha
    verify_provenance(db)


def check_integrity(db, final):
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert not db.execute("PRAGMA foreign_key_check").fetchone()
    checks = [
        "SELECT Id FROM LibraryEntry EXCEPT SELECT EntryId FROM Progress",
        """SELECT v.DocumentId FROM VolumeSupport v JOIN DocumentText d ON d.Id=v.DocumentId
        JOIN Assessment a ON a.DocumentId=d.Id JOIN ReferenceLink r ON v.ReferenceId=r.Id
        JOIN Publication p ON p.Id=r.PublicationId JOIN ReferenceLink q ON d.ReferenceId=q.Id
        JOIN Publication b ON q.PublicationId=b.Id WHERE d.EntryId<>r.EntryId OR b.SourceHost<>'docs.google.com'
        OR p.SourceHost<>'ahmedazimelgamel.blogspot.com' OR a.Trust<>'supported' OR a.SupportingDoc IS NOT NULL
        OR r.SourceRole<>'volume_index' OR cast(r.SourcePage AS INT)<>v.PrintPage OR d.Kind<>'extract'""",
        "SELECT Id FROM DocumentText EXCEPT SELECT DocumentId FROM Assessment",
        "SELECT DocumentId FROM SupportingReference WHERE RefId IS NULL",
        """SELECT a.DocumentId FROM Assessment a JOIN DocumentText d ON d.Id=a.DocumentId
       JOIN DocumentText s ON s.Id=a.SupportingDoc JOIN ReferenceLink r ON r.Id=d.ReferenceId
       JOIN ReferenceLink t ON t.Id=s.ReferenceId JOIN Publication p ON p.Id=r.PublicationId
       JOIN Publication u ON u.Id=t.PublicationId WHERE s.EntryId<>d.EntryId OR s.BodyHash=d.BodyHash OR u.SourceHost=p.SourceHost""",
        """SELECT d.Id FROM Assessment a JOIN DocumentText d ON d.Id=a.DocumentId
       JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication p ON p.Id=r.PublicationId
       WHERE (a.Trust='official' AND (p.SourceHost<>'cc.gov.eg' OR d.Kind NOT LIKE 'official%'))
          OR (a.Trust='book' AND (r.SourcePage='' OR instr(p.SourceUrl,'#page=')=0))
          OR (a.Trust<>'isolated' AND (p.Title='' OR p.SourceUrl NOT LIKE 'https://%'))""",
        """SELECT c.Appeal FROM CandidateReview c LEFT JOIN LibraryEntry l ON c.EntryId=l.Id
       WHERE (c.Result='add' AND (c.EntryId IS NULL OR l.Appeal<>c.Appeal OR l.JudicialYear<>c.JudicialYear OR l.SessionDay<>c.SessionDay))
         OR (c.Result='hold' AND c.EntryId IS NOT NULL)""",
        """SELECT i.BookId FROM ImagePage i JOIN SourceBook s ON s.Id=i.BookId
        WHERE i.PageNo<1 OR i.PageNo>s.Pages""",
        """SELECT c.EntryId FROM VisualCheck c WHERE (Decision='pending' AND EntryId IS NOT NULL) OR (Decision!='pending' AND EntryId IS NULL)""",
        """SELECT Url FROM Retrieval r WHERE Attempts<>(SELECT count(*) FROM Attempt a WHERE a.Url=r.Url)""",
        "SELECT Id FROM LibraryEntry EXCEPT SELECT EntryId FROM ReferenceLink WHERE SourceRole='primary'",
        "SELECT EntryId FROM ReferenceLink WHERE SourceRole='primary' GROUP BY EntryId HAVING count(*)<>1",
    ]
    if final:
        checks.extend(
            [
                "SELECT Url FROM Retrieval WHERE Status IN ('pending','fetching')",
                "SELECT Url FROM Retrieval WHERE Status='host-stop' AND Host NOT IN ('lawhub.info','fahmqanon.com')",
                "SELECT Url FROM EntrySources WHERE Result='unresolved'",
                "SELECT Url FROM Compilation WHERE Stage='unavailable'",
            ]
        )
    for sql in checks:
        row = db.execute(sql + " LIMIT 1").fetchone()
        assert not row, (sql, row)
    assert db.execute("SELECT count(*) FROM VisualCheck").fetchone() == (29,)
    assert db.execute(
        "SELECT count(*) FROM Progress WHERE BestType='inspected'"
    ).fetchone() == (1,)


def verify_catalog(db, dest, stats):
    raw = (
        (dest / "index.html")
        .read_text()
        .split("const [stats,labels,publications,rows,bodies]=", 1)[1]
    )
    (_, _labels, pubs, rows, bodies), _ = json.JSONDecoder().raw_decode(raw)
    del raw
    assert len(rows) == len(bodies) == stats["readerPublications"]
    assert len({r[0] for r in rows}) == stats["verifiedReaderEntries"]
    mapping = {row[11]: row for row in rows}
    count = 0
    for (
        doc,
        body,
        sha,
        trust,
        content,
        publication,
    ) in db.execute("""SELECT d.Id,d.Body,d.BodyHash,a.Trust,a.Content,r.PublicationId FROM DocumentText d
       JOIN Assessment a ON a.DocumentId=d.Id JOIN ReferenceLink r ON r.Id=d.ReferenceId WHERE a.Trust<>'isolated' AND a.Content NOT IN ('page','index')"""):
        r = mapping[doc]
        assert r[5:8] == [trust, content, publication] and r[9] in body
        assert str(r[7]) in pubs and (trust != "supported" or str(r[12][0]) in pubs)
        text = gzip.decompress(
            base64.b64decode(bodies[str(doc)], validate=True)
        ).decode()
        assert text == body and digest(text) == sha == r[15]
        count += 1
    assert count == len(rows)
    print("Qualified offline texts checked", count, flush=True)


def check_snapshot(db, root):
    from sources import normal
    from volume_match import LOCATOR, lines

    for (
        a,
        y,
        dt,
        branch,
        locator,
        title,
        volume,
        page,
        line,
    ) in db.execute("""SELECT e.Appeal,e.JudicialYear,e.SessionDay,e.Branch,q.SourcePage,p.Title,v.OfficeYear,v.PrintPage,v.MatchedLine
        FROM VolumeSupport v JOIN DocumentText d ON d.Id=v.DocumentId JOIN LibraryEntry e ON e.Id=d.EntryId
        JOIN ReferenceLink r ON v.ReferenceId=r.Id JOIN Publication p ON p.Id=r.PublicationId JOIN ReferenceLink q ON q.Id=d.ReferenceId"""):
        m = LOCATOR.fullmatch(normal(locator))
        assert m and int(m[1]) == page and int(m[2]) == volume
        assert ((a, y, dt), branch, volume, page, line) in list(lines(title, line)), (
            title,
            line,
        )
    for url, path in db.execute(
        "SELECT Url,CachedFile FROM Retrieval WHERE CachedFile<>''"
    ):
        assert (root / path).is_file(), url
    hashes = {
        r[0]
        for r in db.execute(
            "SELECT FileHash FROM Compilation WHERE FileHash IS NOT NULL"
        )
    }
    assert hashes == {
        hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (root / "treatises").glob("*.docx")
    }
    files = list((root / "ocr").glob("*/*/*.txt"))
    assert (
        files
        and len(files) == db.execute("SELECT count(*) FROM ImagePage").fetchone()[0]
    )
    for p in files:
        assert (root / "digits" / p.relative_to(root / "ocr")).is_file(), p
    print("Checked book hashes and both image readings", len(files), flush=True)


def check_followup(db, dest, info):
    expected = dict(
        db.execute("""SELECT Id,Id IN (SELECT EntryId FROM prev.ReferenceLink WHERE SourceRole='detail')
       FROM prev.LibraryEntry WHERE Id NOT IN (SELECT EntryId FROM prev.DocumentText WHERE Kind='reasons')""")
    )
    assert len(expected) == 35781 and sum(expected.values()) == 20517
    with (dest / "baseline_followup.csv").open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            eid = int(row["معرف القيد"])
            assert expected.pop(eid) == int(
                row["مجموعة النواقص السابقة"] == "له رابط تفصيلي"
            )
            assert row["حالة الروابط المختلفة"]
            if row["معرف أفضل نص"]:
                assert row["رابط أفضل مادة"].startswith("https://")
                if row["درجة المصدر"] == "شبه موثوق":
                    assert row["رابط المطابقة"].startswith("https://")
            else:
                assert row["درجة المصدر"] == "غير مؤكد"
    assert not expected
    assert info["baselineGaps"]["detail"]["total"] == 20517
    assert info["baselineGaps"]["other"]["total"] == 15264
    actual = db.execute(
        """SELECT count(*) FROM Progress WHERE BestType IN ('inspected','reasons') AND EntryId IN (SELECT Id FROM prev.LibraryEntry) AND EntryId NOT IN (SELECT EntryId FROM prev.DocumentText WHERE Kind='reasons')"""
    ).fetchone()[0]
    assert sum(r["qualified"] for r in info["baselineGaps"].values()) == actual
    print("All 35781 previous gaps accounted for", flush=True)


def verify(dest, old, root=None):
    with readonly(dest / "library.db") as db:
        info = json.loads((dest / "counts.json").read_text())
        check_baseline(db, old / "library.db")
        check_integrity(db, root is not None)
        check_followup(db, dest, info)
        verify_catalog(db, dest, info)
        if root:
            check_snapshot(db, root)
        for file, n in [
            ("coverage", info["entries"]),
            ("leads", info["priorLeads"] + info["newLeads"]),
            ("principles", info["eligiblePrinciples"]),
            ("unresolved", info["entries"] - info["eligibleReasons"]),
        ]:
            with (dest / (file + ".csv")).open(encoding="utf-8-sig", newline="") as f:
                assert sum(1 for r in csv.reader(f)) == n + 1, file
        print("Passed database, reference, isolation and ledger checks", flush=True)


if __name__ == "__main__":
    verify(*map(Path, sys.argv[1:4]))
