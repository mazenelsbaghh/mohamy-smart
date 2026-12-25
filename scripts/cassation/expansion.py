"""Second pass, based on public printed reports, court summaries and detailed publications."""

import hashlib
import json
import re
from collections import defaultdict
from urllib.parse import urlsplit

from ingest import add_evidence, book_key
from sources import (
    FOREIGN,
    HEADER,
    Evidence,
    arabic_date,
    day,
    digest,
    has_reasons,
    key,
    normal,
    read_csv,
)
from taxonomy import BRANCH

NUMERIC = re.compile(r"(\d{1,4})\s*/\s*(\d{1,2})\s*/\s*(\d{1,4})(?!\d)")
SITTING = re.compile(r"جلسة\s*(?:يوم\s*)?([^،.]{1,64})")
EXCLUDE = re.compile(
    "الطلب رقم|دائرة طلبات|الطعن[اي]ن رقم|الطعون ارقام|المحكمة الادارية العليا"
)
SECTION = re.compile("جنائي|الجنائية|مدني|المدنية|الايجارات")
BIB = re.compile(
    r"الطعن\s*رقم\s*(\d+)\s*لسنة\s*(\d{1,2})\s*ق\s*[-–—،. ]*جلسة\s*[﴾()– -]*\s*"
)
CLOSING = re.compile(
    "رفض الطعن|برفضه|نقض الحكم|بنقض|عدم قبول|غير مقبول|يتعين|علي غير اساس|المصروفات|واالعادة|واالحالة|في الموضوع|لهذه االسباب"
)
NEXT = re.compile(r"بر[يئ]اسة|برئاسة|عضوية السادة|الطع[نو].{0,15}رقم|الدائرة برئاسة")
REPORTS = {7: "جنائي", 18: "مدني", 26: "مدني", 33: "مدني"}
DIGESTS = {
    3: "مدني",
    10: "مدني",
    14: "مدني",
    17: "جنائي",
    19: "جنائي",
    20: "مدني",
    22: "جنائي",
    25: "جنائي",
    30: "جنائي",
}


def session(text):
    m = SITTING.search(text)
    if not m:
        return ""
    date = NUMERIC.match(m[1])
    return day(*date.groups()) if date else arabic_date(m[1])


def law_problem(identity, branch, raw):
    header = normal(raw)[:750]
    if FOREIGN.search(header[:340]) or EXCLUDE.search(header[:520]):
        return "المحكمة أو نوع الطلب يحتاج مراجعة"
    m = HEADER.search(header)
    dt = session(header)
    if not m or not dt:
        return "بيانات المتن غير مكتملة"
    if (int(m[1]), int(m[2]), dt) != identity:
        return "تعارض بيانات المتن مع القيد"
    label = SECTION.search(header[: m.start()])
    if label and branch:
        found = "جنائي" if "جنائ" in label[0] else "مدني"
        if BRANCH.get(branch) != found:
            return "اختلاف الفرع في النشر"
    if not label and not BRANCH.get(branch):
        return "الفرع يحتاج مراجعة"
    return ""


def import_law(store, work, library):
    index = defaultdict(list)
    for row in read_csv(library):
        if urlsplit(row[10]).hostname == "www.laweg.net":
            index[row[10]].append(row)
    for file in sorted((work / "laweg").glob("*.json")):
        url, raw = json.loads(file.read_text())
        if not index[url]:
            raise ValueError("Unlisted publication")
        body = " ".join(raw.split())
        for row in index[url]:
            k = key(row)
            problem = law_problem(k, row[5], body)
            if problem:
                qid = store.queue(k, problem, row[4], url, "laweg")
                store.db.execute(
                    "INSERT INTO PendingText VALUES (?,?,?)", (qid, body, digest(body))
                )
                continue
            kind = "reasons" if has_reasons(normal(body)) else "extract"
            name = f"شبكة القوانين والأحكام المصرية · الطعن {k[0]} لسنة {k[1]}"
            add_evidence(store, Evidence(k, name, url, row[5], body, kind))


def citation(line):
    m = BIB.search(line)
    if not m or m.start() > 4:
        return None
    date = NUMERIC.match(line, m.end())
    if (
        date
        and int(m[1]) > 0
        and 0 < int(m[2]) <= 96
        and len(date[1]) + len(date[3]) in (5, 6)
        and (dt := day(*date.groups()))
        and "1920" <= dt[:4] <= "2026"
    ):
        return int(m[1]), int(m[2]), dt
    return None


