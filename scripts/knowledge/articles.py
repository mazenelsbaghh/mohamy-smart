"""Split a statute into articles. Text is kept as published; only layout control characters are removed."""

import re

DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
UNITS = {"اولي": 1, "ثانيه": 2, "ثالثه": 3, "رابعه": 4, "خامسه": 5, "سادسه": 6, "سابعه": 7, "ثامنه": 8, "تاسعه": 9, "عاشره": 10, "حاديه": 1, "واحده": 1}
TENS = {"عشر": 10, "عشره": 10, **{stem + end: n for stem, n in (("عشر", 20), ("ثلاث", 30), ("اربع", 40), ("خمس", 50), ("ست", 60), ("سبع", 70), ("ثمان", 80), ("تسع", 90)) for end in ("ون", "ين")}}
MARK = re.compile(
    r"(?P<lead>^|\n|[.:؛،)\]]|\s)(?P<all>[ \t]*[\(\[«\"•*\-–]*[ \t]*(?:(?P<al>ال)?ماد[ةه]|(?<=\n)ادة)\s{0,3}(?:رقم)?[ \t]*[\(\[\-–:]*\s{0,3}"
    r"(?:(?P<num>\d{1,4})|(?P<word>(?:ال)?[ء-ي]+(?:[ \t]+(?:و?ال)?(?:عشر(?:[ةه]|ون|ين)?|ثلاث(?:ون|ين)|[أا]ربع(?:ون|ين)|خمس(?:ون|ين)|ست(?:ون|ين)|سبع(?:ون|ين)|ثمان(?:ون|ين)|تسع(?:ون|ين))(?![ء-ي]))?))"
    r"(?P<bis>[ \t]*[\(\[]?[ \t]*مكرر[اً]*(?:[ \t]*[\(\[]?[ \t]*(?:\d{1,2}|[أ-ي])(?=[\s\)\]:\-–.])[ \t]*[\)\]]?)?)?[ \t]*[\)\]»\"]*)"
)


def tidy(text):
    text = re.sub(r"[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00ad]", "", text)
    text = re.sub(r"[\ue000-\uf8ff]", "", text).replace("ـ", "").replace("\r", "\n").replace("\f", "\n").replace("\xa0", " ")
    return re.sub(r"\n{3,}", "\n\n", re.sub(r"[ \t]+", " ", text))


def plain(word):
    return re.sub("[ًٌٍَُِّْ]", "", word).translate(str.maketrans("أإآىة", "ااايه"))


def ordinal(words):
    total = 0
    for w in plain(words).split():
        w = re.sub("^و", "", w) if w.startswith("وال") else w
        w = w.removeprefix("ال")
        if w in UNITS:
            total += UNITS[w]
        elif w in TENS:
            total += TENS[w]
        else:
            return 0
    return total


def marks(text):
    """Line-start headings are trusted. Headings inside a paragraph need the next number in sequence."""
    last = 0
    for m in MARK.finditer(text):
        n = int(m["num"]) if m["num"] else ordinal(m["word"])
        if not n:
            continue
        line = m["lead"] in ("", "\n")
        tail = text[m.end() : m.end() + 25]
        if re.match(r"[ \t]*(?:من |و ?\d|،|,|/ ?\d|إلى|الى|لسنة|فقرة|بند|المشار|المذكور|السابق|سالف)", tail):
            continue
        follows = 0 < n - last <= (3 if line else 1) or (n == last and m["bis"])
        if not line and not follows:
            continue
        if line and not follows and n != 1 and last and not (0 < n - last < 60) and not re.match(r"[ \t]*[:\-–.]*[ \t]*\n", tail):
            continue
        last = n
        yield n, m, bool(m["word"])


AMENDING = re.compile(r"^(?!.*بإصدار).{0,140}?(?:ب|بشأن |في شأن |فى شأن )(?:ال)?(?:تعديل|استبدال|[إا]ضاف[ةه])")
QUOTED = "من النص المعدَّل"
OPENS_QUOTE = re.compile(r"(?::|الآتي|الآتى|الآتية|التالي|التالى|التالية|الاتي|الاتى|الاتية)\W*$")


def amending(title):
    """True for a law whose text quotes articles of another law."""
    return bool(AMENDING.search(" ".join(title.replace("ـ", "").split())))


