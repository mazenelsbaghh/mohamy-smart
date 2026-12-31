"""Read the articles a text cites by number and law. No model and no numpy, so the search box can use it as well."""

import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
from articles import DIGITS
from rag_words import normalize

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


def held_numbers(db, edition):
    """{one spelling of the number: id} for the articles of an edition, its own text before the text of an amendment."""
    held = {}
    for key, item in db.execute("select id,item from article where edition=? order by instr(item,'من النص المعد'), id", (edition,)):
        held.setdefault(same_number(item.split(" من النص المعد")[0]), key)
    return held


def named(db, text, as_of=None):
    """Articles the text asks for by number and law."""
    return [(e, hit) for _, e, hit in cited_articles(db, text)]


def cited_articles(db, text, strict=False):
    """[(place in the normalized text, edition, article)]. `strict` takes only a law that the number is directly joined to, and one edition of it."""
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
        if strict and not (re.match(r"[\s)]*(?:من|في|ب|طبق)", tail) and not re.search(r"[()]", before.lstrip(" )")) and (pair or len(before) <= 14)):
            continue
        if law and "لايح" in before:
            # «المادة 5 من اللائحة التنفيذية للقانون 151 لسنة 2020» is an article of the regulation, never of the law.
            rows = [e for e in rows if e["kind"] == "لائحة"] + db.execute("select * from edition where kind='لائحة' and parent=? and not (number=? and year=?)", ("/".join(law), *law)).fetchall()
        else:
            if rows and rows[0]["id"] == "crpc" and re.search("الجديد", tail):
                rows = db.execute("select * from edition where id='crpc2025'").fetchall()
        wanted = [same_number(n) for n in re.findall(NUMBER, m[1])]
        for e in (rows[:1] if strict else rows) if wanted else []:
            held = held_numbers(db, e["id"])
            wanted = [k for n in wanted for k in ([n] if n in held else [k for k in held if re.fullmatch(n + "[ا-ي]", k)] or [n])]  # 316 مكررا ثانيا is held as (ا) and (ب)
            for number in wanted:
                if number in held and not any(number == n and m.start() == at for n, at, *_ in found):
                    found.append((number, m.start(), wanted.index(number), e, db.execute("select * from article where id=?", (held[number],)).fetchone()))
    return [(at, e, hit) for _, at, _, e, hit in sorted(found, key=lambda f: f[1:3])]
