"""Build a local evidence library. The original index remains immutable."""

import csv
import hashlib
import io
import json
import re
from collections import defaultdict
from zipfile import ZipFile

from segments import RULE, numbered, principles
from sources import (
    Evidence,
    arabic_date,
    articles,
    court_entries,
    court_issue,
    digest,
    key,
    normal,
    read_csv,
)
from taxonomy import BRANCH, citations, taxons


def read_archive(zipfile, filename):
    with zipfile.open(filename) as f:
        rows = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
        next(rows)
        yield from rows


def base_data(store, folder):
    store.load_library(folder / "cassation-expansion-library.csv")
    with ZipFile(folder / "cassation-expansion.zip") as z:
        for file in ("previous-links.csv", "links.csv"):
            for row in read_archive(z, file):
                if key(row) in store.entries:
                    store.reference(
                        store.entries[key(row)][0],
                        row[5],
                        row[10],
                        "support",
                        row[7],
                        row[8],
                    )
        for row in read_archive(z, "review.csv"):
            store.queue(key(row), row[3], row[4], row[5], "previous")
        for row in read_archive(z, "open.csv"):
            store.queue(
                (int(row[1] or "0") or None, int(row[2] or "0") or None, row[3]),
                row[11],
                row[12],
                "",
                "file",
            )
        for row in read_archive(z, "incomplete.csv"):
            store.queue(
                (int(row[0]), int(row[1]) if row[1] else None, row[2]),
                *row[3:6],
                "incomplete",
            )


def add_evidence(store, item, quotes=None):
    entry, branch = store.entries[item.identity]
    ref = store.reference(entry, item.title, item.url, item.kind, item.page)
    if item.url.startswith(
        ("https://www.laweg.net/", "https://ahmedazimelgamel.blogspot.com/")
    ):
        # The legacy detail link may have inherited the title of another publication.
        store.db.execute(
            "UPDATE Publication SET Title=? WHERE Id=?",
            (item.title, store.books[item.url]),
        )
    doc = store.insert_text(entry, ref, item.kind, item.text)
    if not doc:
        return
    snippets = extract(item) if quotes is None else quotes
    save_snippets(store, doc, item, snippets)
    material = " ".join(snippets) or item.text[:1500]
    tags = sorted(set(taxons(material, item.branch or branch)))
    store.db.executemany(
        "INSERT INTO Classification VALUES(?,?,?,?,NULL)",
        [(doc, c, t, "literal") for c, t in tags],
    )
    laws = set(citations(material))
    if item.articles and len(item.articles) <= 320:
        laws.add(item.articles)
    store.db.executemany(
        "INSERT INTO StatuteMention VALUES(?,?)",
        [(doc, t) for t in sorted(laws) if len(t) < 350],
    )


def extract(item):
    if item.kind in ("extract", "reasons"):
        return principles(item.text)
    if item.kind == "official_summary":
        parts = list(numbered(item.text, RULE))
        return parts or [item.text]
    return []


def principle_notes(quote, branch):
    for kind, topic in taxons(quote, branch):
        yield kind, quote, topic
    for name, pattern in [
        (
            "شرط محتمل",
            r"(?:بشرط|يشترط|شرطه|مناطه|متى كان|متي كان|من شروط|يتعين أن|إذا كان|إذا لم|مناط ذلك)",
        ),
        ("استثناء محتمل", r"(?:ما لم|استثناء من|باستثناء|إلا إذا|فيما عدا|ولا يسري)"),
    ]:
        m = re.search(pattern + r"[^.؟!\n]{18,330}(?:[.؟!]|$)", quote)
        if m:
            yield "قرينة لفظية", m[0], name


def save_snippets(store, doc, item, parts):
    text = item.text
    offsets = set()
    for quote in parts:
        pos = text.index(quote)
        if pos not in offsets:
            pid = store.add(
                "LegalPrinciple", doc, quote, pos, pos + len(quote), "candidate"
            )
            for name, excerpt, label in principle_notes(quote, item.branch):
                store.db.execute(
                    "INSERT INTO PrincipleNote VALUES (?,?,?,?)",
                    (pid, name, excerpt, label),
                )
            offsets.add(pos)


