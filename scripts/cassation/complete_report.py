"""Reconcile the frozen library against public copies without upgrading snippets."""

import csv
import json
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit

from bundle3 import fingerprint
from export import save
from library3 import INSPECTED, VISUAL
from wave_report import readonly

BASE = """SELECT e.Id,e.Appeal,e.JudicialYear,e.SessionDay,e.Branch,g.BestType,g.HasReasons,
EXISTS(SELECT 1 FROM DocumentText d WHERE d.EntryId=e.Id AND d.Kind IN ('reasons','extract','official_summary')) Raw
FROM LibraryEntry e JOIN Progress g ON g.EntryId=e.Id ORDER BY e.Id"""
DOC = """SELECT d.Id,d.EntryId,d.Body,d.BodyHash,p.Title,p.SourceUrl,r.SourcePage
 FROM DocumentText d JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication p ON p.Id=r.PublicationId WHERE d.Id=?"""
OLD = {
    "inspected": "نسخة فُحصت بصريًا",
    "reasons": "أسباب مؤيّدة المصدر",
    "summary": "ملخص رسمي",
    "extract": "مقتطف",
    "index": "فهرس فقط",
    "page": "صفحة من كتاب",
    "missing": "خارج القارئ",
}
GAPS = {
    "reasons": "لم يثبت اكتمال النشر حتى منطوق النقض",
    "summary": "أفضل المتاح ملخص رسمي",
    "extract": "أفضل المتاح مقتطف",
    "page": "صفحة كتاب فقط",
    "index": "بيانات فهرسة فقط",
}
STAGE = {
    "appeal": "رقم الطعن والسنة",
    "date": "التاريخ المطبوع",
    "facts": "الوقائع",
    "court": "الأسباب",
    "order": "المنطوق الصريح",
}
HEAD = [
    "معرّف القيد",
    "الرقم",
    "السنة القضائية",
    "الجلسة",
    "فرع الفهرس",
    "أفضل مادة سابقة",
]
VISIBLE = {"inspected", "reasons", "summary", "extract"}
PREVIOUS = {"inspected", "reasons"}
VALID = {"saved", "indexed", "local-pdf", "volume", "index-only"}


def arabic(n):
    return f"{n:,}".translate(str.maketrans("0123456789,", "٠١٢٣٤٥٦٧٨٩٬"))


def acceptable(url):
    return urlsplit(url).scheme in {"http", "https"} and bool(urlsplit(url).hostname)


def prior_sources(db):
    refs = {}
    for r in db.execute(
        "SELECT EntryId,Title,Url,Page,Role,Host,Result FROM EntrySources ORDER BY EntryId,Url,Page"
    ):
        i, title, url, page, role, host, status = r
        score = (
            bool(
                title
                and acceptable(url)
                and status in VALID
                and not host.endswith("manshurat.org")
            ),
            host == "cc.gov.eg",
            role == "reasons",
            status == "local-pdf",
            role == "primary",
            role == "official_summary",
        )
        if i not in refs or score > refs[i][0]:
            refs[i] = (score, [title, url, page or "", status])
    return refs


def fail(audit, mark):
    flags = set(mark.split())
    if "scan" in flags:
        return ["أجزاء محجوبة أو غير واضحة في صورة النشر"]
    if "exclude" in flags:
        return ["تعارض أو نقص بالمراجعة البصرية"]
    if "all" in flags:
        flags.update(STAGE)
    if "header" in flags:
        flags.update(["appeal", "date"])
    issues = [label for k, label in STAGE.items() if not audit[k] and k not in flags]
    if audit["short"] and "pages" not in flags:
        issues.append("صفحة قصيرة أو فارغة")
    if audit["duplicate"]:
        issues.append("صفحة متكررة")
    if audit["volume"] < 1100 or audit["count"] < 2:
        issues.append("مادة قصيرة")
    return issues


def prefix(item):
    return [*item[:5], OLD[item[5]]]


