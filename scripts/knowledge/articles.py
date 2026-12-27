"""Split a statute into articles. Text is kept as published; only layout control characters are removed."""

import re

DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
UNITS = {"اولي": 1, "ثانيه": 2, "ثالثه": 3, "رابعه": 4, "خامسه": 5, "سادسه": 6, "سابعه": 7, "ثامنه": 8, "تاسعه": 9, "عاشره": 10, "حاديه": 1, "واحده": 1}
TENS = {"عشر": 10, "عشره": 10, **{stem + end: n for stem, n in (("عشر", 20), ("ثلاث", 30), ("اربع", 40), ("خمس", 50), ("ست", 60), ("سبع", 70), ("ثمان", 80), ("تسع", 90)) for end in ("ون", "ين")}}
MARK = re.compile(
    r"(?P<lead>^|\n|[.:؛،)\]]|\s)(?P<all>[ \t]*[\(\[«\"•*\-–]*[ \t]*(?:(?P<al>ال)?ماد[ةه]|(?<=\n)ادة)\s{0,3}(?:رقم)?[ \t]*[\(\[\-–:]*\s{0,3}"
    r"(?:(?P<num>\d{1,4})|(?P<word>(?:ال)?[ء-ي]+(?:[ \t]+(?:و?ال)?(?:عشر(?:[ةه]|ون|ين)?|ثلاث(?:ون|ين)|[أا]ربع(?:ون|ين)|خمس(?:ون|ين)|ست(?:ون|ين)|سبع(?:ون|ين)|ثمان(?:ون|ين)|تسع(?:ون|ين))(?![ء-ي]))?))"
    r"(?P<bis>[ \t]*(?:[\)\]][ \t]*)?[\(\[][ \t]*مكرر[اً]*[ \t]*[—–\-/][ \t]*(?:\d{1,2}|[أ-ي])[ \t]*[\)\]]"  # (مكررا — 2)
    r"|[ \t]*(?:[\)\]»][ \t]*)?[\(\[]?[ \t]*مكرر[اً]*(?:"  # مادة 3 مكررا، مادة (3) مكررا
    r"[ \t]*[\(\[]?[ \t]*(?:\d{1,2}|[أ-يﻫ])(?=[\s\)\]:\-–.]|/ ?فقر)[ \t]*[\)\]]?"  # مكررا (2)
    r"|[ \t]*[\(\[]?[ \t]*[“”\"«][ \t]*(?:\d{1,2}|[أ-يﻫ])[ \t]*[“”\"»](?=[\s\)\]:])[ \t]*[\)\]]?"  # مكررًا “أ”
    r"|[ \t]*/[ \t]*(?:\d{1,2}|[أ-يﻫ])(?=[\s\)\]:])[ \t]*[\)\]]?"  # مكررًا/أ
    r"|[ \t]+(?:ثاني|ثالث|رابع|خامس)[اً]+(?=[ \t]*[\)\]:\-–.\n])"  # مكررا ثانيا
    r")?)?[ \t]*[\)\]»\"]*)"
)


LOOSE = "مقطع"
# A sentence is never complete after one of these: what follows is a reference («المنصوص عليها فى \n المادة 23»), not a heading.
UNFINISHED = re.compile(r"(?<![ء-ي])(?:من|ف[يى]|[إا]ل[يى]|عل[يى]|عن|(?:ف[يى] )?نهاية|[بل][أا]حكام|[بل]حكم|لنص|بموجب|بمقتضى)\s*$")


def bis_name(bis):
    """" مكررا 2" for every way of printing it: (مكررا — 2), مكررا (2), مكررا "2", مكررا/2."""
    return " " + " ".join(re.sub(r"[^ء-ي\u064b-\u0652\d]", " ", bis.replace("ﻫ", "ه")).split()) if bis else ""


def number_once(rows):
    """Rows as {name: text}. When one name has two different texts, the longer keeps it. The other is kept as a passage
    whose article must be checked in the original, because a repeated number means that a part of the law was not told apart."""
    letters = lambda t: re.sub("[^ء-ي]", "", t)
    result, others = {}, {}
    for name, body in rows:
        if name in result:
            short, long = sorted((result[name], body), key=len)
            result[name] = long
            if len(letters(short)) > 40 and letters(short)[:60] not in letters(long):
                others.setdefault(name, {})[letters(short)] = short
        else:
            result[name] = body
    for name, texts in others.items():
        for i, body in enumerate(texts.values(), 2):
            result[f"{LOOSE} (المادة {name}، موضع {i})"] = body
    return result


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