def import_articles(store, work):
    for item, reason in articles(work):
        if not item:
            continue
        original = store.entries.get(item.identity)
        if not reason and not original:
            reason = "متن مطابق للعنوان خارج المكتبة. يلزم تدقيق قبل الإدراج"
        if not reason and BRANCH.get(original[1], item.branch) != item.branch:
            reason = "فرع المقال مختلف عن فرع الفهرس"
        if reason:
            qid = store.queue(item.identity, reason, item.title, item.url, "article")
            if item.branch and "المحكمة" not in reason and item.text:
                store.db.execute(
                    "INSERT INTO PendingText VALUES(?,?,?)",
                    (qid, item.text, digest(item.text)),
                )
            continue
        add_evidence(store, item)


def indexed_urls(store):
    rows = store.db.execute("""SELECT p.SourceUrl,r.EntryId FROM ReferenceLink r
        JOIN Publication p ON p.Id=r.PublicationId
        WHERE r.SourceRole='primary' AND p.SourceHost='cc.gov.eg'""")
    keys = {v[0]: k for k, v in store.entries.items()}
    index = defaultdict(list)
    for url, eid in rows:
        index[url].append(keys[eid])
    return index


def summary_text(work, k, row):
    docfile = work / "cc" / f"documents-{row['id']}.json"
    if not docfile.exists():
        return ""
    doc = json.loads(docfile.read_text())["doc"]
    if any(
        doc[col] != row[col]
        for col in ("id", "court", "title", "start_page", "date_label")
    ):
        return ""
    if doc["decision_date"] != k[2] or court_issue(k, doc):
        return ""
    return (doc["summary_ar"] or "").strip()


def import_court(store, work):
    index = indexed_urls(store)
    for url, row, book in court_entries(work):
        for k in index.get(url, []):
            if issue := court_issue(k, row):
                store.queue(k, issue, book["title"], url, "court")
                continue
            header = (k, book["title"], url, store.entries[k][1])
            fields = (str(row["start_page"]), row["cited_articles"] or "")
            if words := (row["subject_keywords"] or "").strip():
                add_evidence(store, Evidence(*header, words, "official_index", *fields))
            if body := summary_text(work, k, row):
                add_evidence(
                    store, Evidence(*header, body, "official_summary", *fields)
                )


BOOK_HEADER = re.compile(r"ال[ ط]*عن رقم (\d+)\s*لسنة (\d+)\s*القضائية")


def book_key(page):
    text = normal(page)
    m = BOOK_HEADER.search(text[:740])
    if not m or "جلسة" not in text[:150] or "رجال القضاء" in text[:680]:
        return None
    header = text[:160].replace("يوني ", "يونيو ").replace(" عنة ", " سنة ")
    dt = arabic_date(header)
    if dt:
        return int(m[1]), int(m[2]), dt
    return None


def book_pages(work, books):
    for idx in (1, 7, 8, 18, 26, 33):
        f = work / "pdf" / str(idx)
        if not f.with_suffix(".txt").exists():
            continue
        title, total, _, url, _, checksum = books[idx]
        actual = hashlib.sha256(f.read_bytes()).hexdigest()
        pages = f.with_suffix(".txt").read_text().split("\f")[:-1]
        if len(pages) != int(total) or checksum and actual != checksum:
            raise ValueError(f"Book changed: {title}")
        for page, raw in enumerate(pages, 1):
            if k := book_key(raw):
                yield Evidence(
                    k,
                    title,
                    url + "#page=" + str(page),
                    "جنائي" if idx in (1, 7, 8) else "مدني",
                    raw.strip(),
                    "book_page",
                    str(page),
                )


def book_inventory(store, work, books, counts):
    for idx, (title, pages, _, url, _, expected) in enumerate(books):
        f = work / "pdf" / str(idx)
        actual = hashlib.sha256(f.read_bytes()).hexdigest()
        if expected and actual != expected:
            raise ValueError("Source changed: " + title)
        if len(f.with_suffix(".txt").read_text().split("\f")) - 1 != int(pages):
            raise ValueError("Unexpected page count: " + title)
        store.add("SourceBook", title, url, int(pages), actual, counts[url])


def import_books(store, work, folder):
    books = list(read_csv(folder / "cassation-expansion-books.csv"))
    counts = defaultdict(int)
    for item in book_pages(work, books):
        pair = store.entries.get(item.identity)
        if not pair or BRANCH.get(pair[1], item.branch) != item.branch:
            store.queue(
                item.identity,
                "رأس حكم في كتاب يحتاج مقابلة بالصورة",
                item.title,
                item.url,
                "book",
            )
        else:
            add_evidence(store, item)
            counts[item.url.split("#")[0]] += 1
    book_inventory(store, work, books, counts)
