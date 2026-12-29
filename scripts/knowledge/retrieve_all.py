"""Local reader over every indexed ruling and every held statute article.

Same stdin/stdout contract as retrieve.py, no network and no case persistence.
Nothing is withheld for lack of a curated topic or date. Each source instead states what supports it
(level) and what the lawyer must check (note).
"""

import hashlib
import json
import re
import sqlite3
import sys
from datetime import date
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
from articles import DIGITS
from rag_vectors import Encoder
from rag_words import STOP, normalize, root, stem, terms
from retrieve import classify, guidance

LAWS, RULINGS = 6, 6
RULING_SEARCH, LINK, RECENT = (200, True, 0.0), 0.3, 0.3  # candidates, roots and closeness for rulings; weight of a cited article; weight of a later date
TOPIC, QUOTE_FLOOR = 0.5, 0.4  # for rulings: weight of the detected topic beside the question's own words; share of the replaced ruling's fit a checked quotation needs
SIGNED = 4  # most places for articles reached through the concept index
SIGNS = json.loads((HERE / "signposts.json").read_text(encoding="utf-8"))  # [what the text says, governing articles, unless it also says]
FLOOR = 0.5  # weaker matches than this share of the best one are left out
HOME = {
    "مدني": "civil cpc evidence real_estate_registration rent1977 rent1981 rent1996 rent1996_amend2025 rent2025 rent_juristic2022 commercial companies",
    "جنائي": "penal crpc narcotics weapons cyber child traffic money_laundering illicit_gain",
    "أسرة": "ps1920 ps1929 ps1985 ps2000 family_courts guardianship wills inheritance child",
    "عمالي": "labour social_insurance",
    "إداري": "council_state civil_service state_property mks-24137 public_contracts building",
    "تنفيذ": "cpc crpc",
}
CORE = {i for ids in HOME.values() for i in ids.split()}  # the codes most disputes turn on
NAMES = {
    "القانون المدني": "civil", "المدني": "civil", "قانون العقوبات": "penal", "العقوبات": "penal",
    "قانون المرافعات": "cpc", "المرافعات": "cpc", "قانون الاثبات": "evidence", "الاثبات": "evidence",
    "قانون الاجراءات الجناييه": "crpc", "الاجراءات الجناييه": "crpc", "اجراءات جناييه": "crpc",
    "قانون العمل": "labour", "قانون التجاره": "commercial", "قانون الشركات": "companies", "الدستور": "constitution",
    "قانون الطفل": "child", "قانون المرور": "traffic", "قانون البناء": "building", "قانون التحكيم": "arbitration",
    "قانون مكافحه المخدرات": "narcotics", "قانون المخدرات": "narcotics", "قانون مجلس الدوله": "council_state",
    "قانون الخدمه المدنيه": "civil_service", "قانون المحاماه": "lawyers", "قانون المواريث": "inheritance",
    "قانون الوصيه": "wills", "قانون السلطه القضاييه": "judiciary", "قانون حمايه المستهلك": "consumer",
    "قانون محاكم الاسره": "family_courts", "قانون التامينات": "social_insurance", "قانون الاستثمار": "investment",
    "قانون الاسلحه": "weapons", "قانون البنك المركزي": "banking", "قانون الشهر العقاري": "real_estate_registration",
}  # fmt: skip
SUPPORT = {
    "quote": "اقتباس قوبل بأسباب الحكم المنشورة",
    "reasons": "مقتطف من أسباب الحكم المنشورة لم تكتمل مراجعته",
    "official": "ملخص أو قاعدة منشورة وليست نص الأسباب",
    "book": "مقتطف من كتاب أو مجموعة أحكام",
}
CASSATION, CONSTITUTIONAL, ADMINISTRATIVE = "محكمة النقض", "المحكمة الدستورية العليا", "المحكمة الإدارية العليا"
KIND = {CASSATION: "نقض", CONSTITUTIONAL: "دستورية عليا", ADMINISTRATIVE: "إدارية عليا"}
MOST_CONSTITUTIONAL = 2  # they concern the validity of a provision, so they accompany the rulings on the dispute itself
OLD_RENT = {("49", "1977"), ("136", "1981"), ("6", "1997")}
ROUTINE = re.compile("حساب ختام|الحساب الختامي|ربط (?:ال)?(?:حساب|مواز)|موازنه|الترخيص لوزير|بالترخيص|فتح اعتماد|خطه التنميه")