def amended_names(rows):
    """Names for an amending law. Its own articles run 1, 2, 3. Every other heading is an article of the law it changes,
    and must never be cited as an article of the amending law. rows: [(number, bis, body, spelled)]"""
    own, at = {}, 0
    spelled = bool(rows) and rows[0][3]
    want = 1
    while True:
        spots = [i for i in range(at, len(rows)) if rows[i][0] == want and not rows[i][1] and (not spelled or rows[i][3])]
        if want > 1:
            spots = [i for i in spots if len(spots) > 1 or not (i == at and OPENS_QUOTE.search(rows[i - 1][2]))]
        if not spots:
            break
        pick = spots[0] if want == 1 or spelled else spots[-1]
        own[pick] = str(want)
        at, want = pick + 1, want + 1
    names, used = [], {}
    for i, (n, bis, _, _) in enumerate(rows):
        name = own.get(i) or f"{n}{bis} {QUOTED}"
        used[name] = used.get(name, 0) + 1
        names.append(name if used[name] == 1 else f"{name} (موضع {used[name]})")
    return names


def split(text, changes=False):
    text = tidy(text).translate(DIGITS)
    found = list(marks(text))
    rows, heads = [], []
    section = 0
    previous = None
    for i, (n, m, word) in enumerate(found):
        if previous is not None and n <= previous[0] and not m["bis"] and (n == 1 or n < previous[0] - 1 or word != previous[1]):
            section += 1
        end = found[i + 1][1].start() if i + 1 < len(found) else len(text)
        body = text[m.end() : end].strip(" \n\t:.-–)]»\"")
        suffix = " " + " ".join(re.sub(r"[\(\)\[\]]", " ", m["bis"]).split()) if m["bis"] else ""
        rows.append([section, f"{n}{suffix}", body, word])
        heads.append((n, suffix, body, word))
        previous = (n, word)
    if changes:
        return [(name, r[2]) for name, r in zip(amended_names(heads), rows) if len(re.findall("[ء-ي]", r[2])) >= 8], len(rows)
    # The enacting articles precede the annexed law. Name them so that numbers do not collide.
    count = {}
    for s, *_ in rows:
        count[s] = count.get(s, 0) + 1
    main = max(count, key=count.get) if count else 0
    result = {}
    for s, item, body, _ in rows:
        if len(re.findall("[ء-ي]", body)) < 8:
            continue
        name = item if s == main else (f"{item} إصدار" if s < main else f"{item} ملحق {s - main}")
        if name not in result or len(result[name]) < len(body):
            result[name] = body
    return list(result.items()), len(rows)


def quality(rows):
    """Share of the numeric sequence that was found, a check on missed headings."""
    nums = {int(k) for k, _ in rows if k.isdigit()}
    return round(len(nums) / max(nums), 3) if nums else 0


FORMER, REPEALED = 5, 4  # article.whole for a text no longer in force
FINAL_LABEL = re.compile(r"(?m)^\W*النص النهائ[ىي](?P<rest>[^\n]*)$")
FIRST_LABEL = re.compile(r"(?m)^\W*النص ال[أا]صل[ىي](?: للمادة)?\W*$")
SITE_LINE = re.compile(r"(?m)^(?:[^\n]* :: [^\n]*|\W*(?:المواد المرتبطة|العلاقات السابقة|التطور التشريعي)\W*)$\n?")
GONE = re.compile(r"^\W*ملغ[اي][ةه]?\W*(?:$|(?=\n)|(?=ب))")
CHANGED_BY = re.compile(r"^\W*(?:معدلة|مستبدلة|مضافة|ملغا[ةه])?\s*(?:ب(?:موجب )?(?:ال)?(?:قانون|مرسوم|قرار|[إا]ستدراك))[^\n]*(?:\d{4}|سنة|الخط[أا])[^\n]*$")


def act(text):
    """«المادة 36 من القانون رقم 153 لسنة 1954» from a publisher's description of the change."""
    m = re.search(r"(?:مادة (\d+[^\n]{0,25}?) من )?(?:ال)?((?:مرسوم بقانون|قانون|مرسوم|قرار)[^\d\n]{0,40}?)رقم (\d+) لسنة (\d{4})", text)
    if not m:
        return ""
    of = " ".join(m[1].split()) if m[1] else ""
    return (f"المادة {of} من ".replace(" لائحة من ", " من لائحة ") if of else "") + "ال" + " ".join(m[2].split()) + f" رقم {m[3]} لسنة {m[4]}"