def book_extracts(page, bounded=False):
    """Only quote a bounded section on the same page as its own reference."""
    lines = [s.strip() for s in page.splitlines() if s.strip()]
    boundary = None
    group = None
    floor = 0
    for j, line in enumerate(lines):
        text = normal(line)
        identity = citation(text)
        if identity:
            if group and j == boundary:
                quote, start = group
                yield identity, quote, "\n".join(lines[start : j + 1])
                boundary = j + 1
                continue
            group = None
            prior = "\n".join(
                lines[boundary:j] if boundary is not None else lines[floor:j]
            )
            plain = normal(prior)
            if bounded:
                if (
                    boundary is not None
                    and not re.search(
                        "الطعن رقم|الطعنان|جلسة|القاعدة|الموجز|الطلب رقم|الطعون ارقام|اعداد المستشار",
                        plain,
                    )
                    and 65 <= len(plain) <= 1200
                ):
                    yield identity, prior, line
            elif "الموجز" in prior:
                body = prior[prior.rfind("الموجز") :].strip()
                if 70 <= len(body) <= 4200 and not re.search(
                    "الطعن رقم|رجال القضاء|الطلب رقم|الطعنان", normal(body)
                ):
                    group = (body, j)
                    yield identity, body, line
            boundary = j + 1
        elif re.search("الطعن رقم|الطعنان|الطعون ارقام|الطلب رقم", text):
            group = None
            boundary = None
            floor = j + 1


def report_spans(pages):
    """A continuation must repeat the sitting date and cannot start a new panel."""
    headers = [normal(p)[:790] for p in pages]
    for j, page in enumerate(pages):
        k = book_key(page)
        if not k or EXCLUDE.search(headers[j][:650]):
            continue
        end = j + 1
        while end < len(pages) and end - j < 45:
            h = headers[end]
            if (
                session(h[:100]) != k[2]
                or NEXT.search(h[:480])
                or HEADER.search(h)
                or book_key(pages[end])
            ):
                break
            end += 1
        if end <= j + 1:
            continue
        body = "\n".join(s.strip() for s in pages[j:end])
        plain = normal(body)
        if has_reasons(plain) and CLOSING.search(plain[-1100:]):
            yield k, j + 1, end, body


def import_book_texts(store, work, books):
    for idx, branch in (REPORTS | DIGESTS).items():
        title, _, _, url, *_ = books[idx]
        pages = (work / "pdf" / f"{idx}.txt").read_text().split("\f")[:-1]
        if idx in REPORTS:
            for k, start, end, body in report_spans(pages):
                if valid_branch(store, k, branch):
                    add_evidence(
                        store,
                        Evidence(
                            k,
                            title,
                            f"{url}#page={start}",
                            branch,
                            body,
                            "reasons",
                            f"{start}-{end}",
                        ),
                    )
        else:
            count = save_book_extracts(store, title, url, pages, idx == 14, branch)
            store.db.execute(
                "UPDATE SourceBook SET ImportedPages=? WHERE SourceUrl=?", (count, url)
            )


def save_book_extracts(store, title, url, pages, bounded, branch):
    used = set()
    for page_number, page in enumerate(pages, 1):
        link = f"{url}#page={page_number}"
        for k, quote, ref in book_extracts(page, bounded):
            body = quote + "\n" + ref
            original = store.entries.get(k)
            same_source = (
                original
                and not original[1]
                and (original[0], store.books.get(link), "primary", str(page_number))
                in store.refs
            )
            if not valid_branch(store, k, branch) and not same_source:
                reason = "مقتطف ببيانات طعن خارج الفهرس أو بفرع غير محسوم"
                qid = store.queue(k, reason, title, link, "digest")
                store.db.execute(
                    "INSERT INTO PendingText VALUES (?,?,?)", (qid, body, digest(body))
                )
                continue
            used.add(page_number)
            add_evidence(
                store,
                Evidence(
                    k,
                    title,
                    link,
                    "" if same_source else branch,
                    body,
                    "extract",
                    str(page_number),
                ),
                [quote],
            )
    return len(used)


def valid_branch(store, k, branch):
    return k in store.entries and BRANCH.get(store.entries[k][1]) == branch


def extra_books(work):
    for f in sorted((work / "more").glob("*.json")):
        name, url, sha, total = json.loads(f.read_text())
        pages = f.with_suffix(".txt").read_text().split("\f")[:-1]
        if (
            hashlib.sha256(f.with_suffix("").read_bytes()).hexdigest() != sha
            or len(pages) != total
        ):
            raise ValueError("Invalid volume")
        yield int(f.stem), name, url, sha, pages


def expand(store, work, folder):
    import_law(store, work, folder / "cassation-expansion-library.csv")
    import_book_texts(
        store, work, list(read_csv(folder / "cassation-expansion-books.csv"))
    )
    for idx, name, url, sha, pages in extra_books(work):
        branch = {
            27: "مدني",
            31: "جنائي",
            35: "مدني",
            51: "مدني",
            58: "جنائي",
            59: "مدني",
            61: "مدني",
            62: "مدني",
            33: "مدني",
            34: "مدني",
            78: "مدني",
        }.get(idx)
        count = (
            save_book_extracts(
                store, name, url, pages, idx in {33, 34, 58, 59, 61, 62, 78}, branch
            )
            if branch
            else 0
        )
        store.add("SourceBook", name, url, len(pages), sha, count)
