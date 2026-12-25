"""Evidence register. A discovery link or a date in a catalogue is never a citation permit."""

import csv
import gzip
import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from lxml import html

from register import MONTHS, clean, norm

HERE = Path(__file__).resolve().parent
MONTH = {norm(m): i + 1 for i, m in enumerate(MONTHS)}
TYPES = {
    "laws": "تشريع",
    "cases": "وثيقة قضائية",
    "briefs": "دعاوى ومذكرات",
    "notes": "أعمال تحضيرية",
}
from dates import EVENTS, apply, external


def parse_day(raw):
    found = re.fullmatch(r"(\d{1,2})\s+(\S+)\s+(\d{4})", norm(raw).strip())
    if not found or found[2] not in MONTH:
        return ""
    try:
        return date(int(found[3]), MONTH[found[2]], int(found[1])).isoformat()
    except ValueError:
        return ""


def metadata(raw):
    tree = html.fromstring(raw.decode("utf8"))
    nodes = tree.xpath('//*[contains(@class,"view-mode-full")]')
    if len(nodes) != 1:
        return {}
    n = nodes[0]
    labels = {}
    for elem in n.xpath('.//div[contains(@class,"label-")]'):
        key = clean(elem).rstrip(":")
        val = (elem.tail or "").strip()
        if not val and elem.getnext() is not None:
            val = clean(elem.getnext())
        labels[key] = val
    title = n.xpath(".//h2")
    doc = {
        "title": clean(title[0]) if title else "",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "issuer": labels.get("صفة المصدر / جهة الإصدار", ""),
        "issued": parse_day(labels.get("تاريخ إصدار الوثيقة / الحكم", "")),
        "publication": parse_day(labels.get("تاريخ النشر", "")),
        "from": parse_day(labels.get("تاريخ العمل به", "")),
        "pdf": "",
    }
    for link in n.xpath(".//iframe/@src"):
        url = parse_qs(urlparse(link).query).get("url", [""])[0]
        if url.startswith(
            ("https://manshurat.org/sites/", "http://manshurat.org/sites/")
        ) and url.lower().endswith(".pdf"):
            doc["pdf"] = url.replace("http://", "https://", 1)
            break
    return doc


def titles(text):
    return set(re.findall("[ء-ي]{3,}", norm(text))) - {
        "قانون",
        "القانون",
        "رقم",
        "لسنه",
        "بشان",
        "باصدار",
        "اصدار",
        "بتعديل",
        "بعض",
        "احكام",
        "تعديل",
        "العامه",
        "جمهوريه",
        "مصر",
        "العربيه",
        "موازنه",
        "الماليه",
        "السنه",
        "للسنه",
        "بربط",
        "الحساب",
        "الختامي",
        "هيئه",
        "الهيئه",
        "لبعض",
        "بانشاء",
        "الصادر",
        "بالقانون",
        "بالموافقه",
        "الترخيص",
        "بالترخيص",
        "الاتفاقيه",
        "اتفاقيه",
        "الحكومه",
        "حكومه",
        "بين",
        "انشاء",
        "الدوله",
        "بشأن",
    }


def docs(v):
    data = {}
    for f in ("inventory.json", "panel.json"):
        if (v / f).exists():
            for row in json.loads((v / f).read_text()):
                data.setdefault(row["url"], row)
    for r in data.values():
        file = v / "documents" / (r["id"] + ".gz")
        r["type"] = TYPES[r["group"]]
        if not file.exists():
            yield r
            continue
        d = metadata(gzip.decompress(file.read_bytes()))
        if not d or norm(d["title"]) != norm(r["title"]):
            r["problem"] = "اختلاف عنوان أو صفحة غير مكتملة"
        else:
            r.update(d)
        yield r


