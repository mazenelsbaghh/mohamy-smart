"""Publish only reusable court excerpts. Nothing writes to the two source libraries."""

import gzip
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from itertools import groupby
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

from cite_match import Section, flattened, identity, usable
from export import save
from harvest import BLOG, LAW, MKS
from principle_rules import CONFIRMED, OFFICIAL, RULE
from sources import court_issue, digest, normal, riwaq_branch
from wave_report import readonly

QUOTES = """SELECT pid,eid,doc,quote,decision,matched,start,end FROM decisions
 WHERE decision in (?,?,?) ORDER BY pid"""
TEXTS = """SELECT s.*,d.Body body,t.CachedFile cache FROM sources s
 JOIN lib.DocumentText d ON d.Id=s.doc JOIN lib.Retrieval t ON t.Url=s.url
 WHERE s.kind IN ('summary','reasons') AND s.trust IN ('supported','official') ORDER BY s.eid,s.doc"""
HEAD = [
    "رقم القيد",
    "الطعن",
    "السنة القضائية",
    "الجلسة",
    "الفرع",
    "النص المنقول",
    "الإحالة",
    "اسم المصدر",
    "الصفحة",
    "رابط المصدر",
    "مرجع تأييد الهوية",
    "معرف النص",
    "بداية",
    "نهاية",
    "معرف المقطع",
    "مجموعة الـ٢٠ ألف",
    "بداية السياق",
    "نهاية السياق",
    "بصمة المتن",
]
GROUP = "من الـ٢٠ ألف"
OUTSIDE = "باقي المقاطع"


def archived(pub, archive):
    path = pub["cache"]
    blob = archive.read(path)
    return json.loads(gzip.decompress(blob) if path.endswith(".gz") else blob)


def confirmed_publisher(pub, archive):
    url = pub["url"]
    source = archived(pub, archive)
    if digest(pub["body"]) != pub["sha"]:
        raise ValueError(pub["doc"])
    host = urlsplit(url).hostname
    if host == BLOG:
        return any(
            link == url and riwaq_branch(tags) and " ".join(raw.split()) == pub["body"]
            for link, _, raw, tags in source[0]
        )
    if source[0] != url or " ".join(source[1].split()) != pub["body"]:
        return False
    if host == LAW:
        return "احكام النقض" in normal(pub["body"][:140])
    return host == MKS and "/court-of-cassation-rulings/" in url


def official_issue(pub, archive):
    entry = archived(pub, archive)["doc"]
    if entry["doc_type"] != "حكم":
        return "قاعدة أرشيفية وليست وثيقة من نوع حكم"
    if entry["court"] != "محكمة النقض" or court_issue(identity(pub), entry):
        return "نقص في بيانات المحكمة"
    if (
        str(entry["id"]) != pub["url"].rsplit("/", 1)[-1]
        or "الطعن" not in entry["date_label"]
    ):
        return "نقص في بيانات الطعن"
    if (
        entry["decision_date"] != pub["day"]
        or entry["summary_ar"].strip() != pub["body"]
    ):
        return "اختلاف في الملخص"
    return ""


def publication_sections(pubs, archive):
    for pub in pubs:
        if pub["kind"] == "reasons" and pub["supporting"]:
            section = Section.read(pub)
            if section and confirmed_publisher(pub, archive):
                yield section


def find_match(part, sections):
    def order(section):
        doc = section.pub["doc"]
        return doc != part["matched"], doc == part["doc"], doc

    for section in sorted(sections, key=order):
        if part["doc"] == section.pub["doc"] and part["end"] > section.start:
            continue
        span = section.locate(part["quote"])
        if span:
            return span
    return None


def reference(pub):
    day = "/".join(str(int(n)) for n in reversed(pub["day"].split("-")))
    court = "نقض " + (pub["branch"] or "مصري")
    book = re.search(
        r"مكتب فني (\d+)(?: ج (\d+))?(?: ق (\d+))? ص (\d+)", normal(pub["title"])
    )
    tail = ""
    if book and book[4] == pub["page"]:
        part = "، ج " + book[2] if book[2] else ""
        rule = "، ق " + book[3] if book[3] else ""
        tail = f"، المكتب الفني، س {book[1]}{part}{rule}، ص {book[4]}"
    if pub["trust"] == "official":
        tail = "، ملخص الحكم المنشور في " + pub["title"] + "، ص " + pub["page"]
    return f"{court}، الطعن رقم {pub['appeal']} لسنة {pub['year']} ق، جلسة {day}{tail}."


