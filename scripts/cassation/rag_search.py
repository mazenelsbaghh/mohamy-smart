"""Local hybrid search, strict evidence payloads and literal citation validation."""

import argparse
import hashlib
import json
import re
import sqlite3
import zlib
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from rag_vectors import Encoder
from rag_words import clean, keywords, labels, normalize, stem, terms

QUOTE = "quote"
SUMMARY = "summary"
EXPLORE = "explore"
IDENTITY = re.compile(
    r"^(?:الطعن\s*(?:رقم\s*)?)?(\d{1,6})\s*(?:/|لسنه|س)\s*(\d{1,3})\s*(?:ق(?:ضائيه)?)?$"
)
LABEL = {
    "quote": "اقتباس مطابق لنشر الأسباب ويحتاج مراجعة المحامي",
    "summary": "نشر رسمي للبحث فقط",
    "explore": "فهرس للمراجعة فقط",
}
NOTICE = "المقاطع أدلة للقراءة. تحقّق من السياق وسريان النص وملاءمته للدفع قبل النقل. لا تستنتج اعتماداً قضائياً من التطابق."


@dataclass(frozen=True)
class Query:
    text: str
    mode: str = QUOTE
    branch: str = ""
    day: str = ""
    limit: int = 5


def lexical_clause(tokens):
    return " OR ".join(
        "("
        + " OR ".join(
            '"' + v + '"'
            for v in dict.fromkeys([w, "ال" + w, "بال" + w, "وال" + w, "لل" + w])
        )
        + ")"
        for w in tokens
    )


def overlap(text, tokens):
    found = set(map(stem, terms(text)))
    return sum(t in found for t in tokens) / max(1, len(tokens))


def reference(row):
    return f"نقض {row['branch'] or 'مصري'}، الطعن رقم {row['appeal']} لسنة {row['year']} ق، جلسة {row['day']}"


def same_passage(expected, proposal):
    return expected.get("level") == QUOTE and expected == proposal


def payload(row):
    raw = zlib.decompress(row["raw"])
    if hashlib.sha256(raw).hexdigest() != row["sha"]:
        raise ValueError("source hash")
    text = raw.decode()
    lo, hi = row["lo"], row["hi"]
    if text[lo:hi] != row["body"]:
        raise ValueError("offsets")
    record = {
        k: row[k]
        for k in (
            "appeal",
            "year",
            "day",
            "branch",
            "level",
            "title",
            "url",
            "page",
            "method",
            "labels",
        )
    }
    record.update(
        entry=row["eid"],
        source_id=row["id"],
        document=row["doc"],
        reference=reference(row),
        sha256=row["sha"],
        span=[lo, hi],
        support_url=row["support"],
        review_required=True,
        approved=False,
    )
    record["quote" if row["level"] == QUOTE else "summary"] = row["body"]
    record["context_before"] = text[max(0, lo - 210) : lo]
    record["context_after"] = text[hi : hi + 210]
    return record


def scoped(row, q):
    return (not q.branch or row["branch"] == q.branch) and (
        not q.day or row["day"] == q.day
    )


def concept_terms(phrase):
    topics = labels(phrase)
    if re.search(
        "ازهاق (?:ال)?روح|قصد (?:ال)?قتل|نيه (?:ال)?قتل|القتل العمد|قتل عمد",
        clean(phrase),
    ):
        topics.append("نية القتل")
    return set(topics)


def query_terms(phrase):
    tokens = keywords(phrase)
    if "نية القتل" in concept_terms(phrase):
        return list(dict.fromkeys(tokens + ["نيه", "قتل", "قصد"]))
    return tokens


def preview(doc, terms_used):
    text = zlib.decompress(doc["body"]).decode()
    clean_text = normalize(text)
    hits = [clean_text.find(t) for t in terms_used if t in clean_text]
    offset = max(0, min(hits) - 70) if hits else 0
    return {
        "document": doc["doc"],
        "title": doc["title"],
        "url": doc["url"],
        "page": doc["page"],
        "kind": doc["kind"],
        "source_sha256": doc["sha"],
        "preview": text[offset : offset + 380],
        "preview_start": offset,
        "can_quote": False,
    }


