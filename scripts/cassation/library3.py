"""Clone the frozen pilot, collect candidates, and add only source-linked material."""

import hashlib
import sqlite3
from collections import defaultdict
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit

from evidence3 import SADA, bulletin, prior_leads, source_family, sources, volumes
from harvest import CC, read_doc, stored
from ingest import add_evidence
from named_books import collect
from sources import Evidence, digest, normal, read_csv
from storage import Store
from taxonomy import BRANCH

INSPECTED = "d572dc30ffe0df57f6136cec947e1876d1e2b46635d623bf196e6217c1c697a1"
VISUAL = (30411, 83, "2020-03-11")


class Expanded(Store):
    def __init__(self, base, path):
        super().__init__(path)
        with closing(
            sqlite3.connect(base.resolve().as_uri() + "?mode=ro", uri=True)
        ) as old:
            old.backup(self.db)
        self.db.executescript(Path(__file__).with_name("third.sql").read_text())
        for table in (
            "LibraryEntry",
            "SourceBook",
            "Publication",
            "ReferenceLink",
            "DocumentText",
            "LegalPrinciple",
            "ReviewQueue",
            "AuditEvent",
        ):
            self.stats[table] = self.db.execute(
                f"SELECT coalesce(max(Id),0) FROM {table}"
            ).fetchone()[0]
        self.entries = {
            (a, y, dt): (i, b)
            for i, a, y, dt, b in self.db.execute(
                "SELECT Id,Appeal,JudicialYear,SessionDay,Branch FROM LibraryEntry"
            )
        }
        self.books = dict(self.db.execute("SELECT SourceUrl,Id FROM Publication"))
        self.refs = {
            (e, p, r, s): i
            for i, e, p, r, s in self.db.execute(
                "SELECT Id,EntryId,PublicationId,SourceRole,SourcePage FROM ReferenceLink"
            )
        }
        self.seen = {
            (entry, sha): doc
            for entry, sha, doc in self.db.execute(
                "SELECT EntryId,BodyHash,Id FROM DocumentText"
            )
        }
        self.known = {
            (a, y, d, u)
            for a, y, d, u in self.db.execute(
                "SELECT Appeal,JudicialYear,SessionDay,SourceUrl FROM ReviewQueue"
            )
        }
        self.expected = defaultdict(list)
        keys = {v[0]: k for k, v in self.entries.items()}
        for u, e in self.db.execute(
            "SELECT p.SourceUrl,r.EntryId FROM ReferenceLink r JOIN Publication p ON p.Id=r.PublicationId WHERE r.SourceRole IN ('primary','support','detail')"
        ):
            self.expected[u].append(keys[e])

    def hold(self, item, issue):
        if (*item.identity, item.url) in self.known:
            return
        qid = self.queue(item.identity, issue, item.title, item.url, "wave3")
        self.known.add((*item.identity, item.url))
        self.db.execute(
            "INSERT INTO PendingText VALUES(?,?,?)", (qid, item.text, digest(item.text))
        )

    def attach(self, item, quote):
        existing = self.entries[item.identity]
        branch = BRANCH.get(existing[1])
        if item.branch and branch and item.branch != branch:
            self.hold(item, "اختلاف الفرع عن الفهرس")
            return
        if (existing[0], digest(item.text)) in self.seen:
            return
        if (
            item.kind.startswith("official")
            and self.expected.get(item.url)
            and item.identity not in self.expected[item.url]
        ):
            self.hold(item, "وثيقة المحكمة مرتبطة بقيد مختلف")
            return
        add_evidence(self, item, [quote] if quote else None)


def ingest_extra(store, root):
    for title, url, sha, pages in volumes(root):
        store.add("SourceBook", title, url, len(pages), sha, 0)
        if sha == INSPECTED:
            assert (
                len(pages) == 5
                and "30411" in normal(pages[0])
                and "حكمت المحكمة" in normal(pages[-1])
            )
            yield (
                Evidence(
                    VISUAL,
                    title,
                    url + "#page=1",
                    "جنائي",
                    "\n".join(pages),
                    "reasons",
                    "1-5",
                ),
                "",
                "",
            )
        for item, quote in bulletin(title, url, pages):
            yield item, "", quote
    yield from collect(store, root)
    for item in prior_leads(store.db):
        yield item, "", ""
    for item, problem in sources(root, store.expected):
        yield item, problem, item.text if urlsplit(item.url).hostname == SADA else ""