def versions(body):
    """A publisher may print the first and the latest text of an article together. Returns (text in force, whole, former text, act).
    The text in force is empty for a repealed article. Labels in any other order give whole 0, a fragment, since the texts cannot be told apart."""
    old = re.match(r"^ملغا[ةه]\W*(?:\(في (\d{4})\))?\W*وكان النص الأصلي للمادة(?: كذلك)?\s*(.+)$", body.strip(), re.S)
    if old:
        return "", REPEALED, old[2].strip(), f"تعديل سنة {old[1]}" if old[1] else ""
    body = SITE_LINE.sub("", body).strip()
    order = sorted([(m.start(), "F", m) for m in FINAL_LABEL.finditer(body)] + [(m.start(), "O", m) for m in FIRST_LABEL.finditer(body)], key=lambda x: x[0])
    kinds = "".join(k for _, k, _ in order)
    if not kinds:
        return body, 1, "", ""
    final, before = order[0][2], body[: order[0][0]].strip()
    if kinds == "F" and "بتاريخ" in final["rest"]:
        former, text, by = before, body[final.end() :].strip(), "تعديل" + re.sub(r"^.*(?= بتاريخ)", "", final["rest"]).rstrip(" :")
        text = re.sub(r"^\W*مقضي? بعدم دستوريت", "مقضي بعدم دستوريت", text)
        return (text, 1, former, by) if former and text else (body, 0, "", "")
    if kinds not in ("F", "FO") or len(before) > 30:
        return body, 0, "", ""
    former = body[order[1][2].end() :].strip() if kinds == "FO" else ""
    text = body[final.end() : order[1][0] if kinds == "FO" else len(body)].strip()
    if "تأثير" in final["rest"]:
        head = re.match(r"(?:[^\n]*\n){0,3}?[^\n]*نشر بتاريخ[^\n]*(?:\n|$)", final["rest"] + "\n" + text)
        if not head or kinds == "F":
            return body, 0, "", ""
        by, text = act(head[0]), (final["rest"] + "\n" + text)[head.end() :].strip()
    else:
        lines = text.split("\n")
        said = []
        while lines and CHANGED_BY.match(lines[-1]) and (len(lines) > 1 or GONE.match(lines[-1])):
            said.insert(0, lines.pop())
        by = act(" ".join(said))
        text = "\n".join(lines).strip() or "\n".join(said)
    if GONE.match(text) and len(text) < 200:
        return "", REPEALED, former, by or act(text)
    return (text, 1, former, by) if len(re.findall("[ء-ي]", text)) >= 8 else (body, 0, "", "")


LEVEL = r"(?:ال)?(?:كتاب|باب|فصل|قسم|فرع|مبحث|مطلب)"
RANK = r"(?:ال)?(?:[أا]ول[ىي]?|ثان[يى]ة?|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر|حاد[يى]|تمهيد[يى]|ختام[يى]|عشرون|\d{1,2})(?![ء-ي]|\s+من\s)"
TOPIC = r"(?:ال)?(?:ختامية|عامة|انتقالية|وقتية|متفرقة|متنوعة)"
HEADING = re.compile(rf"(?:\n[ \t\W]*|[ \t]*\(?)(?P<all>{LEVEL}[ \t]+{RANK}[^\n.؛]{{0,120}}(?:\n[^\n.؛]{{0,120}}){{0,7}}|(?:ال)?[أا]حكام[ \t]+{TOPIC}(?:[ \t]+و{TOPIC})?)\W*$")
HEADING_START = re.compile(rf"\n|(?<=[.»)])[ \t]*(?={LEVEL}|\({LEVEL}[ \t]+{RANK}(?:[ \t]+(?:عشرة?|مكرر[اً]*))?[ \t]*\))")


def without_heading(body):
    """An article without the heading of the next chapter, which publishers print between the two articles.
    A heading that the article itself introduces (نصه الآتي:), a list of budget chapters, a heading with a note on its amendment
    and one followed by an article whose number was misread stay."""
    for s in HEADING_START.finditer(body, max(0, len(body) - 700)):
        if m := HEADING.match(body, s.start()):
            kept = body[: s.start()].rstrip()
            levels = [x.removeprefix("ال") for x in re.findall(rf"(?m)^\W*({LEVEL})[ \t]+{RANK}", m["all"])]
            if len(levels) != len(set(levels)) or re.search(r"\d{3}|\n\W*ماد[ةه]", m["all"]) or re.search(r"[:،,]\W*$", kept) or len(re.findall("[ء-ي]", kept)) < 5:
                return body
            return kept
    return body


REPORT = re.compile(r"(?m)^\W*(?:(?:ال)?مذكرة (?:ال)?[إا]?[يی]ضاحي[ةه]|مذكرة\W*$|تقرير (?:ال)?لجنة(?! التحقيق))")
CLOSING = re.compile(r"يبصم|ينشر هذا|ويعمل به|يعمل بهذا|تنفيذ هذا|صدر ب|نأمر بأن")


def report_at(text):
    """Where the explanatory memorandum or committee report printed after a law begins, or the end of the text."""
    for m in REPORT.finditer(text):
        names_a_bill = re.search(r"مشروع|اقتراح|للقانون|للمرسوم|لجنة .{0,60}لجنة", text[m.end() : m.end() + 200])
        if (names_a_bill or CLOSING.search(text, max(0, m.start() - 2500), m.start())) and len(split(text[: m.start()])[0]) > 0:
            return m.start()
    return len(text)