def fingerprint_terms(text):
    tokens = terms(text)
    return {tuple(tokens[n : n + 4]) for n in range(len(tokens) - 3)}


def repeated(phrase, prior):
    return any(len(phrase & old) / max(1, len(phrase | old)) > 0.62 for old in prior)


class Library:
    def __init__(self, root):
        self.root = Path(root)
        self.db = sqlite3.connect(
            (self.root / "rag.db").resolve().as_uri() + "?mode=ro", uri=True
        )
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA query_only=ON")
        self.encoder = None
        self.matrix = None
        self.records = {
            r["idx"]: r
            for r in self.db.execute(
                """select -eid idx,*, 'explore' level,'' body from hearing union all select p.id,h.eid,h.appeal,h.year,h.day,h.branch,h.kind,p.labels,h.pdf,p.level,p.body from hearing h join passage p using(eid)"""
            )
        }

    def close(self):
        self.db.close()

    def evidence(self, idx):
        row = self.db.execute(
            """select p.*,d.body raw,d.title,d.url,d.page,d.sha,d.support,h.branch,h.appeal,h.year,h.day from passage p join publication d using(doc,eid) join hearing h using(eid) where p.id=?""",
            (idx,),
        ).fetchone()
        if not row:
            raise KeyError(idx)
        evidence = payload(row)
        evidence["parallel_sources"] = [
            dict(r)
            for r in self.db.execute(
                "select doc,title,url,page,kind,lo,hi,sha,body from corroboration where id=?",
                (idx,),
            )
        ]
        return evidence

    def validates(self, proposal):
        idx = proposal.get("source_id")
        if type(idx) != int or idx not in self.records or idx <= 0:
            return False
        return same_passage(self.evidence(idx), proposal)

    def lookup(self, idx, tokens=()):
        if idx > 0:
            return self.evidence(idx)
        row = self.records[idx]
        links = self.db.execute(
            """select doc,kind,title,url,page,trust,status from publication where eid=? order by case kind when 'reasons' then 0 when 'summary' then 1 else 2 end,doc""",
            (-idx,),
        )
        pubs = list(
            self.db.execute(
                "select * from publication where eid=? order by case kind when 'reasons' then 0 when 'summary' then 1 else 2 end,doc",
                (-idx,),
            )
        )
        selected = (
            max(
                pubs, key=lambda p: overlap(zlib.decompress(p["body"]).decode(), tokens)
            )
            if tokens
            else pubs[0]
        )
        return {
            "entry": -idx,
            "reference": reference(row),
            "labels": row["labels"],
            "sources": [dict(r) for r in links],
            "discovery": preview(selected, tokens),
            "review_required": True,
            "approved": False,
        }

    def semantic(self, phrase):
        if self.encoder is None:
            self.encoder = Encoder(self.root / "model")
            pairs = self.db.execute(
                "select id,encoded from vector order by id"
            ).fetchall()
            self.ids = [r[0] for r in pairs]
            self.matrix = np.stack(
                [np.frombuffer(r[1], dtype="<f2") for r in pairs]
            ).astype(np.float32)
            self.matrix /= np.linalg.norm(self.matrix, axis=1, keepdims=True)
        scores = self.matrix @ self.encoder.encode(["query: " + phrase])[0]
        return dict(zip(self.ids, scores.tolist(), strict=True))

    def lexical(self, q, tokens):
        if q.mode == EXPLORE:
            sql = """select -p.eid from library l join publication p on p.doc=l.rowid
   where library match ? order by rank limit 1500"""
        else:
            sql = """select p.id from words w join passage p on w.rowid=p.id
   where words match ? order by rank limit 1200"""
        return {
            idx: rank
            for rank, idx in enumerate(
                dict.fromkeys(
                    r[0] for r in self.db.execute(sql, (lexical_clause(tokens),))
                )
            )
        }

    def ranked(self, q, scope, tokens):
        lexical = self.lexical(q, tokens)
        similarity = self.semantic(q.text)
        best = sorted(scope, key=similarity.get, reverse=True)[:160]
        pool = set(best) | set(lexical).intersection(scope)
        topics = concept_terms(q.text)
        order = {k: i for i, k in enumerate(best)}

        def relevant(idx):
            row = self.records[idx]
            if idx < 0:
                return idx in lexical or overlap(row["labels"], tokens) > 0
            if "نية القتل" in topics and not re.search("قتل|ازهاق", clean(row["body"])):
                return False
            matches = overlap(row["body"], tokens)
            if len(tokens) <= 2:
                return matches >= 0.99
            return matches >= 0.39 or (
                matches > 0
                and match_topic(row) > 0
                and idx in order
                and len(tokens) > 3
            )

        def match_topic(row):
            return len(topics.intersection(row["labels"].split(" · "))) / max(
                1, len(topics)
            )

        def score(k):
            row = self.records[k]
            lexical_rank = lexical.get(k, 2000)
            coverage = overlap(row["body"] or row["labels"], tokens)
            return (
                match_topic(row) * 0.105
                + 1 / (20 + lexical_rank)
                + 1 / (24 + order.get(k, 2000))
                + coverage * 0.06
                + similarity[k] * 0.03
            )

        return [k for k in sorted(pool, key=lambda k: (-score(k), k)) if relevant(k)]

    def search(self, q):
        if q.mode not in LABEL or not 1 <= q.limit <= 50:
            raise ValueError("mode or limit")
        scope = [
            k for k, r in self.records.items() if r["level"] == q.mode and scoped(r, q)
        ]
        m = IDENTITY.fullmatch(normalize(q.text).strip())
        if m:
            return [
                self.lookup(k)
                for k in scope
                if (self.records[k]["appeal"], self.records[k]["year"])
                == tuple(map(int, m.groups()))
            ][: q.limit]
        tokens = query_terms(q.text)
        if not tokens or not scope:
            return []
        seen = set()
        prior = []
        ranked = []
        for idx in self.ranked(q, scope, tokens):
            row = self.records[idx]
            wording = fingerprint_terms(row["body"])
            if row["eid"] in seen or (wording and repeated(wording, prior)):
                continue
            seen.add(row["eid"])
            prior.append(wording)
            ranked.append(self.lookup(idx, tokens))
            if len(ranked) >= q.limit:
                break
        return ranked

    def context(self, q):
        if q.mode != QUOTE:
            raise ValueError("only quote candidates may enter model context")
        m = IDENTITY.fullmatch(normalize(q.text).strip())
        if m and not q.day:
            dates = self.db.execute(
                "select count(distinct day) from hearing where appeal=? and year=?",
                tuple(map(int, m.groups())),
            ).fetchone()[0]
            if dates > 1:
                return {
                    "instruction": "أدخل تاريخ الجلسة لتحديد الطعن.",
                    "review_required": True,
                    "auto_insert": False,
                    "evidence": [],
                }
        evidence = self.search(q)
        return {
            "instruction": NOTICE,
            "review_required": True,
            "auto_insert": False,
            "evidence": evidence,
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--mode", choices=list(LABEL), default=QUOTE)
    parser.add_argument("--branch", default="")
    parser.add_argument("--day", default="")
    parser.add_argument("--limit", type=int, default=5)
    args = parser.parse_args()
    db = Library(args.root)
    try:
        q = Query(args.query, args.mode, args.branch, args.day, args.limit)
        print(
            json.dumps(
                db.context(q) if q.mode == QUOTE else db.search(q),
                ensure_ascii=False,
                indent=2,
            )
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
