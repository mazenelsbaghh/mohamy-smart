"""Rulings added after the first cassation library: the Supreme Constitutional Court, the Supreme Administrative Court,
and cassation rulings the first library lacks. Every source is read as published; nothing is rewritten.

rulings(root) yields one record per ruling, best source first. passages(record) picks the statements of law in its reasons.
"""

import json
import re
import sqlite3
import sys
import zlib
from pathlib import Path

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
from articles import DIGITS, tidy
from principle_rules import CHECK, RULE, SPECIFIC, SUMMARY, classify
from rag_rules import contextual_risk
from sources import MONTHS, normal
from web_pages import page

CASSATION, CONSTITUTIONAL, ADMINISTRATIVE = "محكمة النقض", "المحكمة الدستورية العليا", "المحكمة الإدارية العليا"
BLOCKS = {"p", "div", "br", "h1", "h2", "h3", "h4", "li", "tr", "hr", "table", "blockquote", "center"}
CASE = re.compile(r"(?:قضائي[ةه]|ق|عليا)\s*[.،]?\s*[\"“”«»'(]+\s*(دستوري[ةه]|منازع[ةه] تنفيذ|تنازع|طلبات (?:ال)?أعضاء|طلبات أعضاء|تفسير|طلب تفسير)")
UNITS = "الاول الثاني الثالث الرابع الخامس السادس السابع الثامن التاسع العاشر".split()
FACTS = re.compile(r"تتحصل|تخلص|الوقائع|عناصر (?:هذه )?(?:المنازعة|النزاع)|مبن[ىي] الطعن|أسباب الطعن|أقام(?:ت)? |ينع[ىي]|نع[ىي] |أوضاعه|أوضاعها الشكلية|استوف[ىي]|يطلب")
VOLUME = re.compile(r"(?:مكتب فني|أحكام النقض|توحيد)\s*.*$")
REASONS = re.compile(r"(?<![ء-ي])(?:المحكم[ةه]\s*[\"”“:.\-–ـ]*\s*)?بعد\s+(?:الاطلاع|الإطلاع|مطالعة|سماع)\s*(?:على|علي|الأوراق|الإيضاحات|المرافعة)?|(?<![ء-ي])المحكم[ةه]\s*[\"”“:.\-–ـ]*\s*\n?\s*(?:من )?و?حيث")
CLOSE = re.compile(r"(?:فلهذه|لهذه|ولهذه)\s+الأسباب|\n\s*لذلك\s*[:.\-]*\s*\n|\n\s*فلذلك")
VERDICT = re.compile(r"(?:حكمت|قررت|قضت)\s+المحكم[ةه][^\n]{10,1500}")
START = re.compile(
    r"(?<![ء-ي])(?:و?حيث\s+[إا]ن\s+|و?من\s+حيث\s+[إا]ن\s+|و?لما\s+كان\s+|و?كان\s+|و?ذلك\s+[أا]ن\s+)?(?:من\s+المقرر|المقرر\s+(?:في|فى|ـ|-|–|وعلى|وفق|أن)|من\s+المستقر|المستقر\s+علي[هة]|الأصل\s+(?:أن|في|فى|العام)(?![ء-ي])|الأصل\s*[-–]|"
    r"مفاد\s+(?:نص|ما|ذلك|هذا|هذه)|مؤد[ىي]\s+(?:نص|ما|ذلك)|قضاء\s+هذه\s+المحكم[ةه]|قضاء\s+المحكم[ةه]\s+الإداري[ةه]|قضاء\s+النقض|جر[ىي]\s+قضاء|استقر\s+قضاء|المشرع\s+(?:قد\s+)?(?:[أا]وجب|رسم|حدد|حظر|[أا]جاز|اشترط|جعل|خول|ناط)|"
    r"مناط\s+|العبرة\s+(?:في|فى|ب)|من\s+المعلوم|المحكم[ةه]\s+الدستوري[ةه]\s+العليا\s+قد\s+قضت|الدستور\s+(?:قد\s+)?(?:كفل|نص|حرص|جعل|عهد))"
)
PORTAL, LAWEG, ALDHSHAN, BLOG = "بوابة المحكمة الدستورية العليا", "بوابة مصر للقانون والقضاء", "الدهشان للقوانين", "مدونة رواق الجمل"
OFFICE = "المكتب الفني لمجلس الدولة"  # the collections the Council of State publishes itself


