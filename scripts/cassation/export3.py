"""Emit a self-contained reader for qualified texts and private audit ledgers."""

import base64
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path

from export import save
from followup3 import BASELINE, gap_report
from ocr_review import audit_pages
from wave_report import readonly

TRUST = {
    "official": "رسمي",
    "book": "موثوق · كتاب",
    "supported": "شبه موثوق",
    "isolated": "غير مؤكد",
}
TYPES = {
    "inspected": "نسخة منشورة روجعت صفحاتها",
    "reasons": "أسباب منشورة",
    "summary": "ملخص رسمي",
    "extract": "مقتطف",
    "index": "فهرس رسمي",
    "page": "صفحة كتاب",
    "missing": "غير متاح للعرض",
}
ORIGINS = {
    "cc.gov.eg": "محكمة النقض المصرية",
    "ahmedazimelgamel.blogspot.com": "رواق الجمل",
    "www.laweg.net": "شبكة القوانين والأحكام المصرية",
    "sadaalqanun.com": "صدى القانون",
    "docs.google.com": "ملفات الموسوعات",
    "egyls.com": "كتب نقابة المحامين",
    "hamdykhalifa.com": "مكتبة حمدي خليفة",
    "mksegypt.org": "mksegypt.org",
}
CARDS = """SELECT e.Id,e.Appeal,e.JudicialYear,e.SessionDay,e.Branch,a.Trust,a.Content,p.Id,r.SourcePage,
 substr(COALESCE((SELECT Quote FROM LegalPrinciple WHERE DocumentId=d.Id ORDER BY StartOffset LIMIT 1),d.Body),1,360),
 d.Id,s.PublicationId,s.SourcePage,a.Basis,d.Id>?,d.BodyHash,d.Body
 FROM DocumentText d JOIN Assessment a ON d.Id=a.DocumentId JOIN LibraryEntry e ON e.Id=d.EntryId
 JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication p ON p.Id=r.PublicationId
 LEFT JOIN SupportingReference proof ON proof.DocumentId=a.DocumentId LEFT JOIN ReferenceLink s ON s.Id=proof.RefId
 WHERE a.Trust<>'isolated' AND a.Content NOT IN ('page','index') ORDER BY e.SessionDay DESC,e.Appeal,d.Id"""
HEAD = ["الطعن", "السنة القضائية", "الجلسة"]
COVER = """SELECT e.Appeal,e.JudicialYear,e.SessionDay,e.Branch,g.BestType,g.BestTrust,g.OfficialIndex,
 g.HasReasons,g.ReviewCount,g.Explanation,p.Title,p.SourceUrl,e.Id
 FROM Progress g JOIN LibraryEntry e ON g.EntryId=e.Id JOIN ReferenceLink r ON r.EntryId=e.Id AND r.SourceRole='primary'
 JOIN Publication p ON p.Id=r.PublicationId ORDER BY e.Id"""
SOURCE = """SELECT e.Appeal,e.JudicialYear,e.SessionDay,a.Content,a.Trust,a.Basis,p.Title,r.SourcePage,p.SourceUrl,
 other.Title,s.SourcePage,other.SourceUrl,d.BodyHash,d.Id
 FROM DocumentText d JOIN Assessment a ON d.Id=a.DocumentId JOIN LibraryEntry e ON e.Id=d.EntryId
 JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication p ON p.Id=r.PublicationId
 LEFT JOIN SupportingReference proof ON proof.DocumentId=a.DocumentId LEFT JOIN ReferenceLink s ON s.Id=proof.RefId
 LEFT JOIN Publication other ON other.Id=s.PublicationId ORDER BY d.Id"""


