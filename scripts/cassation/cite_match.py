"""Select attributable excerpts from a single identified cassation decision."""

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from expansion import session
from harvest import BLOG, LAW, MKS
from ingest import book_key
from library3 import VISUAL
from principle_rules import COURT, clean_quote, valid_edges
from sources import DIGITS, HEADER, MARKS, arabic_date, normal

OTHER = re.compile(
    r"^(?:احكام )?(?:المحكمة الدستورية|محكمة التمييز|المحكمة الادارية العليا|مجلس الدولة|محكمة الاستئناف)|دائرة طلبات رجال القضاء|الطلب رقم\s*\d+\s*لسنة"
)
PANEL = re.compile(
    r"(?<!\w)(?:المحكمة\s*(?:[-.:ـ—]*\s*)?(?:اولا|وبعد الاطلاع|و?من حيث|حيث ان|لما كان)|الحيثيات\s*بعد الاطلاع)"
)
CLOSE = re.compile(
    r"رفض|نقضه|بنقض|نقض الحكم|نقضت|لا محل|غير محل|غير مقبول|عدم قبول|بعدم قبول|الاعادة|الاحالة|الزام|التصحيح|براءة|سقوط|مصروفات|المصاريف|علي غير اساس|يتعين|برفض|لهذه الاسباب|واقرار الحكم|واالعادة|واالحالة"
)
RISK = re.compile(
    r"ينع[يا]|حاصل النعي|مبني الطعن|تمسك (?:الدفاع|الطاعن)|دفع (?:الدفاع|الطاعن)|طلب الدفاع|قال الحكم|قول الطاعن|قوله|ينقل عن|غير صحيح|ادعي|فيما حاصله|تنع[يا]"
)
ANSWER = re.compile(
    r"لما كان ذلك|من المقرر|مردود|في غير محله|وحيث ان هذا|ذلك ان|الرد علي"
)
QUALIFIER = re.compile(
    r"^[ ،:؛\-]*(?:و?(?:بشرط|ما لم|الا |شريطة|بيد ان|غير ان|متي |مادام|ما دام|طالما |بشرط|بقدر |بما لا|كلما |فيما عدا|اذا |ولو |بمعني |علي ان|وذلك |فقط |دون ان|حيثما ))"
)
NOISY = re.compile(
    r"(?:\.{2,}|…|\? |؟|\[|\]|\(\s*[ابج]\s*\)|[ـ\-]{4}|[=]|\bالطعن رقم |(?:^| )الموجز|\bالقاعدة رقم|(?:^| )(?:الوقائع|المحكمة بعد الاطلاع) )"
)
DROP_LEAD = re.compile(r"^(?:لما|اذ|وحيث|حيث|من حيث|ومن حيث) +(?=(?:كان|ان) )")
IGNORE = re.compile(r"[\s،,؛;:.!?؟()\"«»—–-]")


def identity(pub):
    return pub["appeal"], pub["year"], pub["day"]


def correct_header(pub):
    key = identity(pub)
    if pub["kind"] == "inspected":
        return key == VISUAL
    if pub["trust"] == "book":
        return book_key(pub["body"][:1200]) == key
    header = normal(pub["body"][:1050])[:800]
    m = HEADER.search(header)
    if not m or OTHER.search(header[: m.start()]):
        return False
    date = session(header) or arabic_date(header[:110])
    if not date and "الموافق" in header:
        date = arabic_date(header.split("الموافق", 1)[1][:80])
    return (int(m[1]), int(m[2]), date) == key and urlsplit(pub["url"]).hostname in (
        BLOG,
        LAW,
        MKS,
    )


def eligible_start(pub):
    if not correct_header(pub):
        return None
    body = pub["body"]
    heading = COURT.search(body) or PANEL.search(body)
    if not heading or len(body) - heading.end() < 420:
        return None
    if not CLOSE.search(normal(body[-1250:])):
        return None
    return heading.end()


def free_of_objection(before, excerpt, after):
    prior = normal(before[-225:])
    reply = normal(excerpt[:60])
    objections = list(RISK.finditer(prior))
    if objections and not ANSWER.search(prior[objections[-1].end() :] + " " + reply):
        return False
    if prior.endswith(
        ("خلافا لما", "من الخطا القول", "بزعم ان", "مقولة ان", "علي سند من ان")
    ):
        return False
    following = normal(after[:95])
    if re.match(
        r"^[ ،:؛,–-]*(?:او |الي |حتي |سواء |بغير |بشان |التي |الذي |الا |بما |وانما |اذا |فاذا |وذلك |وعلي ان |وما لم |دون |مع مراعاة |طبقا |وفقا |وهو مشروط|في حال|باعتبار)",
        following,
    ):
        return False
    return not QUALIFIER.search(following)


def usable(quote):
    text = normal(clean_quote(quote))
    return (
        90 <= len(text) <= 1100
        and len(text.split()) >= 15
        and not NOISY.search(text)
        and not RISK.search(text)
        and not text.startswith(
            (
                "واذ ",
                "وهو ",
                "وهي ",
                "هذا ",
                "وذلك ",
                "فانه ",
                "مما ",
                "وكان ذلك ",
                "اذ كان ذلك ",
            )
        )
        and text.count('"') % 2 == 0
        and not re.search(r" \d+ [-—] ", text)
    )


def flattened(text):
    return IGNORE.sub("", MARKS.sub("", text.translate(DIGITS)))


@dataclass(frozen=True)
class Section:
    pub: object
    start: int
    letters: str
    offsets: list

    @classmethod
    def read(cls, pub):
        start = eligible_start(pub)
        if start is None:
            return None
        # Keep coordinates in the original string even when punctuation is skipped.
        raw = pub["body"][start:]
        places = [
            i + start
            for i, ch in enumerate(raw)
            if not MARKS.fullmatch(ch) and not IGNORE.fullmatch(ch)
        ]
        return cls(pub, start, flattened(raw), places)

    def locate(self, quote):
        text = clean_quote(quote).strip(" .،؛•")
        for variant in dict.fromkeys([text, DROP_LEAD.sub("", text)]):
            needle = flattened(variant)
            if len(needle) < 75:
                continue
            index = self.letters.find(needle)
            if index >= 0:
                start = self.offsets[index]
                end = self.offsets[index + len(needle) - 1] + 1
                span = self.check(start, end)
                if span:
                    return span
        return None

    def check(self, start, end):
        raw = self.pub["body"]
        while end < len(raw) and MARKS.fullmatch(raw[end]):
            end += 1
        if not valid_edges(raw, start, end):
            return None
        excerpt = raw[start:end]
        if not free_of_objection(raw[:start], excerpt, raw[end:]):
            return None
        if excerpt.count("(") != excerpt.count(")") or not usable(excerpt):
            return None
        return self.pub, start, end
