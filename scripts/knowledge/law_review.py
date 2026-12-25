"""Reconcile source evidence on a local snapshot. No runtime effective dates are changed."""

import csv
import hashlib
import json
import re
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from drive_review import normalize
from gazette_recheck import loc_url
from issue_evidence import cross_dates, dated_sources
from register_search import read
from timeline import save

PROVISIONAL = {"120/1974", "23/1994"}
FINANCE = "https://mof.gov.eg/ar/legislation/legislation-66a75e4cf257a50008fcc9c6"
HERE = Path(__file__).parent


def tomorrow(s):
    return (date.fromisoformat(s) + timedelta(days=1)).isoformat()


def evidence(w):
    drive = list(read(w, "drive.csv"))
    sources = json.loads((w / "official/sites.json").read_text())
    compared = json.loads((w / "search/drive-compared.json").read_text())
    data = {}
    with (HERE / "evidence_dates.tsv").open() as f:
        for k, ref, page, pub, rule, note in csv.reader(f, delimiter="\t"):
            if ref.startswith("new"):
                path = w / "official" / (ref + ".pdf")
                url = (
                    json.loads((w / "search/amend-ref.json").read_text())[k][0][
                        1
                    ].split("#")[0]
                    + "#page="
                    + page
                )
                name = urlsplit(url).hostname
                sha = hashlib.sha256(path.read_bytes()).hexdigest()
            elif ref.isdigit():
                path = w / "official" / (ref + ".pdf")
                url = sources[int(ref)] + "#page=" + page
                name = urlsplit(url).hostname
                sha = hashlib.sha256(path.read_bytes()).hexdigest()
            else:
                [(id, name, url, *_, sha)] = [r for r in drive if r[0].startswith(ref)]
                path = w / "drive" / id
                if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
                    raise ValueError(name)
            start = tomorrow(pub) if rule == "+1" else "" if rule == "?" else rule
            data[k] = [pub, start, note, name, url, page, sha, compared.get(k, "")]
    with (HERE / "gazette_scans.tsv").open() as f:
        for k, code, page, pub, rule, sha, note in csv.reader(f, delimiter="\t"):
            path = w / "recheck/loc" / (code + ".pdf")
            if k in data or hashlib.sha256(path.read_bytes()).hexdigest() != sha:
                raise ValueError(k)
            start = (
                tomorrow(pub) if rule == "+1" else date.fromisoformat(rule).isoformat()
            )
            data[k] = [
                pub,
                start,
                note,
                "الجريدة الرسمية المصرية، نسخة مكتبة الكونغرس",
                loc_url(code) + "#page=" + page,
                page,
                sha,
                compared.get(k, ""),
            ]
    save(
        w,
        "editions.csv",
        [
            "رقم/سنة",
            "النشر",
            "بدء عام",
            "السند والقيود",
            "المصدر",
            "الرابط",
            "صفحة أو موضع",
            "بصمة",
            "سند إضافي للنشر",
        ],
        ([k, *r] for k, r in data.items()),
    )
    return data


def second(w, conflicts):
    out = {
        "106/1992": (
            "1992-07-30",
            "1992-05-01",
            "العدد 31 تابع، منشورات قانونية ملف 39137. تاريخ صريح سابق للنشر لمنحة عيد العمال.",
            "https://manshurat.org/sites/default/files/106_6.pdf",
        ),
        "62/1975": (
            "1975-07-31",
            "1975-11-01",
            "العدد 31. تاريخ 27 نوفمبر يخص اللائحة التنفيذية رقم 1112.",
            "https://www.laweg.net/framePlain.aspx?ItemID=34251&NID=42219&Type=6&action=ViewActivePages",
        ),
    }
    for i, r in enumerate(conflicts):
        k = "/".join(r[2:4])
        if k not in ["70/1970", "97/1992", "1/2022"]:
            continue
        for tag in ["act", "secondary", "public"]:
            f = w / "search" / f"{tag}{i}.json"
            if not f.exists():
                continue
            for title, url, *_ in json.loads(f.read_text()):
                if not url.startswith(
                    "https://www.eastlaws.com/legislation-full-text/ar/egypt/"
                ) or not title.startswith(f"قانون رقم {r[2]} لسنة {r[3]} "):
                    continue
                ds = [
                    "-".join(g[::-1])
                    for g in re.findall(r"(\d\d) / (\d\d) / (\d{4})", title)
                ]
                if len(ds) < 3 or ds[1] < ds[0]:
                    continue
                if ds[2] != (r[11] if r[10] == "تاريخ صريح" else tomorrow(ds[1])):
                    continue
                out[k] = (
                    ds[1],
                    ds[2],
                    "بيانات العدد في فهرس شرق القوانين مع عبارة بدء العمل في النص"
                    + ("، بدء يسبق النشر" if ds[2] < ds[1] else ""),
                    url,
                )
    with (HERE / "confirmed_issues.tsv").open() as stream:
        for key, pub, note, url in csv.reader(stream, delimiter="\t"):
            [law] = [r for r in conflicts if "/".join(r[2:4]) == key]
            if law[10] not in ("يوم النشر", "اليوم التالي للنشر"):
                raise ValueError(key)
            out[key] = (
                pub,
                pub if law[10] == "يوم النشر" else tomorrow(pub),
                note,
                url,
            )
    out.update(dated_sources(w))
    out.update({k: row[:4] for k, row in cross_dates(w).items()})
    return out


