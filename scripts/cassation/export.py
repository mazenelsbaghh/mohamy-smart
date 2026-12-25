"""Emit Arabic audit files with literal extracts and URL provenance."""

import csv
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from taxonomy import POOLS

CARDS = """SELECT l.Appeal,l.JudicialYear,l.SessionDay,l.Branch,t.Topic,d.Kind,t.ExtractiveSummary,
 pub.Title,r.SourcePage,pub.SourceUrl,d.BodyHash,
 (SELECT group_concat(Label,' • ') FROM Classification WHERE DocumentId=d.Id AND Category='مسألة قانونية'),
 (SELECT Label FROM Classification WHERE DocumentId=d.Id AND Method='tfidf_logistic_oof'),
 (SELECT ROUND(Score,3) FROM Classification WHERE DocumentId=d.Id AND Method='tfidf_logistic_oof'),
 (SELECT COUNT(*) FROM LegalPrinciple WHERE DocumentId=d.Id),d.Id
 FROM Pilot t JOIN LibraryEntry l ON t.EntryId=l.Id JOIN DocumentText d ON d.Id=t.DocumentId
 JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication pub ON pub.Id=r.PublicationId
 ORDER BY t.Topic,l.SessionDay DESC,l.Appeal"""
HEAD = [
    "الطعن",
    "السنة",
    "الجلسة",
    "فرع الفهرس",
    "موضوع مقترح",
    "نوع النص",
    "مقتطف للمراجعة",
    "الكتاب أو اسم النشر",
    "الصفحة",
    "المصدر",
    "بصمة النص",
    "مسائل محتملة",
    "اقتراح النموذج",
    "وزن الاقتراح",
    "مقاطع مرشحة",
    "معرف النص",
]
COVERAGE = """SELECT l.Appeal,l.JudicialYear,l.SessionDay,l.Branch,l.OriginalStatus,
  MAX(CASE WHEN d.Kind='reasons' THEN 1 ELSE 0 END),
  MAX(CASE WHEN d.Kind='official_summary' THEN 1 ELSE 0 END),
  MAX(CASE WHEN d.Kind='official_index' THEN 1 ELSE 0 END),
  MAX(CASE WHEN d.Kind='book_page' THEN 1 ELSE 0 END),
  MAX(CASE WHEN d.Kind='extract' THEN 1 ELSE 0 END),
  p.Title,p.SourceUrl
 FROM LibraryEntry l JOIN ReferenceLink r ON r.EntryId=l.Id AND r.SourceRole='primary'
 JOIN Publication p ON p.Id=r.PublicationId LEFT JOIN DocumentText d ON l.Id=d.EntryId
 GROUP BY l.Id ORDER BY l.Id"""
LABELS = {
    "reasons": "نص منشور يتضمن أسبابًا",
    "official_summary": "ملخص المحكمة",
    "extract": "مقتطف",
    "official_index": "فهرس المحكمة",
    "book_page": "صفحة من الكتاب",
}


def save(path, header, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        for r in rows:
            w.writerow(
                [
                    "'" + s
                    if isinstance(s, str)
                    and s.lstrip().startswith(("=", "-", "+", "@"))
                    else s
                    for s in r
                ]
            )


def summary(db):
    metrics = json.loads(
        db.execute(
            "SELECT Detail FROM AuditEvent WHERE ActionName='classifier'"
        ).fetchone()[0]
    )
    data = {"classifier": metrics, "targets": {k: v[0] for k, v in POOLS.items()}}
    for k, col in [
        ("topics", "Topic FROM Pilot"),
        ("notes", "NoteKind FROM PrincipleNote"),
        ("sources", "Kind FROM DocumentText"),
        ("queue", "Origin FROM ReviewQueue"),
    ]:
        field, table = col.split(" FROM ")
        data[k] = dict(
            db.execute(f"SELECT {field},COUNT(*) FROM {table} GROUP BY {field}")
        )
    for t in [
        "LegalPrinciple",
        "LibraryEntry",
        "ReferenceLink",
        "StatuteMention",
        "RelatedEntry",
        "PendingText",
    ]:
        data[t] = db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
    data["pilotSources"] = dict(
        db.execute(
            "SELECT Kind,COUNT(*) FROM Pilot p JOIN DocumentText d ON p.DocumentId=d.Id GROUP BY Kind"
        )
    )
    data["withReasons"] = db.execute(
        "SELECT COUNT(DISTINCT EntryId) FROM DocumentText WHERE Kind='reasons'"
    ).fetchone()[0]
    data["withEvidence"] = db.execute(
        "SELECT COUNT(DISTINCT EntryId) FROM DocumentText"
    ).fetchone()[0]
    data["withPublishedText"] = db.execute(
        "SELECT COUNT(DISTINCT EntryId) FROM DocumentText WHERE Kind IN ('reasons','official_summary','extract')"
    ).fetchone()[0]
    return data


def generate(db, dest):
    info = summary(db)
    print(info)
    (dest / "counts.json").write_text(json.dumps(info, ensure_ascii=False, indent=2))
    cards = list(db.execute(CARDS))
    save(dest / "pilot.csv", HEAD, ([*r[:5], LABELS[r[5]], *r[6:]] for r in cards))
    save(
        dest / "coverage.csv",
        HEAD[:4]
        + [
            "حالة المرجع",
            "نص فيه أسباب",
            "ملخص رسمي",
            "فهرس رسمي مطابق في هذه الدفعة",
            "صفحة كتاب",
            "مقتطف",
            "الكتاب أو عنوان النشر",
            "الرابط",
        ],
        db.execute(COVERAGE),
    )
    save(
        dest / "review.csv",
        [
            "المعرف",
            "الطعن",
            "السنة",
            "الجلسة",
            "سبب المراجعة",
            "المرجع",
            "رابطه",
            "المجموعة",
            "الحالة",
        ],
        db.execute("SELECT * FROM ReviewQueue ORDER BY Id"),
    )
    save(
        dest / "principles.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "مقطع مرشح",
            "اسم الكتاب أو النشر",
            "الصفحة",
            "المصدر",
            "بداية",
            "نهاية",
            "معرف النص",
            "الحالة",
        ],
        db.execute("""SELECT l.Appeal,l.JudicialYear,l.SessionDay,p.Quote,b.Title,r.SourcePage,b.SourceUrl,p.StartOffset,p.EndOffset,d.Id,p.ReviewStatus
        FROM LegalPrinciple p JOIN DocumentText d ON p.DocumentId=d.Id JOIN LibraryEntry l ON l.Id=d.EntryId
        JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication b ON b.Id=r.PublicationId ORDER BY p.Id"""),
    )
    html = Path(__file__).with_name("review.tpl").read_text()
    payload = json.dumps(
        [info, cards, LABELS], ensure_ascii=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    (dest / "index.html").write_text(html.replace("___DATA___", payload))


if __name__ == "__main__":
    root = Path(sys.argv[1])
    with closing(
        sqlite3.connect((root / "library.db").resolve().as_uri() + "?mode=ro", uri=True)
    ) as db:
        generate(db, root)