def text_of(html, select=None):
    """Plain text with one line per block. Wrapped source lines and split inline tags are joined."""
    soup = BeautifulSoup(html, "lxml")
    node = (soup.select_one(select) if select else None) or soup.body or soup
    for x in node.select("script,style"):
        x.decompose()
    for s in node.find_all(string=True):
        s.replace_with(re.sub(r"\s+", " ", s))
    for e in node.find_all(True):
        if e.name in BLOCKS:
            e.insert_before("\n")
            e.append("\n")
    text = tidy(node.get_text(""))
    return re.sub(r" *\n[ \n]*", "\n", text).strip()


def iso(day, month, year):
    day, month, year = int(day), int(month), int(year)
    return f"{year}-{month:02}-{day:02}" if 1 <= day <= 31 and 1 <= month <= 12 and 1925 <= year <= 2026 else ""


def day_word(words):
    """1 to 31 from an ordinal such as «الثالث والعشرين»."""
    total = 0
    for w in words.split():
        w = re.sub(r"^وال", "ال", w)
        if w in ("الحادي", "الواحد"):
            total += 1
        elif w in UNITS:
            total += UNITS.index(w) + 1
        elif w == "عشر":
            total += 10
        elif w in ("العشرين", "العشرون"):
            total += 20
        elif w in ("الثلاثين", "الثلاثون"):
            total += 30
        else:
            return 0
    return total


def session(text):
    """The date in the ruling's own heading, in figures or in words."""
    head = normal(text[:1800])
    months = "|".join(MONTHS)
    m = re.search(r"(?:جلس[ةه]|المنعقده?)[^\n]{0,45}?(?:(\d{1,2})|((?:ال[ء-ي]+)(?: عشر| وال[ء-ي]+)?))\s+(?:من\s+)?(?:شهر\s+)?(" + months + r")\s*(?:ل?سن[ةه]\s*)?(\d{4})", head)
    if m:
        return iso(m[1] or day_word(m[2]), MONTHS.index(m[3]) + 1, m[4])
    m = re.search(r"جلس[ةه]\s*(?:[^\d\n]{0,25})(\d{1,2})\s*/\s*(\d{1,2})\s*/\s*(\d{4})", head)
    return iso(*m.groups()) if m else ""


def case_kind(text):
    m = CASE.search(text)
    kind = m[1].replace("ه", "ة") if m and m[1].startswith("دستور") else m[1] if m else "دستورية"
    return "طلبات أعضاء" if kind.startswith("طلبات") else "تفسير" if "تفسير" in kind else kind


def record(court, number, year, day, text, source, url, title="", branch=None, labels="", kind=""):
    return dict(court=court, number=int(number), year=int(year), day=day, text=text, source=source, url=url, title=title, branch=branch, labels=labels, kind=kind)


def portal(root):
    folder = root / "constitutional"
    for f in sorted(folder.glob("list-*.json")):
        for r in json.loads(f.read_text()):
            path = folder / f"{r['ruleId']}.html"
            m = re.search(r"(?:الدعوى|الطلب|القضية)?\s*(\d+)\s*لسنة\s*(\d+)\s*-\s*([^-]+)", r["caseInfo"] or "")
            if not m:
                continue
            text = text_of(path.read_bytes()) if path.exists() else ""
            if len(text) > 400:
                yield record(CONSTITUTIONAL, m[1], m[2], r["ruleDate"][:10], text, PORTAL, "https://www.sccourt.gov.eg/", "نص الحكم من بوابة المحكمة", None, " ".join((r["subject"] or "").split()), portal_kind(m[3]))


def portal_verdicts(root):
    """The operative part as the court's search page shows it, for rulings whose text no source holds."""
    for f in sorted((root / "constitutional").glob("list-*.json")):
        for r in json.loads(f.read_text()):
            m = re.search(r"(\d+)\s*لسنة\s*(\d+)\s*-\s*([^-]+)", r["caseInfo"] or "")
            verdict = " ".join(tidy(BeautifulSoup(r["ruleWarding"] or "", "lxml").get_text(" ")).split())
            if m and len(verdict) > 20:
                asked = " ".join((r["requests"] or "").split())
                text = (f"موضوع الدعوى: {asked}\n" if len(asked) > 10 else "") + "منطوق الحكم: " + verdict
                made = record(CONSTITUTIONAL, m[1], m[2], r["ruleDate"][:10], text, PORTAL, "https://www.sccourt.gov.eg/", "منطوق الحكم من بوابة المحكمة", None, " ".join((r["subject"] or "").split()), portal_kind(m[3]))
                yield made | {"verdict_only": True}


