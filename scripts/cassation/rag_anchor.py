"""One search anchor per hearing including sessions with no isolated principle."""

import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from rag_vectors import fill_cache
from sources import normal
from wave_report import readonly

ORDER = """select eid,quote from decisions where pid=leader
 order by eid, case category when 'صياغة عامة طابقت الأسباب' then 0 when 'صياغة عامة في ملخص رسمي' then 1
 when 'صياغة عامة تحتاج مقابلة' then 2 when 'يحتاج قراءة السياق' then 3 when 'موجز أو عنوان' then 4 else 5 end,pid"""


def anchors(db):
    chosen = {}
    for eid, quote in db.execute(ORDER):
        if len(chosen.get(eid, "")) < 600:
            chosen[eid] = (chosen.get(eid, "") + " " + normal(quote)[:630]).strip()
    return chosen


def build(root):
    dest = root / "cassation-rag"
    with readonly(root / "cassation-principles/review.db") as db:
        index = anchors(db)
        docs = dict(db.execute("select eid,min(doc) from sources group by eid"))
    with readonly(root / "cassation-wave3/library.db") as lib:
        for eid, doc in docs.items():
            if eid not in index:
                body = lib.execute(
                    "select Body from DocumentText where id=?", (doc,)
                ).fetchone()[0]
                index[eid] = normal(body)[:630]
    assert set(index) == set(docs) and len(index) == 22661 and all(index.values())
    with closing(sqlite3.connect(dest / "work/cache.db")) as cache:
        cache.execute(
            "create table if not exists anchor(id integer primary key,phrase text not null)"
        )
        cache.executemany("insert or replace into anchor values(?,?)", index.items())
        cache.commit()
        fill_cache(cache, index.values(), dest / "model")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
