"""Read the immutable databases, verify provenance and scan the published reasoning again."""

import sqlite3
import sys
import zlib
from collections import defaultdict
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

from cite_match import flattened
from defense_citations import archived, confirmed_publisher
from rag_rules import confirmed_spans, contextual_risk, safe_span
from review_principles import validate_source
from sources import court_issue, digest, read_csv
from taxonomy import taxons
from wave_report import readonly

PUBLISHERS = """SELECT s.*,d.Body body,t.CachedFile cache FROM sources s
 JOIN lib.DocumentText d ON s.doc=d.Id AND s.eid=d.EntryId
 JOIN lib.LibraryEntry e ON s.eid=e.Id AND (s.appeal,s.year,s.day)=(e.Appeal,e.JudicialYear,e.SessionDay)
 JOIN lib.Assessment a ON a.DocumentId=d.Id AND (s.kind,s.trust)=(a.Content,a.Trust)
 JOIN lib.ReferenceLink r ON d.ReferenceId=r.Id
 JOIN lib.Publication p ON p.Id=r.PublicationId AND s.url=p.SourceUrl
 LEFT JOIN lib.Retrieval t ON t.Url=s.url ORDER BY s.eid,s.doc"""
SCHEMA = """
pragma foreign_keys=on;
create table publication(doc integer primary key,eid int,kind text,trust text,title text,page text,url text,support text,sha text,body blob,status text,unique(doc,eid));
create index pub_entry on publication(eid);
create table hearing(eid integer primary key, appeal int, year int, day text, branch text, kind text, labels text, pdf text, unique(appeal,year,day));
create index appeal_year on hearing(appeal,year);
create table passage(id integer primary key,eid int references hearing, doc int,lo int,hi int,body text,level text,method text,pid int,hash text,labels text,foreign key(doc,eid) references publication(doc,eid), check(lo>=0 and lo<hi),unique(eid,level,hash));
create index piece_by_doc on passage(doc);
create index piece_by_case on passage(eid,level);
create table audit(pid integer primary key,eid int,doc int,lo int,hi int,leader int,decision text,foreign key(doc,eid) references publication(doc,eid));
"""


def prior(folder):
    bydoc = defaultdict(list)
    for name in ("citations", "official"):
        for row in read_csv(folder / (name + ".csv")):
            bydoc[int(row[11])].append(
                (int(row[12]), int(row[13]), int(row[14]), row[5], row[18])
            )
    return bydoc


def evidence(pub, archive):
    validate_source(pub, archive)
    if pub["kind"] == "summary":
        desc = archived(pub, archive)["doc"]
        if (
            court_issue((pub["appeal"], pub["year"], pub["day"]), desc)
            or desc["decision_date"] != pub["day"]
        ):
            return "hold"
        return {
            ("محكمة النقض", "حكم"): "court_summary",
            ("محكمة النقض والإبرام", "قاعدة"): "court_rule",
        }.get((desc["court"], desc["doc_type"]), "hold")
    if pub["kind"] == "reasons" and pub["trust"] == "supported":
        if confirmed_publisher(pub, archive):
            return "publisher"
        return "hold"
    return "catalogue"


def old_spans(pub, earlier):
    for lo, hi, pid, quote, sha in earlier:
        if pub["body"][lo:hi] != quote or sha != pub["sha"]:
            raise ValueError(pid)
        yield lo, hi, pid


def segments(pub, status, previous):
    if status == "publisher":
        yield from confirmed_spans(pub, previous)
    if status in ("court_summary", "court_rule"):
        for lo, hi, pid in previous:
            if safe_span(pub["body"], lo, hi):
                yield lo, hi, pid, status


def passage(pub, span):
    lo, hi, pid, method = span
    quote = pub["body"][lo:hi]
    labels = " · ".join(sorted({t for _, t in taxons(quote, pub["branch"])}))
    level = "summary" if method.startswith("court_") else "quote"
    return (
        pub["eid"],
        pub["doc"],
        lo,
        hi,
        quote,
        level,
        method,
        pid,
        digest(flattened(quote)),
        labels,
    )