def admission(k, items, legacy_pairs):
    good = [item for item, issue, _ in items if not issue]
    if not good:
        return "hold", "نقص أو تعارض داخل المصدر"
    if any(item.kind.startswith("official") for item in good):
        return "add", "وثيقة المحكمة مستوفية بيانات الجلسة"
    if len({x.branch for x in good if x.branch}) != 1:
        return "hold", "تعارض في الفرع أو فرع غير محسوم"
    if k[:2] in legacy_pairs:
        return "hold", "نفس رقم الطعن وسنته في تاريخ آخر"
    families = {source_family(x.url) for x in good}
    if len(families) < 2 or not any(
        x.kind == "reasons" or source_family(x.url) in ("book", "docs.google.com")
        for x in good
    ):
        return "hold", "لا يوجد مصدر مستقل كاف لتأكيد بيانات القيد"
    if len({digest(normal(x.text)) for x in good}) < 2:
        return "hold", "تكرار النص نفسه"
    return "add", "تطابق بيانات الجلسة في مصدرين مختلفين مع نص أسباب أو إصدار مطبوع"


def promote(store, k, items):
    good = [x for x, problem, quote in items if not problem]
    first = min(
        good,
        key=lambda x: (
            not x.kind.startswith("official"),
            source_family(x.url) != "book",
            x.kind != "reasons",
            x.url,
        ),
    )
    branch = next((x.branch for x in good if x.branch), "")
    eid = store.add(
        "LibraryEntry",
        *k,
        branch,
        "إضافة للمراجعة",
        int(source_family(first.url) == CC),
        "",
    )
    store.entries[k] = (eid, branch)
    store.reference(eid, first.title, first.url, "primary", first.page)
    store.audit(eid, "new_candidate", {"source": first.url})
    for item, issue, quote in items:
        if issue:
            store.hold(item, issue)
        else:
            store.attach(item, quote)
            store.db.execute(
                "UPDATE ReviewQueue SET Disposition='linked' WHERE Appeal=? AND JudicialYear=? AND SessionDay=? AND SourceUrl=? AND Origin IN ('digest','article')",
                (*k, item.url),
            )
    return eid


def screen(store, root, previous):
    leads = {(int(r[0]), int(r[1]), r[2]) for r in read_csv(previous / "leads.csv")}
    candidates = defaultdict(list)
    originals = {k[:2] for k in store.entries}
    for item, problem, quote in ingest_extra(store, root):
        k = item.identity
        if k not in store.entries:
            candidates[k].append((item, problem, quote))
        elif problem:
            store.hold(item, problem)
        else:
            store.attach(item, quote)
    for k in sorted(leads | set(candidates)):
        items = candidates[k]
        action, basis = admission(k, items, originals)
        eid = promote(store, k, items) if action == "add" else None
        if eid:
            originals.add(k[:2])
        store.db.execute(
            "INSERT INTO CandidateReview VALUES(?,?,?,?,?,?,?,?)",
            (
                *k,
                int(k in leads),
                action,
                basis,
                eid,
                len({x.url for x, issue, q in items}),
            ),
        )
        for x, issue, _ in items:
            store.db.execute(
                "INSERT OR IGNORE INTO CandidatePublication VALUES(?,?,?,?,?,?,?,?)",
                (*k, x.title, x.url, x.page, issue, digest(x.text)),
            )
            if not eid:
                store.hold(x, issue or basis)


