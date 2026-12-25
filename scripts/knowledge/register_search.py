"""Local search across supporting publications. Results cannot be passed as sources."""

import csv
import gzip
import json
import os
import sqlite3
import sys
from pathlib import Path

from catalogue import encode
from retrieve import normalize


def read(v, name):
    with (v / name).open(encoding="utf-8-sig") as f:
        yield from list(csv.reader(f))[1:]


def records(v):
    verified = {r[3]: r for r in read(v, "identities.csv")}
    excerpts = json.loads((Path(__file__).parent / "reviewed_cases.json").read_text())
    selected = {r["link"]: r for r in excerpts}
    for row in read(v, "register.csv"):
        (
            kind,
            title,
            n,
            y,
            sector,
            issuer,
            issued,
            pub,
            start,
            status,
            url,
            pdf,
            proof,
            _,
        ) = row
        if kind == "نقض":
            hit = verified.get(url)
            if hit and hit[5:7] == ["1", "1"]:
                status += " · تطابق الرقم والسنة والجلسة في الصفحة الأولى"
            elif hit:
                status += " · لم تكتمل مطابقة بيانات الصفحة الأولى"
            else:
                status += " · لم يتوفر الملف محليًا"
            if url in selected:
                item = selected[url]
                if (
                    not hit
                    or hit[7] != item["sha256"]
                    or hit[:3] != [item["number"], item["year"], item["day"]]
                ):
                    raise ValueError("Missing case identity")
                status += " · مقتطف مقابل بالصورة"
                proof = item["proof"]
        yield [
            kind,
            title,
            n,
            y,
            sector,
            issuer,
            issued,
            pub,
            start,
            status or "للبحث فقط",
            url,
            pdf,
            proof,
        ]
    for n, y, amend, year, title, start, url, status in read(v, "amendments.csv"):
        yield [
            "علاقات التعديل",
            title,
            n,
            y,
            "التشريع المرتبط " + amend + " لسنة " + year,
            "",
            "",
            "",
            start,
            status,
            url,
            "",
            "",
        ]
    for (
        key,
        title,
        n,
        y,
        url,
        publisher,
        _,
        pub,
        start,
        wording,
        kind,
        candidate,
        state,
        proof,
    ) in read(v, "commencement.csv"):
        detail = state
        if candidate and not state.startswith("سند منفصل"):
            detail += " · قراءة أولية من النص " + candidate
        yield [
            "مقارنة بدء العمل",
            title,
            n,
            y,
            kind,
            "",
            "",
            pub,
            start,
            detail,
            url,
            publisher,
            proof,
        ]
    if (v / "gazette.csv").exists():
        for title, day, note, url, group in read(v, "gazette.csv"):
            yield [
                "أعداد النشر",
                title + " · " + note,
                "",
                day[:4],
                group,
                "",
                "",
                day,
                "",
                "وصف العدد في الأرشيف. يلزم فحص العدد الأصلي.",
                url,
                "",
                "",
            ]
    if (v / "issue-links.csv").exists():
        for n, y, day, title, note, url, status in read(v, "issue-links.csv"):
            yield [
                "إشارات التشريعات بالأعداد",
                title + " · " + note,
                n,
                y,
                "",
                "",
                "",
                day,
                "",
                status,
                url,
                "",
                "",
            ]
    for r in selected.values():
        yield [
            "مقتطفات مقابلة",
            r["body"],
            r["number"],
            r["year"],
            r["branch"],
            "محكمة النقض",
            r["day"],
            "",
            "",
            r["title"],
            r["link"],
            "",
            r["proof"],
        ]


def build(v):
    rows = list(records(v))
    rows.sort(key=lambda row: (not bool(row[12]), not bool(row[8]), not bool(row[11])))
    tmp = v / "register.build"
    if tmp.exists():
        raise ValueError("Check unfinished build first")
    with sqlite3.connect(tmp) as db:
        db.execute(
            "create virtual table catalog using fts5(text,kind unindexed,number unindexed,year unindexed,data unindexed)"
        )
        db.executemany(
            "insert into catalog values(?,?,?,?,?)",
            [
                (
                    normalize(" ".join(r[:10])),
                    r[0],
                    normalize(r[2]),
                    normalize(r[3]),
                    json.dumps(r, ensure_ascii=False),
                )
                for r in rows
            ],
        )
        assert db.execute("pragma integrity_check").fetchone() == ("ok",)
    db.close()
    os.replace(tmp, v / "register.db")
    here = Path(__file__).resolve().parent
    fonts = here.parents[1] / "apps/lawyer-dashboard/public/fonts/Tajawal"
    base = (here / "catalogue.html").read_text()
    template = base.split("<header>")[0].replace(
        "دفتر التشريعات المصرية", "سجل المصادر والتعديلات"
    )
    body = (here / "register.html").read_text()
    template += body.replace(
        "@COMMON@",
        base[
            base.index('<div id="status">') : base.index(
                " const [editions,rows,versions]"
            )
        ],
    )
    for weight in ["Regular", "Bold"]:
        template = template.replace(
            f"@{weight}@", encode((fonts / f"Tajawal-{weight}.ttf").read_bytes())
        )
    template = template.replace("@OFL@", (fonts / "OFL.txt").read_text())
    payload = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()
    (v / "index.html").write_text(
        template.replace("@DATA@", encode(gzip.compress(payload, mtime=0)))
    )
    print(len(rows))


if __name__ == "__main__":
    build(Path(sys.argv[1]))