def external(folder, entries, refs):
    entries_by_key = {tuple(e[1:4]): e for e in entries.values()}
    marks = {
        (s, a, y, d): v
        for s, a, y, d, v in map(
            json.loads, (folder / "visual.jsonl").read_text().splitlines()
        )
    }
    accepted = {}
    failures = defaultdict(list)
    trail = []
    pages = 0
    for i, line in enumerate((folder / "matches.jsonl").read_text().splitlines(), 1):
        if not line.endswith("]"):
            continue
        row = json.loads(line)
        a, y, url, title, cat, status, day, link, name = row
        item = entries_by_key.get((a, y, day))
        eid = item[0] if item else None
        if item and item[4] and ((cat == 1153) != (item[4] == "جنائي")):
            raise ValueError("branch")
        result = {
            "no-match": "تعذرت مطابقة التاريخ أو بيانات النشر",
            "unavailable": "تعذر فتح صفحة النشر",
            "missing-pdf": "تعذر استرجاع الملف",
        }.get(status, "")
        count = sha = method = ""
        if status == "saved":
            if not item or not acceptable(link) or not acceptable(url):
                raise ValueError(i)
            pdf = folder / name
            auditfile = pdf.with_suffix(".audit")
            if not auditfile.exists():
                result = "تعذر فحص الملف"
            else:
                audit = json.loads(auditfile.read_text())
                count, sha = audit["count"], audit["sha"]
                pages += count
                if fingerprint(pdf) != sha:
                    raise ValueError(name)
                mark = marks.get((sha, a, y, day), "")
                problems = fail(audit, mark)
                if (
                    not problems
                    and mark != "all"
                    and not {"header", "order"}.issubset(mark.split())
                ):
                    problems.append("مقابلة بصرية للهوية والمنطوق")
                if not refs[eid][0][0]:
                    problems.append("مرجع آخر متاح")
                method = (
                    "مراجعة بصرية لكل الصفحات"
                    if mark == "all"
                    else "فحص آلي ومراجعة بصرية للهوية والمنطوق"
                    if "header" in mark and "order" in mark
                    else "فحص آلي ومراجعة بصرية لمواضع محددة"
                    if mark
                    else "فحص آلي"
                )
                if problems:
                    result = "يحتاج مراجعة · " + "، ".join(problems)
                else:
                    if eid in accepted:
                        result = "نسخة إضافية لنفس القيد"
                    else:
                        result = "مستوفٍ للفحص"
                        accepted[eid] = (
                            pdf,
                            [count, method, "منشورات قانونية", title, url, link, sha],
                        )
        if eid and eid not in accepted:
            failures[eid].append(result)
        trail.append(
            [
                i,
                eid,
                a,
                y,
                day,
                "جنائي" if cat == 1153 else "مدني",
                result,
                title,
                url,
                link,
                count,
                method,
                sha,
                name,
            ]
        )
    return accepted, failures, trail, pages


def print_candidates(db, folder, entries, accepted, dest):
    candidates = {}
    with (folder / "structure.csv").open() as f:
        for rec in csv.DictReader(f):
            if rec["trust"] == "isolated" or not all(
                rec[k] == "1" for k in ("header", "facts", "reasoning", "explicit")
            ):
                continue
            doc = int(rec["doc"])
            # A quoted earlier judgment, not a final order of the court of cassation.
            if doc in (75239, 58789):
                continue
            eid = int(rec["eid"])
            if eid in accepted:
                continue
            if eid in candidates and rec["trust"] == "book":
                continue
            candidates[eid] = doc
    out = []
    for eid, doc in candidates.items():
        _, key, body, sha, title, url, page = db.execute(DOC, (doc,)).fetchone()
        if key != eid or not acceptable(url):
            raise ValueError(doc)
        path = f"published/{doc}.txt"
        (dest / path).write_text(body, encoding="utf-8")
        if fingerprint(dest / path) != sha:
            raise ValueError(doc)
        out.append([*prefix(entries[eid]), doc, title, url, page, path, sha])
    save(
        dest / "published.csv",
        HEAD
        + [
            "معرّف النص",
            "اسم النشر",
            "الرابط",
            "الصفحة",
            "النص المنشور للمراجعة",
            "بصمة النص",
        ],
        out,
    )
    return candidates