def judgment(r):
    if r["group"] != "cases" or not re.fullmatch(
        r"محكمة النقض(?:\s*\([^)]+\))?", r.get("issuer", "")
    ):
        return None
    n, y = norm(r["number"]), norm(r["year"])
    if not (
        n.isdecimal()
        and y.isdecimal()
        and 0 < int(y) < 140
        and int(n) > 0
        and r.get("issued")
        and r.get("pdf")
    ):
        return None
    return int(n), int(y), r["issued"]


def law_status(r):
    if r.get("problem"):
        return r["problem"]
    if not r.get("sha256"):
        return "فهرس فقط"
    if not r.get("from"):
        return "بداية السريان غير متاحة"
    if not r.get("publication"):
        return "النشر غير معلوم"
    if r["publication"] > r["from"]:
        return "بداية قبل النشر، راجع الأثر الرجعي أو خطأ التاريخ"
    if r.get("issued", "") > r["publication"]:
        return "تعارض تاريخ الإصدار والنشر"
    return "تاريخ منشور في فهرس مساند"


def targets(r):
    t = norm(r["title"])
    if not re.search("تعديل|الغاء|استبدال|تغيير|تاجيل|اضافه|مد العمل", t):
        return []
    return sorted(
        {
            (n, y)
            for n, y in re.findall(
                r"(?:القانون|قانون|القرار|قرار|المرسوم|مرسوم)\s*(?:رقم\s*)?[(]?(\d{1,5})[)]?\s*(?:لسنه|/)\s*(\d{4})",
                t,
            )
            if (n, y) != (r["number"], r["year"])
        }
    )


def save(v, name, labels, rows):
    with (v / name).open("w", encoding="utf-8-sig", newline="") as stream:
        w = csv.writer(stream)
        w.writerow(labels)
        for line in rows:
            w.writerow(
                [
                    "'" + s
                    if isinstance(s, str) and s.startswith(("=", "+", "-", "@"))
                    else s
                    for s in line
                ]
            )


def dbread(p):
    return sqlite3.connect(p.resolve().as_uri() + "?mode=ro", uri=True)


