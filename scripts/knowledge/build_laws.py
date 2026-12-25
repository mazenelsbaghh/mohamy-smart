"""Build a read-only research index. A searchable publication is not an approved version."""

import csv
import hashlib
import re
import sqlite3
import sys
from pathlib import Path
from urllib.parse import urljoin

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cassation"))
from rag_words import normalize

SCHEMA = """
create table edition(id text primary key, title text, category text,url text,digest text,number text,year text);
create table part(edition text references edition(id),item text,body text,link text,digest text,primary key(edition,item));
create virtual table search using fts5(name,body);
"""


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def read_source(path, archive):
    raw = path.read_bytes()
    s = BeautifulSoup(raw, "lxml", from_encoding="utf8")
    if not s.h1:
        raise ValueError(path)
    name = s.h1.get_text(" ", strip=True)
    if archive:
        key = "mks-" + path.stem
        url = "https://www.mksegypt.org/ar/laws/" + path.stem
        text = s.select_one(".document-content").get_text("\n", strip=True)
        name += " · " + " ".join(text.split())[:158]
        category = "أرشيف النشر"
        parts = [
            (f"مقطع {n + 1}", text[i : i + 1100], url)
            for n, i in enumerate(range(0, len(text), 1100))
        ]
    else:
        key = path.stem
        url = "https://mizanai.vercel.app/laws/" + key
        category = (
            s.h1.find_previous("div").get_text(" ", strip=True).split("›")[-1].strip()
        )
        parts = [
            (
                row.a.get_text(strip=True).removeprefix("المادة ").strip(),
                row.div.get_text(" ", strip=True),
                urljoin(url, row.a["href"]),
            )
            for row in s.select(".arts li[id]")
        ]
    match = re.search(r"رقم *(\d+) *لسنه *(\d{4})", normalize(name.split(" · ")[0]))
    return (
        key,
        name,
        category,
        url,
        digest(raw),
        *(match.groups() if match else ("", "")),
    ), parts


def build(root):
    path = root / "laws.tmp"
    path.unlink(missing_ok=True)
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    files = sorted((root / "sources").glob("*.html")) + sorted(
        (root / "archive").glob("[0-9]*.html")
    )
    for file in files:
        if file.name == "catalogue.html":
            continue
        meta, parts = read_source(file, file.parent.name == "archive")
        db.execute("insert into edition values (?,?,?,?,?,?,?)", meta)
        for num, body, url in parts:
            if not body:
                continue
            idx = db.execute(
                "insert into part values (?,?,?,?,?)",
                (meta[0], num, body, url, digest(body.encode())),
            ).lastrowid
            db.execute(
                "insert into search(rowid,name,body) values (?,?,?)",
                (idx, normalize(meta[1]), normalize(body)),
            )
    db.commit()
    if db.execute("pragma integrity_check").fetchone()[0] != "ok":
        raise ValueError("database")
    with (root / "laws.csv").open("w", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "معرف",
                "اسم الإصدار",
                "التصنيف",
                "المصدر",
                "بصمة المصدر",
                "الرقم",
                "السنة",
                "عدد المواد أو المقاطع",
                "نوع الوحدة",
            ]
        )
        w.writerows(
            db.execute(
                """select e.*,count(p.item),case when e.id like 'mks-%' then 'مقطع أرشيفي' else 'مادة كما وردت' end from edition e left join part p on p.edition=e.id group by e.id"""
            )
        )
    print(
        db.execute(
            """select edition like 'mks-%', count(distinct edition),count(*) from part group by 1"""
        ).fetchall()
    )
    db.close()
    path.replace(root / "laws.db")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