def counts(db, previous):
    info = {}
    for name, query in {
        "entries": "SELECT count(*) FROM Progress",
        "verifiedReaderEntries": "SELECT count(*) FROM Progress WHERE BestType IN ('inspected','reasons','summary','extract')",
        "eligibleReasons": "SELECT count(*) FROM Progress WHERE BestType IN ('inspected','reasons')",
        "allReasons": "SELECT sum(HasReasons) FROM Progress",
        "rawPublicationCoverage": "SELECT count(distinct EntryId) FROM DocumentText WHERE Kind IN ('reasons','extract','official_summary')",
        "priorMissingNowWithReasons": "SELECT count(*) FROM Progress p WHERE p.EntryId<=39383 AND p.HasReasons=1",
        "officialSummaries": "SELECT count(distinct EntryId) FROM DocumentText WHERE Kind='official_summary'",
        "officialIndex": "SELECT sum(OfficialIndex) FROM Progress",
        "principles": "SELECT count(*) FROM LegalPrinciple",
        "eligiblePrinciples": "SELECT count(*) FROM LegalPrinciple p JOIN Assessment a ON p.DocumentId=a.DocumentId WHERE a.Trust<>'isolated'",
        "pdfs": "SELECT count(*) FROM SourceBook",
        "pages": "SELECT sum(Pages) FROM SourceBook",
        "ocr": "SELECT count(*) FROM ImagePage",
        "wordBooks": "SELECT count(*) FROM Compilation WHERE Stage='indexed'",
        "retrievalRequests": "SELECT count(*) FROM Attempt",
        "compilationFiles": "SELECT count(*) FROM Compilation",
        "priorLeadAdded": "SELECT count(*) FROM CandidateReview WHERE PrevLead=1 AND Result='add'",
        "priorLeads": "SELECT sum(PrevLead) FROM CandidateReview",
        "newLeads": "SELECT count(*) FROM CandidateReview WHERE PrevLead=0",
        "newLeadAdded": "SELECT count(*) FROM CandidateReview WHERE PrevLead=0 AND Result='add'",
        "conflicts": "SELECT count(*) FROM ReviewQueue WHERE Reason LIKE '%تعارض%' OR Reason LIKE '%اختلاف%' OR Reason LIKE '%يخالف%'",
        "pendingRecords": "SELECT count(*) FROM ReviewQueue WHERE Disposition='open'",
        "pendingCandidateKeys": "SELECT count(*) FROM CandidateReview WHERE Result='hold'",
        "volumeMatched": "SELECT count(distinct EntryId) FROM VolumeSupport v JOIN DocumentText d ON d.Id=v.DocumentId",
        "approved": "SELECT sum(Approved) FROM DocumentText",
    }.items():
        info[name] = db.execute(query).fetchone()[0]
    info["priorMissingNowWithReasons"] -= previous["withReasons"]
    info["remainingWithoutReasons"] = info["entries"] - info["allReasons"]
    for name, field, table in [
        ("best", "BestType", "Progress"),
        ("byDocumentTrust", "Trust", "Assessment"),
        ("byRecordTrust", "BestTrust", "Progress"),
        ("bySourceResult", "Status", "Retrieval"),
    ]:
        info[name] = dict(
            db.execute(f"SELECT {field},count(*) FROM {table} GROUP BY 1")
        )
    return info