def portal_kind(name):
    """The court's own case type, in the words the other sources use."""
    name = " ".join(name.split())
    return "تفسير" if "تفسير" in name else "طلبات أعضاء" if name.startswith("طلبات") else name


def laweg(root, name):
    folder = root / "laweg" / name
    court = CONSTITUTIONAL if name == "constitutional" else ADMINISTRATIVE
    for f in sorted(folder.glob("index-*.json")):
        for jid, title in json.loads(f.read_text()):
            path = folder / f"{jid}.html"
            m = re.search(r"رقم\s*(\d+).*?لسنة\s*(\d+)\s*ق\s*(?:\((.*)\))?", title.translate(DIGITS))
            if not path.exists() or not m:
                continue
            raw = path.read_text(errors="ignore")
            url = raw.split("-->")[0].replace("<!--", "").strip()
            text = text_of(raw.split("-->", 1)[1])
            volume = re.search(r"السنة\s*([^\n]{3,60}?)\s*[-–ـ]*\s*(?:العدد|الجزء)[^\n]{0,80}|صـ?\s*\d+", text[:500])
            label = "مجموعة المكتب الفني" + (f"، {' '.join(volume[0].split())}" if volume and court == ADMINISTRATIVE else "") if "المكتب الفني" in text[:300] else "الجريدة الرسمية" if "الجريدة الرسمية" in text[:200] else "نص الحكم المنشور"
            yield record(court, m[1], m[2], session(text), text, LAWEG, url, label, None, m[3] or "", case_kind(text[:1800]) if court == CONSTITUTIONAL else "")


def aldhshan(root):
    for r in json.loads((root / "administrative-list.json").read_text()):
        path = page(root, "administrative", r["url"])
        m = re.search(r"رقم\s*(\d+)\s*لسنة\s*(\d+)\s*بتاريخ\s*(\d+)-(\d+)-(\d+)", r["title"].translate(DIGITS))
        if path.exists() and m:
            text = text_of(path.read_bytes(), ".post-body")
            text = text[max(0, text.find("نص الحكم")) :]
            yield record(ADMINISTRATIVE, m[1], m[2], iso(m[3], m[4], m[5]), text, ALDHSHAN, r["url"], "نص الحكم المنشور")


def office(root):
    """Rulings read from the Council of State's own collections by esc_texts.py."""
    path = root / "esc-rulings.json"
    for r in json.loads(path.read_text()) if path.exists() else []:
        yield record(ADMINISTRATIVE, r["number"], r["year"], r["day"], r["text"], OFFICE, r["url"], r["title"])


def blog(root):
    if not (root / "blog.db").exists():
        return
    db = sqlite3.connect((root / "blog.db").resolve().as_uri() + "?mode=ro", uri=True)
    names = {"النقض": CASSATION, "الدستورية العليا": CONSTITUTIONAL, "الإدارية العليا": ADMINISTRATIVE}
    for r in json.loads((root / "blog-list.json").read_text()):
        row = db.execute("select body from post where id=?", (r["post"],)).fetchone()
        if not row:
            continue
        court = names[r["court"]]
        text = text_of(zlib.decompress(row[0]).decode())
        head = text[:700]
        if re.search(r"(?:^|\n)\s*محكمة القضاء الإداري", head):
            continue  # a court of first instance, not one of the three whose rulings are held
        # The post's title does not always name the court; the bench does.
        if re.search(r"(?:^|\n)\s*مجلس الدولة\s*\n|رئيس مجلس الدولة", head):
            court = ADMINISTRATIVE
        elif re.search(r"(?:^|\n)\s*المحكمة الدستورية العليا\s*\n", head):
            court = CONSTITUTIONAL
        volume = VOLUME.search(r["title"])
        kind = case_kind(r["title"] + " " + text[:1500]) if court == CONSTITUTIONAL else ""
        yield record(court, r["number"], r["year"], r["day"], text, BLOG, r["url"], " ".join(volume[0].split()) if volume else "نص الحكم المنشور", (r["branch"] or chamber(text)) if court == CASSATION else None, "", kind)


