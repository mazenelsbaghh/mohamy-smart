"""Verify words in a second publication of the very same session, preserving both spans."""

import re
import zlib
from urllib.parse import urlsplit

from rag_words import MARKS, TABLE

WORD = re.compile("[ء-ي0-9]+")


def tokens(text):
    return list(WORD.finditer(MARKS.sub("", text).translate(TABLE)))


def locate(text, quote):
    normalized = MARKS.sub("", text).translate(TABLE)
    needle = [w[0] for w in tokens(quote)]
    words = list(WORD.finditer(normalized))
    for i, m in enumerate(words):
        if m[0] != needle[0]:
            continue
        match = words[i : i + len(needle)]
        if needle != [w[0] for w in match]:
            continue
        positions = [j for j, ch in enumerate(text) if not MARKS.fullmatch(ch)]
        return positions[m.start()], positions[match[-1].end() - 1] + 1
    return None


def parallel(db):
    sql = """select q.id,q.eid,q.body,p.url,s.doc,s.title,s.url,s.page,s.body,s.sha,s.kind from passage q
 join publication p on p.doc=q.doc join publication s on s.eid=q.eid and s.doc<>q.doc
 where s.status<>'hold' and q.level='quote' order by q.id,s.doc"""
    for idx, eid, quote, url, doc, title, second, page, blob, sha, kind in db.execute(
        sql
    ):
        if urlsplit(url).hostname == urlsplit(second).hostname:
            continue
        text = zlib.decompress(blob).decode()
        hit = locate(text, quote)
        if hit:
            yield [
                idx,
                eid,
                doc,
                title,
                second,
                page,
                kind,
                *hit,
                sha,
                text[slice(*hit)],
            ]


def export_overlaps(folder, db):
    from export import save

    save(
        folder / "parallel.csv",
        [
            "رمز الدليل",
            "معرف القيد",
            "المتن الآخر",
            "المرجع",
            "الرابط",
            "الصفحة",
            "نوع المصدر",
            "من",
            "إلى",
            "البصمة",
            "النص الآخر",
        ],
        parallel(db),
    )