CLAUSE = r"[ \t]*[«\"“”(]*[ \t]*(?:ال)?(?:فقر(?:[ةه]|ات|ت[اي]ن)|بن(?:د|ود|د[اي]ن))(?![ء-ي])"
# «مادة 71 بند 3 - يجمع» or «مادة 29 فقرة أولى)» on a line of its own: the part of an article that an amending law replaces.
QUOTED_PART = re.compile(CLAUSE + r"(?:(?! من )[^\n.؛:–—-]){0,60}(?:[:–—-]|(?=\n))")


def marks(text, changes=False):
    """Line-start headings are trusted. Headings inside a paragraph need the next number in sequence.
    changes: the text of an amending law, which quotes articles, or parts of them, in any order."""
    last = 0
    every = list(MARK.finditer(text))
    for m, after in zip(every, every[1:] + [None]):
        n = int(m["num"]) if m["num"] else ordinal(m["word"])
        if not n:
            continue
        line = m["lead"] in ("", "\n")
        if not line and after and after["lead"] == "\n" and len(re.findall("[ء-ي]", text[m.end() : after.start()])) < 8:
            continue  # «المنصوص عليها في المادة (19) .» just before «مادة 19 -»: the end of a sentence
        tail = text[m.end() : m.end() + 25]
        if re.match(r"\s*[أا]و(?![ء-ي])", tail):  # «المنصوص عليها في \n المادة (18) أو»: a reference broken over two lines
            continue
        if not m["lead"].strip() and UNFINISHED.search(text[max(0, m.start() - 20) : m.start()]) and not (line and re.match(r"[ \t]*(?:[:–—-]|\n)", tail)):
            continue
        if re.search(r"(?<![ء-ي])(?:يستبدل|تستبدل)\s+بنص(?:وص|[ىي])?\s*$", text[max(0, m.start() - 40) : m.start()]):
            continue  # «يستبدل بنص المادة 5 - بند ط/1 من قانون» in article 4, on one line or two: the sentence goes on
        if changes and line and (QUOTED_PART.match(text, m.end()) or re.match(r"[ \t]*[:–—-]", tail)):
            last = n
            yield n, m, bool(m["word"])
            continue
        if re.match(r"[ \t]*(?:؛?[ \t]*من |و ?\d|،|,|/ ?\d|إلى|الى|لسنة|فقرة|بند|المشار|المذكور|المتعلق|السابق|سالف|و(?:فقر[ةه]|بند|الماد[ةه]|المواد)(?![ء-ي]))", tail):
            continue
        follows = 0 < n - last <= (3 if line else 1) or (n == last and m["bis"])
        if not line and not follows:
            continue
        if line and not follows and n != 1 and last and not (0 < n - last < 60) and not re.match(r"[ \t]*[:\-–.]*[ \t]*\n", tail):
            continue
        last = n
        yield n, m, bool(m["word"])


AMENDING = re.compile(
    r"^(?:(?!بإصدار).){0,140}?(?:ب|بشأن |في شأن |فى شأن )(?:ال)?(?:تعديل|استبدال|[إا]ضاف[ةه])"
    r"|^(?:(?!بإصدار).)*?(?<![ء-ي])و ?تعديل بعض (?:أحكام|مواد)")  # a law that raises pensions "and amends some provisions" quotes articles too
QUOTED = "من النص المعدَّل"
OPENS_QUOTE = re.compile(r"(?::|(?<!العام )(?<!المادة )(?<!البند )(?<!اليوم )(?<!الشهر )(?<!السنة )(?:الآتي|الآتى|الآتية|التالي|التالى|التالية|الاتي|الاتى|الاتية))\W*$")
CARRIES_OUT = r"\W*على [^\n]{0,120}?تنفيذ هذا (?:القانون|القرار|المرسوم)"


def amending(title):
    """True for a law whose text quotes articles of another law."""
    return bool(AMENDING.search(" ".join(title.replace("ـ", "").split())))


ENACTS = re.compile(r"\W*(?:[يت]ستبدل|[يت]ضاف|[يت]لغ[ىي]|[يت]حذف|[يت]عدل|ينشر هذا|يعمل بهذا|على (?:جميع )?(?:ال)?وز(?:ير|راء)|يصدر (?:رئيس|وزير|الوزير)|لا تخل أحكام)|" + CARRIES_OUT)
TARGETS = re.compile(r"(?<![ء-ي])(?:[بلو]?ال|لل|ب)?(?:مادة|مادتين|مادتان|مواد)(?![ء-ي])([^\n:]*?)(?= من (?:ال)?(?:قانون|مرسوم|قرار)|[\n:]|$)")


