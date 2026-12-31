"""Search and open the local library for the lawyer. Standard library only, so it starts fast enough for a search box.

stdin: {"find": text} | {"shelf": true} | {"every": "laws", "find"?, "kind"?, "start"?} |
       {"every": "rulings", "find"?, "court"?, "branch"?, "year"?, "start"?} | {"law": id, "item": number?, "start": n?} | {"ruling": eid} |
       {"cited": the text of a document or the JSON of a workflow step}
Only laws in force are searched or opened. Text is returned exactly as it is stored.
"""

import json
import re
import sqlite3
import sys
from html import unescape
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
from rag_words import STOP, normalize, root, terms
from references import cited_articles, held_numbers, same_number

FORCE = "('ساري','ساري ومعدل')"
SHELF = ["civil", "cpc", "penal", "crpc", "commercial", "labour", "companies", "evidence", "ps2000"]
SHORT = {
    "civil": "القانون المدني", "cpc": "المرافعات", "penal": "العقوبات", "crpc": "الإجراءات الجنائية", "commercial": "التجارة",
    "labour": "العمل", "companies": "الشركات", "evidence": "الإثبات", "ps2000": "الأحوال الشخصية",
}  # fmt: skip
BASIS = {"quote": "من أسباب الحكم", "reasons": "مقتطف من الأسباب", "official": "ملخص", "book": "من كتاب أحكام"}
RANK = {"quote": 0, "reasons": 1, "official": 2, "book": 3}
DAY = re.compile(r"(?:1[89]|20)[0-9]{2}-[0-9]{2}-[0-9]{2}")
PAGE = 40
ROWS = 30
COURTS = ["محكمة النقض", "المحكمة الدستورية العليا", "المحكمة الإدارية العليا"]
LETTERS = re.compile(r"[\w\u064b-\u065f]+")