def citation(part, span):
    pub, lo, hi = span
    body = pub["body"]
    quote = body[lo:hi]
    group = GROUP if part["decision"] == RULE else OUTSIDE
    return [
        pub["eid"],
        *identity(pub),
        pub["branch"],
        quote,
        reference(pub),
        pub["title"],
        pub["page"],
        pub["url"],
        pub["supporting"],
        pub["doc"],
        lo,
        hi,
        part["pid"],
        group,
        body[max(0, lo - 215) : lo],
        body[hi : hi + 215],
        pub["sha"],
    ]


def check_summary(part, pub, archive):
    issue = official_issue(pub, archive)
    if issue:
        return issue
    if not usable(part["quote"]):
        return "يحتاج مراجعة الصياغة"
    return citation(part, (pub, part["start"], part["end"]))


def choose(part, pubs, sections, archive):
    if part["decision"] == OFFICIAL:
        return check_summary(part, pubs[part["doc"]], archive)
    if not usable(part["quote"]):
        return "يحتاج مراجعة الصياغة"
    if not sections:
        return "لم يثبت متن أسباب مستوف للشروط"
    span = find_match(part, sections)
    return citation(part, span) if span else "لم تثبت مطابقة المقطع في سياق الأسباب"


def select_session(publications, parts, archive):
    pubs = {pub["doc"]: pub for pub in publications}
    sections = list(publication_sections(publications, archive))
    seen = {}
    for part in sorted(parts, key=lambda r: r["decision"] != RULE):
        selected = choose(part, pubs, sections, archive)
        if isinstance(selected, str):
            yield part["pid"], selected, None
            continue
        label = "ملخص حكم رسمي" if part["decision"] == OFFICIAL else "أسباب منشورة"
        key = label, flattened(selected[5])
        if key in seen:
            yield part["pid"], "مكرر مع " + str(seen[key]), None
            continue
        seen[key] = part["pid"]
        yield part["pid"], label, selected


def selections(db, archive):
    bycase = defaultdict(list)
    for part in db.execute(QUOTES, (RULE, CONFIRMED, OFFICIAL)):
        bycase[part["eid"]].append(part)
    for eid, group in groupby(db.execute(TEXTS), lambda r: r["eid"]):
        parts = bycase.pop(eid, [])
        if parts:
            yield from select_session(list(group), parts, archive)
    for parts in bycase.values():
        for part in parts:
            yield part["pid"], "لا يوجد متن مؤيد متاح", None


def report(db, choices, dest):
    rows = [
        (pid, eid, decision, choices.get(pid, "خارج الصياغات العامة"))
        for pid, eid, decision in db.execute(
            "SELECT pid,eid,decision FROM decisions ORDER BY pid"
        )
    ]
    save(
        dest / "screening.csv",
        ["رقم المقطع", "رقم القيد", "التصنيف السابق", "النتيجة"],
        rows,
    )
    counts = Counter(
        "تكرار بعد المقابلة" if label.startswith("مكرر مع") else label
        for _, _, _, label in rows
    )
    print(len(rows), counts, flush=True)


def build(base, prior, dest):
    kept = defaultdict(list)
    choices = {}
    with (
        readonly(prior / "review.db") as db,
        ZipFile(base / "evidence-cache.zip") as archive,
    ):
        db.row_factory = sqlite3.Row
        db.execute(
            "ATTACH DATABASE ? AS lib",
            ((base / "library.db").resolve().as_uri() + "?mode=ro",),
        )
        for pid, label, record in selections(db, archive):
            choices[pid] = label
            if record:
                kept[label].append(record)
        report(db, choices, dest)
    for label, file in [("أسباب منشورة", "citations"), ("ملخص حكم رسمي", "official")]:
        records = kept[label]
        save(dest / (file + ".csv"), HEAD, records)
        print(
            label,
            len(records),
            len({r[0] for r in records}),
            Counter(r[15] for r in records),
        )


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:4]))