def names_others(body, n):
    """True when the article gives the numbers of the articles it changes and n is not one of them."""
    given = {int(d) for m in TARGETS.finditer(body.split("\n", 1)[0]) for d in re.findall(r"(?<!\d)\d{1,3}(?!\d)", m[1])}
    return bool(given) and n not in given


def amended_names(rows):
    """Names for an amending law. Its own articles run 1, 2, 3. Every other heading is an article of the law it changes,
    and must never be cited as an article of the amending law. rows: [(number, bis, body, spelled)]"""
    own, at = {}, 0
    plain = [re.sub("[\u064b-\u0652]", "", r[2]) for r in rows]
    # The article that orders publication is the law's own last one, even when the copy lost the number before it.
    closing = max((i for i, text in enumerate(plain) if re.match(r"\W*ينشر هذا|" + CARRIES_OUT, text) and not rows[i][1]), default=None)
    final, gap = (rows[closing][0] if closing is not None else 0), False
    spelled = bool(rows) and rows[0][3]
    want = 1
    while True:
        spots = [i for i in range(at, len(rows)) if rows[i][0] == want and not rows[i][1] and (not spelled or rows[i][3])]
        if want > 1:
            spots = [i for i in spots if len(spots) > 1 or i == closing or not (i == at and OPENS_QUOTE.search(rows[i - 1][2])) or names_others(plain[i - 1], want)]
        # A quoted article can have the same number. The law's own article speaks of changing, issuing or publishing, and is never headed as a clause.
        spots = [i for i in spots if ENACTS.match(plain[i])] or [i for i in spots if not re.match(CLAUSE, rows[i][2])] or spots
        if gap:
            spots = [i for i in spots if ENACTS.match(plain[i])]
        if not spots:
            if want >= final:
                break
            want, gap = want + 1, True
            continue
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
    found = list(marks(text, changes))
    rows, heads = [], []
    section = 0
    previous = None
    for i, (n, m, word) in enumerate(found):
        if previous is not None and n <= previous[0] and not m["bis"] and (n == 1 or n < previous[0] - 1 or word != previous[1]):
            section += 1
        end = found[i + 1][1].start() if i + 1 < len(found) else len(text)
        body = text[m.end() : end].strip(" \n\t:.-–)]»\"")
        suffix = bis_name(m["bis"])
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
    result = number_once(
        (item if s == main else f"{item} إصدار" if s < main else f"{item} ملحق {s - main}", body) for s, item, body, _ in rows if len(re.findall("[ء-ي]", body)) >= 8
    )
    return list(result.items()), len(rows)


CHANGES = re.compile(r"(?m)^[^\n]{0,40}?(?<![ء-ي])[يت](?:ستبدل|ضاف|عدل)(?![ء-ي])[^\n]{0,120}?(?<![ء-ي])(?:[بلو]?ال|ل|ب)?(?:نص|ماد|مواد|فقر|بند|باب|فصل|جدول|عبار)")


ATTACHED = re.compile(r"(?:القانون|النظام|اللائحة|الأحكام|النصوص) المرافقة?(?![ء-ي])")


def changes_only(text):
    """True for a law whose title does not say that it amends, although every heading that is not in its own sequence
    follows an article that replaces or adds something. A law with an annexed law, or with articles numbered bis, is not one."""
    rows = split(text, True)[0]
    own, quoted = "", 0
    for name, body in rows:
        if QUOTED not in name:
            own = re.sub("[\u064b-\u0652]", "", body)
            if ATTACHED.search(own):
                return False
        elif not CHANGES.search(own):
            return False
        else:
            quoted += 1
    return quoted > 0 and rows[0][0] == "1"


def quality(rows):
    """Share of the numeric sequence that was found, a check on missed headings."""
    nums = {int(k) for k, _ in rows if k.isdigit()}
    return round(len(nums) / max(nums), 3) if nums else 0