def load_access(db, root):
    with closing(
        sqlite3.connect((root / "jobs.db").resolve().as_uri() + "?mode=ro", uri=True)
    ) as jobs:
        jobs.execute(
            "BEGIN"
        )  # Freeze jobs and their attempts at the same WAL snapshot.
        db.executemany(
            "INSERT INTO Retrieval VALUES(?,?,?,?,?,?,?)",
            jobs.execute("SELECT * FROM jobs"),
        )
        db.executemany(
            "INSERT INTO Attempt VALUES(?,?,?)", jobs.execute("SELECT * FROM history")
        )
    # Legacy links to a volume identify the catalogue, never a decision.
    for (url,) in db.execute(
        "SELECT Url FROM Retrieval WHERE Host=? AND Url LIKE '%/heritage/books/%'",
        (CC,),
    ).fetchall():
        path = stored(root, url)
        if not path.exists():
            continue
        data = read_doc(path)
        if (
            str(data["book"]["id"]) != url.rsplit("/", 1)[-1]
            or not data["documents"]["data"]
        ):
            raise ValueError("Wrong volume in archive")
        db.execute(
            """UPDATE Retrieval SET Status='volume', Detail='فهرس المجلد المحفوظ', CachedFile=? WHERE Url=?""",
            (str(path.relative_to(root)), url),
        )
    db.execute(
        """UPDATE Retrieval SET Detail='رابط قديم يحتوي متنًا بدل العنوان. لم يُستخدم كدليل' WHERE Status='http-400' AND length(Url)>2000"""
    )
    index_only = {
        row[0]
        for row in db.execute(
            "SELECT Url FROM Retrieval WHERE Host=? AND Status='no-text' AND Url LIKE '%/heritage/documents/%'",
            (CC,),
        )
    }
    for path in sorted((root / "cc").glob("books-*.json")):
        if not index_only:
            break
        for item in read_doc(path)["documents"]["data"]:
            url = "https://cc.gov.eg/heritage/documents/" + str(item["id"])
            if url in index_only:
                db.execute(
                    """UPDATE Retrieval SET Status='index-only', Detail='لم يستخرج نص من صفحة التفاصيل. متاح في فهرس المجلد', CachedFile=? WHERE Url=?""",
                    (str(path.relative_to(root)), url),
                )
                index_only.remove(url)
    for url, stage in db.execute("SELECT Url,Stage FROM Compilation"):
        db.execute(
            "INSERT OR IGNORE INTO Retrieval VALUES(?,'docs.google.com',?,0,'document','',0)",
            (url, stage),
        )
    for (url,) in db.execute("SELECT SourceUrl FROM SourceBook"):
        db.execute(
            "INSERT OR IGNORE INTO Retrieval VALUES(?,?,'local-pdf',0,'sha256','',0)",
            (url, urlsplit(url).hostname),
        )
    for path in sorted(
        (root / "collected" / "ahmedazimelgamel.blogspot.com").glob("*.gz")
    ):
        db.executemany(
            "INSERT OR IGNORE INTO Retrieval VALUES(?,?,'saved',0,'archive',?,0)",
            [
                (r[0], "ahmedazimelgamel.blogspot.com", str(path.relative_to(root)))
                for r in read_doc(path)[0]
            ],
        )
    for path in sorted((root / "riwaq").glob("*.gz")):
        db.executemany(
            "INSERT OR IGNORE INTO Retrieval VALUES(?,?,'saved',0,'cache',?,0)",
            [
                (r[0], "ahmedazimelgamel.blogspot.com", str(path.relative_to(root)))
                for r in read_doc(path)[0]
            ],
        )


def images(store, root, baseline):
    hashes = {h: i for i, h in store.db.execute("SELECT Id,FileHash FROM SourceBook")}
    folders = {}
    manifest = root / "cassation-expansion-books.csv"
    if not manifest.is_file():
        manifest = baseline / manifest.name
    for idx, r in enumerate(read_csv(manifest)):
        path = root / "pdf" / str(idx)
        folders["pdf", str(idx)] = hashes[hashlib.sha256(path.read_bytes()).hexdigest()]
    for folder in ("extra", "more", "drive"):
        for f in (root / folder).glob("[0-9]*.json"):
            _name, url, sha, _n = read_doc(f)
            if hashlib.sha256(f.with_suffix("").read_bytes()).hexdigest() != sha:
                raise ValueError("Book hash mismatch")
            folders[folder, f.stem] = hashes[sha]
    for f in sorted((root / "ocr").glob("*/*/*.txt")):
        key = f.parents[1].name, f.parent.name
        second = root / "digits" / f.relative_to(root / "ocr")
        store.db.execute(
            "INSERT INTO ImagePage VALUES(?,?,?,?)",
            (
                folders[key],
                int(f.stem),
                f.read_text(),
                second.read_text() if second.exists() else "",
            ),
        )
    checks = read_doc(Path(__file__).with_name("page_checks.json"))
    for sha, page, raw, a, y, dt, printpage, state in checks:
        book, title, url = store.db.execute(
            "SELECT Id,Title,SourceUrl FROM SourceBook WHERE FileHash=?", (sha,)
        ).fetchone()
        entry = None
        if state in ("matched", "corrected"):
            entry = store.entries[a, y, dt][0]
            ref = store.db.execute(
                "SELECT SourcePage FROM ReferenceLink WHERE EntryId=? AND SourceRole='primary'",
                (entry,),
            ).fetchone()
            if not ref or ref[0] != printpage:
                raise ValueError("Printed page conflict")
            store.reference(
                entry,
                title,
                url + "#page=" + str(page),
                "visual",
                str(page),
                "مطابقة بصرية لرأس الإحالة مع صورة الصفحة",
            )
            store.audit(
                entry, "page_checked", {"sha256": sha, "page": page, "decision": state}
            )
        store.db.execute(
            "INSERT INTO VisualCheck VALUES(?,?,?,?,?,?,?,?,?)",
            (book, page, raw, a, y, dt, printpage, state, entry),
        )