def catalog(db, dest, stats, prevdoc):
    publication = {
        pid: (name, url, host)
        for pid, name, url, host in db.execute(
            "SELECT Id,Title,SourceUrl,SourceHost FROM Publication"
        )
    }
    topics = defaultdict(list)
    for doc, topic in db.execute(
        "SELECT DocumentId,Label FROM Classification WHERE Category='موضوع' AND Method='literal' ORDER BY Label"
    ):
        topics[doc].append(topic)
    labels = {
        "trust": {k: v for k, v in TRUST.items() if k != "isolated"},
        "kind": {
            k: v
            for k, v in TYPES.items()
            if k in ("inspected", "reasons", "summary", "extract")
        },
        "origin": {},
    }
    rows = []
    bodies = {}
    pubs = {}
    for r in db.execute(CARDS, (prevdoc,)):
        pub, doc, proof = r[7], r[10], r[11]
        host = publication[pub][2]
        labels["origin"][host] = ORIGINS.get(host, host)
        pubs[pub] = publication[pub]
        if proof:
            pubs[proof] = publication[proof]
        rows.append(
            [*r[:10], topics[doc], doc, [proof, r[12]] if proof else None, *r[13:16]]
        )
        bodies[doc] = base64.b64encode(
            gzip.compress(r[16].encode(), compresslevel=3, mtime=0)
        ).decode()
    stats["readerPublications"] = len(rows)
    metrics = {
        "قيود الفهرس": stats["entries"],
        "قيود قابلة للعرض": stats["verifiedReaderEntries"],
        "قيود بأسباب مؤيّدة المصدر": stats["eligibleReasons"],
        "ملخصات رسمية": stats["officialSummaries"],
    }
    template = Path(__file__).with_name("catalog3.tpl").read_text()
    before, after = template.split("___DATA___")
    with (dest / "index.html").open("w") as out:
        out.write(before)
        for piece in json.JSONEncoder(
            ensure_ascii=False, separators=(",", ":")
        ).iterencode([metrics, labels, pubs, rows, bodies]):
            out.write(piece.replace("<", r"\u003c"))
        out.write(after)


def ledgers(db, dest, gaps, stats):
    header = HEAD + [
        "الفرع",
        "أفضل مادة للعرض",
        "درجة المصدر",
        "بيانات من المحكمة",
        "أسباب ولو معزولة",
        "إحالات للمراجعة",
        "التفاصيل",
        "المرجع الأساسي",
        "الرابط",
        "معرف القيد",
    ]
    rows = [[*r[:4], TYPES[r[4]], TRUST[r[5]], *r[6:]] for r in db.execute(COVER)]
    gap_report(
        db, dest, gaps, rows, header, stats, {TYPES["reasons"], TYPES["inspected"]}
    )
    save(dest / "coverage.csv", header, rows)
    save(
        dest / "unresolved.csv",
        header,
        (r for r in rows if r[4] not in (TYPES["inspected"], TYPES["reasons"])),
    )
    save(
        dest / "publications.csv",
        HEAD
        + [
            "المادة",
            "الثقة",
            "أساس التصنيف",
            "المصدر",
            "الصفحة",
            "الرابط",
            "مرجع التأييد",
            "الصفحة",
            "الرابط",
            "البصمة",
            "معرف النص",
        ],
        ([*r[:3], TYPES[r[3]], TRUST[r[4]], *r[5:]] for r in db.execute(SOURCE)),
    )
    save(
        dest / "volume_support.csv",
        HEAD
        + [
            "الفرع",
            "سنة المكتب الفني",
            "صفحة الطبع",
            "القيد كما طُبّع للمطابقة",
            "الفهرس",
            "رابط الفهرس",
            "الموسوعة",
            "موضع المقتطف",
            "رابط الموسوعة",
            "معرف النص",
        ],
        db.execute("""SELECT e.Appeal,e.JudicialYear,e.SessionDay,e.Branch,v.OfficeYear,v.PrintPage,v.MatchedLine,p.Title,p.SourceUrl,b.Title,q.SourcePage,b.SourceUrl,d.Id
        FROM VolumeSupport v JOIN DocumentText d ON d.Id=v.DocumentId JOIN LibraryEntry e ON e.Id=d.EntryId
        JOIN ReferenceLink r ON v.ReferenceId=r.Id JOIN Publication p ON p.Id=r.PublicationId JOIN ReferenceLink q ON q.Id=d.ReferenceId
        JOIN Publication b ON b.Id=q.PublicationId ORDER BY d.Id"""),
    )
    save(
        dest / "review.csv",
        HEAD + ["السبب", "المصدر", "الرابط", "نوع السجل", "الحالة"],
        db.execute(
            "SELECT Appeal,JudicialYear,SessionDay,Reason,SourceTitle,SourceUrl,Origin,Disposition FROM ReviewQueue ORDER BY Id"
        ),
    )
    save(
        dest / "leads.csv",
        HEAD + ["من الـ٦٦٣", "القرار", "السبب", "معرف القيد", "عدد المصادر"],
        (
            [*r[:4], "أضيف للمراجعة" if r[4] == "add" else "معلّق", *r[5:]]
            for r in db.execute(
                "SELECT * FROM CandidateReview ORDER BY PrevLead DESC,SessionDay"
            )
        ),
    )
    save(
        dest / "lead_sources.csv",
        HEAD + ["اسم المرجع", "الرابط", "الصفحة", "ملاحظة", "البصمة"],
        db.execute("SELECT * FROM CandidatePublication ORDER BY SessionDay,Appeal"),
    )
    save(
        dest / "books.csv",
        [
            "المصدر",
            "النوع",
            "الصفحات",
            "الصفحات المرتبطة أو الفقرات المستخرجة",
            "الرابط",
            "البصمة",
        ],
        db.execute(
            "SELECT Title,'PDF',Pages,ImportedPages,SourceUrl,FileHash FROM SourceBook UNION ALL SELECT Title,'Word',NULL,Extracts,Url,FileHash FROM Compilation"
        ),
    )
    save(
        dest / "retrieval.csv",
        [
            "الرابط",
            "الموقع",
            "النتيجة",
            "طلبات مباشرة",
            "التفاصيل",
            "مسار النسخة المحفوظة",
            "التوقيت بالثواني منذ ١٩٧٠",
        ],
        db.execute("SELECT * FROM Retrieval ORDER BY Host,Url"),
    )
    save(
        dest / "entry_sources.csv",
        [
            "معرف القيد",
            "اسم المرجع",
            "الرابط",
            "الموقع",
            "الصفحة",
            "نوع الرابط",
            "النتيجة",
            "عدد الطلبات المباشرة",
            "ملاحظة",
        ],
        db.execute("SELECT * FROM EntrySources ORDER BY EntryId"),
    )
    save(
        dest / "principles.csv",
        HEAD
        + [
            "المقطع المرشح",
            "اسم المصدر",
            "الصفحة",
            "الرابط",
            "معرف النص",
            "بداية",
            "نهاية",
        ],
        db.execute("""SELECT e.Appeal,e.JudicialYear,e.SessionDay,p.Quote,b.Title,r.SourcePage,b.SourceUrl,d.Id,p.StartOffset,p.EndOffset
      FROM LegalPrinciple p JOIN Assessment a ON p.DocumentId=a.DocumentId JOIN DocumentText d ON d.Id=p.DocumentId JOIN LibraryEntry e ON e.Id=d.EntryId JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication b ON b.Id=r.PublicationId WHERE a.Trust<>'isolated' ORDER BY p.Id"""),
    )


