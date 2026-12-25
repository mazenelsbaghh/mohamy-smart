"""Conservative editorial triage, never a legal approval."""

import re
import unicodedata
from dataclasses import dataclass

from sources import DIGITS, MARKS, normal

# Only remove editorial numbering. A bare article number or sentence digit matters.
NUMBER = re.compile(r"^(?:\(\s*\d{1,2}\s*\)|\d{1,2}\s*[-–—ـ])\s*(?=[ء-ي])")
COURT = re.compile(
    r"(?<!\w)المحكمة\s*[-ـ—. :]*\s*(?:بعد (?:الاطلاع|مطالعة)|و?من حيث|و?حيث (?:ان|إن|أن)|لما كان)"
)
FACTS = re.compile(
    r"الوقائع\s*[:.-]*\s*(?:اتهمت|اسندت|احالت|اقامت?|تتحصل|تخلص|ادعت|قدمت|تتلخص)|برئاسة السيد|برياسة السيد|وعضوية السادة|فطعنت? .{0,30} بطريق النقض"
)
PARTY = re.compile(
    r"^(?:و?من حيث ان |و?حيث ان |و?ان )?(?:حاصل |مبني |مؤدي |موجز )?(?:ما (?:ينعاه|تنعاه|ينعي|تنعي|يعيبه|يثيره) |(?:الطاعن\w*|النيابة العامة) (?:ينع|تنع|يدفع|تدفع|يقول|تقول|يتمسك|تتمسك)|النعي (?:علي|بهذا)|سبب الطعن|دفاع الطاعن|تمسك الطاعن)"
)
CASE = re.compile(
    r"^(?:اذا |متي |لما )(?:اذنت |تسلم |كان الظاهر |كان الثابت |كان الحكم |كان ما |كانت المحكمة |كان المتهم |كان المدعي |كان المستفاد )|هذا الوجه|في غير محله|علي غير اساس|الحكم قد|يتعين نقضه|مما يعيبه|الرد عليه|ادانته|قضي ب|هذه الدعوي|المحكمة اذ |(?:تلك|هذه) الظروف|وهو ما|عاب عليه|^(?:اذا|متي|لما) كان(?:ت)? (?:الواقعة|الحكم قد|المتهم قد|المدعي|المجني|الثابت|المحكمة قد)|(?:هذا|ذلك) الحكم|في خصوص الدعوي|الحكم المستأنف|هذه الواقعة|الحكم قد (?:اثبت|استظهر|ادان)|الحكم المطعون فيه|الطاعن(?:ة|ين|ان)?\b|المطعون ضد|الحكم الابتدائي|الدعوي (?:الراهنة|الماثلة|الحالية)|الحالة (?:المعروضة|الماثلة)|الحكم محل الطعن|ما (?:ينعاه|تنعاه|يثيره|تثيره)|الطعن الماثل|الثابت (?:من|في|بال)اوراق|لما كان ذلك|فانه يكون قد|فان النعي|حسبما يبين|التهمة المسندة|الحكم المستأنف|مثال[ .،:]|المتهم (?:قد|في هذه|في الدعوي)"
)
LABEL = re.compile(
    r"^(?:الموجز|عنوان|القاعدة رقم|الطعن رقم|الموضوع|موجز|الفهرس)|(?:^|[. ])(?:اثره|مؤداه|علته|علة ذلك|مناطه|اساسه|شرطه|حكم ذلك|حد ذلك|مفاده|ماهيته)\s*[.؟]|[؟?]"
)
FORM = re.compile(
    r"من المقرر|جر[يت] (?:به )?قضاء|جري عليه (?:قضاء|العمل)|استقر (?:قضاء|عليه)|الاصل (?:ان|في)|(?:مؤدي|مفاد|مقتضي) (?:نص|المادة|المواد|حكم|ذلك)|النص في (?:المادة|الفقرة)|يدل علي ان|المقصود ب|يشترط|لا (?:يجوز|يصح|يشترط|يكفي|يعد|يقبل|يملك|يعيب|يعتبر|يمنع|يترتب|يلزم|يحق|محل|ينال|تلتزم|تصح|تجوز|يجدي|يبطل|ينبغي|يكون|عبره|عبرة|حجية|تقوم|يستلزم)|(?:^| )(?:يجب|يتعين|يجوز|يكفي|يلزم|يحق|يقتضي|يترتب|مناط|لمحكمة الموضوع|لقاضي الموضوع|للمحكمة|من حق|من سلطة|من المعلوم|من المسلم|من المستقر|العبرة|المراد|المناط|القاعدة|جريمة|العلة) |لم (?:يشترط|يرسم|يوجب)|ما دام|ما لم|كلما كان|كل من |بحيث |متي (?:كان|ثبت|تحقق)|من شان|اذا كان.{10,} (?:فان|فلا|فهو|وجب|كان|جاز)|لازم ذلك|انما (?:يكون|يجب|يجوز|يقصد|يتحقق|يدرك)"
)
DAMAGE = re.compile(
    r"^النعي في المادة|�|\.{3,}|…|[a-zA-Z]{6,}|(?:^| )(?:اال|األ|إال)\w+|(?:^| )(?:ان|او|من|في|الي|التي|الذي|لان|ثم|حيث|علي|كل|اذا|فان|وكان|الا|لم|ما|عن|كما|ولا|قد|بين|هذا|لا|و|ا)[ ،]*$"
)
RULE = "صياغة عامة تحتاج مقابلة"
SUMMARY = "موجز أو عنوان"
SPECIFIC = "تطبيق على واقعة"
OUTSIDE = "وقائع أو عرض دفع"
CHECK = "يحتاج قراءة السياق"
CORRUPT = "نص طويل أو ملتبس أو منقوص"
CONFIRMED = "صياغة عامة طابقت الأسباب"
OFFICIAL = "صياغة عامة في ملخص رسمي"
DUP = "تكرار داخل نفس الجلسة"


