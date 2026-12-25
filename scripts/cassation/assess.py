"""Qualify publication provenance without certifying the legal holding."""

from collections import Counter, defaultdict

from evidence3 import source_family
from harvest import CC
from library3 import INSPECTED, VISUAL
from sources import digest, normal
from volume_match import corroborate, locate

RANK = {"inspected": 0, "reasons": 1, "summary": 2, "extract": 3, "page": 4, "index": 5}
TRUST = {"official": 0, "book": 1, "supported": 2, "isolated": 3}
CONTENT = {
    "reasons": "reasons",
    "official_summary": "summary",
    "official_index": "index",
    "book_page": "page",
    "extract": "extract",
}
READABLE = {"inspected", "reasons", "summary", "extract"}
STATUS = {
    "inspected": "تمت مراجعة صفحات النسخة المنشورة بصريًا",
    "reasons": "أسباب منشورة دون شهادة باكتمال الحكم",
    "summary": "ملخص المحكمة متاح دون إثبات اكتمال الحكم",
    "extract": "مقتطف فقط",
    "page": "صفحة افتتاحية دون إثبات وجود الأسباب",
    "index": "فهرس المحكمة فقط",
    "missing": "لم يُعثر على نص مؤهل",
}
MATERIAL = """SELECT d.EntryId,d.Id,p.SourceUrl,d.Kind,d.BodyHash,r.SourcePage,d.Body
FROM DocumentText d JOIN ReferenceLink r ON d.ReferenceId=r.Id
JOIN Publication p ON r.PublicationId=p.Id ORDER BY d.EntryId,d.Id"""


def qualification(doc, peers, books):
    idx, url, kind, fingerprint, page, signature = doc
    family = source_family(url)
    if family == CC and kind.startswith("official"):
        return "official", "وثيقة من أرشيف محكمة النقض. يتحدد نطاقها بنوع المادة", None
    base = url.split("#")[0]
    if (
        family == "book"
        and base in books
        and page
        and url.endswith("#page=" + page.split("-")[0])
    ):
        return "book", "إصدار محدد باسم الملف ورقم الصفحة وبصمة النسخة", None
    for other, ref, what, sha, pg, sig in peers:
        if (
            other == idx
            or source_family(ref) == family
            or fingerprint == sha
            or signature == sig
        ):
            continue
        if what in ("official_index", "official_summary") or (
            ref.split("#")[0] in books and pg
        ):
            return (
                "supported",
                "تطابق الرقم والسنة والجلسة مع فهرس المحكمة أو كتاب موثّق الصفحة",
                other,
            )
    for other, ref, what, sha, pg, sig in peers:
        if (
            other == idx
            or source_family(ref) == family
            or fingerprint == sha
            or signature == sig
        ):
            continue
        if what in ("extract", "reasons"):
            return (
                "supported",
                "تطابق بيانات الجلسة في منشورين مختلفين. لا يثبت استقلال الأصل أو مطابقة المتن",
                other,
            )
    return "isolated", "لا يوجد مرجع مستقل كافٍ لمطابقة بيانات الجلسة", None


def evaluate(store, root):
    located = locate(store, root)
    db = store.db
    books = dict(db.execute("SELECT SourceUrl,FileHash FROM SourceBook"))
    docs = defaultdict(list)
    for eid, doc, url, kind, sha, page, body in db.execute(MATERIAL):
        signature = digest(normal(body[:1800]))
        docs[eid].append((doc, url, kind, sha, page, signature))
    pending = Counter(
        {
            (a, y, d): n
            for a, y, d, n in db.execute("""SELECT Appeal,JudicialYear,SessionDay,count(*) FROM ReviewQueue
      WHERE Disposition='open' GROUP BY Appeal,JudicialYear,SessionDay""")
        }
    )
    for k, (eid, branch) in store.entries.items():
        ranked = []
        for item in docs[eid]:
            doc, url, kind, sha, page, _ = item
            trust, note, proof = qualification(item, docs[eid], books)
            if (
                trust == "isolated"
                and kind == "extract"
                and source_family(url) == "docs.google.com"
                and corroborate(store, located, eid, doc, page)
            ):
                trust = "supported"
                note = "اتفاق الموسوعة مع فهرس منشور آخر في الطعن والسنة والجلسة وسنة المكتب الفني والصفحة. فرع الفهرس يطابق القيد. التأييد للبيانات فقط"
            content = CONTENT[kind]
            if (
                k == VISUAL
                and books.get(url.split("#")[0]) == INSPECTED
                and page == "1-5"
            ):
                content = "inspected"
                note = "شوهدت صفحات الملف الخمس من رأس الطعن حتى المنطوق. لم تتم مقابلة رسمية"
            db.execute(
                "INSERT INTO Assessment VALUES(?,?,?,?,?)",
                (doc, trust, content, note, proof),
            )
            ranked.append((trust, content))
        eligible = [(t, c) for t, c in ranked if t != "isolated"]
        best, category = min(
            eligible,
            key=lambda pair: (RANK[pair[1]], TRUST[pair[0]]),
            default=("isolated", "missing"),
        )
        reason = STATUS[category]
        if category not in READABLE and any(
            t == "isolated" and c in READABLE for t, c in ranked
        ):
            reason += " · نشر منفرد محفوظ في العزل"
        if pending[k]:
            reason += " · توجد إحالات للمراجعة"
        db.execute(
            "INSERT INTO Progress VALUES(?,?,?,?,?,?,?)",
            (
                eid,
                category,
                best,
                int(any(t == "official" for t, c in ranked)),
                int(any(c in ("inspected", "reasons") for t, c in ranked)),
                pending[k],
                reason,
            ),
        )


def reference_status(db):
    db.executescript("""CREATE VIEW EntrySources AS
      SELECT DISTINCT r.EntryId AS EntryId,p.Title AS Title,p.SourceUrl AS Url,p.SourceHost AS Host,
        r.SourcePage AS Page,r.SourceRole AS Role,coalesce(t.Status,'unresolved') AS Result,coalesce(t.Attempts,0) AS Attempts,
        coalesce(t.Detail,'') AS Detail
      FROM ReferenceLink r JOIN Publication p ON r.PublicationId=p.Id
      LEFT JOIN Retrieval t ON t.Url=CASE WHEN instr(p.SourceUrl,'#')>0 THEN substr(p.SourceUrl,1,instr(p.SourceUrl,'#')-1) ELSE p.SourceUrl END;
    """)