def chamber(text):
    head = normal(text[:900])
    if re.search("الدائرة الجنائية|دائرة الجنائية|النيابة العامة ضد", head) or re.search("محكمة (?:جنايات|الجنايات|جنح)|اتهمت النيابة", normal(text[:6000])):
        return "جنائي"
    return "مدني" if re.search("الدائرة (?:المدنية|التجارية|العمالية)|دائرة (?:الاحوال|العمالية|الايجارات)|محكمة استئناف|الدعوي رقم", normal(text[:6000])) else None


def rulings(root, held):
    """One text per ruling. `held` lists the cassation rulings the first library already covers."""
    seen = set()
    for source in (portal(root), laweg(root, "constitutional"), laweg(root, "administrative"), office(root), aldhshan(root), blog(root), portal_verdicts(root)):
        for r in source:
            if not r["day"] or (len(r["text"]) < 300 and "verdict_only" not in r) or (r["court"] == CASSATION and (r["number"], r["year"]) in held):
                continue
            # The same number can belong to a constitutional case and to a conflict of jurisdiction in one year.
            key = (r["court"], r["number"], r["year"], r["kind"])
            if key in seen or (r["court"] == CASSATION and (*key, r["day"]) in seen):
                continue
            seen.add(key if r["court"] != CASSATION else (*key, r["day"]))
            yield r


def reasons(text):
    """(start, end) of the court's reasons, or None when the text has no recognisable reasons."""
    m = REASONS.search(text)
    if not m:
        return None
    end = None
    for end in CLOSE.finditer(text, m.end()):
        pass
    stop = end.start() if end else len(text)
    return (m.end(), stop) if stop - m.end() > 150 else None


def opening(text, at, floor):
    """Take in the words that lead to the statement, such as «وحيث إن المقرر في قضاء هذه المحكمة», back to the end of the last sentence."""
    before = text[max(floor, at - 140) : at]
    cut = max(before.rfind(x) for x in ("\n", ". ", "؛"))
    if cut < 0:
        return at
    lead = before[cut + 1 :]
    return at - len(lead.lstrip())


def bounded(text, start, stop, limit=1100):
    """Extend from a statement of law to the end of its sentence, never past the paragraph."""
    line = text.find("\n", start + 60, stop)
    stop = min(stop, start + limit, line if line > 0 else stop)
    piece = text[start:stop]
    ends = [m.end() for m in re.finditer(r"[.؟](?=\s|$)", piece)]
    if ends:
        long = [e for e in ends if e >= 110]
        if long:
            return start, start + long[0]
    if start + limit > stop and len(piece) >= 110:
        return start, stop
    cut = max(piece.rfind("؛"), piece.rfind("،"))
    return (start, start + cut) if cut > 220 else (start, stop)


INDEX_LINE = re.compile(r"[؟?]\s*(?:مثال[^.]*\.?)?\s*$|(?:أساس|علة|مؤد[ىي]|أثر)\s+ذلك\s*[؟?.]|^[^.\"“”]{2,45}\s*\.\s*[^.\"“”]{2,45}\s*[\"“]|[\"“][^\"“”]{3,60}[\"”][^\"“”]{0,40}[\"“][^\"“”]{3,60}[\"”]")


def headnotes(text, stop):
    """Principles the technical office printed above the facts."""
    facts = re.search(r"\n\s*[\"”“]?\s*(?:الوقائع|إجراءات الطعن|الإجراءات|المحكمة)\s*[\"”“:.]*\s*\n", text)
    head = text[: facts.start() if facts else 0]
    if not re.search(r"القضائية|\(\s*\d{1,4}\s*\)", head[:900]) or re.search(r"\n\s*ضد\s*\n", head):
        return []
    lines = [x.strip() for x in head.split("\n")]
    return [re.sub(r"^\(?\s*(?:\d{1,2}|[أ-ي])\s*(?:\s*[،,]\s*\d{1,2})*\s*[-–)]\s*", "", x) for x in lines if len(x) >= 110 and not INDEX_LINE.search(x) and not re.search("برئاسة السيد|برياسة السيد|عضوية السادة", x)]


