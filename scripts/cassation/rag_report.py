"""Publish reviewable, portable retrieval exports without mixing evidence tiers."""

import json
import sys
from pathlib import Path

from export import save
from rag_overlap import export_overlaps
from rag_queue import queue
from rag_search import Library

STATS = """select h.*,count(distinct case when level='quote'then p.id end) quotes,
 count(distinct case when level='summary'then p.id end) summaries
 from hearing h left join passage p using(eid) group by h.eid order by h.day desc,h.eid"""
LEVEL = {
    "reasons": "أسباب منشورة",
    "summary": "ملخص رسمي",
    "inspected": "نسخة مفحوصة",
    "extract": "مقتطف",
}
COLUMNS = [
    "المعرف",
    "الطعن",
    "السنة",
    "الجلسة",
    "الفرع",
    "أفضل مادة",
    "مصادر",
    "اقتباسات للمراجعة",
    "ملخصات مفصولة",
    "تصنيف بحثي",
    "اسم المرجع",
    "الرابط",
    "الصفحة",
    "مسار الملف في النسخة السابقة",
    "الحالة",
]


def catalog(db):
    for entry in db.execute(STATS):
        pubs = list(
            db.execute(
                """select title,url,page,kind from publication where eid=?
   order by case kind when 'inspected' then 0 when 'reasons' then 1 when 'summary' then 2 else 3 end,doc""",
                (entry["eid"],),
            )
        )
        a, y, d, b, kind = (
            entry["appeal"],
            entry["year"],
            entry["day"],
            entry["branch"],
            entry["kind"],
        )
        q, s = entry["quotes"], entry["summaries"]
        tier = "اقتباس للمراجعة" if q else "ملخص مفصول" if s else "بحث فقط"
        yield [
            entry["eid"],
            a,
            y,
            d,
            b,
            LEVEL[kind],
            len(pubs),
            q,
            s,
            entry["labels"],
            *pubs[0][:3],
            entry["pdf"],
            tier,
        ]


def save_json(path, rows):
    with path.open("w") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def metrics(db):
    counts = {
        table: db.execute("select count(*)from " + table).fetchone()[0]
        for table in ("hearing", "publication", "audit", "passage", "held", "vector")
    }
    for table, column in [
        ("passage", "method"),
        ("publication", "status"),
        ("audit", "decision"),
        ("held", "reason"),
    ]:
        counts[column] = dict(
            db.execute(f"select {column},count(*) from {table} group by {column}")
        )
    counts["parallel"] = db.execute(
        "select count(distinct id)from corroboration"
    ).fetchone()[0]
    counts["unique"] = db.execute("select count(distinct eid)from passage").fetchone()[
        0
    ]
    counts["entry_by_level"] = dict(
        db.execute("select level,count(distinct eid) from passage group by level")
    )
    counts["record_by_level"] = dict(
        db.execute("select level,count(*) from passage group by level")
    )
    counts["no_segment"] = db.execute(
        "select count(*) from hearing where eid not in(select eid from audit)"
    ).fetchone()[0]
    counts["discovery_only"] = counts["hearing"] - counts["unique"]
    return counts


def export_evidence(folder, lib):
    evidence = [
        lib.evidence(idx)
        for (idx,) in lib.db.execute("select id from passage order by id")
    ]
    for label in ("quote", "summary"):
        save_json(
            folder / (label + ".jsonl"), (r for r in evidence if r["level"] == label)
        )
    save(
        folder / "excerpts.csv",
        [
            "رمز الدليل",
            "معرف القيد",
            "الفئة",
            "الإحالة",
            "النص",
            "الموضوع",
            "المرجع",
            "الصفحة",
            "الرابط",
            "تأييد الهوية",
            "المتن",
            "من",
            "إلى",
            "بصمة المتن",
        ],
        (
            [
                r["source_id"],
                r["entry"],
                r["level"],
                r["reference"],
                r.get("quote", r.get("summary")),
                r["labels"],
                r["title"],
                r["page"],
                r["url"],
                r["support_url"],
                r["document"],
                *r["span"],
                r["sha256"],
            ]
            for r in evidence
        ),
    )
    return evidence


def ledger(folder, db):
    save(
        folder / "audit.csv",
        [
            "المقطع",
            "معرف القيد",
            "المتن",
            "من",
            "إلى",
            "ممثل المجموعة",
            "نتيجة الفحص الأول",
            "رمز الدليل بعد الفحص",
            "الفئة",
        ],
        db.execute(
            "select a.*,p.id,p.level from audit a left join passage p using(pid) order by a.pid"
        ),
    )
    save(
        folder / "sources.csv",
        [
            "المتن",
            "معرف القيد",
            "نوع النص",
            "الدرجة",
            "الاسم",
            "الصفحة",
            "الرابط",
            "التأييد",
            "البصمة",
            "الفحص",
        ],
        db.execute(
            "select doc,eid,kind,trust,title,page,url,support,sha,status from publication order by doc"
        ),
    )
    save(
        folder / "held.csv",
        ["رمز المرشح", "معرف القيد", "المتن", "من", "إلى", "السبب"],
        db.execute("select * from held order by id"),
    )


def render(folder, entries, evidence):
    compact = [
        [
            r["entry"],
            r["level"],
            r["source_id"],
            r.get("quote", r.get("summary")),
            r["labels"],
            r["title"],
            r["url"],
            r["page"],
            r["context_before"],
            r["context_after"],
            r["parallel_sources"],
        ]
        for r in evidence
    ]
    body = Path(__file__).with_name("rag_reader.tpl").read_text()
    rows = json.dumps(
        [entries, compact], ensure_ascii=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    (folder / "index.html").write_text(body.replace("__DATA__", rows))


def build(folder):
    lib = Library(folder)
    try:
        entries = list(catalog(lib.db))
        save(folder / "catalog.csv", COLUMNS, entries)
        evidence = export_evidence(folder, lib)
        ledger(folder, lib.db)
        queue(folder, lib.db)
        export_overlaps(folder, lib.db)
        stats = metrics(lib.db)
        (folder / "counts.json").write_text(
            json.dumps(stats, ensure_ascii=False, indent=2)
        )
        render(folder, entries, evidence)
    finally:
        lib.close()


if __name__ == "__main__":
    build(Path(sys.argv[1]))
