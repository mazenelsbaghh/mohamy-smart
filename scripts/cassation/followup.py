"""Join published decisions by exact printed identity without modifying the frozen catalogue."""

import csv
import json
import sys
from collections import Counter
from pathlib import Path

from bar_sessions import screen
from book_sessions import edition
from bundle3 import fingerprint
from complete_bundle import readrows
from export import save
from followup_pages import piece
from scanned_sessions import VISUAL, scan
from wave_report import readonly

FIELDS = [
    "معرف القيد",
    "رقم الطعن",
    "السنة",
    "تاريخ الجلسة",
    "الفرع",
    "التصنيف",
    "سبب التصنيف",
    "الملف",
    "المرجع",
    "رابط المصدر",
    "أول صفحة PDF",
    "آخر صفحة PDF",
    "الكتاب المحلي",
    "فحص النسخة",
    "بصمة الملف",
    "بصمة الأصل",
    "الطعن المضموم",
    "المادة السابقة",
    "موضع آخر",
    "موضوع للبحث",
]
INTERIM = {(59, 152), (59, 183), (59, 413), (59, 699), (60, 423)}
CHECK = "مراجعة"
ORIGINAL = "ملف منفرد"
VOLUME = "كتاب مطابق"
EXTRA = "خارج الفهرس"
TAGS = {
    "اختالس": "اختلاس",
    "سالح": "سلاح",
    "ال تجار": "الاتجار",
    "التجار": "الاتجار",
    "االخالل": "الإخلال",
    "المتحانات": "الامتحانات",
    "النضمام": "الانضمام",
    "استيالء": "استيلاء",
    "باالكراه": "بالإكراه",
    "النثي": "لأنثى",
    "اتالف": "إتلاف",
    "عمد ا": "عمدا",
    "الولدة": "الولادة",
    "اورق ": "أوراق ",
}


def tag(text):
    for term, label in TAGS.items():
        text = text.replace(term, label)
    return text


def classify(eid, k, st, flags):
    if (k, st) in INTERIM:
        return CHECK, "استمرار نظر الموضوع أو إجراء تمهيدي"
    if k in (19, 34):
        return CHECK, "النتيجة في ختام الأسباب دون منطوق مستقل ظاهر"
    if flags and not (eid == 39377 and k == 9 and st == 993 and flags == "وقائع"):
        return CHECK, flags
    if not eid:
        return EXTRA, "هوية مطبوعة لم تتطابق مع الفهرس الأصلي"
    return VOLUME, "طابق الرقم والسنة والجلسة وظهر منطوق صريح"


def collect(dest, old, w, keys):
    meta = json.loads((dest / "catalog.json").read_text())
    for k in [9, 19, 34, 59, 60]:
        if fingerprint(dest / f"books/{k}.pdf") != meta[str(k)][3]:
            raise ValueError(k)
    for r in readrows(old, "complete.csv"):
        i, a, y, d, b, prev, rel, n, method, publisher, title, post, url, sha = r[:14]
        first = 5 if i == "34508" else 1
        assert fingerprint(dest / rel) == sha
        yield [
            int(i),
            int(a),
            int(y),
            d,
            b,
            ORIGINAL,
            r[-1] or "ملف ناشر مستقل",
            rel + ("#page=5" if first == 5 else ""),
            title,
            post,
            first,
            int(n),
            "",
            method,
            sha,
            sha,
            "",
            prev,
            url,
            publisher,
        ]

    def entry(k, start, end, identity, flags, label="", joined=""):
        a, y, d = identity
        branch = "جنائي" if k == 9 else "مدني"
        i = keys.get(identity)
        if i and (
            int(records[i][1]) != a
            or records[i][4] not in ("", branch)
            and not (branch == "مدني" and records[i][4] == "مدني وتجاري")
        ):
            raise ValueError((identity, records[i][:5]))
        tier, reason = classify(i, k, start, flags)
        rel = piece(k, start, end)
        _, title, url, sha = meta[str(k)]
        method = "فحص آلي للعنوان والوقائع والأسباب والمنطوق"
        if i == 39377:
            method += " ومراجعة بصرية للوقائع"
        if k in VISUAL:
            method = "قراءة بصرية للعنوان وفحص آلي لعناصر النص"
            if start in VISUAL[k]:
                method += " ومراجعة بصرية للخاتمة"
            if k == 60 and start >= 545:
                label = "أحوال شخصية" if start != 587 else "وصاية"
        if k in (19, 34):
            method = "مراجعة بصرية للهوية والخاتمة"
        return [
            i,
            a,
            y,
            d,
            branch,
            tier,
            reason,
            rel,
            title,
            url,
            start,
            end,
            f"books/{k}.pdf#page={start}",
            method,
            fingerprint(dest / rel),
            sha,
            joined,
            records[i][5] if i else "",
            "",
            "" if not label else tag(label),
        ]

    records = {
        int(r[0]): r
        for r in readrows(old, "unresolved.csv") + readrows(old, "complete.csv")
    }
    for i, a, y, d, k, start, end, label, flags in json.loads(
        (w / "spans.json").read_text()
    ):
        if keys.get((a, y, d)) != i:
            raise ValueError(i)
        yield entry(k, start, end, (a, y, d), flags, label)
    for k in (59, 60):
        for start, end, items, issues, _ in scan(w, k):
            for item in items:
                joined = ", ".join(f"{a}/{y}" for a, y, d in items if (a, y, d) != item)
                yield entry(
                    k,
                    start,
                    end,
                    item,
                    "تعذّر إثبات " + "، ".join(issues) if issues else "",
                    joined=joined,
                )