def export(dest, old):
    with readonly(old / "library.db") as base:
        gaps = dict(base.execute(BASELINE))
        prevdoc = base.execute("SELECT max(Id) FROM DocumentText").fetchone()[0]
    with readonly(dest / "library.db") as db:
        stats = counts(db, json.loads((old / "counts.json").read_text()))
        stats["ocrLeads"], stats["ocrIndexHits"] = audit_pages(db, dest)
        save(
            dest / "visual_checks.csv",
            [
                "الكتاب",
                "صفحة الملف",
                "الرقم المقروء آليا أو المرشح",
                "رقم المقارنة",
                "السنة",
                "الجلسة",
                "صفحة المكتب الفني",
                "النتيجة",
                "الرابط",
            ],
            db.execute(
                """SELECT b.Title,c.PageNo,c.InitialNumber,c.Appeal,c.JudicialYear,c.SessionDay,c.PrintPage,c.Decision,b.SourceUrl||'#page='||c.PageNo FROM VisualCheck c JOIN SourceBook b ON b.Id=c.BookId"""
            ),
        )
        ledgers(db, dest, gaps, stats)
        catalog(db, dest, stats, prevdoc)
        (dest / "counts.json").write_text(
            json.dumps(stats, ensure_ascii=False, indent=2)
        )
        print(stats)


if __name__ == "__main__":
    export(*map(Path, sys.argv[1:3]))
