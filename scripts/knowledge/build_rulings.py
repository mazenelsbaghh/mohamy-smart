"""Every indexed ruling gets at least one usable passage and an explicit support level.

The first library holds cassation only. courts.py adds the two supreme courts and further cassation rulings.

quote    verbatim passage from published reasons that passed the earlier checks
reasons  passage from published reasons, not fully checked
official official summary or rule
book     passage from a compilation or extract
"""

import hashlib
import re
import sqlite3
import sys
import unicodedata
import zlib
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cassation"))
from rag_vectors import Encoder
from rag_words import normalize

sys.path.insert(0, str(Path(__file__).resolve().parent))
import courts

ORDER = {
    "صياغة عامة طابقت الأسباب": 0,
    "صياغة عامة في ملخص رسمي": 1,
    "صياغة عامة تحتاج مقابلة": 1,
    "يحتاج قراءة السياق": 3,
    "تطبيق على واقعة": 3,
    "تكرار داخل نفس الجلسة": 3,
    "نص طويل أو ملتبس أو منقوص": 4,
    "موجز أو عنوان": 5,
}
PARTY = "وقائع أو عرض دفع"
FIRST_NEW = 1_000_000  # hearing numbers below this belong to the first library
SCHEMA = """
create table hearing(eid integer primary key,appeal int,year int,day text,branch text,labels text,court text,kind text);
create table struck(number text,year text,item text,eid int references hearing);
create table passage(id integer primary key,eid int references hearing,level text,body text,title text,url text,page text,support text,sha text,readable int);
create index by_hearing on passage(eid);
create index by_case on hearing(appeal,year);
create index by_article on struck(number,year,item);
create virtual table words using fts5(body,labels,content='');
create table vector(id integer primary key,encoded blob);
"""


def clean(text):
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]", "", text)
    text = re.sub(r"^\s*[\(\[]?\s*[\d٠-٩]{1,2}\s*[\)\]]?\s*[-–.)]\s*", "", text)
    return " ".join(text.split())


def readable(text):
    words = re.findall(r"[ء-ي]+", text)
    return len(words) >= 6 and sum(len(w) == 1 for w in words) / len(words) < 0.13 and not re.search(r"ععع|ووو", text)


def level(kind, status):
    if kind == "reasons":
        return "reasons" if status == "publisher" else "book"
    return "official" if kind == "summary" else "book"


def fallback(text):
    """No earlier span: take the first statement of a rule, otherwise the opening of the reasons."""
    text = clean(text)
    m = re.search(r"(?:من )?المقرر|المحكم[ةه]\s+(?:بعد|حيث)|وحيث إن|القاعد[ةه]", text)
    start = m.start() if m else 0
    piece = text[start : start + 700]
    cut = max(piece.rfind("."), piece.rfind("،"))
    return piece[: cut + 1] if cut > 200 else piece