def build(v):
    with dbread(v.parent / "laws.db") as db:
        editions = list(db.execute("select id,title,number,year,url from edition"))
    with dbread(v.parents[1] / "cassation-rag/rag.db") as db:
        existing = set(db.execute("select appeal,year,day from hearing"))
    catalog = []
    cass = []
    seen = set()
    laws = defaultdict(list)
    amends = []
    for r in [*docs(v), *external()]:
        if r["group"] == "laws":
            r["status"] = law_status(r)
            apply(r)
            laws[(r["number"], r["year"])].append(r)
            for n, y in targets(r):
                amends.append(
                    [
                        n,
                        y,
                        r["number"],
                        r["year"],
                        r["title"],
                        r.get("from", ""),
                        r["url"],
                        "علاقة من العنوان تتطلب فحص مواد التعديل",
                    ]
                )
        elif key := judgment(r):
            r["type"] = "نقض"
            r["status"] = (
                "مرجع إضافي" if key in existing or key in seen else "قيد جديد للفحص"
            )
            seen.add(key)
            cass.append(
                [
                    *key,
                    r["issuer"],
                    r["title"],
                    r["url"],
                    r["pdf"],
                    r["status"],
                    r["sha256"],
                ]
            )
        catalog.append(r)
    for n, y, key, pub, start, link, note, targets_list in EVENTS:
        for affected in targets_list:
            pair = affected.split("/")
            amends = [a for a in amends if a[:4] != pair + [n, y]]
            amends.append([*pair, n, y, key, start, link, note])
    save(
        v,
        "adjustments.csv",
        [
            "رقم",
            "السنة",
            "العنوان",
            "تاريخ الفهرس السابق",
            "البدء المراجع",
            "الفهرس",
            "السند",
            "الملاحظة",
        ],
        (
            [
                r["number"],
                r["year"],
                r["title"],
                r["original"],
                r["from"],
                r["url"],
                r["proof"],
                r["status"],
            ]
            for r in catalog
            if "original" in r and r["from"] != r["original"]
        ),
    )
    save(
        v,
        "dates.csv",
        [
            "رقم",
            "سنة",
            "الموضوع",
            "النشر",
            "بداية العمل العامة",
            "السند",
            "الانتقال والاستثناء",
            "يتصل بالقوانين",
        ],
        ([*r[:-1], "، ".join(r[-1])] for r in EVENTS),
    )
    coverage = []
    for key, title, num, year, url in editions:
        candidates = laws.get((num, year), []) if num and year else []
        is_target = bool(
            num and re.search("تعديل|استبدال|الغاء|تغيير", norm(title.split("رقم")[0]))
        )
        matches = [
            r
            for r in candidates
            if titles(title) & titles(r["title"]) and "لائحة" not in title[:38]
        ]
        preferred = {
            ("131", "1948"): "/69432",
            ("10", "2004"): "/7336",
            ("120", "2008"): "/20618",
        }.get((num, year))
        if preferred:
            matches = [m for m in matches if m["url"].endswith(preferred)]
        if is_target:
            matches = []
            num = year = ""
        r = matches[0] if len(matches) == 1 else {}
        status = r.get(
            "status",
            "اختلاف عنوان أو تعدد الروابط" if candidates else "لم يعثر على مقابل",
        )
        if is_target:
            status = "الرقم يخص التشريع المشار إليه وليس رقم الإصدار"
        coverage.append(
            [
                key,
                title,
                num,
                year,
                url,
                r.get("title", ""),
                r.get("url", ""),
                r.get("issued", ""),
                r.get("publication", ""),
                r.get("from", ""),
                status,
                r.get("proof", r.get("pdf", "")),
            ]
        )
    save(
        v,
        "coverage.csv",
        [
            "الإصدار",
            "العنوان",
            "رقم",
            "سنة",
            "مصدر النص",
            "عنوان المقابل",
            "المرجع المساند",
            "الإصدار",
            "النشر",
            "بداية في المرجع",
            "النتيجة",
            "المقابلة",
        ],
        coverage,
    )
    save(
        v,
        "cassation.csv",
        [
            "رقم",
            "سنة قضائية",
            "جلسة بحسب الناشر",
            "جهة الإصدار",
            "العنوان",
            "الرابط",
            "الملف",
            "المقارنة",
            "بصمة صفحة المصدر",
        ],
        cass,
    )
    save(
        v,
        "amendments.csv",
        [
            "رقم الأصل",
            "السنة",
            "رقم التعديل",
            "سنة التعديل",
            "العنوان",
            "تاريخ تعديل بالفهرس",
            "المصدر",
            "الحالة",
        ],
        amends,
    )
    cols = [
        "type",
        "title",
        "number",
        "year",
        "sector",
        "issuer",
        "issued",
        "publication",
        "from",
        "status",
        "url",
        "pdf",
        "proof",
        "sha256",
    ]
    save(
        v,
        "register.csv",
        [
            "النوع",
            "العنوان",
            "الرقم",
            "السنة",
            "المجال",
            "جهة الإصدار",
            "الإصدار أو الجلسة",
            "النشر",
            "تاريخ العمل المنشور",
            "الحالة",
            "المصدر",
            "الملف",
            "سند التصحيح",
            "بصمة الصفحة",
        ],
        ([r.get(k, "") for k in cols] for r in catalog),
    )
    stats = {
        "catalogue": Counter(r["type"] for r in catalog),
        "lawDetails": sum(
            bool(r.get("sha256")) for r in catalog if r["group"] == "laws"
        ),
        "dates": sum(bool(r.get("from")) for r in catalog if r["group"] == "laws"),
        "original": Counter(r[10] for r in coverage),
        "cases": len(seen),
        "new": len(seen - existing),
        "additional": len(seen & existing),
        "changes": len(amends),
    }
    (v / "summary.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))
    print(stats)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