def reconcile(r, doc, other, issued, conflict):
    (
        key,
        title,
        n,
        y,
        link,
        index,
        archive,
        pub,
        start,
        clause,
        rule,
        pred,
        state,
        pdf,
    ) = r
    k = f"{n}/{y}"
    ref = ""
    decision = "غير محسوم"
    publication = effect = proposal = ""
    why = state
    if (
        key.endswith("_regs")
        or "اللائحة التنفيذية" in title[:36]
        or state.startswith(("الرقم يخص", "هوية النص"))
        or (state.startswith("سند منفصل") and k not in doc)
    ):
        pass
    elif k in doc:
        publication, effect, note, name, ref, page, _sha, _alt = doc[k]
        why = f"{note} — {name}، الموضع {page}"
        decision = "سند للبدء العام" if effect else "مهلة خاصة"
    elif k in other:
        publication, effect, why, ref = other[k]
        decision = "سند إضافي للنشر"
        if k in PROVISIONAL:
            decision = "ترجيح بمقابلة رقم العدد"
            why = f"نشر مرجح {publication} وبداية بحثية {effect}. " + why
            proposal, publication, effect = effect, "", ""
        elif not effect:
            decision = "مهلة خاصة"
    elif conflict:
        if "مشروع قانون" in title:
            why = "العنوان يشير إلى مشروع. يلزم أصل الإصدار"
        elif rule == "تاريخ صريح" and pred:
            decision = "تاريخ صريح بالنص"
            proposal = pred
            why = "نقل تاريخ البدء من النص مع بقاء التحقق من العدد ونطاق التطبيق"
            if pred < pub:
                why += "، يسبق النشر المدرج"
            if pred != start:
                why += "، يختلف عن الفهرس أو يستكمل تاريخا ناقصا"
        elif archive == pub and pred:
            decision = "حساب مشروط"
            proposal = pred
            why = "تطابق تاريخ العنوان مع فهرس النشر وحُسب البدء من العبارة. يلزم أصل العدد"
            if k in ["3/1999", "4/1999"]:
                why += "، التوقيع في النص يوم 4 مارس خلافا لحقل الإصدار"
        else:
            why = "تاريخان مختلفان ولا يوجد سند لترجيح أحدهما"
            if issued and min(archive, pub) < issued:
                why += "، أحدهما أسبق من الإصدار المفهرس"
            if k == "12/1969":
                why += ". استُبعدت إشارة في موسوعة النقض المدني لأنها رقم قضية"
            if k == "345/1956":
                why += ". إشارة موسوعة النقض تخص قرار تموين عن البترول ولا تتصل بقانون الجامعات"
            if k == "120/1974":
                why += ". ورد تاريخ ثالث في هامش جامعة أسيوط، فبقي الترجيح معلقًا"
    elif state == "اتفاق عبارة البدء وتاريخ النشر مع الفهرس":
        decision = "اتفاق أولي"
        proposal = pred
    elif pred and rule == "تاريخ صريح":
        decision = "نص يحتاج مقابلة"
        proposal = pred
    return [
        n,
        y,
        title,
        decision,
        publication,
        effect,
        proposal,
        why,
        ref,
        link,
        index,
        archive,
        pub,
        start,
        issued,
        clause,
        rule,
        key,
        pdf,
    ]