def build(source, out):
    src = sqlite3.connect((source / "rag.db").resolve().as_uri() + "?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    tmp = out / "rulings.tmp"
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript(SCHEMA)
    pubs, spans, quotes = {}, {}, {}
    for r in src.execute("select * from publication"):
        pubs.setdefault(r["eid"], []).append(r)
    for r in src.execute("select * from audit"):
        spans.setdefault(r["doc"], []).append(r)
    for r in src.execute("select * from passage where level='quote'"):
        quotes.setdefault(r["eid"], []).append(r)
    stats = Counter()
    for h in src.execute("select * from hearing").fetchall():
        eid = h["eid"]
        docs = {p["doc"]: p for p in pubs[eid]}
        text = {d: zlib.decompress(p["body"]).decode() for d, p in docs.items()}
        db.execute("insert into hearing values(?,?,?,?,?,?,?,?)", (eid, h["appeal"], h["year"], h["day"], h["branch"], h["labels"], courts.CASSATION, ""))
        rows = [("quote", q["body"], docs[q["doc"]], 1) for q in quotes.get(eid, [])]
        options = []
        for d, p in docs.items():
            for a in spans.get(d, []):
                if a["decision"] == PARTY:
                    continue
                body = clean(text[d][a["lo"] : a["hi"]])
                if len(body) < 45:
                    continue
                lv = level(p["kind"], p["status"])
                ok = readable(body)
                score = (not ok, ORDER.get(a["decision"], 4) + {"reasons": 0, "official": 0, "book": 1}[lv], len(body) > 1500, len(body) < 90, d, a["lo"])
                options.append((score, lv, body[:2200], p, ok))
        options.sort(key=lambda x: x[0])
        seen = {normalize(r[1])[:110] for r in rows}
        for _, lv, body, p, ok in options:
            if len(rows) >= 4 or (rows and not ok):
                break
            sign = normalize(body)[:110]
            if sign not in seen:
                seen.add(sign)
                rows.append((lv, body, p, int(ok)))
        if not rows:
            p = min(docs.values(), key=lambda p: ({"reasons": 0, "summary": 1}.get(p["kind"], 2), p["doc"]))
            body = fallback(text[p["doc"]])
            rows.append((level(p["kind"], p["status"]), body, p, int(readable(body))))
            stats["fallback"] += 1
        stats["hearing " + min((r[0] for r in rows), key=["quote", "reasons", "official", "book"].index)] += 1
        stats["hearing readable"] += any(r[3] for r in rows)
        for lv, body, p, ok in rows:
            put(db, eid, lv, body, p["title"], p["url"], p["page"], p["support"], ok, h["labels"])
            stats["passage " + lv] += 1
    more(db, src, out, stats)
    db.commit()
    embed(db, source / "model", "select id,body from passage order by length(body)", out / "rulings.db", "select p.body,v.encoded from passage p join vector v on v.id=p.id")
    assert db.execute("select count(*) from hearing h where not exists(select 1 from passage p where p.eid=h.eid)").fetchone()[0] == 0
    assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
    db.close()
    tmp.replace(out / "rulings.db")
    print({str(k): v for k, v in sorted(stats.items(), key=str)})


def put(db, eid, lv, body, title, url, page, support, ok, labels):
    idx = db.execute(
        "insert into passage(eid,level,body,title,url,page,support,sha,readable) values(?,?,?,?,?,?,?,?,?)",
        (eid, lv, body, title, url, page, support, hashlib.sha256(body.encode()).hexdigest(), ok),
    ).lastrowid
    db.execute("insert into words(rowid,body,labels) values(?,?,?)", (idx, normalize(body), normalize(labels or "")))


def more(db, src, out, stats):
    """Rulings of the other courts and the cassation rulings missing from the first library.
    A formula repeated word for word in many rulings is kept for the newest few, so that it cannot crowd the search."""
    held = {tuple(r) for r in src.execute("select appeal,year from hearing")}
    found = sorted(courts.rulings(out, held), key=lambda r: r["day"], reverse=True)
    used = Counter()
    for eid, r in enumerate(found, FIRST_NEW):
        labels = r["labels"] or (courts.request_of(r["text"]) if r["court"] == courts.CONSTITUTIONAL else "")
        db.execute("insert into hearing values(?,?,?,?,?,?,?,?)", (eid, r["number"], r["year"], r["day"], r["branch"], labels, r["court"], r["kind"]))
        rows = courts.passages(r, 6)
        fresh = [x for x in rows if used[normalize(x[1])[:110]] < 3][:4] or rows[:1]
        for lv, body in fresh:
            used[normalize(body)[:110]] += 1
            put(db, eid, lv, body, r["title"], r["url"], "", r["source"], int(readable(body)), labels)
            stats[r["court"], lv] += 1
        if r["court"] == courts.CONSTITUTIONAL:
            db.executemany("insert into struck values(?,?,?,?)", [(*x, eid) for x in courts.struck(r)])
        stats[r["court"], "rulings", r["source"]] += 1


def embed(db, model, query, old=None, known=None):
    """Vectors depend only on the text, so those already computed for the same text in the previous build are reused."""
    rows = db.execute(query).fetchall()
    kept = {}
    if old and old.exists():
        prev = sqlite3.connect(old.resolve().as_uri() + "?mode=ro", uri=True)
        kept = {hashlib.sha256(b.encode()).digest(): v for b, v in prev.execute(known)}
        prev.close()
    pairs = [(k, b, kept.get(hashlib.sha256(b.encode()).digest())) for k, b in rows]
    db.executemany("insert into vector values(?,?)", [(k, v) for k, _, v in pairs if v])
    rows = [(k, b) for k, b, v in pairs if not v]
    print("vectors reused", len(pairs) - len(rows), "new", len(rows), flush=True)
    enc = Encoder(model) if rows else None
    for i in range(0, len(rows), 64):
        part = rows[i : i + 64]
        vec = enc.encode(["passage: " + b[:900] for _, b in part]).astype(np.float16)
        db.executemany("insert into vector values(?,?)", [(k, v.tobytes()) for (k, _), v in zip(part, vec, strict=True)])
        if i % 12800 == 0:
            print("vectors", i, "/", len(rows), flush=True)
            db.commit()
    db.commit()


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