def connect(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return db


def typed(text):
    """The words as they were written, without the article, to rank them above words that only share a root."""
    found = [re.sub(r"^(?:ال|لل)", "", w) for w in re.findall(r"[^\W\d_]+", text) if w not in STOP]
    return [w for w in found if len(w) > 2]


def around(body, wanted, exact=()):
    """A short piece of the stored text and the words in it that answer the search."""
    body = " ".join(body.split())
    hits = [m for m in LETTERS.finditer(body) if any(root(t) in wanted or (len(w) > 2 and root(t).startswith(w)) for t in terms(m.group()) for w in wanted)]
    hits = [m for m in hits if any(w in m.group() for w in exact)] or hits
    start = max(0, hits[0].start() - 50) if hits else 0
    if start:
        start = body.find(" ", start) + 1
    piece = body[start : start + 170]
    if start + 170 < len(body):
        piece = piece.rsplit(" ", 1)[0] + "…"
    return ("…" if start else "") + piece, sorted({m.group() for m in hits if start <= m.start() < start + 170})


def asked(text):
    numbers = [t for t in terms(text) if t.isdigit()]
    words = list(dict.fromkeys(root(t) for t in terms(text) if not t.isdigit() and t not in STOP and root(t) not in ("ماد", "قانو", "قانون")))
    return numbers, [w for w in words if len(w) > 1]


def matching(words):
    return " AND ".join(f'"{w}"' for w in words[:-1]) + (" AND " if len(words) > 1 else "") + f'"{words[-1]}"*'


def named_laws(db, numbers, words):
    """The law itself, asked for by its number and year or by its name."""
    if len(numbers) >= 2:
        rows = db.execute(f"select id,title from edition where number=? and year=? and status in {FORCE}", numbers[:2]).fetchall()
    elif words and not numbers:
        rows = [r for r in db.execute(f"select id,title from edition where status in {FORCE}") if all(any(root(t) == w for t in terms(r["title"])) for w in words)]
        rows = sorted((r for r in rows if r["id"] in SHELF), key=lambda r: SHELF.index(r["id"])) or sorted(rows, key=lambda r: len(r["title"]))
    else:
        rows = []
    return [{"group": "law", "id": r["id"], "item": None, "title": r["title"], "text": "", "marks": []} for r in rows[:2]]


def laws(db, text, limit=5):
    numbers, words = asked(text)
    result = named_laws(db, numbers, words)
    if len(numbers) >= 2:
        return result
    found = {}
    if numbers:
        rows = db.execute(
            f"select a.id,a.item,a.body,e.id law,e.title from article a join edition e on e.id=a.edition where a.item=? and a.whole=1 and e.status in {FORCE}", (numbers[0],)
        ).fetchall()
        named = [r for r in rows if words and all(any(root(t).startswith(w) for t in terms(r["title"])) for w in words)]
        if not named and not words:
            named = [r for r in rows if r["law"] in SHELF]
        # Short stems also match unrelated decrees, so a main code named in the question wins alone.
        named = [r for r in named if r["law"] in SHELF] or named
        named.sort(key=lambda r: SHELF.index(r["law"]) if r["law"] in SHELF else len(SHELF))
        found = {r["id"]: r for r in named[:limit]}
    if words and len(found) < limit:
        try:
            ids = [r[0] for r in db.execute("select rowid from words where words match ? order by bm25(words, 0.5, 1.0) limit 300", (matching(words),))]
        except sqlite3.OperationalError:
            ids = []
        rows = {}
        for i in range(0, len(ids), 100):
            part = ids[i : i + 100]
            for r in db.execute(
                f"select a.id,a.item,a.body,e.id law,e.title from article a join edition e on e.id=a.edition where a.id in ({','.join('?' * len(part))}) and a.whole=1 and e.status in {FORCE}", part
            ):
                rows[r["id"]] = r
        # The codes a lawyer opens daily come before a decree that repeats the word.
        for r in sorted((rows[i] for i in ids if i in rows), key=lambda r: r["law"] not in SHELF):
            found.setdefault(r["id"], r)
            if len(found) >= limit:
                break
    for r in found.values():
        text, marks = around(r["body"], words)
        result.append({"group": "law", "id": r["law"], "item": r["item"], "title": r["title"], "text": text, "marks": marks})
    return result[:limit]


def rulings(db, text, limit=5):
    numbers, words = asked(text)
    rows = []
    if len(numbers) >= 2:
        rows = db.execute("select h.*,p.level,p.body from hearing h join passage p on p.eid=h.eid where h.appeal=? and h.year=? and p.readable=1 group by h.eid limit ?", (int(numbers[0]), int(numbers[1]), limit)).fetchall()
    if words and not rows:
        try:
            ids = [r[0] for r in db.execute("select rowid from words where words match ? order by bm25(words) limit 60", (matching(words),))]
        except sqlite3.OperationalError:
            ids = []
        if ids:
            found = {r["pid"]: r for r in db.execute(
                f"select p.id pid,h.*,p.level,p.body from passage p join hearing h on h.eid=p.eid where p.id in ({','.join('?' * len(ids))}) and p.readable=1", ids)}  # fmt: skip
            seen = {}
            for i in ids:
                if i in found:
                    seen.setdefault(found[i]["eid"], found[i])
            rows = list(seen.values())[:limit]
    result = []
    for r in rows:
        text, marks = around(r["body"], words)
        result.append({"group": "ruling", "id": str(r["eid"]), "title": case_name(r), "text": text, "marks": marks, "basis": BASIS.get(r["level"])})
    return result


def case_name(r):
    if r["court"] == "المحكمة الدستورية العليا":
        return f"{r['court']}، القضية رقم {r['appeal']} لسنة {r['year']} ق" + (f"، جلسة {r['day']}" if r["day"] else "")
    court = f"نقض {r['branch'] or ''}".strip() if r["court"] == "محكمة النقض" else r["court"]
    return f"{court}، الطعن رقم {r['appeal']} لسنة {r['year']} ق" + (f"، جلسة {r['day']}" if r["day"] else "")


def order(row):
    first = re.match(r"\d+", normalize(row["item"]))
    return (0, int(first.group()), row["id"]) if first else (1, 0, row["id"])


def shelf(db):
    rows = {r["id"]: r for r in db.execute(
        f"select e.id,e.title,e.number,e.year,count(*) size from edition e join article a on a.edition=e.id where e.status in {FORCE} and a.whole=1 and e.id in ({','.join('?' * len(SHELF))}) group by e.id", SHELF)}  # fmt: skip
    return [{"id": i, "name": SHORT[i], "title": rows[i]["title"], "number": rows[i]["number"], "year": rows[i]["year"], "size": rows[i]["size"]} for i in SHELF if i in rows]


def law(db, request):
    edition = db.execute(f"select id,title,note,ends,url from edition where id=? and status in {FORCE}", (request["law"],)).fetchone()
    if not edition:
        return None
    rows = sorted(db.execute("select id,item,body,link,whole from article where edition=? and whole in (1,3,4)", (edition["id"],)), key=order)
    start = max(0, int(request.get("start") or 0))
    item = normalize(request.get("item") or "").strip()
    place = next((i for i, r in enumerate(rows) if normalize(r["item"]) == item), None) if item else None
    if place is not None:
        start = place
    return {
        "title": edition["title"], "note": edition["note"], "ends": edition["ends"], "link": edition["url"], "total": len(rows), "start": start,
        "missing": bool(item) and place is None,
        "articles": [{"item": r["item"], "body": r["body"], "link": r["link"], "repealed": r["whole"] == 4} for r in rows[start : start + PAGE]],
    }  # fmt: skip


def every_law(db, request):
    """All laws in force. The codes opened daily come first, then the newest."""
    numbers, words = asked(str(request.get("find") or "")[:120])
    rows = db.execute(
        f"select e.id,e.title,e.number,e.year,e.kind,count(*) size from edition e join article a on a.edition=e.id where e.status in {FORCE} and a.whole in (1,3,4) group by e.id"
    ).fetchall()
    kinds = {}
    found = []
    for r in rows:
        known = {str(r["number"]), str(r["year"])}
        if not all(n in known for n in numbers):
            continue
        if words:
            title = [root(t) for t in terms(r["title"])]
            if not all(any(t.startswith(w) for t in title) for w in words):
                continue
        kinds[r["kind"]] = kinds.get(r["kind"], 0) + 1
        if not request.get("kind") or r["kind"] == request["kind"]:
            found.append(r)
    whole = lambda text: int(text) if str(text or "").isdigit() else 0
    found.sort(key=lambda r: (SHELF.index(r["id"]) if r["id"] in SHELF else len(SHELF), len(r["title"]) if words else 0, -whole(r["year"]), -whole(r["number"]), r["id"]))
    start = max(0, int(request.get("start") or 0))
    return {"total": len(found), "start": start, "groups": kinds,
            "items": [{"id": r["id"], "title": r["title"], "kind": r["kind"], "size": r["size"]} for r in found[start : start + ROWS]]}  # fmt: skip


def every_ruling(db, request):
    """All rulings that have a text to read, newest first. A search puts those holding the very words typed before the rest."""
    numbers, words = asked(str(request.get("find") or "")[:120])
    where, values = ["exists(select 1 from passage p where p.eid=h.eid and p.readable=1)"], []
    if len(numbers) >= 2:
        where.append("h.appeal=? and h.year=?")
        values += [int(n) for n in numbers[:2]]
    elif numbers:
        where.append("(h.appeal=? or h.year=?)")
        values += [int(numbers[0])] * 2
    if words:
        where.append("h.eid in (select p.eid from passage p where p.readable=1 and p.id in (select rowid from words where words match ?))")
        values.append(matching(words))
    if re.fullmatch(r"\d{4}", str(request.get("year") or "")):
        where.append("h.day like ?")
        values.append(f"{request['year']}-%")
    groups = dict(db.execute(f"select h.court,count(*) from hearing h where {' and '.join(where)} group by 1", values).fetchall())
    if request.get("court"):
        where.append("h.court=?")
        values.append(request["court"])
    if request.get("branch"):
        # "civil" also covers the hearings stored as civil and commercial.
        where.append("h.branch like ?")
        values.append(str(request["branch"]) + "%")
    condition = " and ".join(where)
    start = max(0, int(request.get("start") or 0))
    total = db.execute(f"select count(*) from hearing h where {condition}", values).fetchone()[0]
    exact = typed(str(request.get("find") or "")[:120]) if words else []
    first = ""
    if exact:
        first = f"exists(select 1 from passage p where p.eid=h.eid and p.readable=1 and {' and '.join(['instr(p.body,?)>0'] * len(exact))}) desc,"
    rows = db.execute(f"select h.* from hearing h where {condition} order by {first}h.day desc,h.year desc,h.appeal desc,h.eid limit ? offset ?", [*values, *exact, ROWS, start]).fetchall()
    ids = [r["eid"] for r in rows]
    texts = {}
    if ids:
        only = " and p.id in (select rowid from words where words match ?)" if words else ""
        for p in db.execute(f"select p.eid,p.level,p.body from passage p where p.readable=1 and p.eid in ({','.join('?' * len(ids))}){only} order by p.id", ids + ([matching(words)] if words else [])):
            if p["eid"] not in texts or (exact and all(w in p["body"] for w in exact) and not all(w in texts[p["eid"]]["body"] for w in exact)):
                texts[p["eid"]] = p
    items = []
    for r in rows:
        text, marks = around(texts[r["eid"]]["body"], words, exact)
        items.append({"id": str(r["eid"]), "title": case_name(r), "text": text, "marks": marks, "basis": BASIS.get(texts[r["eid"]]["level"])})
    return {"total": total, "start": start, "groups": {c: groups[c] for c in COURTS if c in groups}, "items": items}


def ruling(db, eid):
    hearing = db.execute("select * from hearing where eid=?", (eid,)).fetchone()
    if not hearing:
        return None
    rows = sorted(db.execute("select level,body,title,url from passage where eid=? and readable=1", (eid,)), key=lambda r: RANK.get(r["level"], 9))
    return {"title": case_name(hearing), "passages": [{"basis": BASIS.get(r["level"], "ملخص"), "body": r["body"], "source": r["title"], "link": r["url"]} for r in rows[:30]]}


def cited(root_dir, text):
    """The stored source of every article and ruling a text cites, in the order it cites them. What the library does not hold is left out."""
    laws, courts = connect(root_dir / "statutes.db"), connect(root_dir / "rulings.db")
    titles = {" ".join(r["title"].split()): r for r in laws.execute("select * from edition")}
    letters = lambda t: re.sub("[^ء-ي0-9]", "", normalize(t))
    whole, found = letters(text), {}

    def add_article(edition, number):
        key = held_numbers(laws, edition["id"]).get(same_number(number))
        row = laws.execute("select * from article where id=?", (key,)).fetchone() if key else None
        if row is None or row["whole"] not in (1, 2, 4):
            return
        held = edition["status"] in ("ساري", "ساري ومعدل") and row["whole"] in (1, 4)
        found.setdefault(("law", row["id"]), {
            "label": f"{edition['title']}، المادة {row['item']}", "link": row["link"], "text": row["body"][:6000], "basis": "نص المادة",
            "place": f"laws/{quote(edition['id'])}?item={quote(row['item'])}" if held else None,
            "note": None if held else "حالة سريان هذا النص تحتاج مراجعة",
        })  # fmt: skip

    def add_ruling(court, appeal, year, day):
        rows = courts.execute("select * from hearing where appeal=? and year=? and court=? order by day", (int(appeal), int(year), court)).fetchall()
        for hearing in [r for r in rows if not day or r["day"] == day][:3]:
            passages = courts.execute("select * from passage where eid=? and readable=1", (hearing["eid"],)).fetchall()
            if passages:
                # The very passage the text took from the ruling, otherwise the best one held.
                best = min(passages, key=lambda p: (letters(p["body"])[:60] not in whole, RANK.get(p["level"], 9), p["id"]))
                found.setdefault(("ruling", hearing["eid"]), {
                    "label": case_name(hearing), "link": best["url"], "text": best["body"], "basis": BASIS.get(best["level"], "ملخص"), "place": f"rulings/{hearing['eid']}", "note": None,
                })  # fmt: skip

    def read(node):
        if isinstance(node, dict):
            values = {re.sub("[^a-z]", "", k.lower()): str(v) for k, v in node.items() if isinstance(v, (str, int)) and not isinstance(v, bool)}
            law, number = values.get("lawname") or values.get("law"), values.get("articlenumber") or values.get("articleno")
            if law and number and (edition := titles.get(" ".join(law.split()))):
                add_article(edition, number)
            appeal, year = values.get("appealnumber") or values.get("caseno"), values.get("judicialyear") or values.get("year")
            if appeal and year and appeal.isdigit() and year.isdigit():
                court = values.get("court") or next((c for c in COURTS for v in values.values() if v.startswith(c + ":")), COURTS[0])
                add_ruling(court, appeal, year, (DAY.search(values.get("sessiondate") or values.get("date") or "") or [None])[0])
            for value in node.values():
                read(value)
        elif isinstance(node, list):
            for value in node:
                read(value)
        elif isinstance(node, str):
            if node.lstrip()[:1] in ("{", "["):
                try:
                    return read(json.loads(node))
                except ValueError:
                    pass
            prose(" ".join(unescape(re.sub("<[^>]*>", " ", node)).split()))

    def prose(line):
        hits = []
        for m in re.finditer(r"، المادة ([^()،«»\n]{1,40})", line):  # as the app writes a reference: the law's full title, then the article
            before = line[max(0, m.start() - 400) : m.start()]
            title = max((t for t in titles if before.endswith(t)), key=len, default=None)
            if title:
                hits.append((m.start(), add_article, (titles[title], m[1])))
                line = line[: m.start()] + " " * (m.end() - m.start()) + line[m.end() :]
        hits += [(at, add_article, (edition, article["item"])) for at, edition, article in cited_articles(laws, line, strict=True)]
        clean = normalize(line)
        for m in re.finditer(r"(?<![ء-ي])(?:ال)?(طعن|قضيه|نقض)\s*(?:رقم\s*)?\(?([0-9]{1,6})\)?\s*(?:لسنه|/)\s*([0-9]{1,2})(?![0-9])", clean):
            before, after = clean[max(0, m.start() - 60) : m.start()], clean[m.end() : m.end() + 40]
            named_courts = sorted((before.rfind(normalize(c)), c) for c in COURTS)
            court = named_courts[-1][1] if named_courts[-1][0] >= 0 else COURTS[2] if re.match(r"\s*ق\W{0,3}عليا", after) else COURTS[0]
            if m[1] == "قضيه" and court != COURTS[1]:
                continue  # the number of the client's own case
            hits.append((m.start(), add_ruling, (court, m[2], m[3], (DAY.search(after) or [None])[0])))
        for _, add, values in sorted(hits, key=lambda h: h[0]):
            add(*values)

    read(text)
    return list(found.values())[:60]


def answer(root_dir, request):
    if "cited" in request:
        return cited(root_dir, str(request["cited"])[:400_000])
    if request.get("every") == "rulings":
        return every_ruling(connect(root_dir / "rulings.db"), request)
    if request.get("every") == "laws":
        return every_law(connect(root_dir / "statutes.db"), request)
    if "ruling" in request:
        return ruling(connect(root_dir / "rulings.db"), int(request["ruling"]))
    statutes = connect(root_dir / "statutes.db")
    if request.get("shelf"):
        return shelf(statutes)
    if "law" in request:
        return law(statutes, request)
    text = str(request.get("find") or "")[:120]
    return laws(statutes, text) + rulings(connect(root_dir / "rulings.db"), text)


if __name__ == "__main__":
    print(json.dumps(answer(Path(sys.argv[1]), json.load(sys.stdin)), ensure_ascii=False))
