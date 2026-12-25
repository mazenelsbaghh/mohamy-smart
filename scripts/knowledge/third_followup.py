"""Turn the frozen queues into a verifiable per-item decision register."""

import json

from close_reading import records, verify_bytes
from issue_evidence import cross_dates
from register_search import read
from timeline import save


def followup(w):
    t = w / "third"
    targets = json.loads((t / "targets.json").read_text())
    laws = list(read(w, "conflicts.csv"))
    cases = list(read(w, "reviewed.csv"))
    cards = {"-".join(r[:3]): r for r in read(w, "memo.csv")}
    cross = cross_dates(w)
    portal = json.loads((t / "portal.json").read_text())
    clauses = {
        ("25", "1995"): portal["19164"][2],
        ("26", "1995"): portal["19166"][2],
        (
            "26",
            "1989",
        ): "https://www.laweg.net/framePlain.aspx?action=ViewActivePages&Type=14&ItemID=170&NID=55779",
    }
    notes = dict(records("open_dates"))
    decisions = []
    for i, n, y, *_ in targets["laws"]:
        r = laws[i]
        if r[:2] != [n, y]:
            raise ValueError((n, y))
        key = f"{n}/{y}"
        extra = cross[key][-1] if key in cross else clauses.get((n, y), r[10])
        note = r[7]
        if not r[5] and "ترجيح" not in r[3]:
            note += " · " + notes.pop(r[17])
        category = (
            "ترجيح فقط"
            if "ترجيح" in r[3]
            else "سند للبدء"
            if r[5]
            else "نشر فقط"
            if r[4]
            else "بانتظار الدليل"
        )
        decisions.append(
            [
                n,
                y,
                "",
                category,
                r[2].split(" · ")[-1].split("باسم الشعب")[0],
                note,
                r[8] or r[9],
                extra,
                r[3],
                r[4],
                r[5],
            ]
        )
    if notes:
        raise ValueError(notes)
    save(
        w,
        "date_review.csv",
        [
            "القانون",
            "السنة",
            "الجلسة",
            "القرار",
            "العنوان",
            "الأساس",
            "المصدر",
            "للمقابلة",
            "نوع الدليل",
            "النشر بحسب الدليل",
            "بداية بحسب الدليل",
        ],
        decisions,
    )
    pending = {key: (reason, url) for key, reason, url in records("open_cases")}
    decisions = []
    for i, k, title, previous in targets["cases"]:
        r = cases[i]
        if r[-1] != k:
            raise ValueError(k)
        if k in cards:
            m = cards[k]
            topic, reason, source, other = m[4], m[5], m[9], m[15] or r[9] or r[8]
            if k == "653-67-2010-09-27":
                reason += " تظهر إحالتان إلى يناير ويوليو لا يعتمد عليهما هنا."
        else:
            topic, source = title, r[7] or r[8]
            reason, other = (r[6], "") if r[5] == "معزول" else pending.pop(k)
            other = other or (r[9] if source == r[8] else r[8])
        decisions.append([*r[:3], r[5], topic, reason, source, other, previous, k])
    if pending:
        raise ValueError(pending)
    save(
        w,
        "case_review.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "القرار",
            "موضوع البحث أو عنوان الفهرس",
            "سبب القرار أو صياغة بحثية",
            "المصدر",
            "للمقابلة",
            "التصنيف السابق",
            "المفتاح",
        ],
        decisions,
    )
    volumes = []
    for fid, name, url, units, ocr, sha, path in read(t, "volumes.csv"):
        verify_bytes((t / "drive" / path).read_bytes(), sha)
        if fid not in url:
            raise ValueError(fid)
        url = url.split("?")[0]
        volumes.append([fid, name, url, units, ocr, sha])
    save(
        w,
        "volumes.csv",
        [
            "المعرف",
            "الاسم",
            "الرابط",
            "صفحات أو وحدات نصية",
            "صفحات القراءة الآلية",
            "البصمة",
        ],
        volumes,
    )
