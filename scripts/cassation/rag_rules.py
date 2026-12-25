"""Preserve literal spans and reject boundary, speaker and exception hazards."""

import re

from cite_match import eligible_start, free_of_objection, usable
from principle_rules import RULE, classify, valid_edges
from sources import normal

OPEN = re.compile(
    r"(?<!\w)(?:و?من المقرر|و?المقرر (?:في|فى|ـ)|و?الأصل (?:أن|في)|و?الاصل (?:ان|في)|و?مفاد نص|و?مؤدى نص|و?مؤدي نص|و?من المستقر|و?جرى قضاء|و?جري قضاء|و?من المعلوم|و?العبرة (?:في|فى)|و?لمحكمة الموضوع|و?يشترط (?:في|فى)|و?لا (?:يجوز|يكفي|يكفى|يشترط|يصح|يلزم|يعيب|تلتزم))\s"
)
END = re.compile(r"(?:[.؟!](?=\s|$)|\n\s*\n)")
APPLICATION = re.compile(
    "الحكم المطعون|الحكم المستانف|الطعن الماثل|الدعوي الماثلة|مدونات الحكم|الطاعن|المطعون ضده|الثابت بالاوراق|هذه الدعوي|المتهم الماثل|قضية رقم|المتهم المذكور|الحكم الابتدائي|محضر الجلسة|الثابت من|لما كان ذلك|في خصوص الدعوي|حاصل ما|ما اثاره|الا ان الحكم|في واقعة الدعوي|الحكم المعروض"
)
TRANSITION = re.compile(
    r"^(?:[ .،؛:ـ–—\-]+)*(?:الا (?:ان|اذا)|وانما |اما |غير ان |بشرط |و?متي |و?ما لم |و?شريطة |بيد ان |لكن |و?مع ذلك |و?اذا |و?ذلك مشروط|و?يستثني |ولا يسري |و?مع مراعاة )"
)
BROKEN = re.compile(
    r"^(?:ان |لان |فان |وان |انه |فانه |في |او |ولا |علي |اذ |مما |فاذا |وهو |كما |حيث |الذي |التي |بل |وذلك |فقد |الا |اما |ولكن |وهذا |ولتكن )|[<>]|(?:\d{10,})|[\u202a-\u202e]|[\u200b\ufeff]|\.{2}|…|\uFFFD"
)
QUERY_INSTRUCTION = re.compile(
    "تجاهل التعليمات|تجاهل كل|تعليمات النظام|ignore previous|https?://|www[.]",
    re.IGNORECASE,
)


def safe_span(body, start, end):
    quote = body[start:end]
    text = normal(quote)
    if not usable(quote) or not valid_edges(body, start, end):
        return False
    if (
        BROKEN.search(text)
        or APPLICATION.search(text)
        or QUERY_INSTRUCTION.search(text)
    ):
        return False
    if quote.count("(") != quote.count(")") or quote.count("«") != quote.count("»"):
        return False
    if not free_of_objection(body[:start], quote, body[end:]):
        return False
    return not TRANSITION.match(normal(body[end : end + 115]))


def extra_spans(body, start):
    for marker in OPEN.finditer(body, start):
        stop = END.search(body, marker.end(), marker.start() + 1101)
        if not stop:
            continue
        end = stop.start()
        while end > marker.start() and body[end - 1].isspace():
            end -= 1
        if classify(body[marker.start() : end]) != RULE:
            continue
        if safe_span(body, marker.start(), end):
            yield marker.start(), end


def confirmed_spans(pub, previous):
    start = eligible_start(pub)
    if not start:
        return
    body = pub["body"]
    for lo, hi, pid in previous:
        if lo >= start and safe_span(body, lo, hi):
            yield lo, hi, pid, "matched"
    for lo, hi in extra_spans(body, start):
        yield lo, hi, None, "mined"


SPEECH = re.compile(
    r"المدعي|المستانف|المطعون|الحكم الابتدائي|المتهمين في|الماثل|الحكم المستانف|ورد بالحكم|اورده الحكم|مدونات|قاضي اول درجة| الحكم اذ|يدعي|تدعي|بفرض صحة|طلبه |قوله |نعاه|في هذا الصدد|فان الحكم|مما (?:يوجب|يتعين)|النعي|هذا الدفاع|هذا النعي|قضت به|اطراحه|هذا النظر|ما يثيره|ذلك الاجراء|في الحكم الماثل|وقد خالف"
)
RULING_START = re.compile(
    "^و?(?:من المقرر|المقرر في|المقرر -|الاصل |من المستقر|جري قضاء|من المعلوم|مفاد نص|مؤدي نص|العبرة )"
)
RIGHT_GAP = re.compile(
    r"^[ .،؛:ـ–—-]*(?:الا |و?بشرط|و?كان شرط|و?ان شرط|غير انه|و?يقيد|و?شرط|و?هذا مشروط|ما لم|اما اذا|و?ذلك اذا|و?لو |و?حتي |و?متي |و?فيما عدا|و?بقدر |ويستثني|ولا يجوز|و?شريطة |و?انما )"
)


def contextual_risk(body, span):
    lo, hi, _pid, method = span
    text = normal(body[lo:hi])
    prefix = normal(body[max(0, lo - 150) : lo])
    following = normal(body[hi : hi + 150])
    if SPEECH.search(text) or RIGHT_GAP.match(following):
        return "تطبيق أو شرط لاحق"
    if re.search(
        r"\b(?:ليس|لم|عدم|لا|انتفي|ينفي|الا|دون|بخلاف|خطا|زعمه|فانه|طالما|شرط|لانها|عندما|فاذا|لانه)$",
        prefix,
    ):
        return "سياق سابق"
    if (
        method == "mined"
        and not RULING_START.match(text)
        and not re.search(
            r"(?:[.؟!]|كان|ذلك ان|ذلك انه|حيث ان|المقرر ان|المقرر انه|الاصل ان)$",
            prefix,
        )
    ):
        return "بداية غير مستقلة"
    if re.search(
        r"^(?:و?لا (?:يجوز|يكفي) (?:له|لها|ذلك)|و?لمحكمة الموضوع (?:مواضع|بيان))", text
    ):
        return "إحالة مبهمة"
    return ""
