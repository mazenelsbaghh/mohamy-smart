import re

from sources import HEADER, normal

BREAK = re.compile(
    r"(?:الوقائع\s*(?:اتهمت|اسندت|تتحصل|تخلص|اقام|ادعت|احالت|اقامت|قدمت)|المحكمة\s*(?:بعد الاطلاع|بعد مطالعة|من حيث|وحيث|حيث|لما كان))"
)
MARKER = re.compile(
    r"(?:^|\s)\(\s*([0-9٠-٩]{1,2})\s*(?:[،,\-–]\s*[0-9٠-٩]{1,2}\s*)?\)\s*(?=[ء-ي])"
)
RULE = re.compile(r"(?:^|\s)([0-9٠-٩]{1,2})\s*[-–ـ]\s*(?=[ء-ي])")


def offset(text, target):
    # Locate normalized section boundaries without changing the source quotation.
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi) // 2
        if len(normal(text[:mid])) < target:
            lo = mid + 1
        else:
            hi = mid
    return lo


def editorial(text):
    plain = normal(text)
    m = HEADER.search(plain[:800])
    if not m:
        return ""
    stop = BREAK.search(plain, m.end())
    end = offset(text, stop.start()) if stop else len(text)
    raw = text[offset(text, m.end()) : end].strip(" _.-ـ")
    return raw if len(raw) >= 60 else ""


def numbered(text, pattern):
    points = []
    for m in pattern.finditer(text):
        if not points and int(m[1]) != 1:
            continue
        if points and (int(m[1]) <= points[-1][0] or int(m[1]) - points[-1][0] > 8):
            continue
        points.append((int(m[1]), m.start()))
    for idx, (_, start) in enumerate(points):
        end = points[idx + 1][1] if idx + 1 < len(points) else len(text)
        s = text[start:end].strip(" _ـ-")
        if len(s) >= 50:
            yield s


def principles(text):
    excerpt = editorial(text)
    if not excerpt:
        return []
    rules = list(numbered(excerpt, RULE))
    if rules and all(len(x) < 3700 for x in rules):
        return rules
    first = next(
        (m.start() for m in RULE.finditer(excerpt) if int(m[1]) == 1), len(excerpt)
    )
    heads = list(numbered(excerpt[:first], MARKER))
    if heads:
        return [x for x in heads if len(x) < 2200]
    if len(excerpt) < 2000:
        return [excerpt]
    return []
