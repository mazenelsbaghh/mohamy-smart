"""One article-level index of every held statute, best source first.

ميزان codes, then the consolidated texts of a law firm's public library, the dated archive, public pages, Drive copies.
A law is kept once per kind. An unsplit copy gives way to a later source that has the same law split into articles.
"""

import csv
import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cassation"))
from rag_words import normalize

from articles import DIGITS, FORMER, LOOSE, QUOTED, REPEALED, UNFINISHED, amended_names, amending, bare, bis_name, changes_only, marks, number_once, quality, report_at, split, tidy, versions, without_heading
from build_rulings import embed
from drive_laws import KEY
from drive_ocr import BOOK
from drive_text import garbled
from full_articles import page_path
from manshurat import SITE, listed, name_of
from manshurat_text import text_of
from retrieve_all import NAMES, same_number
from web_pages import page as saved

SCHEMA = """
create table edition(id text primary key,title text,kind text,number text,year text,origin text,status text,note text,starts text,ends text,url text,sha text,method text,coverage real,parent text);
create table article(id integer primary key,edition text references edition(id),item text,body text,link text,digest text,whole int);
create index by_item on article(edition,item);
create index by_number on edition(number,year);
create index by_parent on edition(parent);
create virtual table words using fts5(title,body,content='');
create table vector(id integer primary key,encoded blob);
"""
GONE = ("ملغي", "منتهي الأثر")
RULES = json.loads((Path(__file__).with_name("law_status.json")).read_text())
CHANGES = json.loads((Path(__file__).with_name("law_changes.json")).read_text())  # checked by hand: articles repealed one by one, and second copies
LIMITS = (6000, 7000, 9000)  # the publisher itself stops very long articles at these lengths
ORDINAL = "الأولى الثانية الثالثة الرابعة الخامسة السادسة السابعة الثامنة التاسعة العاشرة".split()