def changes(w, doc, other):
    v = w.parent / "expansion"
    rows = []
    for main, amend, action in [
        (
            "107/1987",
            "1/1991",
            "تعديل المادة الأولى بشأن التأمين الاجتماعي، راجع حدود الاستثناء",
        ),
        (
            "19/1975",
            "214/1991",
            "تعديل مزايا البنك الصناعي ومسماه، المادتان الأولى والثانية",
        ),
        ("159/1981", "94/2005", "تعديل أحكام الشركات"),
        ("8/1997", "94/2005", "تعديل ضمانات وحوافز الاستثمار"),
        ("13/1968", "76/2007", "تعديل أحكام المرافعات"),
        ("25/1968", "76/2007", "تعديل أحكام الإثبات"),
        ("157/1981", "91/2005", "إلغاء مع أحكام انتقالية للجان الطعن"),
        ("95/1992", "27/2014", "استبدال المادة 24"),
        ("95/1992", "13/2022", "تعديل أحكام بسوق رأس المال، راجع أحكام التوفيق"),
        ("97/1976", "38/1994", "إلغاء، المادة 14"),
        ("161/1957", "95/1992", "إلغاء مع مراعاة المادة 25 من المرافق، مادة 4 إصدار"),
        ("97/1959", "16/2024", "تعديل جوازات السفر"),
        ("1/2000", "176/2020", "تعديل إجراءات الأحوال الشخصية"),
        ("91/2005", "10/2019", "تعديل الضريبة على الدخل"),
        ("58/1937", "141/2021", "تعديل العقوبات"),
        ("206/2020", "211/2020", "تعديل عدة مواد بالإجراءات الضريبية الموحدة"),
        ("206/2020", "7/2025", "إضافة مواد بالإجراءات الضريبية الموحدة"),
        (
            "91/2005",
            "26/2020",
            "تعديل الضريبة على الدخل مع استثناء زمني بالمادة الثانية",
        ),
        ("91/2005", "206/2020", "إلغاء مواد محددة بالمادة الرابعة"),
        ("67/2016", "206/2020", "إلغاء مواد محددة بالمادة الرابعة"),
        *[
            (k, "155/2024", "إلغاء وفق المادة الثانية وحدودها")
            for k in ["54/1975", "10/1981", "72/2007"]
        ],
        ("131/1948", "155/2024", "إلغاء المواد من 747 إلى 771، راجع أحكام الانتقال"),
    ]:
        pub, begin, note, name, url, page, *_ = doc[amend]
        rows.append(
            [main, amend, action, pub, begin, name, url, page, "نص إصدار", note]
        )
    urls = json.loads((w / "official/sites.json").read_text())
    for i, base in [(19, "141/2014"), (21, "95/1992")]:
        seen = set()
        for j, page in enumerate(
            (w / "official" / f"{i}.txt").read_text().split("\f"), 1
        ):
            body = normalize(page).replace("ی", "ي")
            for m in re.finditer(
                r"(معدل|مضاف|مستبدل|ملغا).{0,8}?بموجب.{0,14}?رقم\s*(\d+)\s*لسنه\W*(\d{4})",
                body,
            ):
                amend = m[2] + "/" + m[3]
                key = amend, j, m[1]
                if key in seen:
                    continue
                seen.add(key)
                rows.append(
                    [
                        base,
                        amend,
                        "تعديل أو إضافة",
                        "",
                        "",
                        "الهيئة العامة للرقابة المالية",
                        urls[i] + f"#page={j}",
                        j,
                        "هامش نسخة مجمعة",
                        "راجع نص المعدل لتعيين النطاق",
                    ]
                )
    for k, idx, pub, start, name in [
        (
            "123/2008",
            0,
            "2008-06-09",
            "2008-06-10",
            "بوابة مصر للقانون والقضاء، العدد 23 مكرر أ",
        ),
        ("17/2018", 0, "2018-03-14", "", "بوابة مصر للقانون والقضاء، العدد 10 مكرر هـ"),
        ("10/2009", 1, "2009-03-01", "2009-07-01", "فهرس شرق القوانين، العدد 9 مكرر"),
    ]:
        url = json.loads((w / "search/amend-ref.json").read_text())[k][idx][1]
        rows.append(
            [
                "95/1992",
                k,
                "تعديل وارد في النسخة المجمعة",
                pub,
                start,
                name,
                url,
                "",
                "ناشر قانوني",
                "راجع النطاق وتواريخ المواد وأحكام الانتقال",
            ]
        )
    for main, amend, action in [
        ("40/1977", "108/1992", "تعديل الفقرة الثانية من المادة 9 في قانون الأحزاب"),
        ("20/1999", "89/2000", "تعديل أحكام زيادة المعاشات، بدء يسبق نشر التعديل"),
        ("194/1952", "224/1958", "تعديل اللائحة الأساسية للكلية الحربية"),
        ("184/1958", "287/1959", "تعديل تنظيم الجامعات، راجع استثناء المادة الخامسة"),
        (
            "49/1972",
            "120/1974",
            "تعديل تنظيم الجامعات، راجع هامش المادة 69 والخلاف في يوم النشر",
        ),
        (
            "109/1971",
            "23/1994",
            "تعديل قانون هيئة الشرطة، راجع الخلاف في تاريخ العدد 9 تابع",
        ),
        ("26/1983", "4/1999", "تعديل مسمى القانون ونطاق العاملين المشمولين"),
        ("73/1956", "202/1990", "استبدال مواد في تنظيم مباشرة الحقوق السياسية"),
        ("45/1981", "216/1994", "تعديل أحكام تمويل مشروعات الطاقة"),
        (
            "157/1981",
            "226/1996",
            "استبدال المادة 22 بشأن الضريبة على التصرفات العقارية، راجع الإلغاء اللاحق",
        ),
        ("49/1972", "142/1994", "تعديل قانون تنظيم الجامعات"),
        ("49/1972", "98/1986", "إلغاء البند ب من المادة 204 مكرر"),
        ("103/1961", "53/1963", "تعديل المادتين 16 و19"),
        ("58/1937", "14/1999", "إلغاء المادة 291"),
        ("8/2009", "183/2018", "حماية المخطوطات"),
        ("144/2006", "3/2020", "تنظيم هدم المباني"),
        ("58/1937", "93/1995", "تعديل قانون العقوبات"),
        ("150/1950", "93/1995", "تعديل الإجراءات الجنائية"),
    ]:
        pub, start, note, url = other[amend]
        if amend in PROVISIONAL:
            note = f"ترجيح فقط للنشر {pub} والبدء {start}. " + note
            pub = start = ""
        rows.append(
            [
                main,
                amend,
                action,
                pub,
                start,
                note,
                url,
                "",
                "ترجيح فقط" if amend in PROVISIONAL else "سند مساعد",
                "راجع نص المواد وتعديلاتها اللاحقة",
            ]
        )
    for n, y, a, b, title, pub, url, note in read(v, "amendments.csv"):
        if (a, b) == ("156", "2024"):
            url = FINANCE
        rows.append(
            [
                n + "/" + y,
                a + "/" + b,
                title,
                pub,
                "",
                urlsplit(url).hostname,
                url,
                "",
                "علاقة من العنوان",
                note,
            ]
        )
    save(
        w,
        "changes.csv",
        [
            "الأصل",
            "المعدّل",
            "موضوع العلاقة",
            "النشر",
            "بدء عام",
            "المصدر",
            "الرابط",
            "صفحة",
            "الدليل",
            "حدود الاستخدام",
        ],
        rows,
    )