def store_publisher(db, pub, status, previous):
    metadata = [
        pub[k]
        for k in (
            "doc",
            "eid",
            "kind",
            "trust",
            "title",
            "page",
            "url",
            "supporting",
            "sha",
        )
    ]
    db.execute(
        "insert into publication values(?,?,?,?,?,?,?,?,?,?,?)",
        (*metadata, zlib.compress(pub["body"].encode(), 2), status),
    )
    accepted = []
    for span in segments(pub, status, previous):
        if contextual_risk(pub["body"], span):
            continue
        lo, hi = span[:2]
        if any(lo < b and hi > a for a, b in accepted):
            continue
        accepted.append((lo, hi))
        db.execute(
            "insert into passage(eid,doc,lo,hi,body,level,method,pid,hash,labels) values(?,?,?,?,?,?,?,?,?,?) on conflict(eid,level,hash) do nothing",
            passage(pub, span),
        )


def hearings(db, review, root):
    links = {int(r[0]): r[7] for r in read_csv(root / "cassation-followup/matched.csv")}
    labels = defaultdict(set)
    for eid, label in review.execute(
        "select s.eid,c.Label from sources s join lib.Classification c on c.DocumentId=s.doc where c.Method='literal'"
    ):
        labels[eid].add(label)
    for row in review.execute(
        "select distinct eid,appeal,year,day,branch,BestType from sources join lib.Progress on EntryId=eid order by eid"
    ):
        db.execute(
            "insert into hearing values(?,?,?,?,?,?,?,?)",
            (*row, " · ".join(sorted(labels[row[0]])), links.get(row[0], "")),
        )


def validate_prior(review):
    for row in review.execute(
        "select a.pid,a.start,a.end,a.quote,d.Body from audit a join lib.DocumentText d on d.Id=a.doc"
    ):
        pid, lo, hi, quote, body = row
        if lo < 0 or hi > len(body) or body[lo:hi] != quote:
            raise ValueError(pid)


def fingerprint_sources(db, review, archive, old):
    for n, pub in enumerate(review.execute(PUBLISHERS), 1):
        if n % 5000 == 0:
            print(n, flush=True)
        previous = list(old_spans(pub, old.pop(pub["doc"], [])))
        store_publisher(db, pub, evidence(pub, archive), previous)
    if old:
        raise ValueError("unmatched citations")


def build(root):
    dest = root / "cassation-rag/work/base.db"
    if dest.exists():
        raise FileExistsError(dest)
    base = root / "cassation-wave3"
    with (
        readonly(root / "cassation-principles/review.db") as review,
        closing(sqlite3.connect(dest)) as db,
        ZipFile(base / "evidence-cache.zip") as archive,
    ):
        review.row_factory = sqlite3.Row
        review.execute(
            "attach database ? as lib",
            ((base / "library.db").resolve().as_uri() + "?mode=ro",),
        )
        db.executescript(SCHEMA)
        hearings(db, review, root)
        previous = prior(root / "cassation-judgments")
        for pid, doc, lo, hi, quote, sha in review.execute(
            "select pid,doc,start,end,quote,sha from decisions where decision='صياغة عامة في ملخص رسمي' order by pid"
        ):
            previous[doc].append((lo, hi, pid, quote, sha))
        fingerprint_sources(db, review, archive, previous)
        db.executemany(
            "insert into audit values(?,?,?,?,?,?,?)",
            review.execute(
                "select pid,eid,doc,start,end,leader,decision from decisions"
            ),
        )
        validate_prior(review)
        for table, count in [
            ("hearing", 22661),
            ("publication", 56385),
            ("audit", 75784),
        ]:
            actual = db.execute(f"select count(*) from {table}").fetchone()[0]
            if actual != count:
                raise ValueError((table, actual))
        db.commit()
        print(
            db.execute(
                "select method,count(*),count(distinct eid)from passage group by 1"
            ).fetchall()
        )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
