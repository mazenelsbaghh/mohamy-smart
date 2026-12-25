"""Public Egyptian publishing records, kept distinct from reviewed versions."""

import gzip
import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin

from lxml import html

from publications import BASE, TYPES, page, stop

MONTHS = [
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر",
]


def norm(t):
    return re.sub(
        r"[ً-ٟـ\u200e\u200f]",
        "",
        t.translate(str.maketrans("أإآىة٠١٢٣٤٥٦٧٨٩", "ااايه0123456789")),
    )


def clean(node):
    return " ".join(node.text_content().split())


def index(root, groups=TYPES):
    for group in groups:
        for file in sorted(
            (root / "publications" / group).glob("*.gz"), key=lambda p: int(p.stem)
        ):
            tree = html.fromstring(gzip.decompress(file.read_bytes()).decode())
            for n in tree.xpath('//div[contains(@class,"node-legal-document")]'):
                a = n.find("./h2/a")
                if a is None:
                    continue
                url = urljoin(BASE, a.get("href"))
                if not url.startswith((BASE + "/content/", BASE + "/node/")):
                    continue
                row = {
                    "group": group,
                    "title": clean(a),
                    "number": "",
                    "year": "",
                    "sector": "",
                    "url": url,
                    "id": hashlib.sha256(url.encode()).hexdigest()[:24],
                }
                for x in n.xpath('./div[@class="inline-info"]'):
                    name, _, value = clean(x).partition(":")
                    for field, label in [
                        ("number", "رقم الوثيقة"),
                        ("year", "سنة الإصدار"),
                        ("sector", "المجال"),
                    ]:
                        if name.startswith(label):
                            row[field] = value.strip()
                yield row


def build(root):
    data = {r["url"]: r for r in index(root)}
    with sqlite3.connect(
        (root.parent / "laws.db").as_uri() + "?mode=ro", uri=True
    ) as db:
        pairs = {
            (n, y): key
            for key, n, y in db.execute(
                "select id,number,year from edition where number<>'' order by id desc"
            )
        }
    for row in data.values():
        row["match"] = (
            pairs.get((norm(row["number"]), norm(row["year"])), "")
            if row["group"] == "laws"
            else ""
        )
    (root / "inventory.json").write_text(
        json.dumps(list(data.values()), ensure_ascii=False)
    )
    print(Counter((r["group"], bool(r["match"])) for r in data.values()), flush=True)


def priority(r):
    if r["group"] in ("briefs", "notes"):
        return 1
    if r["group"] == "cases":
        return 2 if re.search(r"النقض|نقض جنايي|نقض مدني", norm(r["title"])) else 6
    if r["match"] and not r["match"].startswith("mks"):
        return 0
    if re.search(
        r"قانون (?:العقوبات|الاجراءات الجناييه|الاثبات|المرافعات|العمل|الايجار|المحاماه)|القانون المدني|قوانين ايجار|الاحوال الشخصيه",
        norm(r["title"]),
    ):
        return 2
    if r["match"]:
        return 3
    if re.search(r"تعديل|الغاء|استبدال", norm(r["title"])):
        return 4
    return 5


def details(root, level):
    rows = json.loads((root / "inventory.json").read_text())
    jobs = sorted((r for r in rows if priority(r) <= level), key=priority)
    print("targets", len(jobs), flush=True)

    def fetch(r):
        return bool(page(r["url"], root / "documents" / (r["id"] + ".gz")))

    with ThreadPoolExecutor(3) as pool:
        for i, ok in enumerate(pool.map(fetch, jobs), 1):
            if stop.is_set():
                break
            if i % 50 == 0:
                print(i, "processed", flush=True)


if __name__ == "__main__":
    root = Path(sys.argv[1])
    if len(sys.argv) == 2:
        build(root)
    else:
        details(root, int(sys.argv[2]))
