"""Audit every reader excerpt against the immutable library, with sidecar decisions."""

import json
import sqlite3
import sys
from collections import defaultdict
from contextlib import closing
from itertools import groupby
from pathlib import Path
from zipfile import ZipFile

import principle_rules as rules
from sources import digest, normal
from wave_report import readonly

INPUT = """
SELECT d.EntryId eid,d.Id doc,d.Body body,d.BodyHash sha,a.Content kind,a.Trust trust,
    p.SourceUrl url,p.Title title,r.SourcePage page,t.SourceUrl supporting,
    e.Appeal appeal,e.JudicialYear year,e.SessionDay day,e.Branch branch
 FROM DocumentText d JOIN LibraryEntry e ON d.EntryId=e.Id JOIN Assessment a ON a.DocumentId=d.Id
 JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication p ON p.Id=r.PublicationId
 LEFT JOIN SupportingReference s ON s.DocumentId=d.Id LEFT JOIN ReferenceLink m ON m.Id=s.RefId
 LEFT JOIN Publication t ON m.PublicationId=t.Id
 WHERE a.Trust<>'isolated' AND a.Content NOT IN ('page','index') ORDER BY d.EntryId,d.Id"""
SCHEMA = """
CREATE TABLE sources(doc INTEGER PRIMARY KEY,eid INTEGER,appeal INTEGER,year INTEGER,day TEXT,branch TEXT,
    trust TEXT,kind TEXT,title TEXT,page TEXT,url TEXT,supporting TEXT,sha TEXT);
CREATE TABLE audit(pid INTEGER PRIMARY KEY,doc INTEGER REFERENCES sources, start INTEGER,end INTEGER,
    original_end INTEGER,quote TEXT,wording TEXT,category TEXT,matched INTEGER REFERENCES sources,lo INTEGER,hi INTEGER,
    CHECK(start>=0 AND end>start),CHECK(matched IS NULL OR (lo>=0 AND hi>lo)));
"""
RANK = """
CREATE INDEX bytext ON audit(wording);
CREATE INDEX bysource ON audit(doc);
CREATE TABLE groups AS SELECT pid,first_value(pid) OVER w AS leader,count(*) OVER w AS copies,
 count(*) OVER (PARTITION BY wording) AS total
 FROM audit JOIN sources USING(doc)
 WINDOW w AS (PARTITION BY eid, wording ORDER BY matched IS NULL,CASE trust WHEN 'official' THEN 0
 WHEN 'book' THEN 1 ELSE 2 END,pid ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING);
CREATE UNIQUE INDEX byid ON groups(pid);
CREATE VIEW decisions AS SELECT *,CASE WHEN pid<>leader THEN 'تكرار داخل نفس الجلسة' ELSE category END decision
 FROM audit JOIN groups USING(pid) JOIN sources USING(doc);
"""


def references(base):
    with readonly(base / "library.db") as library:
        parts = defaultdict(list)
        for pid, doc, quote, lo, hi in library.execute(
            """SELECT p.Id,p.DocumentId,p.Quote,p.StartOffset,p.EndOffset FROM LegalPrinciple p
            JOIN Assessment a ON p.DocumentId=a.DocumentId WHERE a.Trust<>'isolated' ORDER BY p.Id"""
        ):
            parts[doc].append((pid, quote, lo, hi))
        return parts


def validate_source(pub, archive):
    if digest(pub["body"]) != pub["sha"] or not pub["url"].startswith("https://"):
        raise ValueError(pub["doc"])
    if pub["trust"] == "supported" and not pub["supporting"]:
        raise ValueError(pub["doc"])
    if pub["trust"] == "official":
        number = pub["url"].rsplit("/", 1)[1]
        row = json.loads(archive.read(f"cc/documents-{number}.json"))["doc"]
        if str(row["id"]) != number or row["summary_ar"].strip() != pub["body"]:
            raise ValueError(("Archive discrepancy", pub["doc"]))


def reason_sections(publications):
    for pub in publications:
        if pub["kind"] in ("reasons", "inspected"):
            section = rules.Reasons.from_body(pub["doc"], pub["body"])
            if section:
                yield section


def evidence(pub, part, sections):
    _, quote, _, hi = part
    for section in sections:
        if pub["doc"] == section.doc and hi > section.start:
            continue
        match = section.match(quote)
        if match:
            return match
    return None, None, None


def verdict(quote, trust, matched):
    category = rules.classify(quote)
    if category == rules.RULE:
        if matched:
            return rules.CONFIRMED
        if trust == "official":
            return rules.OFFICIAL
    return category


def review(parts, pub, sections):
    for original in parts:
        part = rules.trim_heading(pub["body"], original)
        pid, quote, lo, hi = part
        match = evidence(pub, part, sections)
        wording = normal(rules.clean_quote(quote)).strip(" .،؛•")
        if not wording:
            raise ValueError(("Empty", pid))
        category = verdict(quote, pub["trust"], match[0])
        yield (
            pid,
            pub["doc"],
            lo,
            hi,
            original[3],
            quote,
            digest(wording),
            category,
            *match,
        )


def review_session(db, publications, parts, archive):
    sections = list(reason_sections(publications))
    for pub in publications:
        validate_source(pub, archive)
        db.execute(
            """INSERT INTO sources VALUES(:doc,:eid,:appeal,:year,:day,:branch,
            :trust,:kind,:title,:page,:url,:supporting,:sha)""",
            dict(pub),
        )
    for pub in publications:
        db.executemany(
            "INSERT INTO audit VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            review(parts.get(pub["doc"], ()), pub, sections),
        )


def build(base, path):
    parts = references(base)
    if path.exists():
        raise FileExistsError(path)
    with (
        readonly(base / "library.db") as source,
        closing(sqlite3.connect(path)) as db,
        ZipFile(base / "evidence-cache.zip") as archive,
    ):
        source.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript(SCHEMA)
        for count, (_, pubs) in enumerate(
            groupby(source.execute(INPUT), lambda row: row["eid"]), 1
        ):
            review_session(db, list(pubs), parts, archive)
            if count % 5000 == 0:
                print(count, flush=True)
        db.executescript(RANK)
        print(
            db.execute("SELECT decision,count(*) FROM decisions GROUP BY 1").fetchall()
        )


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:3]))
