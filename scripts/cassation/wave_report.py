"""Compare identities and evidence with the frozen initial database and publish a review catalog."""

import base64
import gzip
import json
import sqlite3
import sys
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

from export import LABELS, save

TEXTS = """
SELECT d.EntryId,d.Kind,d.BodyHash,p.SourceUrl FROM DocumentText d
JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication p ON r.PublicationId=p.Id"""
VISIBLE = {"official_summary", "reasons", "extract"}
CATALOG = """SELECT l.Appeal,l.JudicialYear,l.SessionDay,l.Branch,d.Kind,
  substr(coalesce((SELECT Quote FROM LegalPrinciple WHERE DocumentId=d.Id ORDER BY StartOffset LIMIT 1), d.Body),1,820),
  b.Title,r.SourcePage,b.SourceUrl,d.BodyHash,d.Id,d.EntryId
  FROM DocumentText d JOIN LibraryEntry l ON l.Id=d.EntryId
  JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication b ON b.Id=r.PublicationId
  WHERE d.Kind IN ('official_summary','reasons','extract')
  ORDER BY l.SessionDay DESC,l.Appeal,d.Kind,d.Id"""


def compare(old, db):
    baseline = set(old.execute(TEXTS))
    after = set(db.execute(TEXTS))
    if lost := baseline - after:
        raise ValueError(f"Lost archived publications: {len(lost)}")

    def keys(records, kinds):
        return {entry for entry, kind, *_ in records if kind in kinds}

    diff = after - baseline
    return diff, {
        "newTextEntries": len(keys(after, VISIBLE) - keys(baseline, VISIBLE)),
        "newReasons": len(keys(after, {"reasons"}) - keys(baseline, {"reasons"})),
        "newDocuments": dict(Counter(k for e, k, h, u in diff if k in VISIBLE)),
        "retained": len(baseline),
    }


def rows_for_review(db, diff):
    topics = defaultdict(list)
    for doc, label in db.execute(
        "SELECT DocumentId,Label FROM Classification WHERE Category='موضوع' AND Method='literal' ORDER BY Label"
    ):
        topics[doc].append(label)
    lengths = dict(
        db.execute("SELECT DocumentId,count(*) FROM LegalPrinciple GROUP BY DocumentId")
    )
    for a, y, dt, branch, kind, quote, title, page, url, sha, doc, entry in db.execute(
        CATALOG
    ):
        labels = topics[doc]
        category = labels[0] if labels else branch or "غير مصنف"
        yield [
            a,
            y,
            dt,
            branch,
            category,
            kind,
            quote,
            title,
            page,
            url,
            sha,
            " · ".join(labels[1:]),
            None,
            None,
            lengths.get(doc, 0),
            doc,
            int((entry, kind, sha, url) in diff),
        ]


def save_report(db, dest, diff, stats):
    cards = list(rows_for_review(db, diff))
    totals = json.loads((dest / "counts.json").read_text())
    assert len({tuple(r[:3]) for r in cards}) == totals["withPublishedText"]
    catalog = totals | {
        "topics": dict(Counter(r[4] for r in cards)),
        "pilotSources": dict(Counter(r[5] for r in cards)),
        "expanded": True,
    }
    bodies = {
        doc: base64.b64encode(
            gzip.compress(body.encode(), compresslevel=4, mtime=0)
        ).decode("ascii")
        for doc, body in db.execute(
            "SELECT Id,Body FROM DocumentText WHERE Kind IN ('official_summary','reasons','extract') ORDER BY Id"
        )
    }
    assert set(bodies) == {r[15] for r in cards}
    data = json.dumps(
        [catalog, cards, LABELS, bodies], ensure_ascii=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    template = Path(__file__).with_name("review.tpl").read_text()
    (dest / "catalog.html").write_text(template.replace("___DATA___", data))
    save(
        dest / "added.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "الفرع",
            "نوع المادة",
            "المصدر",
            "الصفحة",
            "الرابط",
            "بصمة النص",
            "معرف النص",
        ],
        ([*r[:4], LABELS[r[5]], *r[7:11], r[15]] for r in cards if r[-1]),
    )
    save(
        dest / "books.csv",
        ["الكتاب أو الملف", "الصفحات", "صفحات مرتبطة", "الرابط", "بصمة الملف"],
        db.execute(
            "SELECT Title,Pages,ImportedPages,SourceUrl,FileHash FROM SourceBook ORDER BY Id"
        ),
    )
    leads = list(
        db.execute("""SELECT q.Appeal,q.JudicialYear,q.SessionDay,q.SourceTitle,q.SourceUrl,q.Origin
        FROM ReviewQueue q LEFT JOIN LibraryEntry l ON q.Appeal=l.Appeal AND q.JudicialYear=l.JudicialYear AND q.SessionDay=l.SessionDay
        WHERE l.Id IS NULL AND (q.Origin='digest' OR (q.Origin='article' AND q.Reason LIKE 'متن مطابق%'))
        ORDER BY q.SessionDay,q.Appeal,q.JudicialYear,q.SourceUrl""")
    )
    save(
        dest / "leads.csv",
        ["الطعن", "السنة", "الجلسة", "المصدر", "الرابط", "نوع الإحالة"],
        leads,
    )
    stats["outsideIndex"] = len({r[:3] for r in leads})
    stats["books"], stats["pages"] = db.execute(
        "SELECT COUNT(*),SUM(Pages) FROM SourceBook"
    ).fetchone()
    stats["newBookPages"] = db.execute(
        "SELECT SUM(ImportedPages) FROM SourceBook WHERE Id>34"
    ).fetchone()[0]
    stats["newBooksUsed"] = db.execute(
        "SELECT COUNT(*) FROM SourceBook WHERE Id>34 AND ImportedPages>0"
    ).fetchone()[0]
    stats["catalogRecords"] = len(cards)
    (dest / "changes.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))
    print(stats)


def readonly(path):
    return closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True))


if __name__ == "__main__":
    dest = Path(sys.argv[1])
    with readonly(Path(sys.argv[2])) as old, readonly(dest / "library.db") as db:
        save_report(db, dest, *compare(old, db))
