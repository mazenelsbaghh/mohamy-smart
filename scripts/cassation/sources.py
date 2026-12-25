"""Parse publication metadata and extract evidence. Only exact identities join."""

import csv
import datetime
import gzip
import hashlib
import json
import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import urlsplit

MONTHS = [
    "يناير",
    "فبراير",
    "مارس",
    "ابريل",
    "مايو",
    "يونيو",
    "يوليو",
    "اغسطس",
    "سبتمبر",
    "اكتوبر",
    "نوفمبر",
    "ديسمبر",
]
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹أإآى", "01234567890123456789اااي")
MARKS = re.compile(r"[\u064b-\u065fـ\u200b-\u200f\u202a-\u202e\u2066-\u2069]")
TITLE = re.compile(
    r"^\(?\s*الطعن\s*(?:رقم)?\s*(\d+)\s*لسنة\s*(\d+)\s*(?:قضائية|القضائية|ق)\s*[-–( ]*جلسة\s*(\d+)\s*/\s*(\d+)\s*/\s*(\d+)"
)
FOREIGN = re.compile(
    "العليا|دستورية|التمييز|دبي|الامارات|ابو ظبي|رجال القض|رجال قض|تنازع|مجلس الدولة|الكويت|المحكمة الاتحادية|ادارية عليا|محكمة القضاء الاداري|طلب رقم"
)
DATE = re.compile(
    r"(\d{1,2})\s*(?:من )?(" + "|".join(MONTHS) + r")\s*(?:ل?سنة\s*)?(\d{4})"
)
HEADER = re.compile(
    r"(?:الطعن|القضية)\s*(?:رقم)?\s*(\d+)\s*ل?سنة\s*(\d+)\s*(?:القضائية|ق)"
)
FULL = re.compile(
    r"(?:المحكمة\s*[-—. :]*\s*(?:بعد|حيث|وحيث|لما|من حيث|ومن حيث|اولا :)|بعد (?:الاطلاع|مطالعة) علي (?:الاوراق|اوراق)|(?:ومن حيث ان|وحيث ان) (?:الطعن|مما ينعاه|الطاعن|مبني|مبني الطعن))"
)
END = re.compile(
    "رفض|برفض|نقض|الاعادة|الاحالة|بعدم قبول|عدم قبول|الزام|بطلان|تخليص|براءة|سقوط|تأييد|تاييد|المصروفات|غير مقبول|التصحيح|الطعن|علي غير اساس|يتعين|واقرار الحكم|وجب"
)
KEY = tuple[int, int, str]


def normal(text):
    return " ".join(
        MARKS.sub("", unicodedata.normalize("NFKC", text)).translate(DIGITS).split()
    )


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream)
        next(rows)
        yield from rows


def key(row):
    return int(row[0]), int(row[1]), datetime.date.fromisoformat(row[2]).isoformat()


def day(d, m, y):
    if int(d) > 1900:
        d, y = y, d
    try:
        return datetime.date(int(y), int(m), int(d)).isoformat()
    except ValueError:
        return ""


def arabic_date(value):
    s = (
        normal(value)
        .replace("يونيه", "يونيو")
        .replace("يونية", "يونيو")
        .replace("يوليه", "يوليو")
        .replace("يولية", "يوليو")
    )
    m = DATE.search(re.sub(r"\b(?:اول|الاول|االول)\b", "1", s))
    return day(m[1], MONTHS.index(m[2]) + 1, m[3]) if m else ""


def title_key(title):
    t = normal(title)
    m = TITLE.match(t)
    if not m or FOREIGN.search(t):
        return None
    dt = day(*m.groups()[2:])
    if not dt or not (1 <= int(m[2]) <= 96 and 0 < int(m[1]) <= 999999):
        return None
    return int(m[1]), int(m[2]), dt


@dataclass(frozen=True)
class Evidence:
    identity: KEY
    title: str
    url: str
    branch: str
    text: str
    kind: str
    page: str = ""
    articles: str = ""


def riwaq_branch(tags):
    types = set()
    for name in map(normal, tags):
        if name in ("نقض جزائي", "نقض جنائي"):
            types.add("جنائي")
        if name in ("نقض مدني", "نقض تجاري", "نقض عمال", "نقض ايجارات"):
            types.add("مدني")
    return next(iter(types)) if len(types) == 1 else ""


def conflict(k, text):
    number = HEADER.search(text[:800])
    if number and (int(number[1]), int(number[2])) != k[:2]:
        return "الرقم أو السنة يخالفان العنوان"
    dt = arabic_date(text[:110]) if "جلسة" in text[:25] else ""
    if not dt and "الموافق" in text[:590]:
        dt = arabic_date(text.split("الموافق", 1)[1][:80])
    if dt and dt != k[2]:
        return "تاريخ المتن يخالف العنوان"
    if not number or not dt:
        return "لا تكتمل بيانات الطعن داخل المتن"
    return ""


def has_reasons(text):
    m = FULL.search(text)
    return bool(m and len(text) - m.start() >= 420 and END.search(text[-850:]))


def parse_article(row):
    url, title, raw, tags = row
    k = title_key(title)
    if not k or urlsplit(url).hostname != "ahmedazimelgamel.blogspot.com":
        return None, None
    text = " ".join(raw.split())
    t = normal(text)
    br = riwaq_branch(tags)
    issue = conflict(k, t)
    if (
        not br
        or FOREIGN.search(t[:155])
        or re.search(
            "دائرة طلبات|رجال القضاء|الطلب رقم|المحكمة الدستورية العليا|محكمة التمييز",
            t[:420],
        )
    ):
        issue = "الفرع أو المحكمة أو نوع الطلب يحتاج تحققًا"
    if not issue and len(t) < 250:
        issue = "النص قصير"
    kind = "reasons" if has_reasons(t) else "extract"
    page = re.search(r"\bص\s*(\d+)", normal(title))
    return Evidence(k, title, url, br, text, kind, page[1] if page else ""), issue


def articles(path):
    seen = set()
    for part in sorted((path / "riwaq").glob("*.gz")):
        with gzip.open(part, "rt") as f:
            rows = json.load(f)[0]
        for row in rows:
            if row[0] not in seen:
                seen.add(row[0])
                yield parse_article(row)


def court_entries(path):
    for part in sorted((path / "cc").glob("books-*.json")):
        data = json.loads(part.read_text())
        for row in data["documents"]["data"]:
            if "النقض" not in str(row["court"]):
                continue
            link = "https://cc.gov.eg/heritage/documents/" + str(row["id"])
            yield link, row, data["book"]


def court_issue(k, row):
    label = normal(row["date_label"] or "")
    numeric = re.match(r"(\d{1,2})\s*[-/—–]\s*(\d{1,2})\s*[-/—–]\s*(\d{4})", label)
    dt = day(*numeric.groups()) if numeric else arabic_date(label)
    title = normal(row["title"] or "") + " " + label
    ref = re.search(r"(?:القضية|الطعن)\s*(?:رقم)?\s*(\d+)\s*(?:ل?سنة|س)\s*(\d+)", title)
    if not ref or not dt:
        return "الفهرس يحتاج قراءة الصفحة الأصلية"
    if (int(ref[1]), int(ref[2]), dt) != k:
        return "اختلاف في رقم أو سنة أو تاريخ الفهرس الرسمي"
    return ""