def passages(r, limit=4):
    """[(level, body)] best first. Party submissions are dropped, and each statement is an exact span of the source."""
    text = r["text"]
    if "verdict_only" in r:
        return [("official", text[:1500])]
    exact = "quote" if r["source"] == PORTAL else "reasons"
    out, seen = [], set()

    def keep(score, level, body):
        body = " ".join(body.split()).strip(" -–:،")
        sign = normal(body)[:90]
        if len(body) >= 60 and sign not in seen:
            seen.add(sign)
            out.append((score, level, body))

    span = reasons(text)
    if span:
        lo, hi = span
        at = lo
        for m in START.finditer(text, lo, hi):
            if m.start() < at:
                continue
            a, z = bounded(text, opening(text, m.start(), lo), hi)
            if z <= m.end():
                continue
            at = z
            body = text[a:z]
            kind = classify(body)
            if kind not in (RULE, CHECK, SPECIFIC, SUMMARY):
                continue
            risk = contextual_risk(text, (a, z, None, "mined"))
            score = {RULE: 0, CHECK: 2, SPECIFIC: 3, SUMMARY: 4}[kind] + (1 if risk else 0) + (0.5 if len(body) < 140 else 0)
            keep(score, exact if kind == RULE and not risk else "reasons", body)
        if len(out) < 2:
            for m in re.finditer(r"(?:^|\n)\s*(?:و?من )?و?حيث\s+[إا]ن", text[lo:hi]):
                a = lo + m.end() - len(m[0].lstrip())
                a, z = bounded(text, a, hi, 900)
                if re.search(r"الماد[ةه]|المواد|القانون|اللائح", text[a:z]) and not FACTS.search(text[a : a + 170]):
                    keep(3.2, "reasons", text[a:z])
    for body in headnotes(text, span[0] if span else 0):
        kind = classify(body[:2000])
        if kind in (RULE, CHECK, SPECIFIC, SUMMARY):
            keep({RULE: 0.4, CHECK: 1.5, SPECIFIC: 2.5, SUMMARY: 2.2}[kind], "official", bounded_note(body))
    out.sort(key=lambda x: x[0])
    chosen = out[:limit]
    verdict = verdict_of(text) if r["court"] == CONSTITUTIONAL else ""
    if verdict and not re.search("قبول|اختصاص|انقطاع|انتهاء|ترك|وقف", verdict[:75]):
        chosen = [(-1, exact, verdict), *chosen[: limit - 1]]
    if not chosen:
        # Nothing reads as a general statement: the court's own conclusion is the most useful part.
        stop = span[1] if span else len(text)
        body = text[max(span[0] if span else 0, stop - 800) : stop]
        cut = re.search(r"\n|[.؛]\s", body[:400])
        chosen = [(9, "reasons" if span else "official", " ".join(body[cut.end() if cut else 0 :].split()))]
    return [(level, body) for _, level, body in chosen]


def bounded_note(body):
    if len(body) <= 1500:
        return body
    cut = max(body.rfind(".", 0, 1500), body.rfind(" - ", 0, 1500))
    return body[: cut + 1 if cut > 300 else 1500]


def request_of(text):
    """The provision a constitutional case is about, for search only."""
    m = re.search(r"بعدم\s+دستوري[ةه]\s+([^\n]{8,350})", text)
    return " ".join(m[1].split()) if m else ""


def struck(r):
    """Articles that the operative part declares unconstitutional: [(law number, year, article)]."""
    verdict = verdict_of(r["text"]).translate(DIGITS)
    m = re.search(r"بعدم\s+دستوري[ةه]\s+(.+)", verdict)
    if r["kind"] != "دستورية" or not m or re.search("عدم قبول", verdict[: m.start()]):
        return []
    part = re.split(r"(?:ثاني[اًا]+\s*:|،?\s*وبسقوط|،?\s*وسقوط|ورفض|ألزمت)", m[1])[0]
    # The law named right after the article is the one struck. A law it amended comes later in the sentence.
    out = []
    for a in re.finditer(r"الماد[ةه]\s*\(?\s*(\d+)\s*(مكرر[اًا]*)?[^\n]{0,160}?(?:رقم)\s*\(?(\d+)\)?\s*لسنة\s*(\d{4})", part):
        if not re.search("قرار|لائح", a[0]):
            out.append((a[3].lstrip("0"), a[4], a[1] + (" مكرر" if a[2] else "")))
    return out


def verdict_of(text):
    """The operative part after the last «فلهذه الأسباب»."""
    close = None
    for close in CLOSE.finditer(text):
        pass
    m = VERDICT.search(text, close.start() if close else max(0, len(text) - 1200))
    if not m:
        return ""
    verdict = " ".join(m[0].split())
    cut = re.search(r"\s*(?:أمين السر|رئيس المحكمة|صدر هذا الحكم)", verdict)
    return verdict[: cut.start()] if cut else verdict
