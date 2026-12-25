"""Reconcile every baseline gap with its best qualified source and access outcomes."""

from collections import Counter, defaultdict

from export import save

RESULTS = {
    "host-stop": "توقف على مستوى الموقع",
    "blocked-403": "رفض الموقع الطلب",
    "no-text": "لا مادة قابلة للاستخراج",
    "http-400": "رفض الرابط",
    "saved": "نسخة محفوظة",
    "local-pdf": "ملف محفوظ",
    "indexed": "كتاب مفهرس",
    "index-only": "وصف في فهرس المحكمة دون نص من رابط التفاصيل",
    "volume": "فهرس مجلد محفوظ",
    "manual": "يحتاج مراجعة",
}
BASELINE = """
SELECT e.Id, e.Id IN (SELECT EntryId FROM ReferenceLink WHERE SourceRole='detail')
FROM LibraryEntry e WHERE e.Id NOT IN (SELECT EntryId FROM DocumentText WHERE Kind='reasons')
"""
PROOF = """
SELECT d.EntryId,p.Title,r.SourcePage,p.SourceUrl,a.SupportingDoc,t.Title,t.SourceUrl,d.Id
FROM Progress g JOIN DocumentText d ON d.EntryId=g.EntryId
JOIN Assessment a ON d.Id=a.DocumentId AND a.Content=g.BestType AND a.Trust=g.BestTrust
JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication p ON p.Id=r.PublicationId
LEFT JOIN SupportingReference proof ON proof.DocumentId=a.DocumentId LEFT JOIN ReferenceLink s ON s.Id=proof.RefId
LEFT JOIN Publication t ON s.PublicationId=t.Id
ORDER BY d.Id
"""


def annotate(db, gaps, rows, stats, reasons):
    sources = defaultdict(Counter)
    for eid, status, n in db.execute(
        """SELECT EntryId,Result,count(distinct Url) FROM EntrySources GROUP BY EntryId,Result"""
    ):
        sources[eid][RESULTS.get(status, status)] += n
    best = {}
    for eid, title, pg, link, support, other, url, doc in db.execute(PROOF):
        best.setdefault(eid, [title, pg, link, other, url, doc])
    split = {key: Counter(total=0, raw=0, qualified=0) for key in ("detail", "other")}
    for r in rows:
        eid = r[-1]
        label = ""
        if eid in gaps:
            role = "detail" if gaps[eid] else "other"
            group = split[role]
            group["total"] += 1
            group["raw"] += r[7]
            group["qualified"] += int(r[4] in reasons)
            label = "له رابط تفصيلي" if gaps[eid] else "باقي القيود"
        summary = " · ".join(f"{v} {k}" for k, v in sorted(sources[eid].items()))
        r.extend([label, summary, *best.get(eid, [""] * 6)])
    stats["baselineGaps"] = split
    assert sum(g["raw"] for g in split.values()) == stats["priorMissingNowWithReasons"]


def gap_report(db, dest, gaps, rows, header, stats, reasons):
    annotate(db, gaps, rows, stats, reasons)
    header.extend(
        [
            "مجموعة النواقص السابقة",
            "حالة الروابط المختلفة",
            "مرجع أفضل مادة",
            "الصفحة",
            "رابط أفضل مادة",
            "مرجع المطابقة",
            "رابط المطابقة",
            "معرف أفضل نص",
        ]
    )
    save(dest / "baseline_followup.csv", header, (r for r in rows if r[12] in gaps))