def build(w):
    v = w.parent / "expansion"
    conflicts = list(read(v, "conflicts.csv"))
    keys = {r[0] for r in conflicts}
    issued = {r[0]: r[7] for r in read(v, "coverage.csv")}
    docs = evidence(w)
    other = second(w, conflicts)
    header = [
        "الرقم",
        "السنة",
        "القانون",
        "التقييم",
        "نشر مسنود",
        "بدء عام مسنود",
        "بداية بحثية غير معتمدة",
        "التفسير",
        "المرجع الإضافي",
        "النص",
        "الفهرس",
        "تاريخ عنوان الأرشيف",
        "النشر بالفهرس",
        "البدء بالفهرس",
        "الإصدار بالفهرس",
        "عبارة مستخرجة للبحث",
        "طريقة الحساب",
        "المعرف",
        "ملف الفهرس",
    ]
    rows = [
        reconcile(r, docs, other, issued[r[0]], r[0] in keys)
        for r in read(v, "commencement.csv")
    ]
    historical = {
        (n, y): (pub, start, url, note)
        for n, y, _, pub, start, url, note, _ in read(v, "dates.csv")
    }
    for row in rows:
        if row[:2] == ["156", "2024"]:
            row[18] = FINANCE
        if row[7].startswith("سند منفصل") and tuple(row[:2]) in historical:
            pub, start, url, note = historical[tuple(row[:2])]
            row[3:9] = [
                "سند سابق",
                pub,
                start,
                "",
                note,
                FINANCE if row[:2] == ["156", "2024"] else url,
            ]
    save(w, "laws.csv", header, rows)
    selected = [r for r in rows if r[17] in keys]
    save(w, "conflicts.csv", header, selected)
    changes(w, docs, other)
    print(len(rows), len(selected), Counter(r[3] for r in selected))


if __name__ == "__main__":
    build(Path(sys.argv[1]))