FORMER, REPEALED = 5, 4  # article.whole for a text no longer in force
FINAL_LABEL = re.compile(r"(?m)^\W*النص النهائ[ىي](?P<rest>[^\n]*)$")
FIRST_LABEL = re.compile(r"(?m)^\W*النص ال[أا]صل[ىي](?: للمادة)?\W*$")
SITE_LINE = re.compile(r"(?m)^(?:[^\n]* :: [^\n]*|\W*(?:المواد المرتبطة|العلاقات السابقة|التطور التشريعي)\W*)$\n?")
GONE = re.compile(r"^\W*ملغ[اي][ةه]?\W*(?:$|(?=\n)|(?=ب))")
STARTED = r"(?:\W*يعمل به [إا]عتبار\w*\W* من [\d/ ]+)?"
BARE = re.compile(rf"^{STARTED}\W*(?:ة\)\W*)?(?:م\W?لغ[اىي][ةه]?\W+)*(?:م\W?لغ[اىي][ةه]?|(?:[أا]لغيت|حذفت)(?: هذه المادة)?(?= ب))(?P<rest>[^\n]*)(?P<after>.*)$", re.S)
BY = re.compile(r"\W*ب(?:موجب |مقتضى )?(?P<by>.{3,160}?لسنة \d+(?: ?ق(?![ء-ي]))?)")
CHANGED_BY = re.compile(r"^\W*(?:معدلة|مستبدلة|مضافة|ملغا[ةه])?\s*(?:ب(?:موجب )?(?:ال)?(?:قانون|مرسوم|قرار|[إا]ستدراك))[^\n]*(?:\d{4}|سنة|الخط[أا])[^\n]*$")


def act(text):
    """«المادة 36 من القانون رقم 153 لسنة 1954» from a publisher's description of the change."""
    m = re.search(r"(?:مادة (\d+[^\n]{0,25}?) من )?(?:ال)?((?:مرسوم بقانون|قانون|مرسوم|قرار)[^\d\n]{0,40}?)رقم (\d+) لسنة (\d{4})", text)
    if not m:
        return ""
    of = " ".join(m[1].split()) if m[1] else ""
    return (f"المادة {of} من ".replace(" لائحة من ", " من لائحة ") if of else "") + "ال" + " ".join(m[2].split()) + f" رقم {m[3]} لسنة {m[4]}"


def bare(body):
    """What repealed an article whose whole text is «ملغاة», "" when that is not said, None for any other text.
    After it there can only be footnotes or the next group's heading. An article with one repealed paragraph is still in force."""
    body, notes = (re.split(r"_____|[ \t]\[\d+\][ \t]", body.strip(), maxsplit=1) + [""])[:2]
    m = BARE.match(body)
    if not m:
        return None
    rest, after = m["rest"], m["after"].strip()
    if re.match(r"\W*\(\d+\) [^.،؛]{4,45}$", rest):  # the next heading on the same line
        rest = ""
    if after and not re.match(r"\[\d+\]", after) and (len(re.findall("[ء-ي]", after)) > 60 or not re.match(r"[_\W\d]*[(\d]", after)):
        return None
    by = BY.match(rest)
    if re.search("[ء-ي]", rest) and not by:
        return None
    mark = re.search(r"\((\d+)\)", rest)
    said = re.search(rf"\({mark[1]}\)\W*(?:م\W?لغ[اىي][ةه]?|[أا]لغيت)([^\n]*)", notes) if mark else None
    by = by or (BY.match(said[1]) if said else None)
    return by["by"] if by else ""


def versions(body):
    """A publisher may print the first and the latest text of an article together. Returns (text in force, whole, former text, act).
    The text in force is empty for a repealed article. Labels in any other order give whole 0, a fragment, since the texts cannot be told apart."""
    old = re.match(r"^ملغا[ةه]\W*(?:\(في (\d{4})\))?\W*(?:وكان )?النص الأصلي للمادة(?: كذلك)?\s*(.+)$", body.strip(), re.S)
    if old:
        return "", REPEALED, old[2].strip(), f"تعديل سنة {old[1]}" if old[1] else ""
    body = SITE_LINE.sub("", body).strip()
    order = sorted([(m.start(), "F", m) for m in FINAL_LABEL.finditer(body)] + [(m.start(), "O", m) for m in FIRST_LABEL.finditer(body)], key=lambda x: x[0])
    kinds = "".join(k for _, k, _ in order)
    if not kinds:
        by = bare(body)
        return (body, 1, "", "") if by is None else ("", REPEALED, "", by)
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
            if len(levels) != len(set(levels)) or re.search(r"\d{3}|\n\W*ماد[ةه]", m["all"]) or re.search(r"[:،,]\W*$", kept) or UNFINISHED.search(kept) or len(re.findall("[ء-ي]", kept)) < 5:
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