def connect(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    return db


def focus(text):
    m = re.search(r'Defense Title:\s*([^\n]+)|["\'](?:defenseTitle|defense_title)["\']\s*:\s*"([^"]+)"', text, re.I)
    return next(v for v in m.groups() if v).strip() if m else ""


def queries(text, topics):
    """The defence itself, the detected topics, then evenly spread parts of the facts."""
    title = focus(text)
    body = " ".join(re.sub(r"Defense Title:.*", " ", text).split())
    parts = [body[i : i + 420] for i in range(0, len(body), 420)][:40]
    if len(parts) > 5:
        parts = [parts[round(i * (len(parts) - 1) / 4)] for i in range(5)]
    found = [(title, 3.0)] if title else []
    found += [(t[1], 1.5) for t in topics]
    found += [(p, 0.7 if title else 1.0) for p in parts if len(p) > 12]
    return found


# Everyday words of a client's story that say nothing about the law (normalized spelling).
CHAT = set(
    "عايز عايزه وعايز وعايزه عاوز عاوزه عشان علشان مش دلوقتي دلوقت كام ايه ليه ازاي بتاع بتاعه بتاعته بتاعتها اللي ده دي دول واحد واحده "
    "يعمل اعمل نعمل اكتر اقل كده برضه لسه بقي يبقي خالص موكلي موكلتي موكل عنده عندها عندي فيه فيها لها عليه عليها عنه عنها منه منها بعد قبل".split()
)
# What people say for a word the statutes use (keys in normalized spelling).
SAID = {
    "عربيه": "سيارة", "بعربيه": "بسيارة", "فلوس": "نقود", "جوزها": "زوجها", "جوزي": "زوجي", "مراته": "زوجته", "مراتي": "زوجتي",
    "خناقه": "مشاجرة", "اتفصل": "فصل", "اتفصلت": "فصل", "اتباعت": "بيعت", "اتباع": "بيع", "تتطلق": "التطليق", "اطلق": "التطليق",
    "بيضربها": "يضربها", "اتخبط": "أصيب", "اتشطبت": "شطبت", "شقه": "عقار", "خمستاشر": "خمس عشرة", "فيسبوك": "بطريق النشر",
}  # fmt: skip


def plain(text):
    """Search text only, never shown as a source: the client's everyday words turned to the statute's, the rest left as written."""
    return " ".join(SAID.get(normalize(w).strip("،.؟!()«»:؛\"'"), w) for w in text.split())


def rare_words(db, text, rooted, limit=9):
    """Rank words by rarity in the index instead of position in a long prompt. The statute index holds word roots."""
    words = []
    for w in dict.fromkeys((root(t) if rooted else t) for t in terms(text) if t not in STOP and stem(t) not in STOP and t not in CHAT and not t.isdigit()):
        if len(w) < 3 or w in STOP or w in CHAT:
            continue
        count = db.execute("select count(*) from (select 1 from words where words match ? limit 4000)", (f'"{w}"',)).fetchone()[0]
        if count:
            words.append((count, w))
        if len(words) >= 60:
            break
    return [w for _, w in sorted(words)[:limit]]


def rank(db, asked, vectors, limit=60, rooted=False, closeness=0.0):
    """Places in the meaning search and in the word search, added up. `closeness` adds weight for how near the meaning is."""
    score, near = {}, {}
    ids = np.fromiter((r[0] for r in db.execute("select id from vector order by id")), dtype=np.int64)
    blob = b"".join(r[0] for r in db.execute("select encoded from vector order by id"))
    matrix = np.frombuffer(blob, dtype=np.float16).reshape(len(ids), -1).astype(np.float32)
    for (text, weight), vec in zip(asked, vectors, strict=True):
        sims = matrix @ vec
        top = np.argpartition(-sims, min(limit, len(sims) - 1))[:limit]
        for place, i in enumerate(top[np.argsort(-sims[top])]):
            key = int(ids[i])
            score[key] = score.get(key, 0) + weight / (30 + place) + closeness * weight * max(0.0, float(sims[i]) - 0.8)
            near[key] = max(near.get(key, 0), float(sims[i]))
        words = rare_words(db, text, rooted)
        if words:
            match = " OR ".join(f'"{w}"' for w in words)
            for place, (key,) in enumerate(db.execute("select rowid from words where words match ? order by bm25(words) limit ?", (match, limit))):
                score[key] = score.get(key, 0) + weight / (30 + place)
    return score, near


def check(body, digest):
    if hashlib.sha256(body.encode()).hexdigest() != digest:
        raise ValueError("Changed text")


def timing(edition, as_of, item="", whole=1):
    """(usable automatically, note)"""
    notes = [edition["note"]] if edition["note"] else []
    usable = True
    if edition["starts"] and (as_of or date.today().isoformat()) < edition["starts"]:
        usable = False
        notes.insert(0, "لم يكن العمل به قد بدأ في " + (as_of or "تاريخ اليوم") + " (يبدأ " + edition["starts"] + ")")
    if edition["id"] == "labour" and item.isdigit() and 176 <= int(item) <= 187 and "2025-09-01" <= (as_of or date.today().isoformat()) < "2025-10-01":
        usable = False
        notes.insert(0, "بدأ العمل بهذه المادة في 1 أكتوبر 2025")
    if edition["ends"] and (as_of or date.today().isoformat()) >= edition["ends"]:
        usable = False
        notes.insert(0, "انتهى العمل به في " + edition["ends"])
    if edition["status"] == "ملغي" and not (as_of and edition["ends"] and as_of < edition["ends"]):
        usable = False
        notes.insert(0, "قانون ملغي، يُستعمل فقط لواقعة خضعت له")
    if edition["status"] == "غير محدد":
        notes.append("حالة السريان غير محددة في المصدر")
    if whole == 2:
        notes.append("نص المادة هنا مقطوع، أكمله من الأصل")
    if whole == 4:
        usable = False
        notes.insert(0, "مادة ملغاة، تُستعمل فقط لواقعة خضعت لها")
    if whole == 5:
        usable = False
        notes.insert(0, "نص سابق قبل التعديل، يُستعمل فقط لواقعة خضعت له")
    if whole == 3:
        notes.append("من الجداول الملحقة بالقانون، راجع آخر تعديل لها")
    if edition["method"] == "نقل من الصورة":
        notes.append("النص منقول من صورة الجريدة الرسمية، قابله بالأصل قبل الإيداع")
    elif edition["method"] != "نص":
        notes.append("النص من قراءة آلية لنسخة مصورة، قابله بالأصل قبل الإيداع")
    return usable, "، ".join(dict.fromkeys(notes))


# An article number in normalized text, with what follows it: 98, 102 (ا), 98 (ا) مكررا, 38 مكررا 2, 316 مكررا ثانيا. A lone و joins two numbers, so it counts only in brackets.
LETTER = r"(?:\(\s*[ا-ي]\s*\)|/\s*[ا-ي](?![ء-ي])|[ابجدهزحط](?![ء-ي]))"
AGAIN = rf"مكرر[اه]?(?![ء-ي])(?:\s*(?:{LETTER}|\(\s*[0-9]{{1,2}}\s*\)|/?\s*[0-9]{{1,2}}(?![0-9])|(?:ثاني|ثالث|رابع|خامس|اول)ا?(?![ء-ي])))?"
NUMBER = rf"[0-9]+(?:\s*{LETTER})?(?:\s*\(?\s*{AGAIN})?"


def same_number(item):
    """One spelling for «78 ثالثاً» and «78 ثالثة», «6 مكررًا» and «6 مكرر», «102 (أ)» and «102 أ»."""
    words = re.sub(r"[\u064b-\u0652]", "", item.translate(DIGITS)).translate(str.maketrans("أإآى", "اااي"))
    words = re.sub(r"مكرر[اه]?(?![ء-ي])", "مكرر", words)  # by whole words: «6 مكرر أ» is not «6 مكررا»
    words = re.sub(r"(اول|ثاني|ثالث|رابع|خامس)[اةه]?(?![ء-ي])", r"\1", words)
    return re.sub(r"[^ء-ي0-9]", "", words)


def named(db, text, as_of):
    """Articles the text asks for by number and law."""
    clean = normalize(text)
    found = []
    for m in re.finditer(rf"(?:الماده|ماده|المادتين|المادتان|المواد)\s*(?:رقم\s*)?\(?\s*({NUMBER}(?:\s*(?:و|،|,|-)\s*{NUMBER})*)\s*\)?", clean):
        tail = clean[m.end() : m.end() + 95]
        cut = re.search(r"الماده|المواد|المادتين|[.؛\n]", tail)
        tail = tail[: cut.start()] if cut else tail
        pair = re.search(r"([0-9]{1,4})\s*(?:لسنه|/)\s*((?:18|19|20)[0-9]{2})", tail)
        if pair:
            law, before = pair.groups(), tail[: pair.start()]
            rows = db.execute("select * from edition where number=? and year=? order by kind<>'قانون', origin<>'ميزان'", law).fetchall()
        else:
            hits = [(tail.find(n), -len(n), i) for n, i in NAMES.items() if n in tail]
            rows = db.execute("select * from edition where id=?", (min(hits)[2],)).fetchall() if hits else []
            law, before = (rows[0]["number"], rows[0]["year"]) if rows else None, tail[: min(hits)[0] + 1] if hits else ""
        if law and "لايح" in before:
            # «المادة 5 من اللائحة التنفيذية للقانون 151 لسنة 2020» is an article of the regulation, never of the law.
            rows = [e for e in rows if e["kind"] == "لائحة"] + db.execute("select * from edition where kind='لائحة' and parent=? and not (number=? and year=?)", ("/".join(law), *law)).fetchall()
        else:
            if rows and rows[0]["id"] == "crpc" and re.search("الجديد", tail):
                rows = db.execute("select * from edition where id='crpc2025'").fetchall()
        wanted = [same_number(n) for n in re.findall(NUMBER, m[1])]
        for e in rows if wanted else []:
            held = {}
            for key, item in db.execute("select id,item from article where edition=? order by instr(item,'من النص المعد'), id", (e["id"],)):
                held.setdefault(same_number(item.split(" من النص المعد")[0]), key)
            wanted = [k for n in wanted for k in ([n] if n in held else [k for k in held if re.fullmatch(n + "[ا-ي]", k)] or [n])]  # 316 مكررا ثانيا is held as (ا) and (ب)
            for number in wanted:
                if number in held and not any(number == n and m.start() == at for n, at, *_ in found):
                    found.append((number, m.start(), wanted.index(number), e, db.execute("select * from article where id=?", (held[number],)).fetchone()))
    return [(e, hit) for _, _, _, e, hit in sorted(found, key=lambda f: f[1:3])]


def signposted(db, text):
    """Articles that govern a concept the text names, the defence's own title first, one article of each concept in turn."""
    clean, title = normalize(text), normalize(focus(text))
    found = []
    for says, articles, *unless in SIGNS:
        m = re.search(says, clean)
        if m and not (unless and re.search(unless[0], clean)):
            found.append((not (title and re.search(says, title)), m.end(), articles))
    found.sort(key=lambda f: f[:2])
    for turn in range(max((len(f[2]) for f in found), default=0)):
        for _, _, articles in found:
            if turn < len(articles):
                edition, item = articles[turn].split(":", 1)
                e = db.execute("select * from edition where id=?", (edition,)).fetchone()
                a = db.execute("select * from article where edition=? and item=?", (edition, item)).fetchone()
                if e and a:
                    yield e, a


def law_source(edition, article, as_of, note):
    check(article["body"], article["digest"])
    return {
        "id": "L" + str(article["id"]),
        "kind": "تشريع",
        "title": edition["title"],
        "link": article["link"],
        "body": article["body"],
        "number": article["item"],
        "level": "article" if article["whole"] in (1, 2) else "fragment",
        "note": note,
    }


def rent_articles(text, editions):
    """Articles of the August 2025 rent laws that a lease dispute must be read with: [(edition, item)]."""
    t = normalize(text)
    if not re.search("ايجار|مستاجر|موجر", t) or re.search("زراع|اطيان|تاجير تمويلي", t):
        return []
    evict = re.search("اخلاء|طرد|مغلق|انهاء|انتهاء|انته|امتد|يمتلك|رد العين|تسليم العين", t)
    old = re.search(r"ايجار(?:ات)?\s+(?:ال)?قديم|امتداد|امتد |(?:49\s*(?:لسنه|/)\s*1977)|(?:136\s*(?:لسنه|/)\s*1981)|(?:موجر|ايجار|عقد)[^.\n]{0,60}(?<![0-9])(?:19[4-8][0-9]|199[0-5])(?![0-9])", t)
    if not old and not any(e in OLD_RENT for e in editions):
        return [("rent1996_amend2025", "—")] if evict else []
    found = [("rent2025", "2")]
    if evict:
        found.append(("rent2025", "7"))
    if re.search("زياد|القيمه الايجاريه|الاجره|اجره", t):
        found += [("rent2025", "5" if re.search("محل|تجاري|غير السكن|لغير غرض السكن|عياده|مكتب", t) else "4"), ("rent2025", "6")]
    if not old and evict:
        found.append(("rent1996_amend2025", "—"))
    return found


def struck_down(db, laws, chosen, warnings):
    """Tell the lawyer when a chosen article was, in some part, declared unconstitutional."""
    for s in chosen:
        law = laws.execute("select e.number,e.year from article a join edition e on e.id=a.edition where a.id=?", (int(s["id"][1:]),)).fetchone()
        rows = db.execute("select h.* from struck s join hearing h on h.eid=s.eid where s.number=? and s.year=? and s.item=? order by h.day desc limit 2", (law["number"], law["year"], s["number"])).fetchall()
        for h in rows:
            warnings.append(f"{s['title']}، المادة {s['number']}: قضت المحكمة الدستورية العليا في القضية رقم {h['appeal']} لسنة {h['year']} ق بجلسة {h['day']} بعدم دستورية حكم فيها. راجع منطوق الحكم ونطاقه وأي تعديل لاحق للنص.")


def with_new_rent_law(db, text, chosen, asked_for, as_of):
    """Lease answers always carry the 2025 rent laws once in force; the weakest search results make room for them."""
    find = "select e.* from edition e join article a on a.edition=e.id where a.id=?"
    held = {(e["number"], e["year"]) for e in (db.execute(find, (i,)).fetchone() for i in chosen)}
    extra = {}
    for edition, item in rent_articles(text, held):
        e = db.execute("select * from edition where id=?", (edition,)).fetchone()
        a = db.execute("select * from article where edition=? and item=?", (edition, item)).fetchone()
        if e and a and timing(e, as_of)[0]:
            extra[a["id"]] = law_source(e, a, as_of, timing(e, as_of, item, a["whole"])[1])
    new = [k for k in extra if k not in chosen]
    for key in [k for k in reversed(chosen) if k not in asked_for and k not in extra][: max(0, len(chosen) + len(new) - LAWS)]:
        del chosen[key]
    for key in new:
        if len(chosen) < LAWS:
            chosen[key] = extra[key]


def statutes(db, text, branch, asked, vectors, as_of, warnings):
    chosen = {}
    for edition, article in named(db, text, as_of)[:LAWS]:
        chosen[article["id"]] = law_source(edition, article, as_of, timing(edition, as_of, article["item"], article["whole"])[1])
    cited = set(chosen)
    for edition, article in signposted(db, text):
        usable, note = timing(edition, as_of, article["item"], article["whole"])
        if usable and article["id"] not in chosen and len(chosen) < LAWS and sum(k not in cited for k in chosen) < SIGNED:
            chosen[article["id"]] = law_source(edition, article, as_of, note)
    asked_for = set(chosen)
    score, near = rank(db, asked, vectors, 200, True, 1.0)
    home = set(HOME.get(branch, "").split())
    usable = []
    for key, value in score.items():
        a = db.execute("select * from article where id=?", (key,)).fetchone()
        e = db.execute("select * from edition where id=?", (a["edition"],)).fetchone()
        fit, note = timing(e, as_of, a["item"], a["whole"])
        if fit and not ROUTINE.search(normalize(e["title"])) and 40 < len(a["body"]) < 6000:
            usable.append((key, value, e, a, note))
    # A law that holds several of the nearest articles is the law of the question; a lone article of another law is usually a chance likeness.
    share = {}
    for place, (key, _, e, _, _) in enumerate(sorted((u for u in usable if u[0] in near), key=lambda u: -near[u[0]])[:20]):
        share[e["id"]] = share.get(e["id"], 0) + 1 / (5 + place)
    whole = sum(share.values()) or 1
    ranked = []
    for key, value, e, a, note in usable:
        if not a["whole"]:
            value *= 0.8
            note = "، ".join(filter(None, [note, "مقطع لم تنفصل مواده، حدد رقم المادة من الأصل"]))
        value *= 1.9 if e["id"] in home else 1.3 if e["id"] in CORE else 1.0 if e["origin"] == "ميزان" else 0.5
        if near.get(key, 0) < 0.8:
            value *= 0.5
        value *= 1 + share.get(e["id"], 0) / whole
        ranked.append((value, e, a, note))
    ranked.sort(key=lambda r: -r[0])
    seen = {(normalize(s["body"])[:120]) for s in chosen.values()}
    for value, e, a, note in ranked:
        if len(chosen) >= LAWS or value < ranked[0][0] * FLOOR:
            break
        sign = normalize(a["body"])[:120]
        if a["id"] not in chosen and sign not in seen:
            seen.add(sign)
            chosen[a["id"]] = law_source(e, a, as_of, note)
    with_new_rent_law(db, text, chosen, asked_for, as_of)
    if chosen and not as_of:
        warnings.append("لم يُحدد تاريخ تطبيق القانون، فروجعت الحالة على تاريخ اليوم. تحقق من النص الساري وقت الواقعة.")
    grouped = {}
    for s in chosen.values():
        if s["note"]:
            grouped.setdefault((s["title"], s["note"]), []).append(s["number"])
    for (title, note), items in grouped.items():
        warnings.append(f"{title}، {'' if items[0].startswith('مقطع') else 'المادة ' if len(items) == 1 else 'المواد '}{'، '.join(items)}: {note}.")
    return list(chosen.values())


def words_of(body):
    return {stem(w) for w in terms(body) if w not in STOP}


def precedents(db, text, branch, asked, vectors, warnings, articles=()):
    chosen = {}

    def add(row):
        check(row["body"], row["sha"])
        chosen[row["eid"]] = {
            "id": "Q" + str(row["id"]),
            "kind": KIND[row["court"]],
            "court": row["court"],
            "title": row["title"],
            "link": row["url"],
            "proof": row["support"] or None,
            "body": row["body"],
            "number": str(row["appeal"]),
            "year": str(row["year"]),
            "day": row["day"],
            "branch": row["kind"] if row["court"] == CONSTITUTIONAL else row["branch"] or "",
            "level": row["level"],
            "note": SUPPORT[row["level"]],
        }

    join = "select p.*,h.appeal,h.year,h.day,h.branch,h.court,h.kind from passage p join hearing h on h.eid=p.eid where "
    clean = normalize(text)
    for m in list(re.finditer(r"(?:الطعن|طعن|نقض|القضيه|الدعوي)\s*(?:رقم\s*)?\(?([0-9]+)\)?\s*(?:لسنه|سنه|/)\s*([0-9]{1,2})(?![0-9])", clean))[:RULINGS]:
        around = clean[max(0, m.start() - 60) : m.end() + 45]
        court = CONSTITUTIONAL if re.search("دستوري", around) else ADMINISTRATIVE if re.search(r"اداريه عليا|الاداريه العليا|(?<![ء-ي])ق\W{0,3}عليا", around) else CASSATION
        if m[0].startswith(("القضيه", "الدعوي")) and court != CONSTITUTIONAL:
            continue  # the number of the client's own case
        for row in db.execute(join + "h.appeal=? and h.year=? and h.court=? order by p.id limit 3", (*m.groups(), court)):
            if row["eid"] not in chosen:
                add(row)
    asked_for = set(chosen)
    # The topic names the whole field ("قرار إداري"); rulings must answer the question, so its own words weigh more.
    score, near = rank(db, [(q, w * TOPIC if w == 1.5 else w) for q, w in asked], vectors, *RULING_SEARCH)
    cited = [re.compile(rf"(?:الماده|المادتين|المواد|(?<![ء-ي])م)\W{{0,3}}(?:[0-9]+\W{{1,4}})*{re.escape(n)}(?![0-9])") for n in articles]
    family = {"مدني": {"مدني", "مدني وتجاري", "إيجارات", "الهيئتان مجتمعتان"}, "جنائي": {"جنائي", "الهيئتان مجتمعتان"}}
    allowed = family.get(branch) or (family["مدني"] if branch in ("عمالي", "أسرة", "تنفيذ") else None)
    about_validity = re.search("دستوري", focus(text) and normalize(focus(text)) or clean)
    bonus = {"quote": 1.3, "reasons": 1.1, "official": 1.1, "book": 0.9}
    ranked, fit = [], {}
    for key, value in score.items():
        row = db.execute(join + "p.id=?", (key,)).fetchone()
        court = row["court"]
        if not row["readable"] or (court == CASSATION and allowed and row["branch"] and row["branch"] not in allowed):
            continue
        if court == ADMINISTRATIVE and branch not in ("إداري", "عام"):
            continue
        # The administrative courts follow the Supreme Administrative Court, not cassation.
        value *= (1.4 if about_validity else 0.85) if court == CONSTITUTIONAL else 0.5 if court == CASSATION and branch == "إداري" else 1
        value *= bonus[row["level"]] * (1 if near.get(key, 0) >= 0.8 else 0.5) * (1 if row["branch"] or court != CASSATION else 0.8)
        if cited and any(c.search(normalize(row["body"])) for c in cited):
            value *= 1 + LINK  # the ruling applies an article the question turns on
        year = int((row["day"] or "1970")[:4])
        fit[key] = value  # how well it answers, before its date is weighed
        value *= 1 + RECENT * max(-1.0, min(1.0, (year - 1975) / 40))
        ranked.append((value, key, row))
    best = max((r[0] for r in ranked), default=0)
    shown = {eid: words_of(s["body"]) for eid, s in chosen.items()}
    placed = {}
    for value, _, row in sorted(ranked, key=lambda r: (-r[0], r[1])):
        if len(chosen) >= RULINGS or value < best * FLOOR:
            break
        full = not about_validity and row["court"] == CONSTITUTIONAL and sum(s["court"] == CONSTITUTIONAL for s in chosen.values()) >= MOST_CONSTITUTIONAL
        words = words_of(row["body"])
        # The same principle repeated in sister rulings should not take every place.
        repeated = any(len(words & w) > 0.7 * min(len(words), len(w)) for w in shown.values())
        if row["eid"] not in chosen and not full and not repeated:
            add(row)
            placed[row["eid"]] = fit[_]
            shown[row["eid"]] = words
    # A quotation checked against the reasons is worth more than a stronger match that is only a summary.
    # It takes the last place when it answers nearly as well as the ruling it replaces.
    if not any(s["level"] == "quote" for s in chosen.values()):
        last = next((e for e in reversed(chosen) if e not in asked_for), None) if len(chosen) >= RULINGS else None
        bar = QUOTE_FLOOR * (placed.get(last, 0) if last else FLOOR * max(fit.values(), default=0))
        checked = next((r for _, k, r in sorted(ranked, key=lambda r: -fit[r[1]]) if fit[k] >= bar and r["level"] == "quote"), None)
        if checked and (last or len(chosen) < RULINGS):
            chosen.pop(last, None)
            add(checked)
    if any(s["court"] == CASSATION for s in chosen.values()) and branch == "عمالي":
        warnings.append("أغلب أحكام النقض العمالية طبقت قوانين عمل سابقة. قارن الحكم بالنص المقابل في القانون الواجب التطبيق.")
    if any(s["court"] == CASSATION and s["branch"] != "جنائي" and (s["day"] or "9") < "1949-10-15" for s in chosen.values()):
        warnings.append("بعض أحكام النقض المرفقة صدرت قبل العمل بالقانون المدني الحالي في 15 أكتوبر 1949 وطبقت القانون السابق. تحقق من بقاء القاعدة في النص الحالي.")
    if any(s["level"] != "quote" for s in chosen.values()):
        warnings.append("بعض الأحكام مرفقة كمفاد منشور وليست اقتباسًا مقابلًا بالأصل. راجع نص الحكم قبل نسبته للمحكمة حرفيًا.")
    return list(chosen.values())


def retrieve(root, request):
    text, warnings = request["text"], []
    as_of = request.get("asOf")
    if as_of:
        try:
            if date.fromisoformat(as_of).isoformat() != as_of:
                raise ValueError()
        except (TypeError, ValueError):
            warnings.append("تاريخ التطبيق غير صالح، فروجعت الحالة على تاريخ اليوم.")
            as_of = None
    branch, topics, mixed = classify(text, request["step"])
    if mixed:
        warnings.append("تداخلت فروع النزاع، فشمل البحث كل الفروع. تحقق من انطباق كل سند.")
    asked = [(plain(q), w) for q, w in queries(text, topics) or [(text[:400] or "قانون", 1.0)]]
    vectors = Encoder(root / "model").encode(["query: " + q for q, _ in asked])
    laws, rulings = connect(root / "statutes.db"), connect(root / "rulings.db")
    try:
        sources = statutes(laws, text, branch, asked, vectors, as_of, warnings)
        struck_down(rulings, laws, [s for s in sources if s["level"] == "article"], warnings)
        sources += precedents(rulings, text, branch, asked, vectors, warnings, [s["number"].split()[0] for s in sources if s["level"] == "article" and s["number"].split()[0].isdigit() and len(s["number"].split()[0]) > 1][:4])
    finally:
        laws.close()
        rulings.close()
    if re.search(r"الاجراءات الجناييه|قانون\s*(?:رقم\s*)?174\s*لسنه\s*2025", normalize(text)):
        warnings.append("أرجأ القانون ١٦٠ لسنة ٢٠٢٦ بدء العمل بقانون الإجراءات الجنائية الجديد إلى ١ أكتوبر ٢٠٢٧. راجع تاريخ الإجراء والأحكام الانتقالية.")
    if not sources:
        warnings.append("لم يُسترجع سند مطابق بما يكفي. راجع الأصل قبل إضافة إحالة.")
    return {"branch": branch, "cards": guidance(branch, topics), "sources": sources, "warnings": list(dict.fromkeys(warnings))}


if __name__ == "__main__":
    print(json.dumps(retrieve(Path(sys.argv[1]), json.load(sys.stdin)), ensure_ascii=False))
