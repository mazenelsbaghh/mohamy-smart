"""Extract citation candidates, retaining source identity separately from editorial trust."""

import hashlib
import html
import re
from urllib.parse import urlsplit

from expansion import EXCLUDE, SECTION, book_extracts, session
from harvest import BLOG, LAW, MKS, read_doc
from sources import (
    FOREIGN,
    HEADER,
    Evidence,
    court_issue,
    day,
    has_reasons,
    normal,
    parse_article,
    riwaq_branch,
)

SADA = "sadaalqanun.com"
EGY = "egyls.com"
RULING = re.compile(
    r"الطعن\s*رقم\s*([\d]+)\s*لسنة\s*(\d{1,2})\s*(?:ق\s*)?[–—-]\s*(?:تاريخ\s*)?(?:ال)?جلسة\s*(\d{1,2})\s*/\s*(\d{1,2})\s*/\s*(\d{4})"
)
MKS_TITLE = re.compile(r"الطعن رقم (\d+) لسنة (\d+) بتاريخ (\d+)-(\d+)-(\d+)")
BOOK_HOSTS = {EGY, "hamdykhalifa.com", "dr-alshamy.com"}


def source_family(url):
    host = urlsplit(url).hostname
    if host in BOOK_HOSTS:
        return "book"
    if host in (LAW, "maalem-alqanoon.github.io"):
        return LAW
    return host


def valid(k):
    return (
        0 < k[0] <= 999999 and 0 < k[1] <= 96 and "1920-01-01" <= k[2] <= "2026-12-16"
    )


def court_file(data):
    row = data["doc"]
    title = data["book"]["title"]
    if row.get("court") not in ("محكمة النقض", "محكمة النقض والإبرام"):
        return
    heading = normal((row["title"] or "") + " " + (row["date_label"] or ""))
    m = re.search(r"(?:القضية|الطعن)\s*(?:رقم)?\s*(\d+)\s*(?:ل?سنة|س)\s*(\d+)", heading)
    if not m or FOREIGN.search(heading) or EXCLUDE.search(heading):
        return
    k = int(m[1]), int(m[2]), row["decision_date"] or ""
    if not valid(k) or court_issue(k, row):
        return
    branch = "جنائي" if "الجنائ" in title else "مدني" if "المدني" in title else ""
    url = "https://cc.gov.eg/heritage/documents/" + str(row["id"])
    for field, kind in [
        ("subject_keywords", "official_index"),
        ("summary_ar", "official_summary"),
    ]:
        text = (row[field] or "").strip()
        if text:
            yield (
                Evidence(
                    k,
                    title,
                    url,
                    branch,
                    text,
                    kind,
                    str(row["start_page"]),
                    row["cited_articles"] or "",
                ),
                "",
            )


def detailed(data, expected):
    url, raw, *meta = data
    body = " ".join(raw.split())
    normalized = normal(body)
    header = normalized[:750]
    label = SECTION.search(header[:290])
    branch = ("جنائي" if "جنائ" in label[0] else "مدني") if label else ""
    m = HEADER.search(header)
    date = session(header)
    inside = (int(m[1]), int(m[2]), date) if m and date else None
    supplied = None
    if meta and (h := MKS_TITLE.fullmatch(normal(meta[0]))):
        supplied = int(h[1]), int(h[2]), day(*h.groups()[2:])
    identity = supplied or inside or (expected[0] if len(expected) == 1 else None)
    if not identity or not valid(identity):
        return
    problem = ""
    if EXCLUDE.search(header[:520]) or FOREIGN.search(header[:340]):
        problem = "المحكمة أو نوع الطلب يحتاج مراجعة"
    elif not inside:
        problem = "بيانات المتن غير مكتملة"
    elif supplied and inside != supplied or expected and inside not in expected:
        problem = "اختلاف رقم الطعن أو السنة أو التاريخ عن المصدر المرتبط"
    elif meta and not supplied:
        problem = "تعذر قراءة عنوان النشر التفصيلي"
    title = (
        "mksegypt.org" if meta else "شبكة القوانين والأحكام المصرية"
    ) + f" · الطعن {identity[0]} لسنة {identity[1]}"
    kind = "reasons" if has_reasons(normalized) else "extract"
    page = re.search(r"\bص\s*(\d+)\b", header[:230])
    yield (
        Evidence(identity, title, url, branch, body, kind, page[1] if page else ""),
        problem,
    )


