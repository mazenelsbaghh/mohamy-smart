"""Check the start clause independently against publisher metadata for every local edition."""

import csv
import hashlib
import re
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

from timeline import MONTH, dbread, norm, save


def rule(text, published):
    clause = re.sub(r"^اعتبارا +", "", text).strip()
    if re.match(r"^(?:من )?اليوم التالي (?:لتاريخ )?نشره(?=$|[ .،])", clause):
        return "اليوم التالي للنشر", (
            date.fromisoformat(published) + timedelta(days=1)
        ).isoformat() if published else ""
    if re.match(r"^(?:من )?(?:تاريخ|يوم) نشره(?=$|[ .،])", clause):
        return "يوم النشر", published
    m = re.match(
        r"^(?:من )?(اول|\d{1,2}) +(\S+) +(?:سنه +|عام +)?(\d{4})(?!\d)", clause
    )
    if m and m[2] in MONTH:
        day = 1 if m[1] == "اول" else int(m[1])
        month = MONTH[m[2]]
    else:
        m = re.match(
            r"^(?:من )?(\d{1,2}) *[/\-] *(\d{1,2}) *[/\-] *(\d{4})(?!\d)", clause
        )
        if not m:
            return "توقيت خاص يحتاج قراءة", ""
        day, month = int(m[1]), int(m[2])
    try:
        return "تاريخ صريح", date(int(m[3]), month, day).isoformat()
    except ValueError:
        return "تاريخ غير صالح", ""


def review(row, body):
    edition, title, n, y, url, _, publisher, issued, pub, start, status, proof = row
    text = " ".join(norm(body).split())
    clauses = list(
        re.finditer(
            r"الجريده الرسميه[^.]{0,40}?يعمل (?:بهذا القانون|به) (.{1,125})", text
        )
    )
    title_date = re.search(r"بتاريخ (\d\d)-(\d\d)-(\d{4})", title)
    archive_day = "-".join(title_date.groups()[::-1]) if title_date else ""
    mismatch = bool(pub and archive_day and archive_day != pub)
    wording = clauses[0][1].split("يبصم")[0].strip()[:98] if clauses else ""
    kind, candidate = rule(wording, pub) if len(clauses) == 1 else ("", "")
    if status.startswith("الرقم يخص"):
        state = status
        candidate = ""
    elif status.startswith("مراجعة تاريخ البدء"):
        state = "سند منفصل وتفصيل في سجل التواريخ"
    elif not clauses:
        state = "لم تتحدد عبارة العمل في النسخة"
    elif len(clauses) != 1:
        state = "تعدد نصوص أو تعديلات"
    elif re.search(
        "يستثني|استثناء|فيما عدا|باستثناء|عدا الماده|ويعمل به في شان", clauses[0][1]
    ):
        state = "تاريخ خاص أو استثناء"
    elif not candidate:
        state = "يلزم تاريخ النشر أو مراجعة العبارة"
    elif not publisher:
        state = "قراءة أولية بلا مرجع مقابل"
    elif mismatch:
        state = "اختلاف تاريخ عنوان الأرشيف عن النشر"
    elif start and start != candidate:
        state = "اختلاف البداية مع الفهرس"
    elif not start:
        state = "بداية مستخرجة تحتاج تأكيدًا"
    elif candidate < pub or issued > pub or not pub:
        state = "يلزم فحص التسلسل الزمني"
    elif not re.search(rf"(?:قانون|قرار) (?:رقم )?{n} لسنه {y}(?!\d)", text[:420]):
        state = "هوية النص تحتاج تأكيدًا"
    elif not archive_day:
        state = "تحتاج مطابقة يوم النشر"
    else:
        state = "اتفاق عبارة البدء وتاريخ النشر مع الفهرس"
    return [
        edition,
        title,
        n,
        y,
        url,
        publisher,
        archive_day,
        pub,
        start,
        wording,
        kind,
        candidate,
        state,
        proof,
    ]


def build(v):
    parts = defaultdict(list)
    with dbread(v.parent / "laws.db") as db:
        for key, body, h in db.execute(
            "select edition,body,digest from part order by rowid"
        ):
            if hashlib.sha256(body.encode()).hexdigest() != h:
                raise ValueError(key)
            parts[key].append(body)
    with (v / "coverage.csv").open(encoding="utf-8-sig") as f:
        rows = [
            review(r, ("" if r[0].startswith("mks-") else "\n").join(parts[r[0]]))
            for r in list(csv.reader(f))[1:]
        ]
    if len(rows) != len(parts):
        raise ValueError("Coverage mismatch")
    fields = [
        "الإصدار",
        "العنوان",
        "رقم",
        "سنة",
        "النص",
        "الفهرس",
        "تاريخ عنوان الأرشيف",
        "النشر بالفهرس",
        "البدء بالفهرس أو التصحيح",
        "عبارة مطبّعة للبحث فقط",
        "قاعدة",
        "ناتج القراءة الأولية",
        "نتيجة الفحص",
        "السند",
    ]
    save(v, "commencement.csv", fields, rows)
    save(
        v,
        "conflicts.csv",
        fields,
        [r for r in rows if r[12].startswith(("اختلاف", "يلزم فحص", "تاريخ خاص"))],
    )
    print(Counter(r[12] for r in rows))
    print(
        "clauses",
        sum(bool(r[9]) for r in rows),
        "dates",
        sum(bool(r[11]) for r in rows),
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