def sha(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


def first_key(text):
    m = KEY.search(text.translate(DIGITS).replace("ـ", ""))
    return (m[1].lstrip("0"), m[2]) if m else None


def heading(text, number, year):
    """Official long title: the lines before the enacting formula."""
    lines = []
    for line in tidy(text).split("\n")[:14]:
        line = line.strip(" -_*")
        if re.search(r"باسم الشعب|باسم الأمة|رئيس الجمهورية|رئيس مجلس|^\(?(?:ال)?ماد[ةه]|بعد الاطلاع|^نحن ", line):
            break
        if re.search("[ء-ي]", line):
            lines.append(line)
    title = " ".join(" ".join(lines).split())
    if number not in title.translate(DIGITS) or len(title) > 330 or len(title) < 18:
        return ""
    return title


def parent_law(title, number, year):
    """The law a regulation carries out, as named in its own title."""
    if re.search("بتعديل|باستبدال", title):
        return ""
    keys = [(m[1].lstrip("0"), m[2]) for m in KEY.finditer(title.translate(DIGITS).replace("ـ", ""))]
    return next(("/".join(k) for k in keys if k != (number, year)), f"{number}/{year}" if keys else "")


# The publishers' own signatures and links, which run into the last article of a page.
FOOTER = re.compile(r"\s*مكتب محام[ىي] مصر للمحاماة والاستشارات.*|https?://(?:alberonsy|kenanaonline)\.com\S*|\nنصوص و ?مواد قانون [^\n]*$", re.S)


class Builder:
    def __init__(self, path):
        path.unlink(missing_ok=True)
        self.db = sqlite3.connect(path)
        self.db.executescript(SCHEMA)
        self.items = {}
        self.cut = []
        self.filled = []

    def add(self, key, title, kind, number, year, origin, status, url, digest, method, rows, coverage, note=""):
        rows = [(i, t, link, 0) if i.startswith(LOOSE) else (i, t, link, whole) for i, t, link, whole in rows]
        parent = parent_law(title, number, year) if kind == "لائحة" else ""
        self.items[key] = dict(title=title, kind=kind, number=number, year=year, origin=origin, status=status, note=note, url=url, digest=digest, method=method, rows=rows, coverage=coverage, parent=parent)

    def held(self, number, year, kind, title=""):
        """Ids already kept for this law, or for the regulation of the same law."""
        parent = parent_law(title, number, year) if kind == "لائحة" else ""
        return [k for k, e in self.items.items() if number and e["kind"] == kind and ((e["number"], e["year"]) == (number, year) or (parent and e["parent"] == parent))]

    def replaces(self, number, year, kind, title, rows):
        """True when nothing is held, or only an unsplit copy that these split rows improve on. The old copy is then dropped."""
        old = self.held(number, year, kind, title)
        if old and not (rows[0][3] and all(not r[3] for k in old for r in self.items[k]["rows"])):
            return False, ""
        status = next((self.items[k]["status"] for k in old), "")
        for k in old:
            del self.items[k]
        return True, status

    def changed(self):
        """Marks the articles that another law in the library repealed, and those that a law's first text gives in an old wording."""
        for r in CHANGES["repealed"]:
            items = {str(n) for x in r["items"] for n in (range(int(x.split("-")[0]), int(x.split("-")[1]) + 1) if re.fullmatch(r"\d+-\d+", x) else [x])}
            for e in self.items.values():
                if e["kind"] == "قانون" and f"{e['number']}/{e['year']}" == r["law"] and r["source"] in self.items:
                    e["rows"] = [(i, f"مادة ملغاة (بـ{r['by']}). وكان نصها قبل الإلغاء:\n{body}", link, REPEALED) if i in items and whole in (1, 2) else (i, body, link, whole) for i, body, link, whole in e["rows"]]
        for r in CHANGES["clauses"]:
            for e in self.items.values():
                if e["kind"] == "قانون" and f"{e['number']}/{e['year']}" == r["law"] and r["source"] in self.items:
                    e["rows"] = [
                        (i, body.replace(r["text"], f"[فقرة ملغاة بـ{r['by']}، وكان نصها: «{r['text']}»]"), link, whole) if i == r["item"] and whole == 1 else (i, body, link, whole)
                        for i, body, link, whole in e["rows"]
                    ]
        same = lambda t: re.sub(r"\W", "", flat(re.sub(r"\(\d{1,2}\)", "", re.split(r"_{5,}", t.translate(DIGITS))[0])))
        for key, newer in CHANGES["as_issued"].items():
            if key in self.items and newer in self.items:
                now = {i: body for i, body, _, whole in self.items[newer]["rows"] if whole in (1, 2, REPEALED)}
                self.items[key]["rows"] = [
                    (f"{i} (نص سابق)", f"نص سابق للمادة كما صدر به القانون، وقد يختلف عن نصها الحالي:\n{body}", link, FORMER) if whole == 1 and i in now and same(now[i]) != same(body) else (i, body, link, whole)
                    for i, body, link, whole in self.items[key]["rows"]
                ]

    def write(self):
        report = []
        for key, e in self.items.items():
            e["rows"] = dated(e["rows"])
        for key, other in CHANGES["same_as"].items():
            if key in self.items and other in self.items:
                del self.items[key]
        for key in CHANGES["left_out"]:  # not the official text, or not Egyptian law
            self.items.pop(key, None)
        for key, e in self.items.items():  # a record filed under the wrong kind, number or year
            e.update({f: RULES[key][f] for f in ("kind", "number", "year", "parent") if f in RULES.get(key, {})})
        self.changed()
        for key, e in self.items.items():
            rule = {**((RULES.get(f"{e['number']}/{e['year']}") if e["kind"] == "قانون" else None) or {}), **RULES.get(key, {})}  # the record's own entry wins over the law's
            title, status = rule.get("title", e["title"]), rule.get("status", e["status"])
            note = "، ".join(filter(None, [rule.get("note", ""), e["note"]])) if key.startswith("msh-") else rule.get("note", e["note"])
            own = [r for r in e["rows"] if r[3] not in (0, ANNEXED, FORMER)]
            if "status" not in rule and status != "ملغي" and own and all(r[3] == REPEALED for r in own):
                status = "ملغي"
                by = Counter(m[1] for r in own if (m := re.match(r"مادة ملغاة \(بـ(?:المادة [^()]{1,30}? من )?([^()]+)\)", r[1])))
                note = "، ".join(filter(None, [note, "مواده كلها ملغاة بحسب المصدر" + (f"، بـ{by.most_common(1)[0][0]}" if by else "")]))
            if status in GONE:  # a repealed or spent law is listed with the reason, without its text
                note = "، ".join(filter(None, [note, f"نصه غير مدرج في المكتبة لأنه {status}"]))
            self.db.execute(
                "insert into edition values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (key, title, e["kind"], e["number"], e["year"], e["origin"], status, note, rule.get("from", ""), rule.get("until", ""), e["url"], e["digest"], e["method"], e["coverage"], e["parent"]),
            )
            for item, body, link, whole in [] if status in GONE else e["rows"]:
                body = FOOTER.sub("", body).strip()
                if whole in (1, REPEALED, FORMER) and QUOTED not in item:  # a new chapter title can be part of what an amending law enacts
                    body = without_heading(body)
                idx = self.db.execute("insert into article(edition,item,body,link,digest,whole) values(?,?,?,?,?,?)", (key, item, body, link, sha(body), whole)).lastrowid
                self.db.execute("insert into words(rowid,title,body) values(?,?,?)", (idx, normalize(title), normalize(body)))
            report.append([key, title, e["kind"], e["number"], e["year"], e["origin"], status, e["method"], len(e["rows"]), e["coverage"], e["url"]])
        return report


def dated(rows):
    """Rows with the text in force under the article's own name, and any former text under a name that says so."""
    out, parted = [], []
    for item, body, link, whole in rows:
        added = re.match(r"(\W*ملغ[اىي][ةه]?\W*(?:\(\d+\))?\W*)\n\W*(?:ال)?مادة \W*(\d+)\W+(مكرر\w*)[^\n]*\n(.+)$", body, re.S) if whole == 1 else None
        if added and added[2].translate(DIGITS) == item:  # «31 ملغاة» with article 31 مكرر printed under it
            parted += [(item, added[1], link, whole), (f"{item} {added[3]}", added[4].strip(), link, whole)]
        else:
            parted.append((item, body, link, whole))
    for item, body, link, whole in parted:
        text, state, former, by = versions(body) if whole == 1 else (body, whole, "", "")
        if state == 1 and QUOTED not in item and versions(bare := without_heading(FOOTER.sub("", body).strip()))[1] == REPEALED:
            text, state, former, by = versions(bare)  # «ملغاة» with the next chapter's title under it
        if state == REPEALED:
            out.append((item, "مادة ملغاة" + (f" (بـ{by})" if by else "") + "." + (f" وكان نصها قبل الإلغاء:\n{former}" if former else ""), link, REPEALED))
            continue
        out.append((item, text, link, state))
        if former and flat(former) != flat(text):
            out.append((f"{item} (نص سابق)", "نص سابق للمادة قبل تعديلها" + (f" (بـ{by})" if by else "") + f":\n{former}", link, FORMER))
    return out


ISSUES_ANNEXED = re.compile(r"(?m)^\W*(?:ال)?ماد[ةه]\s*(?:1|١|الأولى|الاولى)\W+يعمل بأحكام (?:القانون|النظام) المرافق(?![ء-ي])")


def pieces(text, url, changes=False):
    """Article rows, or labelled fragments when the headings cannot be recovered. A memorandum printed after the law is never part of its last article."""
    text = tidy(text)
    end = report_at(text)
    if changes and ISSUES_ANNEXED.search(text[:end]):  # titled as an amendment, yet it issues a whole annexed law: nothing in it is quoted
        changes = False
    rows, coverage = law_pieces(text[:end], url, changes)
    if rows and rows[0][3] and end < len(text):
        rows += [(f"المذكرة الإيضاحية، {i}", *r) for i, *r in chunks(text[end:], url)]
    return rows, coverage


def chunks(clean, url):
    parts, start = [], 0
    while start < len(clean):
        end = min(len(clean), start + 1300)
        if end < len(clean):
            cut = max(clean.rfind("\n", start + 600, end), clean.rfind(". ", start + 600, end))
            end = cut + 1 if cut > 0 else end
        parts.append((f"مقطع {len(parts) + 1}", clean[start:end].strip(), url, 0))
        start = end
    return [p for p in parts if len(p[1]) > 40]


def law_pieces(text, url, changes):
    changes = changes or changes_only(text)
    rows, _ = split(text, changes)
    clean = tidy(text)
    sure = [len(b) for k, b in rows if not k.startswith(LOOSE)]
    taken = sum(sure)
    captured = taken / max(1, len(clean))
    plain = clean.translate(DIGITS)
    opening = next((m.end() for _, m, _ in marks(plain, changes)), 0)  # the title can open with the very words of article 1
    first = plain.find(rows[0][1][:40], opening) if rows else -1
    if first > 0 and rows[0][0] in ("1", "1 إصدار") and max(quality(rows), changes and quality([(k.split()[0], b) for k, b in rows])) >= 0.8:
        captured = max(captured, taken / (len(clean) - first))  # a long preamble does not count against a short law
    longest = max(sure, default=0)
    if rows and captured > 0.55 and not (longest > 9000 and longest > len(clean) * 0.45):
        kept, seen = [], set()
        for k, b in rows:
            # A copy prints an article twice under its own number. Two articles of one law can also say the same thing, and both are real.
            # A few words repeated under every number are the page's heading, except «ملغاة».
            real = not k.startswith(LOOSE) and (len(re.findall("[ء-ي]", b)) >= 30 or bare(b) is not None)
            if (k.split()[0], b) not in seen and (real or b not in seen):
                seen.update((b, (k.split()[0], b)))
                kept.append((re.sub(r"(إصدار)(?: إصدار)+", r"\1", k), b, url, 1))
        return kept, quality(rows)
    return chunks(clean, url), 0


def whole_text(root, link, start):
    """The article's own page. It must begin with the text the index page showed, otherwise the short text stays and is reported."""
    path = page_path(root, link)
    if not path.exists():
        return ""
    sheet = BeautifulSoup(path.read_bytes(), "lxml", from_encoding="utf8").select_one("main .sheet")
    text = sheet.get_text("\n", strip=True) if sheet else ""
    flat = lambda t: re.sub(r"\s+", "", t)
    return text if flat(text).startswith(flat(start.rstrip().rstrip("…"))) and not text.endswith("…") else ""


LEAK = re.compile(r"[\s“”\"′/]*(?P<bis>مكرر?[اً]*)?[\s“”\"′/]*(?P<sub>\d{1,2}|[أ-ي]|(?:أول|ثاني|ثالث|رابع)[اً]+)[\s“”\"′]*(?P<after>مكرر[اً]*)?\s*\)\s*:?\s*")


def whole_number(item, body):
    """The publisher cut some numbers: «98» with a text that opens «/ ب مكررًا): يعاقب» is article 98 ب مكررًا."""
    m = LEAK.match(body)
    if not m or not (m["bis"] or m["after"] or "مكرر" in item) or QUOTED in item:
        return item, body
    return " ".join(filter(None, [item, m["bis"] and "مكررًا", m["sub"], m["after"]])), body[m.end():]


def codes(b, old, root):
    db = sqlite3.connect((old / "laws.db").resolve().as_uri() + "?mode=ro", uri=True)
    for key, title, _, url, digest, number, year in db.execute("select * from edition where id not like 'mks-%'").fetchall():
        rows = []
        for i, t, link in db.execute("select item,body,link from part where edition=? order by rowid", (key,)).fetchall():
            if t.rstrip().endswith("…"):
                full = whole_text(root, link, t)
                whole = bool(full) and len(full) not in LIMITS
                if not whole:
                    b.cut.append((key, i, number, year))
                rows.append((i, full or t, link, 1 if whole else 2))
            elif UNFINISHED.search(t) and "____" not in t:  # cut where a chapter was named: «المنصوص عليها في»
                b.cut.append((key, i, number, year))
                rows.append((i, t, link, 2))
            else:
                rows.append((i, t, link, 1))
        rows = [(*whole_number(i, t), link, whole) for i, t, link, whole in rows]
        kind = "لائحة" if title.startswith("اللائحة") else "قانون"
        b.add(key, title, kind, number, year, "ميزان", "ساري", url, digest, "نص", rows, 1)
    db.close()


def archive(b, old):
    for path in sorted((old / "archive").glob("[0-9]*.html")):
        raw = path.read_bytes()
        page = BeautifulSoup(raw, "lxml", from_encoding="utf8")
        text = page.select_one(".document-content").get_text("\n", strip=True)
        name = page.h1.get_text(" ", strip=True)
        number, year = first_key(name) or first_key(text[:300]) or ("", "")
        m = re.search(r"حالة (?:القانون|الوثيقة)?\s*:?\s*\n?\s*(ساري ومعدل|ساري|ملغي)", page.get_text("\n", strip=True))
        url = "https://www.mksegypt.org/ar/laws/" + path.stem
        title = heading(text, number, year) or name
        rows, coverage = pieces(text, url, amending(title))
        status = m[1] if m else "غير محدد"
        newer = [k for k in b.held(number, year, "قانون") if k.startswith("firm-")]
        if newer and len(b.items[newer[0]]["rows"]) >= 0.8 * sum(r[3] for r in rows):
            b.items[newer[0]]["status"] = status  # the archive records whether the law is in force
            continue
        for k in newer:
            del b.items[k]
        b.add("mks-" + path.stem, title, "قانون", number, year, "الذاكرة والمعرفة", status, url, sha(raw), "نص", rows, coverage)


FOREIGN = re.compile(
    "الإمارات|الامارات|الكويت|قطر|السعود|البحرين|سلطنة عمان|الأردن|الاردن|اليمن|السور[يى]|سوريا|لبنان|العراق|ليبيا|الليبي|المغرب|دبي|أبوظبي"
    "|مرسوم ملكي|فلسطين|الاتحاد[يى]|المرسوم التشريع[يى]|رقم [0-9٠-٩]+ لعام (?:19|20|١٩|٢٠)"
)
# The issuer named in the text itself, when the title does not say the law is foreign.
ISSUED_ABROAD = re.compile("قصر السيف|قصر بيان|أمير الكويت|رئيس دولة الإمارات|رئيس دولة الامارات|المجلس الوطني الاتحادي")
# Laws of the union with Syria (1958-1961) that say they apply in the Syrian region alone, and pardons of its courts' sentences.
SYRIAN = re.compile(r"(?:يعمل به|يعمل بهذا القانون|يسر[يى]) ف[يى] ال[إا]قليم (?:السور[يى]|الشمال[يى])(?! والمصر| والجنوب)")
SYRIAN_COURTS = {"1297/1960", "2263/1960", "2265/1960", "98/1961"}
# Pages of the first library that are not legislation: school admission marks and promotion committee rules.
NOT_LAWS = {"2026/2027", "2025/2028"}
STOPS = re.compile(r"^(?:_{6,}|-{6,}|صدر (?:هذا القانون )?(?:برئاسة|برياسة|بقصر|في|فى)|ملاحظة من مؤسسة|\(\*\)|تنويه|.{0,60}في نهاي[هة] (?:ال)?PDF)")
REPORT = re.compile(r"^(?:(?:ال)?مذكرة (?:ال)?[إا]يضاحية|تقرير اللجنة|تقرير لجنة(?:.{0,80}(?:عن|بشأن|مشروع)|[ء-ي ]{3,60}$))")


ANNEX = re.compile(r"^\W*(?:(?:ال)?جدول(?![ء-ي])|(?:ال)?جداول(?![ء-ي])|(?:ال)?ملحق(?![ء-ي])|المرفق(?![ء-ي])|سلع وخدمات الجدول)")
ANNEXED = 3  # article.whole for a schedule attached to a law


def annex_head(line):
    return len(line) < 110 and ANNEX.search(line) and not re.search(r"pdf|في نهاي[هة]", line, re.I)


def annexes(blocks, url):
    """The schedules printed after the last article, in parts of readable size and named by their own headings."""
    last = max((i for i, (tag, _) in enumerate(blocks) if tag == "h3"), default=None)
    return schedules([line for _, line in blocks[last + 1 :]] if last is not None else [], url)


def schedules(lines, url, first=None, head=annex_head):
    current = [first, []] if first else None
    parts = [current] if first else []
    for line in lines:
        if REPORT.search(line):
            break
        if head(line):
            if current and not current[1]:
                current[0] += " " + line
            else:
                current = [line, []]
                parts.append(current)
        elif re.match(r"^_{6,}|^-{6,}", line):
            current = None  # footnotes
        elif current and line:
            current[1].append(line)
    rows, used = [], Counter()
    for title, lines in parts:
        chunk, chunks = "", []
        for line in lines:
            if chunk and len(chunk) + len(line) > 3500:
                chunks.append(chunk)
                chunk = ""
            chunk += line + "\n"
        for body in filter(None, [*chunks, chunk.strip()]):
            name = " ".join(title.split())[:120]
            used[name] += 1
            rows.append((name if used[name] == 1 else f"{name} (تابع {used[name]})", body.strip(), url, ANNEXED))
    return rows


def scan_annex_head(line):
    if re.match(r"\W*ملحق\s*\|", line):  # the attaché's row in a table of salaries
        return None
    return annex_head(line) or re.match(r"^\W*(?:بيان\W*$|مرفق \(|قائمة (?:رقم )?\(\d+\)|(?:ال)?ت[أا]شيرات (?:ال)?عام[هة]\W*$)", line.translate(DIGITS).replace("ـ", ""))


def scan_annexes(text, url):
    """A transcribed law without what is printed after its last article, and those schedules or agreements as rows of their own.
    They begin at the first schedule heading, or after the lines that sign the law."""
    text = tidy(text)
    heads = list(marks(text.translate(DIGITS)))
    if not heads:
        return text, []
    signed = next(re.finditer(r"(?m)^\W*صدر برئاسة [^\n]*(?:\n(?!\W*(?:قائمة|جدول|ملحق|مرفق|بيان))[^\n]{0,60}(?=\n)){0,4}", text), None)
    after = next((m.start() for _, m, _ in heads if signed and m.start() > signed.end()), None)
    if after and any(scan_annex_head(x) for x in text[signed.end() : after].split("\n")):  # schedules, then general rules numbered from one again
        lines = [x for x in text[signed.end() : after].split("\n") if x.strip()]
        name = next((" ".join(x.replace("ـ", "").split()) for x in reversed(lines) if scan_annex_head(x)), "المرفق")
        rows = law_pieces(text[after:], url, False)[0]
        if rows[0][3]:
            return text[: signed.end()], schedules(lines, url, None if scan_annex_head(lines[0]) else "المرفق المنشور مع القانون", scan_annex_head) + [(f"{i} من {name}", *r) for i, *r in rows]
    # The signature is one line and the signer's name. An agreement can open on the very next line.
    end = signed and signed.start() + re.match(r"\s*[^\n]*(?:\n[^\n]{0,40}(?=\n))?", text[signed.start() :]).end()
    if end and len(text) - end > 600 and any(m.start() >= end for _, m, _ in heads) and not any(r[3] for changes in (False, True) for r in law_pieces(text, url, changes)[0]):
        # An agreement longer than the law that approves it, whose clauses cannot be told apart: the law keeps its own articles.
        if any(r[3] for r in law_pieces(text[:end], url, False)[0]):
            return text[:end], schedules([x for x in text[end:].split("\n") if x.strip()], url, "المرفق المنشور مع القانون", scan_annex_head)
    at = text.find("\n", heads[-1][1].end())
    body, starts, offset = text[at:] if at > 0 else "", [], 0
    for line in body.split("\n"):
        if scan_annex_head(line):
            starts.append(offset)
            break
        offset += len(line) + 1
    signed = re.search(r"(?m)^\W*(?:صدر|صدرت) (?:ب|فى |في )[^\n]*(?:\n[^\n]{0,60}(?=\n)){0,4}", body)
    if signed and len(body) - signed.end() > 600:
        starts.append(signed.end())
    if not starts:
        return text, []
    start = min(starts)
    lines = [x for x in body[start:].split("\n") if x.strip()]
    return text[: at + start], schedules(lines, url, None if scan_annex_head(lines[0]) else "المرفق المنشور مع القانون", scan_annex_head)


def firm(b, root):
    """Consolidated texts with one heading per article. The closing footnotes and memoranda are not part of the last article."""
    skipped = []
    for r in json.loads((root / "alhasswa-list.json").read_text()):
        path = saved(root, "alhasswa", r["url"])
        if not path.exists():
            skipped.append([r["url"], "الصفحة لم تُحفظ"])
            continue
        raw = path.read_bytes()
        state = json.loads(BeautifulSoup(raw, "lxml", from_encoding="utf8").select_one("script#ng-state").string)
        d = next((v["b"]["data"] for v in state.values() if isinstance(v, dict) and isinstance(v.get("b"), dict) and isinstance(v["b"].get("data"), dict) and "contentAr" in v["b"]["data"]), None)
        if not d:
            skipped.append([r["url"], "الصفحة بلا نص"])
            continue
        blocks = [(e.name, " ".join(tidy(e.get_text(" ", strip=True)).split())) for e in BeautifulSoup(d["contentAr"], "lxml").select("h2,h3,p")]
        parts, current = [], None
        last = max((i for i, (tag, _) in enumerate(blocks) if tag == "h3"), default=0)
        for at, (tag, line) in enumerate(blocks):
            if tag == "p" and parts and REPORT.search(line):
                break  # the bill's memorandum or committee report, not the law
            if tag == "h3":
                current = [line, []]
                parts.append(current)
            elif tag == "h2" or (current and (STOPS.search(line) or chapter(blocks, at) or (at > last and annex_head(line)))):
                current = None
            elif current and not current[1] and re.match(r"عشرة?\)", line) and "عشر" not in current[0]:  # «مادة (الثالثة» then «عشرة) نص المادة»
                current[0] = current[0].rstrip(" )") + " " + line.split(")", 1)[0] + ")"
                current[1].append(line.split(")", 1)[1].strip())
            elif current and line:
                current[1].append(re.sub(r"(?<=[.،؛:])\s*(?:\([\d٠-٩]{1,2}\)\s*)+[.،]?$", "", line))
        exact = named_rows(parts, amending(" ".join(d["titleAr"].split())))
        number, year = str(d["lawNumber"]), str(d["lawYear"])
        kind = "قانون" if d["lawType"] == "قانون" else "لائحة" if "لائح" in d["titleAr"] and "بتعديل" not in d["titleAr"] else "قرار"
        title = " ".join(d["titleAr"].split())
        if not re.match("قانون|القانون|قرار|مرسوم|المرسوم", title):
            title = f"{'القانون' if kind == 'قانون' else 'القرار'} رقم {number} لسنة {year} {title}"
        rows = [(i, t, r["url"], 1) for i, t in exact]
        tables = annexes(blocks, r["url"])
        if not rows:
            skipped.append([r["url"], "لا يوجد نص مواد"])
            continue
        if b.held(number, year, kind):
            if kind == "قانون":
                fill_cut(b, number, year, exact, r["url"], tables)
                fill_missing(b, number, year, exact, r["url"])
                quoted_articles(b, number, year, title, rows, r["url"])
            continue
        until = (d.get("lastAmendedAt") or "")[:10]
        rows += tables
        note = f"نسخة مجمعة غير رسمية حتى تعديل {until}، راجع ما صدر بعدها" if until else ""
        b.add("firm-" + d["slug"], title, kind, number, year, "مكتبة مؤسسة الحصوة", "غير محدد", r["url"], sha(raw), "نص", rows, quality(exact), note)
    return skipped


def chapter(blocks, at):
    """A chapter heading: it opens with الباب or الفصل and only short title lines stand between it and the next article."""
    if not re.match(r"^\(?\s*(?:الباب|الفصل|القسم|الكتاب|الفرع|المبحث|الجزء)\s", blocks[at][1]):
        return False
    lines = []
    for tag, line in blocks[at:]:
        if tag == "h3":
            return len(lines) <= 5 and all(len(x) < 170 for x in lines)
        lines.append(line)
    return False


def next_title(before, line):
    """A short unpunctuated line after a finished sentence is the title of the article that follows."""
    return len(line.split()) <= 8 and re.search(r"\.\s*$", before) and not re.search(r"[.،؛:\d]|^\s*\(?[أ-ي]\s*[-–)]|^[-•*–]", line)


def named_rows(parts, changes=False):
    """Number each headed part. Ordinal headings before the first numeral are the enacting articles."""
    found, heads, section, last, word_before = [], [], 0, 0, None
    for head, lines in parts:
        lines = [x for x in lines if x]
        while len(lines) > 1 and next_title(*lines[-2:]):
            lines.pop()
        body = "\n".join(lines).strip()
        m = next(iter(marks("\n" + head.translate(DIGITS) + "\n")), None)
        if not m or len(re.findall("[ء-ي]", body)) < 4:
            continue
        n, hit, word = m
        if last and n <= last and not hit["bis"] and (n == 1 or word != word_before):
            section += 1
        within = re.search(r"\(\d+\s*(\D.{0,24}?)\)\s*$", head.translate(DIGITS).replace("ک", "ك"))  # the page's own heading: (98 / أ مكررًا)
        bis = bis_name(within[1] if within else hit["bis"]).rstrip()
        found.append((section, f"{n}{bis}", body))
        heads.append((n, bis, body, word))
        last, word_before = n, word
    if changes:
        return list(zip(amended_names(heads), (h[2] for h in heads)))
    size = Counter(s for s, *_ in found)
    main = max(size, key=size.get) if size else 0
    return list(number_once((item if s == main else f"{item} إصدار" if s < main else f"{item} ملحق {s - main}", body) for s, item, body in found).items())


def quoted_articles(b, number, year, title, rows, url):
    """An amending law whose copy numbers the quoted articles as its own gives way to the copy that tells them apart."""
    for key, e in b.items.items():
        if (e["number"], e["year"], e["kind"]) == (number, year, "قانون") and amending(title) and len(e["rows"]) > 1 and not any(QUOTED in r[0] for r in e["rows"]):
            e.update(rows=rows, url=url)
            b.cut[:] = [c for c in b.cut if c[0] != key]


def flat(text):
    return re.sub(r"[^ء-ي0-9]", "", normalize(text.translate(DIGITS)))


def fill_cut(b, number, year, exact, url, tables=()):
    """Complete an article the first publisher cut, only from a text that begins with exactly the same words."""
    texts = dict(exact)
    for entry in [c for c in b.cut if c[2:] == (number, year)]:
        key, item = entry[:2]
        rows = b.items[key]["rows"]
        for i, (name, body, link, whole) in enumerate(rows):
            other = texts.get(name, "")
            start = flat(body.rstrip().rstrip("…"))
            if name == item and whole == 2 and flat(other).startswith(start) and len(flat(other)) > len(start):
                rows[i] = (name, other, url, 1)
                b.cut.remove(entry)
            elif name == item and whole == 2 and len(flat(other)) > 40 and start.startswith(flat(other)[:-1]):
                # The first publisher ran the footnotes and schedules into its last article.
                rows[i] = (name, other, url, 1)
                rows += tables
                b.cut.remove(entry)


def fill_missing(b, number, year, exact, url):
    """Articles that the held copy of a law lacks, from the second consolidated copy. A text already held under any number is not added."""
    for key in b.held(number, year, "قانون"):
        e = b.items[key]
        if e["origin"] != "ميزان" or amending(e["title"]):
            continue
        names, texts = {same_number(r[0]) for r in e["rows"]}, "|".join(flat(r[1]) for r in e["rows"])
        for item, body in exact:
            if re.match(r"\d", item) and not re.search("إصدار|ملحق|نص", item) and same_number(item) not in names and len(flat(body)) > 40 and flat(body)[:60] not in texts:
                e["rows"].append((item, body, url, 1))
                b.filled.append((key, item))


def whole_law(b, number, year, rows, url):
    """An amending law held as one cut block gives way to the same law split into its articles."""
    whole = flat("".join(r[1] for r in rows))
    for entry in [c for c in b.cut if c[1:] == ("—", number, year)]:
        # The copies differ in headings and letters, so the test is that this one goes at least as far as the cut one.
        if len(whole) >= 0.9 * len(flat("".join(r[1] for r in b.items[entry[0]]["rows"]))) and quality([r[:2] for r in rows]) > 0.9:
            b.items[entry[0]].update(rows=rows, url=url, coverage=quality([r[:2] for r in rows]))
            b.cut.remove(entry)


def kind_of(name):
    if "لائح" in name[:45]:
        return "لائحة"
    return "قانون" if re.search("قانون", name[:60]) and not re.match(r"\s*(?:ال)?قرار(?!.*بقانون)(?!.*بالقانون)", name) else "قرار"


def web_pages(root):
    """(origin, id, url, file, name, text, the number and year its address promised)"""
    urls = json.loads((root / "web-list.json").read_text())
    for path in sorted((root / "web").glob("*.html")):
        number, year, n = path.stem.split("-")
        page = BeautifulSoup(path.read_bytes(), "lxml", from_encoding="utf8")
        body, head = page.select_one(".post-body"), page.select_one(".post-title")
        yield "الدهشان للقوانين", "web-" + path.stem, urls[number + "/" + year][int(n)], path, head, body, (number, year)
    for r in json.loads((root / "lawyeregypt-list.json").read_text()):
        path = saved(root, "lawyeregypt", r["url"])
        if path.exists():
            page = BeautifulSoup(path.read_bytes(), "lxml", from_encoding="utf8")
            yield "محامي مصر", "lw-" + path.stem, r["url"], path, page.h1, page.select_one(".elementor-widget-theme-post-content"), None
    for r in json.loads((root / "extra-list.json").read_text()):
        path = saved(root, "extra", r["url"])
        page = BeautifulSoup(path.read_bytes(), "lxml", from_encoding="utf8")
        yield r["site"], "extra-" + path.stem, r["url"], path, r["name"], page.select_one(r["select"]), tuple(r["title"].split("/"))


def full_title(name, text, number, year):
    title = re.sub(r"^((?:ال)?قانون رقم \d+ لسنة \d+)\s+\1$", r"\1", name)
    if len(title) >= 32:
        return title
    m = re.search(r"(?:بشأن|في شأن|فى شأن|بإصدار|بتعديل|بإنشاء|بتنظيم|بربط|باعتماد|بالترخيص|بفتح)[^\n]{8,200}", tidy(text)[:900])
    return heading(text, number, year) or (title + " " + m[0].strip() if m else title)


IN_LESSER_GAZETTE = re.compile(r"^\W*(?!(?:ال)?(?:قانون|مرسوم))[^\n]{0,60}?رقم \d+ لسنة \d{4}\s*الوقائع المصرية")
MISLABELLED = {
    ("محامي مصر", "338/2008"),  # the page prints decision 6927 of 2008 of another ministry
    ("الدهشان للقوانين", "39/1971"),  # the page prints law 39 of 1976, which repeals a law of 1974
}


def web(b, root):
    """Public pages of laws absent from the libraries above. The page must carry the number and year it is filed under."""
    best = {}
    skipped = []
    for origin, ident, url, path, head, body, promised in web_pages(root):
        text = body.get_text("\n", strip=True) if body else ""
        name = " ".join((head if isinstance(head, str) else head.get_text(" ", strip=True) if head else "").replace("ـ", "").split())
        if len(text) < 200:
            skipped.append([url, "صفحة قصيرة"])
            continue
        if (FOREIGN.search(name) or (not promised and FOREIGN.search(text[:350]))) and "مصر" not in name:
            skipped.append([url, "قانون غير مصري"])
            continue
        plain = (name + "\n" + text[:700]).translate(DIGITS).replace("ـ", "")
        if promised and promised not in {(m[1].lstrip("0"), m[2]) for m in KEY.finditer(plain)}:
            skipped.append([url, "رقم الصفحة لا يطابق العنوان"])
            continue
        if ISSUED_ABROAD.search(text):
            skipped.append([url, "قانون غير مصري"])
            continue
        if SYRIAN.search(" ".join(text.split())) or (promised and "/".join(promised) in SYRIAN_COURTS):
            skipped.append([url, "يسري في الإقليم السوري وحده"])
            continue
        if promised and "/".join(promised) in NOT_LAWS:
            skipped.append([url, "ليس تشريعًا"])
            continue
        # Pages of the second library also hold rulings, forms and articles. Only titles that open as a law count.
        key = promised or (first_key(name) if re.match(r"\W*(?:نص\s+)?(?:ال)?(?:قانون|لائحة|الائحة|مرسوم|قرار)", name) else None)
        if not key:
            skipped.append([url, "العنوان ليس تشريعًا مرقمًا"])
            continue
        number, year = key
        if (origin, f"{number}/{year}") in MISLABELLED:
            skipped.append([url, "رقم الصفحة لا يطابق العنوان"])
            continue
        kind = kind_of(name)
        if kind == "قانون" and year > "1958" and IN_LESSER_GAZETTE.search(text.translate(DIGITS)):  # since 1958 laws appear in the Official Gazette
            kind = "قرار"
            name = re.sub(r"^(?:ال)?قانون رقم", "قرار رقم", name)
        title = full_title(name, text, number, year)
        rows, coverage = pieces(text, url, amending(title))
        if not rows:
            skipped.append([url, "لا يوجد نص مواد"])
            continue
        # The unnumbered closing chapter of a convention, its signatures and what follows are not part of its last article.
        name, body, *rest = max((r for r in rows if r[0].isdigit()), key=lambda r: int(r[0]), default=("", ""))
        if tail := re.search(r"\n(?:الفصل [ء-ي]+\s*\n)?\s*أحكام ختامية\s*\n", body):
            rows = [(name, body[: tail.start()].strip(), *rest) if r[0] == name else r for r in rows] + [("أحكام ختامية", body[tail.start() :].strip(), *rest)]
        rank = (rows[0][3], round(coverage, 1), sum(len(x[1]) for x in rows))
        if (number, year, kind) not in best or rank > best[(number, year, kind)][0]:
            best[(number, year, kind)] = (rank, ident, origin, title, url, sha(path.read_bytes()), rows, coverage)
    for (number, year, kind), (_, ident, origin, title, url, digest, rows, coverage) in sorted(best.items()):
        if kind == "قانون" and rows[0][3] and any(c[2:] == (number, year) for c in b.cut):
            fill_cut(b, number, year, [(i, t) for i, t, *_ in rows], url)
            whole_law(b, number, year, rows, url)
            continue
        wanted, status = b.replaces(number, year, kind, title, rows)
        if wanted:
            b.add(ident, title, kind, number, year, origin, status or "غير محدد", url, digest, "نص", rows, coverage)
    return skipped


# Reviewed by hand: commentary, foreign statutes, or a file whose detected number belongs to a law it only mentions.
WRONG = set("""1/1976 1/1981 10/1987 104/1958 12/1967 15/1963 15/1979 155/2002 2/1952 2/1981 3/1951 3/1967 3/1978 3/1985
4/1980 4/1987 4/2001 6/1984 77/1949 40/2002 51/1962 47/1946 13/1986 38/2019 14/2002 121/1892 1086/2000 2165/2017 840/2017
12/2003 181/2005 150/2020 82/2017 692/2019 951/2003 162/1958 40/1991 47/1977 11/1914""".split())


def drive(b, root):
    best = {}
    skipped = []
    for r in json.loads((root / "drive.json").read_text()):
        f = root / "text" / (r["id"] + ".json")
        if not f.exists() or BOOK.search(r["name"]):
            continue
        d = json.loads(f.read_text())
        text, method = d["text"], "نص"
        if not text:
            pages = [root / "ocr" / f"{r['id']}-{n}.txt" for n in range(1, d["pages"] + 1)]
            if not pages or not all(p.exists() for p in pages):
                if d["method"] == "ocr-skipped":
                    skipped.append([r["name"], "نسخة مصورة لقانون موجود نصه أو ملف مكرر"])
                continue
            text, method = "\n".join(p.read_text() for p in pages), "قراءة آلية"
        if len(text) < 350 or garbled(text):
            skipped.append([r["name"], "نص غير مقروء أو قصير"])
            continue
        name = re.sub(r"\.(pdf|docx?|rtf)$", "", r["name"], flags=re.I).replace("_", " ").replace("+", " ").strip()
        key = first_key(name) or first_key(tidy(text)[:260])
        if not key:
            skipped.append([r["name"], "لم يتحدد رقم القانون وسنته"])
            continue
        kind = "لائحة" if re.search("لائح|لاتنفيذية|الائحة", name) else "قرار" if re.match(r"\s*(?:ال)?قرار(?!.*بالقانون)", name) else "قانون"
        if "/".join(key) in WRONG:
            skipped.append([r["name"], "شرح أو قانون غير مصري أو رقم غير مطابق للمحتوى"])
            continue
        if b.held(*key, kind, name):
            skipped.append([r["name"], "القانون موجود من مصدر أحدث أو أوضح"])
            continue
        rows, coverage = pieces(text, r["url"], amending(heading(text, *key) or name))
        rank = (method == "نص", rows and rows[0][3], round(coverage, 1), sum(len(x[1]) for x in rows))
        if (*key, kind) not in best or rank > best[(*key, kind)][0]:
            best[(*key, kind)] = (rank, r, name, d["sha"], method, rows, coverage, text)
    for (number, year, kind), (_, r, name, digest, method, rows, coverage, text) in sorted(best.items()):
        title = (heading(text, number, year) if method == "نص" else "") or name
        b.add("drive-" + r["id"], " ".join(title.split()), kind, number, year, "ملفات الدرايف", "غير محدد", r["url"], digest, method, rows, coverage)
    return skipped


def archive_scans(b, root):
    """Laws only the Manshurat archive holds. The text must carry the number and year of its record."""
    home = root / "manshurat"
    best = {}
    skipped = []
    records = [("قانون", *r) for r in listed(home)] + [("لائحة", *r) for r in listed(home, "regulations")]
    for kind, address, name, number, year in records:
        fixed = RULES.get("msh-" + name_of(address), {})  # the archive's index misnumbers some records
        number, year = fixed.get("number", number), fixed.get("year", year)
        file = next((f for f in (home / "files").glob(name_of(address) + ".*") if f.suffix != ".html"), None)
        if not file or not number or not year or b.held(number, year, kind, name):
            continue
        link = SITE + "/" + address
        text, method = text_of(home, file.stem)
        if method != "نقل من الصورة":  # machine reading gets the numbers of these scans wrong
            skipped.append([link, "نسخة مصورة لم تُنقل وتُراجع بعد"])
            continue
        if len(text) < 200:
            skipped.append([link, "نص غير مقروء أو قصير"])
            continue
        issue, text = text.split("\n", 1)  # the first line names the gazette issue
        head = " ".join(tidy(text[:900]).translate(DIGITS).split())
        own = next((m for m in KEY.finditer(head) if (m[1].lstrip("0"), m[2]) == (number, year)), None)
        if not own:
            skipped.append([link, "رقم الصفحة لا يطابق العنوان"])
            continue
        if ISSUED_ABROAD.search(text) or SYRIAN.search(" ".join(text.split())):
            skipped.append([link, "قانون غير مصري"])
            continue
        if kind == "قانون" and "قانون" not in head[max(0, own.start() - 20):own.start() + 12]:
            kind = "قرار"  # the archive lists some decisions among the laws
            if b.held(number, year, kind, name):
                continue
        title = heading(text, number, year) or f"{kind} رقم {number} لسنة {year}: {name}"
        law, attached = scan_annexes(text, link)
        rows, coverage = pieces(law, link, amending(title + " " + name))
        if not rows:
            skipped.append([link, "لا يوجد نص مواد"])
            continue
        rows += attached
        rank = (rows[0][3], round(coverage, 1), sum(len(x[1]) for x in rows))
        if (number, year, kind) not in best or rank > best[(number, year, kind)][0]:
            best[(number, year, kind)] = (rank, file, title, link, method, rows, coverage, issue.strip())
    for (number, year, kind), (_, file, title, link, method, rows, coverage, issue) in sorted(best.items()):
        b.add("msh-" + file.stem, " ".join(title.split()), kind, number, year, "منشورات قانونية", "غير محدد", link, sha(file.read_bytes()), method, rows, coverage, issue)
    return skipped


def amendments(db):
    """Warn on laws changed since 2024: a consolidated copy may predate the change."""
    rows = db.execute("select id,title,number,year,kind,note from edition").fetchall()
    changes = {}
    for _, title, number, year, kind, _ in rows:
        plain = title.translate(DIGITS)
        if kind != "قانون" or year < "2024" or not re.search("تعديل|استبدال", plain):
            continue
        targets = {(m[1].lstrip("0"), m[2]) for m in KEY.finditer(plain)}
        targets.discard((number, year))
        clean = re.sub(r"[^ء-ي0-9]+", " ", normalize(plain))
        for name, key in () if targets else NAMES.items():
            if name.startswith("قانون ") and name + " " in clean + " ":
                targets |= {(n, y) for i, _, n, y, _, _ in rows if i == key}
        for t in targets - {(number, year)}:
            changes.setdefault(t, set()).add((year, number))
    for key, _, number, year, kind, note in rows:
        found = sorted(c for c in changes.get((number, year), ()) if c > (year, "")) if kind == "قانون" else []
        if found:
            text = "صدر له تعديل بالقانون " + " و".join(f"{n} لسنة {y}" for y, n in found) + "، راجع هل يشمل هذه المادة"
            db.execute("update edition set note=? where id=?", ("، ".join(filter(None, [note, text])), key))
    return len(changes)


def amended_status(db):
    """An amending law of undetermined status says what is known of the law it amends. Its own status is not inferred from that."""
    rows = db.execute("select id,title,number,year,kind,status,note from edition").fetchall()
    known = {(n, y): s for _, _, n, y, kind, s, _ in rows if kind == "قانون"}
    count = 0
    for key, title, number, year, kind, status, note in rows:
        if kind != "قانون" or status != "غير محدد" or not amending(title):
            continue
        targets = {(m[1].lstrip("0"), m[2]) for m in KEY.finditer(title.translate(DIGITS))} - {(number, year)}
        said = [f"{n} لسنة {y} ({known[(n, y)]})" for n, y in sorted(targets, key=lambda t: t[::-1]) if known.get((n, y), "غير محدد") != "غير محدد"]
        if said:
            text = "قانون معدِّل، وحالة ما يعدله عندنا: " + " و".join(said)
            db.execute("update edition set note=? where id=?", ("، ".join(filter(None, [note, text])), key))
            count += 1
    return count


def bis_key(item):
    """("38", "2") for 38 مكررًا (2), None for a plain number."""
    m = re.match(r"(\d+)\s*مكرر[اً]*\s*(\d{1,2}|[أ-ي])?(?![ء-ي])", item.translate(DIGITS))
    return (m[1], (m[2] or "").replace("أ", "ا")) if m else None


def added(db):
    """Name the articles مكررة that an amending law carries and the held copy of the amended law lacks."""
    laws = {}
    for key, title, number, year in db.execute("select id,title,number,year from edition where kind='قانون'"):
        laws.setdefault((number, year), []).append((key, title))
    held, numbers = {}, {}
    for key, item in db.execute("select edition,item from article where item not like ?", (f"%{QUOTED}%",)):
        held.setdefault(key, set()).add(bis_key(item))
        if item.isdigit():
            numbers.setdefault(key, set()).add(item)
    missing = {}
    for key, item in db.execute("select edition,item from article where item like ?", (f"%مكرر%{QUOTED}%",)).fetchall():
        number, year, title = db.execute("select number,year,title from edition where id=? and kind='قانون'", (key,)).fetchone() or ("", "", "")
        targets = {(m[1].lstrip("0"), m[2]) for m in KEY.finditer(title.translate(DIGITS))} - {(number, year)}
        found = bis_key(item)
        if len(targets) != 1 or not found:
            continue
        for base, _ in laws.get(*targets, []):
            if found[0] in numbers.get(base, ()) and found not in held[base]:
                missing.setdefault(base, {}).setdefault((int(found[0]), found[1]), set()).add((year, number))
    for base, items in missing.items():
        names = [f"{n} مكررًا{' ' + sub if sub else ''} (القانون " + " و".join(f"{b} لسنة {a}" for a, b in sorted(by)) + ")" for (n, sub), by in sorted(items.items())]
        text = "مواد وردت في قوانين معدِّلة وليست في هذه النسخة: " + "، ".join(names[:12]) + (" وغيرها" if len(names) > 12 else "")
        note = db.execute("select note from edition where id=?", (base,)).fetchone()[0]
        db.execute("update edition set note=? where id=?", ("، ".join(filter(None, [note, text])), base))
    return len(missing)


def build(old, root, model):
    tmp = root / "statutes.tmp"
    b = Builder(tmp)
    codes(b, old, root)
    skipped = firm(b, root)
    archive(b, old)
    skipped += web(b, root) + drive(b, root) + archive_scans(b, root)
    print("articles still cut", len(b.cut), b.cut)
    print("articles completed from the second copy", len(b.filled), b.filled)
    report = b.write()
    print("amended laws", amendments(b.db), "amending laws noted", amended_status(b.db), "copies lacking added articles", added(b.db))
    b.db.commit()
    with (root / "statutes.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["المعرف", "القانون", "النوع", "الرقم", "السنة", "المصدر", "الحالة", "طريقة القراءة", "المواد", "اكتمال التسلسل", "الرابط"])
        w.writerows(report)
    with (root / "drive-skipped.csv").open("w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f).writerows([["الملف", "السبب"], *skipped])
    q = b.db.execute
    print("editions", q("select origin,method,count(*) from edition group by 1,2").fetchall())
    print("articles", q("select origin,method,whole,count(*) from article join edition on edition=edition.id group by 1,2,3").fetchall())
    print("status", q("select status,count(*) from edition group by 1").fetchall(), "skipped", Counter(s for _, s in skipped))
    if model:
        text = "select {},title||' '||body{} from article join edition on edition=edition.id{} where title not like '%حساب ختام%'"
        embed(b.db, model, text.format("article.id", "", "") + " order by length(body)", root / "statutes.db", text.format("", ",encoded", " join vector on vector.id=article.id").replace("select ,", "select "))
    assert q("pragma integrity_check").fetchone()[0] == "ok"
    b.db.close()
    if model:
        tmp.replace(root / "statutes.db")


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv) > 3 else None)
