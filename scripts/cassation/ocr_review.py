"""Image pointers only. No text or number from OCR is admitted as a judgment."""

import re

from export import save
from sources import day, normal

LINE = re.compile(
    r"الطعن\s*ر[قف]م\s*(\d{1,6})\s*ل(?:س)?ن[ةه]\s*(\d{1,2})\s*(?:ق[^\s]{0,9})?\s*(?:ب?جلس[ةه])\s*(\d{1,4})\s*/\s*(\d{1,2})\s*/\s*(\d{1,4})(?!\d)"
)


def reading(text):
    for line in text.splitlines():
        for match in LINE.finditer(normal(line)):
            k = int(match[1]), int(match[2]), day(*match.groups()[2:])
            if k[0] and k[1] and "1928" <= k[2][:4] <= "2026":
                yield k, line


def audit_pages(db, dest):
    index = {
        (a, y, dt)
        for a, y, dt in db.execute(
            "SELECT Appeal,JudicialYear,SessionDay FROM LibraryEntry"
        )
    }
    rows = []
    for name, url, page, arabic, second in db.execute(
        """SELECT s.Title,s.SourceUrl,g.PageNo,g.ArabicText,g.SecondReading FROM ImagePage g JOIN SourceBook s ON s.Id=g.BookId ORDER BY g.BookId,g.PageNo"""
    ):
        a = dict(reading(arabic))
        b = dict(reading(second))
        for k in sorted(a.keys() | b.keys()):
            rows.append(
                [
                    *k,
                    int(k in index),
                    int(k in a and k in b),
                    name,
                    page,
                    url + "#page=" + str(page),
                    a.get(k, ""),
                    b.get(k, ""),
                    "للمقابلة بالصورة فقط",
                ]
            )
    save(
        dest / "image_readings.csv",
        [
            "الطعن المحتمل",
            "السنة",
            "الجلسة",
            "يوجد قيد مطابق",
            "اتفاق القراءتين",
            "الملف",
            "رقم صفحة الملف",
            "الرابط",
            "قراءة عربية",
            "قراءة ثانية",
            "الحالة",
        ],
        rows,
    )
    return len(rows), sum(r[3] for r in rows)
