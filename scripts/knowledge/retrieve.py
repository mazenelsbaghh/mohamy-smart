"""Local retrieval process. A single UTF-8 request on stdin, no network or case persistence."""

import hashlib
import json
import re
import sqlite3
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "cassation"))
from rag_search import Library, Query
from rag_words import normalize, terms


def read_db(root):
    db = sqlite3.connect((root / "laws.db").resolve().as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return db


def research(db, text, edition="", article=""):
    if article and not edition:
        raise ValueError("Specify edition, not only article number")
    if article:
        rows = db.execute(
            "select rowid from part where edition=? and item=?",
            (edition, normalize(article)),
        )
    else:
        words = list(dict.fromkeys(terms(text)))[:10]
        if not words:
            return []
        expr = " AND ".join('"' + w + '"' for w in words)
        rows = db.execute(
            """select search.rowid from search join part p on search.rowid=p.rowid
    where search match ? and (?='' or p.edition=?) order by bm25(search,2,1) limit 10""",
            (expr, edition, edition),
        )
    result = []
    for (idx,) in rows:
        row = dict(
            db.execute(
                "select e.title,e.category,e.number,e.year,p.* from part p join edition e on e.id=p.edition where p.rowid=?",
                (idx,),
            ).fetchone()
        )
        if hashlib.sha256(row["body"].encode()).hexdigest() != row["digest"]:
            raise ValueError("Mismatched publication")
        result.append(dict(row, citable=False))
    return result


def classify(text, step):
    clean = normalize(text)
    focus = re.search(
        r'Defense Title:\s*([^\n]+)|["\'](?:defenseTitle|defense_title)["\']\s*:\s*"([^"]+)"',
        text,
        re.IGNORECASE,
    )
    subject = normalize(next(v for v in focus.groups() if v)) if focus else ""
    topics = json.loads((HERE / "topics.json").read_text())

    def score(t):
        matches = [normalize(w) for w in t[2].split("|")]
        return max(
            (len(w) + (100 if w in subject else 0) for w in matches if w in clean),
            default=0,
        )

    selected = sorted((t for t in topics if score(t)), key=score, reverse=True)
    branches = {t[0] for t in selected}
    if re.search("المدني(?![ء-ي])", clean):
        branches.add("مدني")
    if re.search(r"جنح[ه ]|جناي[هة]|جنايي|اتهام|المتهم", clean):
        branches.add("جنائي")
    if re.search(r"مدني|دعوي تعويض", clean) or (
        "صحيفه دعوي" in clean
        and not branches
        and "عمالي" not in clean
        and "قانون العمل" not in clean
    ):
        branches.add("مدني")
    if step.startswith("AdminComplaint") or "admin-complaint" in clean:
        branches = {"إداري"}
    if step.startswith("ExecRequest") or "exec-request" in clean:
        branches = {"تنفيذ"}
    if re.search(r"اسره|احوال شخصيه|نفقه زوج|طلاق|خلع|حضانه الطفل", clean):
        branches.add("أسرة")
    if re.search(r"نزاع عمالي|فصل تعسفي|عقد عمل|قانون العمل", clean):
        branches.add("عمالي")
    if len(branches) != 1:
        return "عام", [], bool(branches)
    branch = branches.pop()
    return branch, [t for t in selected if t[0] == branch][:2], False


def guidance(branch, topics):
    cards = json.loads((HERE / "cards.json").read_text())
    labels = {t[1] for t in topics}
    chosen = []
    for kind in ["فقه", "مذكرات", "دفوع"]:
        matches = [
            c
            for c in cards
            if c[0] == kind and c[1] in (branch, "عام") and c[2] in labels | {"*"}
        ]
        matches.sort(key=lambda c: (c[2] == "*", c[1] == "عام"))
        for _, _, _, title, link, note in matches[:1]:
            chosen.append({"kind": kind, "title": title, "link": link, "note": note})
    for t in topics:
        chosen.append({"kind": "دفوع", "title": t[1], "link": "", "note": t[4]})
    return chosen


def labour_sources(db, root, topics, as_of, warnings, query):
    path = root / "expansion" / "labour-versions.json"
    clean = normalize(query)
    if re.search(
        r"قانون العمل.{0,15}(?:12\b|2003)|موظف عام|الخدمه المدنيه|عامل منزلي|عمال الخدمه المنزليه",
        clean,
    ):
        warnings.append("يلزم التحقق من نطاق تطبيق قانون العمل والنسخة المطلوبة.")
        return []
    if not path.exists() or not as_of or not "2025-09-01" <= as_of < "2026-12-14":
        warnings.append("لم يتأكد التاريخ الملائم للنص العمالي، فاستُبعد.")
        return []
    requested = {t[-1] for t in topics if t[-1]}
    requested.update(
        re.findall(r"الماده\s*[(]?([0-9]+)[)]?\s*(?:من\s+)?قانون العمل(?![ء-ي])", clean)
    )
    rules = json.loads(path.read_text())
    selected = []
    for n in sorted(requested)[:4]:
        versions = [
            r
            for r in rules
            if r["edition"] == "labour"
            and r["article"] == n
            and r["from"] <= as_of < r["until"]
        ]
        if len(versions) != 1:
            warnings.append("المادة " + n + " من قانون العمل خارج النصوص المقابلة.")
            continue
        v = versions[0]
        (source,) = research(db, "", "labour", n)
        if (
            v["from"] != ("2025-10-01" if 176 <= int(n) <= 187 else "2025-09-01")
            or source["digest"] != v["digest"]
            or source["title"] != "قانون العمل رقم 14 لسنة 2025"
            or source["link"] != "https://mizanai.vercel.app/laws/labour/" + n
            or not re.fullmatch(
                r"https://hrightsstudies\.sis\.gov\.eg/media/29365/قانون-العمل\.pdf#page=[1-9]\d*",
                v["proof"],
            )
            or v["history"]
            != "https://manshurat.org/content/qnwn-lml-ljdyd-rqm-14-lsn-2025"
        ):
            raise ValueError("Mismatched labour code or proof")
        selected.append(
            {
                "id": "L142025" + n.zfill(3),
                "kind": "تشريع",
                "title": source["title"],
                "body": source["body"],
                "link": source["link"],
                "proof": v["proof"],
                "history": v["history"],
                "number": n,
            }
        )
    if selected:
        warnings.append(
            "قوبل النص بنسخة الإصدار. راجع التعديلات اللاحقة ونطاق خضوع جهة العمل قبل الإيداع."
        )
    return selected


def statutes(db, root, topics, as_of, warnings, query, branch):
    if as_of:
        try:
            if date.fromisoformat(as_of).isoformat() != as_of:
                raise ValueError()
        except (TypeError, ValueError):
            warnings.append("تاريخ التطبيق غير صالح، استبعدت المواد.")
            return []
    identities = {
        "عمالي": ("قانون العمل", "14", "2025"),
        "مدني": ("قانون المدني", "131", "1948"),
    }
    if branch in identities:
        code, n, y = identities[branch]
        text = normalize(query)
        explicit = re.findall(
            code + r"\s*(?:رقم\s*)?[(]?([0-9]+)[)]?\s*(?:لسنه|/)\s*([0-9]{4})", text
        )
        if any(pair != (n, y) for pair in explicit) or re.search(
            r"الماده\s*[(]?[0-9]+[)]?\s*مكرر", text
        ):
            warnings.append(
                "رقم الإصدار أو لاحقة المادة لا يطابق النص المفهرس، فاستبعدت المواد."
            )
            return []
    # No date is inferred from a prompt or a judgment. Only a curated effective interval can authorize a law.
    versions = root / "versions.json"
    rules = json.loads(versions.read_text()) if versions.exists() else []
    selected = []
    if branch == "عمالي":
        return labour_sources(db, root, topics, as_of, warnings, query)
    if branch != "مدني":
        return []
    requested = {t[-1]: t[1] for t in topics if t[-1]}
    # An article number alone is never a join key. Explicit requests must name this code.
    for num in re.findall(
        r"الماده\s*[(]?([0-9]+)[)]?\s*(?:من\s+)?(?:القانون\s+)?المدني(?![ء-ي])",
        normalize(query),
    ):
        requested[num] = "المادة " + num
    for number, label in list(requested.items())[:4]:
        if not number:
            continue
        row = research(db, "", "civil", number)
        if not row:
            warnings.append("لم توجد مادة بهذا الرقم في النسخة المفهرسة.")
            continue
        r = row[0]
        if (
            r["title"] != "القانون المدني رقم 131 لسنة 1948"
            or r["link"] != "https://mizanai.vercel.app/laws/civil/" + number
            or r["number"] != "131"
            or r["year"] != "1948"
        ):
            raise ValueError("Mismatched civil code edition")
        matches = [
            v
            for v in rules
            if v["edition"] == r["edition"]
            and v["article"] == number
            and as_of
            and date.fromisoformat(v["from"])
            <= date.fromisoformat(as_of)
            < date.fromisoformat(v["until"])
        ]
        if (
            len(matches) != 1
            or matches[0]["digest"] != r["digest"]
            or not re.fullmatch(
                r"https://eta\.gov\.eg/sites/default/files/2024-10/law-131-1948\.pdf#page=[1-9]\d*",
                matches[0]["proof"],
            )
            or matches[0]["history"]
            != "https://mohamedhamadlaw.com/legislation/civil-code/article-" + number
        ):
            warnings.append(
                "تعذر اعتماد النسخة الزمنية من القانون المدني لمسألة "
                + label
                + "، فاستُبعد النص."
            )
            continue
        selected.append(
            {
                "id": "L" + number,
                "kind": "تشريع",
                "title": r["title"],
                "link": r["link"],
                "proof": matches[0]["proof"],
                "history": matches[0]["history"],
                "body": r["body"],
                "number": number,
            }
        )
    return selected


def precedents(lib, topics, branch):
    selected = []
    curated = json.loads((HERE / "passage_ids.json").read_text())
    for topic in topics:
        if not topic[3]:
            continue
        if topic[1] in curated:
            idx, number, year, day, digest = curated[topic[1]]
            item = lib.evidence(idx)
            if (
                item.get("level") != "quote"
                or (item["appeal"], item["year"], item["day"]) != (number, year, day)
                or hashlib.sha256(item["quote"].encode()).hexdigest() != digest
            ):
                raise ValueError("Changed authority in passage map")
            candidates = [item]
        else:
            candidates = lib.context(Query(topic[1], branch=branch, limit=8))[
                "evidence"
            ]
        for hit in candidates:
            quote = hit["quote"]
            if not all(normalize(k) in normalize(quote) for k in topic[3].split(",")):
                continue
            if re.search("يصرف النظر عن شخص|صحته اجراءات", normalize(quote)):
                continue
            if not hit["support_url"] or len(quote) > 1450 or hit["branch"] != branch:
                continue
            if re.search(
                r"(?:الماد[ةه]|المواد|المادتين|المادتان|قانون|الطعن)\s*(?:رقم\s*)?[\(\[]?\s*\d",
                quote,
            ):
                continue
            if not lib.validates(hit):
                raise ValueError("Passage integrity")
            selected.append(
                {
                    "id": "Q" + str(hit["source_id"]),
                    "kind": "نقض",
                    "title": hit["title"],
                    "link": hit["url"],
                    "proof": hit["support_url"],
                    "body": quote,
                    "number": str(hit["appeal"]),
                    "year": str(hit["year"]),
                    "day": hit["day"],
                    "branch": branch,
                }
            )
            break
    return list({r["id"]: r for r in selected}.values())


def reviewed_cases(root, branch, topics, warnings, as_of):
    labels = {t[1] for t in topics}
    results = []
    for record in json.loads((HERE / "reviewed_cases.json").read_text()):
        if record["branch"] != branch or record["topic"] not in labels:
            continue
        if as_of and (not isinstance(as_of, str) or as_of < record["day"]):
            continue
        # This labour case concerns the former labour code. Do not carry it into a new-law dispute.
        if branch == "عمالي" and not (as_of and "2021-11-21" <= as_of < "2025-09-01"):
            continue
        pdf = root / "expansion" / "copies" / (record["document"] + ".pdf")
        if (
            not pdf.is_file()
            or hashlib.sha256(pdf.read_bytes()).hexdigest() != record["sha256"]
        ):
            warnings.append("تعذرت مطابقة ملف الطعن المحفوظ فاستُبعد.")
            continue
        results.append(
            {
                k: v
                for k, v in record.items()
                if k not in ("document", "sha256", "topic")
            }
        )
    if results:
        warnings.append(
            "مصدر المقتطف نسخة منشورات قانونية، راجع الصفحة المشار إليها وسياق الحكم قبل الاعتماد."
        )
    return results


def publication_search(root, request):
    path = root / "expansion" / "register.db"
    names = [
        "kind",
        "title",
        "number",
        "year",
        "sector",
        "issuer",
        "issued",
        "publication",
        "start",
        "status",
        "link",
        "pdf",
        "proof",
    ]
    filters = []
    args = []
    terms_in_query = re.findall(r"[ء-ي0-9a-z]+", normalize(request.get("text", "")))[
        :12
    ]
    if terms_in_query:
        filters.append("catalog MATCH ?")
        args.append(" AND ".join('"' + t + '"' for t in terms_in_query))
    for key in ("kind", "number", "year"):
        if request.get(key):
            filters.append(key + "=?")
            args.append(request[key] if key == "kind" else normalize(str(request[key])))
    if not filters:
        return []
    conn = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        hits = conn.execute(
            "select data from catalog where "
            + " and ".join(filters)
            + " order by (json_extract(data,'$[12]')<>'') desc, rank limit 25",
            args,
        )
        return [
            dict(zip(names, json.loads(row[0]), strict=True), citable=False)
            for row in hits
        ]
    finally:
        conn.close()


def retrieve(root, request):
    if request.get("registry"):
        return publication_search(root, request)
    db = read_db(root)
    try:
        if request.get("research"):
            return research(
                db,
                request["text"],
                request.get("edition", ""),
                request.get("article", ""),
            )
        text = request["text"]
        branch, topics, mixed = classify(text, request["step"])
        warnings = []
        if re.search(
            r"الاجراءات الجناييه|قانون\s*(?:رقم\s*)?174\s*لسنه\s*2025", normalize(text)
        ):
            warnings.append(
                "أرجأ القانون ١٦٠ لسنة ٢٠٢٦ بدء العمل بقانون الإجراءات الجنائية الجديد إلى ١ أكتوبر ٢٠٢٧. راجع تاريخ الإجراء والأحكام الانتقالية."
            )

        if mixed:
            warnings.append("تداخلت فروع النزاع، فلم تُدرج إحالات تلقائية.")
        cards = guidance(branch, topics)
        sources = statutes(
            db, root, topics, request.get("asOf"), warnings, text, branch
        )
        if branch in {"مدني", "جنائي"} and topics:
            lib = Library(root.parent / "cassation-rag")
            try:
                sources += precedents(lib, topics, branch)
            finally:
                lib.close()
        if topics:
            for item in reviewed_cases(
                root, branch, topics, warnings, request.get("asOf")
            ):
                if not any(
                    all(item.get(k) == other.get(k) for k in ("number", "year", "day"))
                    for other in sources
                ):
                    sources.append(item)
        if not sources:
            warnings.append("لم يُسترجع سند مطابق بما يكفي. راجع الأصل قبل إضافة إحالة.")
        return {
            "branch": branch,
            "cards": cards,
            "sources": sources,
            "warnings": warnings,
        }
    finally:
        db.close()


if __name__ == "__main__":
    print(
        json.dumps(
            retrieve(Path(sys.argv[1]), json.load(sys.stdin)), ensure_ascii=False
        )
    )