def unique(rows):
    seen = {}
    for row in rows:
        key = tuple(row[1:4])
        if key in seen:
            if row[5] != seen[key][5]:
                raise ValueError(key)
            seen[key][18] = row[12]
        else:
            seen[key] = list(row)
    return list(seen.values())


def build(base, old, dest):
    w = dest / "work"
    with readonly(base / "library.db") as db:
        keys = {
            (a, y, d): i
            for i, a, y, d in db.execute(
                "SELECT Id,Appeal,JudicialYear,SessionDay FROM LibraryEntry"
            )
        }
        if len(keys) != 39397:
            raise ValueError("baseline")
        matched = screen(db, w / "bar", dest)
        spans = edition(base, w, dest / "books", db)
        (w / "spans.json").write_text(json.dumps(spans, ensure_ascii=False))
    sources = list(collect(dest, old, w, keys))
    save(dest / "sources.csv", FIELDS, sources)
    rows = unique(sources)
    ok = [r for r in rows if r[5] in (ORIGINAL, VOLUME)]
    remaining = [r for r in rows if r[5] == CHECK]
    extra = [r for r in rows if r[5] == EXTRA]
    for name, items in [("matched", ok), ("additional", extra), ("review", remaining)]:
        save(dest / f"{name}.csv", FIELDS, items)
    ids = {r[0] for r in ok}
    reviews = {r[0]: r for r in remaining if r[0]}
    articles = {data[0][0]: data[0][3] for data in matched.values() if data[0][0]}
    with (old / "unresolved.csv").open(encoding="utf-8-sig", newline="") as f:
        it = csv.reader(f)
        heads = next(it)
        missing = []
        for r in it:
            i = int(r[0])
            if i in ids:
                continue
            review = reviews.get(i)
            missing.append(
                r
                + ([review[6], review[7]] if review else ["", ""])
                + [articles.get(i, "")]
            )
    save(
        dest / "unresolved.csv",
        heads + ["ملاحظة الاستكمال", "صفحات للمراجعة", "نشر النقابة للمراجعة"],
        missing,
    )
    assert len(ids) == len(ok) and len(missing) + len(ids) == len(keys)
    for r in ok + missing:
        assert int(r[0]) == keys[int(r[1]), int(r[2]), r[3]]
    assert ids | {int(r[0]) for r in missing} == set(keys.values())
    counts = Counter(r[5] for r in rows)
    stats = {
        "original": len(keys),
        "matched": len(ok),
        "previous": counts[ORIGINAL],
        "added": counts[VOLUME],
        "unresolved": len(missing),
        "review": len(remaining),
        "reviewInBase": len(reviews),
        "extra": len(extra),
        "matchedFiles": len({r[7] for r in ok}),
        "combinedFiles": len({r[7] for r in ok + extra}),
        "otherReferences": len(sources) - len(rows),
        "webMatches": len(articles),
        "webAdditional": len(set(articles) - ids),
        "byBook": dict(Counter(r[7].split("-")[0] for r in ok if r[5] == VOLUME)),
        "byPreviousType": dict(Counter(r[17] for r in ok if r[5] == VOLUME)),
        "byBranch": dict(Counter(r[4] for r in ok)),
        "checkedPages": len((w / "render.tsv").read_text().splitlines()),
        "comparedPages": len((w / "compare.tsv").read_text().splitlines()),
        "individualExtracts": len(list((dest / "pages").glob("*.pdf"))),
    }
    print(stats)
    (dest / "counts.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))
    data = [
        [r[i] for i in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 18, 19]]
        for r in rows
    ]
    for (a, y, d), v in matched.items():
        if not d:
            continue
        i, _post, title, url, _ = v[0]
        data.append(
            [
                i,
                a,
                y,
                d,
                "",
                "نشر إلكتروني",
                "للمراجعة على موقع النقابة",
                "",
                "نقابة المحامين المصرية",
                url,
                None,
                None,
                "",
                "قراءة آلية للمقال دون مقابلة بالأصل",
                "",
                "",
                title,
            ]
        )
    (dest / "index.html").write_text(
        Path(__file__)
        .with_name("followup.tpl")
        .read_text()
        .replace(
            "__ROWS__", json.dumps(data, ensure_ascii=False).replace("<", r"\u003c")
        )
        .replace("__LEFT__", f"{len(missing):,}")
    )
    if __name__ == "__main__" and "--package" in sys.argv:
        from followup_package import package

        package(dest)


if __name__ == "__main__":
    build(*(Path(v) for v in sys.argv[1:4]))
