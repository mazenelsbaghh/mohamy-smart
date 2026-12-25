"""Give each session outside the model context a review route and a recoverable source."""

import zlib

from export import save

QUEUE = """with choices as (
 select a.eid,a.pid,a.doc,a.lo,a.hi,a.decision,
 row_number()over(partition by a.eid order by
  case a.decision when 'صياغة عامة طابقت الأسباب' then 0 when 'صياغة عامة في ملخص رسمي' then 1
   when 'صياغة عامة تحتاج مقابلة' then 2 when 'يحتاج قراءة السياق' then 3
   when 'موجز أو عنوان' then 4 else 5 end,a.pid) priority
 from audit a where a.pid=a.leader),
fallback as (select eid,min(doc) doc from publication group by eid)
select h.eid,h.appeal,h.year,h.day,h.branch,h.kind,c.pid,p.doc,c.lo,c.hi,c.decision,
p.title,p.url,p.page,p.body,exists(select 1 from passage s where s.eid=h.eid and s.level='summary')
from hearing h join fallback f using(eid) left join choices c on h.eid=c.eid and c.priority=1
join publication p on p.doc=coalesce(c.doc,f.doc)
where not exists(select 1 from passage q where q.eid=h.eid and q.level='quote')
order by h.day desc,h.eid"""


def rows(db):
    for rec in db.execute(QUEUE):
        (
            eid,
            a,
            y,
            d,
            b,
            kind,
            pid,
            doc,
            lo,
            hi,
            decision,
            title,
            url,
            page,
            blob,
            summary,
        ) = rec
        if summary:
            reason = "راجع الملخص الرسمي واطلب نص الأسباب"
        elif not pid:
            reason = "لم يُعزل مقطع من النص"
        elif kind == "summary":
            reason = "المتاح ملخص رسمي يحتاج نص الأسباب"
        elif kind == "extract":
            reason = "راجع المقتطف على متن الأسباب"
        else:
            reason = "راجع القاعدة ونسبتها وحدودها في الأسباب"
        raw = zlib.decompress(blob).decode()
        sample = raw[lo:hi] if pid else raw[:480]
        yield [
            eid,
            a,
            y,
            d,
            b,
            reason,
            decision or "",
            pid,
            doc,
            title,
            url,
            page,
            lo,
            hi,
            sample[:700],
        ]


def queue(folder, db):
    save(
        folder / "review_queue.csv",
        [
            "معرف القيد",
            "الطعن",
            "السنة",
            "الجلسة",
            "الفرع",
            "المطلوب",
            "تصنيف أولي",
            "المقطع",
            "المتن",
            "المرجع",
            "الرابط",
            "الصفحة",
            "بداية المقطع",
            "نهاية المقطع",
            "معاينة حتى ٧٠٠ حرف للمراجعة فقط",
        ],
        rows(db),
    )