def trim_heading(body, part):
    # An offset can land inside the first word of the next section, including a stretched heading.
    pid, quote, lo, hi = part
    if body[lo:hi] != quote or hi - lo != len(quote):
        raise ValueError(("Offset discrepancy", pid))
    last = re.search(r"(?<=\s)ا[لـ]*(?:م[حکكـ]*|و[قـ]*)?$", quote)
    if last and re.match(
        r"^(?:الوقائع|المحكمة)\b", normal(body[lo + last.start() : hi + 32])
    ):
        quote = quote[: last.start()].rstrip()
    return pid, quote, lo, lo + len(quote)


def clean_quote(quote):
    return NUMBER.sub(
        "", " ".join(unicodedata.normalize("NFKC", quote).translate(DIGITS).split())
    )


def classify(quote):
    text = normal(clean_quote(quote))
    if len(text) > 2100:
        return CORRUPT
    if FACTS.search(text) or PARTY.search(text):
        return OUTSIDE
    if DAMAGE.search(text) or text.count("(") != text.count(")"):
        return CORRUPT
    if LABEL.search(text) or text.count('"') >= 4 or len(text.split()) < 12:
        return SUMMARY
    if CASE.search(text):
        return SPECIFIC
    if (
        FORM.search(text)
        and len(text) >= 90
        and not re.search(
            r"(?:^| )الطعن رقم |^و(?:اذ|حيث)|[.] (?:الوقائع|المحكمة) ", text
        )
    ):
        return RULE
    return CHECK


def compact(text):
    return "".join(ch for ch in normal(text) if not ch.isspace())


@dataclass(frozen=True)
class Reasons:
    doc: int
    start: int
    raw: str
    flat: str
    offsets: list

    @classmethod
    def from_body(cls, doc, body):
        split = COURT.search(body)
        if not split:
            return None
        tail = body[split.end() :]
        letters, places = [], []
        for pos, char in enumerate(tail):
            if char.isspace() or MARKS.fullmatch(char):
                continue
            token = unicodedata.normalize("NFKC", char).translate(DIGITS)
            letters.append(token)
            places.extend([pos] * len(token))
        return cls(doc, split.end(), tail, "".join(letters), places)

    def match(self, quote):
        needle = compact(clean_quote(quote).strip(" .،؛•"))
        if len(needle) < 65:
            return None
        offset = self.flat.find(needle)
        if offset < 0:
            return None
        left = self.offsets[offset]
        right = self.offsets[offset + len(needle) - 1] + 1
        if not valid_edges(self.raw, left, right):
            return None
        if compact(self.raw[left:right]) != needle:
            return None
        return (self.doc, self.start + left, self.start + right)


def valid_edges(raw, left, right):
    if right < len(raw) and raw[right].isalnum():
        return False
    if (
        left
        and raw[left - 1].isalnum()
        and not re.search(
            r"(?:^|\s)(?:و|ف|وان|وأن|وإن|انه|أنه|وأنه|فإن|فان)$", raw[:left]
        )
    ):
        return False
    return not re.search(
        r"(?:^|\s)(?:و?لا|ليس|لم|غير|عدم|الا|دون|ينفي|نفي|بخلاف|خطا|خلافا|نقيض)\s*$",
        normal(raw[:left]),
    )
