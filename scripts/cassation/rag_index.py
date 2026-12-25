"""Build a portable catalogue, with separate lexical and semantic indexes."""

import shutil
import sqlite3
import sys
import zlib
from contextlib import closing
from pathlib import Path

from rag_overlap import parallel
from rag_vectors import fill_cache, key
from rag_words import clean, labels, normalize


def screen(db):
    db.execute(
        "create table held(id integer primary key, eid int, doc int,lo int,hi int,reason text)"
    )
    for pid, eid, doc, lo, hi, text, branch, level in db.execute(
        "select id,eid,doc,lo,hi,body,branch,level from passage join hearing using(eid)"
    ).fetchall():
        issue = ""
        if normalize(text).count("المقرر") > 1:
            issue = "تداخل أكثر من قاعدة"
        if any(
            t in normalize(text)
            for t in (
                "سالف",
                "المشار الي",
                "هذه الماده",
                "هذه الفقره",
                "هذا النص",
                "هذا القانون",
                "الماده المذكوره",
                "ذلك النص",
                "مار الذكر",
                "المبين انفا",
                "بادي الذكر",
                "انف الذكر",
                "المتقدم ذكر",
                "تلك الماده",
                "هذا الطعن",
                "المحكمه المطعون",
                "هذا القضاء",
                "في الدعوي الراهنه",
            )
        ):
            issue = "مرجع خارج المقطع"
        if level == "quote" and not branch:
            issue = "فرع غير محدد"
        if issue:
            db.execute(
                "insert into held values(?,?,?,?,?,?)", (pid, eid, doc, lo, hi, issue)
            )
            db.execute("delete from passage where id=?", (pid,))


def update_terms(db, anchors):
    for table, field, rows in [
        ("hearing", "eid", anchors),
        ("passage", "id", db.execute("select id,body from passage").fetchall()),
    ]:
        for ref, text in rows:
            current = db.execute(
                f"select labels from {table} where {field}=?", (ref,)
            ).fetchone()[0]
            tags = list(
                dict.fromkeys([*filter(None, current.split(" · ")), *labels(text)])
            )
            db.execute(
                f"update {table} set labels=? where {field}=?", (" · ".join(tags), ref)
            )


def embed(db, cache, dest):
    anchors = cache.execute("select id,phrase from anchor order by id").fetchall()
    update_terms(db, anchors)
    quotes = db.execute("select id,body from passage order by id").fetchall()
    fill_cache(cache, (text for _, text in quotes), dest / "model")
    db.execute(
        "create table vector(id integer primary key,encoded blob not null check(length(encoded)=768))"
    )
    for sign, pairs in [(-1, anchors), (1, quotes)]:
        for idx, text in pairs:
            binary = cache.execute(
                "select embedding from vectors where hash=?", (key(text),)
            ).fetchone()[0]
            db.execute("insert into vector values(?,?)", (sign * idx, binary))


def lexical(db):
    db.execute("create virtual table words using fts5(terms,tags,content='')")
    db.execute("create virtual table library using fts5(terms,tags,content='')")
    for idx, body, tags in db.execute("select id,body,labels from passage"):
        db.execute(
            "insert into words(rowid,terms,tags)values(?,?,?)",
            (idx, clean(body), clean(tags)),
        )
    for doc, body, tags in db.execute(
        "select doc,body,labels from publication join hearing using(eid)"
    ):
        text = zlib.decompress(body).decode()
        db.execute(
            "insert into library(rowid,terms,tags)values(?,?,?)",
            (doc, clean(text), clean(tags)),
        )
    for table in ("words", "library"):
        db.execute(f"insert into {table}({table}) values('optimize')")


def link_parallel(db):
    db.execute(
        "create table corroboration(id integer references passage, eid int, doc int references publication,title text,url text,page text,kind text,lo int,hi int,sha text,body text,primary key(id,doc))"
    )
    db.executemany(
        "insert into corroboration values(?,?,?,?,?,?,?,?,?,?,?)", parallel(db)
    )
    db.commit()


def build(dest):
    target = dest / "rag.db"
    if target.exists():
        raise FileExistsError(target)
    shutil.copyfile(dest / "work/base.db", target)
    with (
        closing(sqlite3.connect(target)) as db,
        closing(sqlite3.connect(dest / "work/cache.db")) as cache,
    ):
        screen(db)
        embed(db, cache, dest)
        db.commit()
        print(
            "vectors", db.execute("select count(*) from vector").fetchone(), flush=True
        )
        link_parallel(db)
        lexical(db)
        db.commit()
        print(
            "indexed",
            db.execute("select method,count(*) from passage group by 1").fetchall(),
            flush=True,
        )


if __name__ == "__main__":
    build(Path(sys.argv[1]))