def digest_rows(data):
    url, raw, title = data
    if not ("المدني" in title or "الجنائي" in title):
        return
    branch = "جنائي" if "الجنائي" in title else "مدني"
    anchors = [
        m.start()
        for m in re.finditer(
            r"الطعن رقم\s*\d+\s*لسنة\s*\d+\s*ق?\s*[–—-]\s*(?:تاريخ\s*)?(?:ال)?جلسة", raw
        )
    ]
    for a, b in zip(anchors, anchors[1:] + [len(raw)]):
        block = re.split(
            "للاطلاع|للإطلاع|جمهورية مصر العربية|لقد اطلعت|شارك هذا|التشريعات المرتبطة|جميع الحقوق",
            raw[a:b],
            maxsplit=1,
        )[0]
        plain = normal(block)
        refs = list(RULING.finditer(plain))
        if len(refs) != 1:
            continue
        ref = refs[0]
        k = int(ref[1]), int(ref[2]), day(*ref.groups()[2:])
        if not valid(k) or len(plain) - ref.end() < 55:
            continue
        start = block.find("الطعن رقم")
        if start < 0 or len(block) - start > 8500:
            continue
        body = block[start:].strip()
        if not normal(body).startswith(ref[0]) or FOREIGN.search(normal(body)[:30]):
            continue
        yield Evidence(k, title, url, branch, body, "extract"), ""


def blog_entry(row):
    url, title, raw, tags = row
    if not riwaq_branch(tags):
        return None, None
    modified = re.sub(r"^(\(?\s*الطعن\s*(?:رقم)?\s*\d+)\s+سنة", r"\1 لسنة", title)
    item, reason = parse_article([url, modified, raw, tags])
    if item and modified != title:
        item = Evidence(
            item.identity, title, url, item.branch, item.text, item.kind, item.page
        )
    return item, reason


def sources(root, expected):
    seen = set()
    for folder in (root / "riwaq", root / "collected" / BLOG):
        for part in sorted(folder.glob("*.gz")):
            for row in read_doc(part)[0]:
                if row[0] in seen:
                    continue
                seen.add(row[0])
                item, issue = blog_entry(row)
                if item:
                    yield item, issue
    for part in sorted((root / "cc").glob("documents-*.json")):
        yield from court_file(read_doc(part))
    for folder in (root / "laweg", root / "collected" / MKS):
        for part in sorted(folder.iterdir()):
            if part.suffix in (".json", ".gz"):
                data = read_doc(part)
                if isinstance(data[0], str):
                    yield from detailed(data, expected.get(data[0], []))
    for part in sorted((root / "collected" / SADA).glob("*.gz")):
        yield from digest_rows(read_doc(part))


def volumes(root):
    for f in sorted((root / "extra").glob("*.json")):
        name, url, sha, n = read_doc(f)
        pages = f.with_suffix(".txt").read_text().split("\f")[:-1]
        if (
            len(pages) != n
            or hashlib.sha256(f.with_suffix("").read_bytes()).hexdigest() != sha
        ):
            raise ValueError(f"Changed PDF {name}")
        yield html.unescape(name), url, sha, pages


def bulletin(name, url, pages):
    branch = "جنائي" if "جنائ" in name else "مدني" if "مدني" in name else ""
    if not branch:
        return
    for n, page in enumerate(pages, 1):
        for k, quote, ref in book_extracts(page):
            if valid(k):
                yield (
                    Evidence(
                        k,
                        name,
                        f"{url}#page={n}",
                        branch,
                        quote + "\n" + ref,
                        "extract",
                        str(n),
                    ),
                    quote,
                )


def prior_leads(db):
    rows = db.execute("""SELECT q.Appeal,q.JudicialYear,q.SessionDay,q.SourceTitle,q.SourceUrl,q.Origin,t.Body
       FROM ReviewQueue q JOIN PendingText t ON q.Id=t.QueueId
       WHERE q.Origin='digest' AND NOT EXISTS (SELECT 1 FROM LibraryEntry e WHERE e.Appeal=q.Appeal AND e.JudicialYear=q.JudicialYear AND e.SessionDay=q.SessionDay)""")
    for a, y, dt, title, url, origin, text in rows:
        if not valid((a, y, dt)):
            continue
        page = url.rsplit("#page=", 1)[-1]
        if not page.isdecimal():
            continue
        branch = "جنائي" if any(x in title for x in ("الجنائ", "التفتيش")) else "مدني"
        yield Evidence((a, y, dt), title, url, branch, text, "extract", page)