def report(db, folder, dest):
    notes = {
        34508: "يحتوي ملف الناشر نسختين لنفس الطعن. النسخة ذات المنطوق في الصفحات ٥ إلى ٨.",
        31578: "يتضمن المنطوق تحديد جلسة لنظر الموضوع بعد النقض.",
        37647: "النسخة تتناول طعنين معًا. الفهرسة هنا للطعن ١٦٤٩٤ لسنة ٨٥.",
        36340: "النسخة تتناول طعونًا مضمومة. الفهرسة هنا للطعن ٢٦٩٨ لسنة ٨٦.",
    }
    for part in ("pdf", "published"):
        (dest / part).mkdir(parents=True, exist_ok=True)
    entries = {r[0]: tuple(r) for r in db.execute(BASE)}
    refs = prior_sources(db)
    accepted, failures, trail, pages = external(folder, entries, refs)
    pdf = folder / "30411.pdf"
    _, eid, _, _, title, url, _ = db.execute(DOC, (13578,)).fetchone()
    assert entries[eid][1:4] == VISUAL and fingerprint(pdf) == INSPECTED
    old_reference = db.execute(
        "SELECT Title,Url,Page,Result FROM EntrySources WHERE EntryId=? AND Role='primary'",
        (eid,),
    ).fetchone()
    assert old_reference and old_reference[3] in VALID and old_reference[1] != url
    refs[eid] = (refs[eid][0], list(old_reference))
    accepted[eid] = (
        pdf,
        [
            5,
            "مراجعة بصرية لكل الصفحات",
            "نقابة المحامين المصرية",
            title,
            url,
            url,
            INSPECTED,
        ],
    )
    candidates = print_candidates(db, folder, entries, accepted, dest)
    save(
        dest / "external.csv",
        [
            "الترتيب",
            "معرّف القيد",
            "الطعن",
            "السنة",
            "جلسة الناشر أو نتيجة القراءة",
            "التصنيف",
            "نتيجة الفحص",
            "عنوان النشر",
            "الصفحة",
            "رابط الملف",
            "الصفحات",
            "طريقة الفحص",
            "بصمة الملف",
            "اسم الملف بالأرشيف",
        ],
        trail,
    )
    complete = []
    missing = []
    files = {}
    for item in entries.values():
        eid, _a, _y, _d, _b, kind, reasons, raw = item
        ref = refs[eid][1]
        if eid in accepted:
            path, details = accepted[eid]
            sha = details[-1]
            if sha not in files:
                files[sha] = f"pdf/{eid}.pdf"
                shutil.copyfile(path, dest / files[sha])
                assert fingerprint(dest / files[sha]) == sha
            complete.append(
                [*prefix(item), files[sha], *details, *ref, notes.get(eid, "")]
            )
        else:
            gap = GAPS.get(
                kind,
                "أسباب من مصدر منفرد"
                if reasons
                else "مقتطف غير مؤيّد"
                if raw
                else "لم يتوفر متن قابل للقراءة",
            )
            if eid in candidates:
                gap = "نص منشور تظهر فيه عناصر الحكم ويحتاج مقابلة بالنسخة المصوّرة"
            missing.append(
                [
                    *prefix(item),
                    gap,
                    " / ".join(failures[eid]),
                    candidates.get(eid, ""),
                    *ref,
                ]
            )
    refhead = ["مرجع الفهرس", "رابط المرجع", "صفحة المرجع", "حالة جمع المرجع"]
    complete.sort(key=lambda r: r[3], reverse=True)
    save(
        dest / "complete.csv",
        HEAD
        + [
            "نسخة محلية",
            "الصفحات",
            "طريقة الفحص",
            "الناشر",
            "عنوان النشر",
            "صفحة النشر",
            "رابط الملف",
            "بصمة الملف",
        ]
        + refhead
        + ["ملاحظة على النسخة"],
        complete,
    )
    save(
        dest / "unresolved.csv",
        HEAD + ["سبب الفصل", "نتيجة الفحص الإضافي", "النص المرشح للمراجعة"] + refhead,
        missing,
    )
    kinds = Counter(e[5] for e in entries.values())
    previous = sum(kinds[k] for k in VISIBLE)
    raw = sum(r[7] for r in entries.values())
    promotions = Counter(entries[e][5] for e in accepted)
    assert (len(entries), raw, previous) == (39397, 33608, 22661)
    stats = {
        "entries": len(entries),
        "raw": raw,
        "reader": previous,
        "old": kinds,
        "byPreviousType": promotions,
        "reviewedLinks": len(trail),
        "matchedDownloads": sum(bool(t[-1]) for t in trail),
        "pagesChecked": pages,
        "pdfEntries": len(complete),
        "uniquePDFs": len(files),
        "pdfPages": sum({r[13]: r[7] for r in complete}.values()),
        "visual": sum(r[8] == "مراجعة بصرية لكل الصفحات" for r in complete),
        "otherPublished": len(candidates),
        "excluded": len(missing),
        "unresolvedReasons": Counter(r[6] for r in missing),
        "readerCombined": previous
        + sum(v for k, v in promotions.items() if k not in VISIBLE),
        "reasonsCombined": sum(kinds[k] for k in PREVIOUS)
        + sum(v for k, v in promotions.items() if k not in PREVIOUS),
    }
    assert len(complete) + len(missing) == len(entries)
    (dest / "counts.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))
    return stats, complete


def build(base, folder, dest):
    with readonly(base / "library.db") as db:
        stats, complete = report(db, folder, dest)
    for tpl, name in [("complete.tpl", "index.html"), ("complete.md.tpl", "README.md")]:
        source = Path(__file__).with_name(tpl)
        if not source.exists():
            continue
        data = source.read_text()
        for k, v in stats.items():
            if isinstance(v, int):
                data = data.replace("@" + k + "@", arabic(v))
        data = data.replace(
            "@rows@", json.dumps(complete, ensure_ascii=False).replace("<", r"\u003c")
        )
        (dest / name).write_text(data)
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:4]))
