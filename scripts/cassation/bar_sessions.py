"""Match published Egyptian Bar articles conservatively. Post dates are never sitting dates."""

import html
import json
import re
from collections import Counter, defaultdict
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

from bar_media import SEARCH
from export import save
from sources import arabic_date, day, normal

DOCKET = re.compile(
    r"(?:الطعن|طعن)\s*(?:المقيد\s*(?:في جدول المحكمة\s*)?)?(?:ب?رقم\s*)?(\d{1,6})\s*ل?سنة\s*(\d{1,2})(?!\d)"
)
DATE_HINT = re.compile(r"(?:جلسة|بتاريخ|الصادر في|الصادر بتاريخ)\s*[،:،\-]*\s*")
NUMERIC = re.compile(r"(\d{1,4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,4})")
RULER = re.compile(
    r"(?:ف?لهذه الاسباب|لذلك|فلهذا|لما تقدم)[ .،:؛\-]*(?:ف?حكمت|رفضت|نقضت|قضت|قررت) (?:هذه )?(?:المحكمة|محكمة النقض|الهيئة)(?! الاستئنافية| الابتدائية| الاقتصادية| الادارية| الدستورية| العليا)|(?:حكمت|نقضت|قضت|رفضت) المحكمة[ :،.\-]+(?:بقبول|بنقض|بعدم|الطعن|الحكم المطعون|برفض|بالغاء|ببراءة|اولا)"
)
FACTS = re.compile(
    r"(?:الوقائع|الوقايع|تتحصل في|تتلخص في|تخلص في|واقعة الدعوي|واقعات الدعوي|واقعة القضية|اتهمت النيابة|النيابة العامة اتهمت)"
)
COURT = re.compile("بعد (?:الاطلاع|المطالعة|مطالعة)|وحيث ان|من حيث ان|حيث ان الطعن")
REASON = re.compile("وحيث ان|لما كان|المقرر|من حيث ان|وحيث انه")
BRANCH_BAD = re.compile(
    "محكمة النقض (?:الفرنسية|المغربية|العراقية)|محكمة التمييز|المحكمة الادارية العليا|محكمة القضاء الاداري|محكمة دستورية|دستورية عليا|محكمة النقض الفلسطينية"
)


def hearing(label):
    hint = DATE_HINT.search(label[:51])
    if not hint:
        return ""
    value = label[hint.end() : hint.end() + 36]
    if m := NUMERIC.match(value):
        return day(*m.groups())
    return arabic_date(value)


def terminal(text):
    for m in reversed(list(RULER.finditer(text[-1150:]))):
        clause = text[-1150:][m.start() :]
        if len(clause) < 38 or re.search(
            "طعن .*بطريق النقض|يتعين نقض|قضت بتاييد|استانف |غير سديد|يتعين رفض|اودعت النيابة",
            clause,
        ):
            continue
        if re.search(
            "بنقض|بقبول|برفض|نقضت المحكمة|رفضت المحكمة|بالتاييد|باال?لغاء|براءة|الطعن|احالة|بعدم قبول",
            clause,
        ):
            return clause
    return ""


def defects(s):
    prefix = s[:720]
    flags = []
    if "محكمة النقض" not in prefix or BRANCH_BAD.search(prefix):
        flags.append("جهة الحكم")
    end = terminal(s)
    before = s[: -len(end)] if end else s
    if not end:
        flags.append("المنطوق")
    if not FACTS.search(before):
        flags.append("الوقائع")
    if len(before) < 1320 or not COURT.search(before) or not REASON.search(before):
        flags.append("الأسباب")
    if re.search("للاطلاع علي (?:الحكم|النص)|اضغط هنا|يتبع|باقي الحكم", s[-260:]):
        flags.append("إحالة خارجية")
    return flags


def article_set(directory):
    seen = set()
    for stem in SEARCH:
        for file in sorted(directory.glob(stem + "-*.json")):
            for post in json.loads(file.read_text()):
                if post["id"] in seen:
                    continue
                seen.add(post["id"])
                if urlsplit(post["link"]).hostname != "egyls.com":
                    raise ValueError(post["link"])
                if not "الطعن" in post["content"]["rendered"]:
                    continue
                yield post


def read_publication(post):
    content = BeautifulSoup(post["content"]["rendered"], "lxml")
    plain = content.get_text(" ", strip=True)
    text = normal(plain)
    match = DOCKET.search(text[:465])
    if not match:
        return None
    a, y = map(int, match.groups())
    dt = hearing(text[match.end() :])
    if not a or not y or y > 96:
        return None
    return a, y, dt, plain, text


def screen(db, folder, dest):
    pairs = defaultdict(dict)
    for i, a, y, dt in db.execute(
        "SELECT Id,Appeal,JudicialYear,SessionDay FROM LibraryEntry"
    ):
        pairs[a, y][dt] = i
    counts = Counter()
    trail = []
    matched = defaultdict(list)
    for post in article_set(folder):
        counts["posts"] += 1
        if not (row := read_publication(post)):
            continue
        a, y, dt, plain, s = row
        title = html.unescape(post["title"]["rendered"])
        flags = defects(s)
        candidates = pairs.get((a, y), {})
        key = candidates.get(dt)
        reason = (
            "تطابق الجلسة"
            if key
            else "تاريخ غير وارد"
            if not dt
            else "تاريخ مختلف"
            if candidates
            else "خارج الفهرس"
        )
        counts["dockets"] += 1
        counts[reason] += 1
        if not flags:
            counts["structure " + reason] += 1
        trail.append(
            [
                post["id"],
                a,
                y,
                dt,
                key,
                reason,
                "، ".join(flags),
                title,
                post["link"],
                len(s),
                ",".join(map(str, candidates.values())),
            ]
        )
        if not flags:
            matched[a, y, dt].append([key, post["id"], title, post["link"], plain])
    save(
        dest / "articles.csv",
        [
            "رقم النشر",
            "الطعن",
            "السنة",
            "تاريخ الجلسة في مقدمة النشر",
            "معرف مطابق",
            "المطابقة",
            "عناصر لم يثبتها الفحص",
            "المقال",
            "المصدر",
            "محارف",
            "قيود لنفس الرقم والسنة للفحص فقط",
        ],
        trail,
    )
    print(counts)
    return matched
