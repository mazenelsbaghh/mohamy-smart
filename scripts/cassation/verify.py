"""Read-only acceptance checks for the complete corpus and its pilot."""

import sqlite3
from pathlib import Path

from sources import digest, key, read_csv


def validate(db, base):
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    before = {key(r): (r[5], r[8]) for r in read_csv(base)}
    actual = db.execute("""SELECT Appeal,JudicialYear,SessionDay,Branch,SourceUrl FROM LibraryEntry l
      JOIN ReferenceLink r ON l.Id=r.EntryId JOIN Publication p ON p.Id=r.PublicationId
      WHERE r.SourceRole='primary'""")
    assert {(a, b, d): (br, u) for a, b, d, br, u in actual} == before
    assert len(before) == 39383
    for table in ["DocumentText", "PendingText"]:
        for text, sha in db.execute(f"SELECT Body,BodyHash FROM {table}"):
            assert text and digest(text) == sha
    books = db.execute("SELECT COUNT(*),SUM(Pages) FROM SourceBook").fetchone()
    assert books in {(34, 14433), (58, 23867)}
    if books[0] > 34:
        assert db.execute(
            "SELECT SUM(Pages) FROM SourceBook WHERE Id<=34"
        ).fetchone() == (14433,)
        assert db.execute(
            "SELECT count(*) FROM SourceBook WHERE ImportedPages>Pages"
        ).fetchone() == (0,)
    verify_provenance(db)
    verify_pilot(db)


def verify_provenance(db):
    checks = [
        "SELECT d.Id FROM DocumentText d JOIN ReferenceLink r ON d.ReferenceId=r.Id WHERE r.EntryId<>d.EntryId OR d.Approved<>0",
        """SELECT p.Id FROM LegalPrinciple p JOIN DocumentText d ON p.DocumentId=d.Id
          WHERE d.Kind IN ('official_index','book_page') OR p.Quote<>substr(d.Body,p.StartOffset+1,p.EndOffset-p.StartOffset)""",
        """SELECT n.PrincipleId FROM PrincipleNote n JOIN LegalPrinciple p ON n.PrincipleId=p.Id
          WHERE instr(p.Quote,n.Evidence)=0""",
        """SELECT d.Id FROM DocumentText d JOIN ReferenceLink r ON r.Id=d.ReferenceId
          JOIN Publication p ON p.Id=r.PublicationId WHERE d.Kind LIKE 'official%' AND p.SourceHost<>'cc.gov.eg' """,
        "SELECT EntryId FROM RelatedEntry WHERE EntryId>=OtherId",
    ]
    for query in checks:
        assert not db.execute(query + " LIMIT 1").fetchone(), query


def verify_pilot(db):
    assert db.execute(
        "SELECT COUNT(*),COUNT(DISTINCT EntryId) FROM Pilot"
    ).fetchone() == (1000, 1000)
    assert (
        db.execute("""SELECT COUNT(*) FROM Pilot p JOIN DocumentText d ON p.DocumentId=d.Id
          WHERE d.EntryId=p.EntryId AND d.Kind IN ('reasons','official_summary')
          AND instr(d.Body,p.ExtractiveSummary)>0 AND p.ReviewStatus='pending'""").fetchone()[
            0
        ]
        == 1000
    )
    assert (
        db.execute(
            "SELECT COUNT(*) FROM ReviewQueue WHERE Origin='previous'"
        ).fetchone()[0]
        == 5231
    )
    assert (
        db.execute("SELECT COUNT(*) FROM ReviewQueue WHERE Origin='file'").fetchone()[0]
        == 1860
    )
    assert (
        db.execute("SELECT SUM(OfficialIndex) FROM LibraryEntry").fetchone()[0] == 5421
    )


if __name__ == "__main__":
    import sys
    from contextlib import closing

    with closing(
        sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + "?mode=ro", uri=True)
    ) as db:
        validate(db, Path(sys.argv[2]))
    print("Verified library, citations, text integrity, pilot and review isolation")
