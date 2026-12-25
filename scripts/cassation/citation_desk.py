"""Group admissible references by session and bundle their exact, local source texts."""

import base64
import gzip
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from defense_citations import GROUP
from export import save
from sources import digest, read_csv
from wave_report import readonly


def group_entries(folder):
    by_session = defaultdict(list)
    for row in read_csv(folder / "citations.csv"):
        by_session[row[0]].append(row)
    return by_session


def documents(db, entries):
    bodies = {}
    for rows in entries.values():
        for row in rows:
            doc = row[11]
            if doc not in bodies:
                body = db.execute(
                    "SELECT Body FROM DocumentText WHERE Id=?", (doc,)
                ).fetchone()[0]
                if digest(body) != row[18]:
                    raise ValueError(doc)
                bodies[doc] = base64.b64encode(
                    gzip.compress(body.encode(), mtime=0)
                ).decode()
    return bodies


def cards(entries):
    same = Counter(tuple(rows[0][1:3]) for rows in entries.values())
    for rows in entries.values():
        row = rows[0]
        focus = any(r[15] == GROUP for r in rows)
        warning = same[tuple(row[1:3])] > 1
        yield [*row[:5], focus, warning, rows]


def export_tables(dest, records):
    labels = [
        "معرف القيد",
        "الطعن",
        "السنة",
        "الجلسة",
        "الفرع",
        "من مجموعة العشرين ألف",
        "رقم وسنة في أكثر من جلسة",
        "عدد النصوص",
        "المرجع",
        "الرابط",
    ]
    save(
        dest / "judgments.csv",
        labels,
        (
            [
                *row[:5],
                int(row[5]),
                int(row[6]),
                len(row[7]),
                row[7][0][7],
                row[7][0][9],
            ]
            for row in records
        ),
    )
    fields = [
        "معرف القيد",
        "الطعن",
        "السنة",
        "الجلسة",
        "الفرع",
        "صيغة للمراجعة قبل الإدراج",
        "المصدر",
        "الرابط",
        "رقم المقطع",
    ]
    save(
        dest / "focus.csv",
        fields,
        (
            [*r[:5], f"«{r[5]}»\n({r[6]})", r[7], r[9], r[14]]
            for row in records
            for r in row[7]
            if r[15] == GROUP
        ),
    )


def publish(base, dest):
    entries = group_entries(dest)
    records = sorted(cards(entries), key=lambda row: row[3], reverse=True)
    with readonly(base / "library.db") as db:
        bodies = documents(db, entries)
    export_tables(dest, records)
    payload = json.dumps(
        [records, bodies, GROUP], ensure_ascii=False, separators=(",", ":")
    )
    template = Path(__file__).with_name("citation_desk.tpl").read_text()
    (dest / "index.html").write_text(
        template.replace("___CARDS___", payload.replace("<", r"\u003c"))
    )


if __name__ == "__main__":
    publish(*map(Path, sys.argv[1:3]))
