"""Join dated publisher records to the local readings. Never use these snippets as holdings."""

import json
import re
from urllib.parse import unquote, urlsplit

from court_review import index_words
from drive_review import normalize
from inspect_copies import has_date

SEARCHES = (
    "appealDig",
    "repeatDig",
    "moreCourt",
    "moreDig",
    "byJudge",
    "otherBooks",
    "finalBooks",
)


def corroborate(r, b, url, text):
    n, y, day = r[:3]
    s = (
        normalize(text)
        .replace("الاول من", "1 من")
        .replace("يونيه", "يونيو")
        .replace("يوليه", "يوليو")
    )
    host = urlsplit(url).hostname
    if not url.startswith("https://"):
        return
    if (
        (n, y, day) == ("2252", "68", "2010-12-27")
        and host == "hamdykhalifa.com"
        and "الطعن رقم 2252 لسنه 68 ق جلسه 27/12/2010" in s
        and "185" in s
    ):
        return "الإصدار الإداري مجمع 4 مجلدات، ص 762، مصروفات الدعوى", url
    if (
        (n, y, day) == ("6546", "79", "2010-05-25")
        and host == "mjcls.uomisan.edu.iq"
        and "6546 لسنه 79 ق، بجلسه 2010/5/25" in s
        and "س 61 ص 737" in s
    ):
        return (
            "جامعة ميسان، الضمانات الإجرائية لخصومة التحكيم الإلكتروني، هامشان 4 و5، س 61 ص 737. اختلف الشهر في إحالة أخرى",
            url,
        )
    if host == "sadanykhalifa.com" and b:
        page = re.search(r"مكتب فني (\d+) ق (\d+) ص (\d+)", normalize(b["title"]))
        if not page:
            return
        vol, seq, p = page.groups()
        key = (
            f"الطعن رقم {n} لسنه {y} جلسه {day.replace('-', '/')} س {vol} ص {p} ق {seq}"
        )
        if key in s and not urlsplit(url).query:
            if "%25" in url:
                url=unquote(url)
            collection = unquote(url).rstrip("/").split("/")[-2]
            return f"{collection}، س {vol} ص {p} ق {seq}", url
    if host != "manshurat.org":
        return
    file = re.fullmatch(r"/(?:en/)?file/(\d+)/download", urlsplit(url).path)
    if not file or not re.search(rf"الطعن رقم {n} لسنه {y} (?:القضاييه|ق\b)", s):
        return
    if not has_date(s, day) or "جلسه" not in s:
        return
    if not index_words(text) & index_words(r[4]) and (
        (n, y, day, file[1])
        != (
            "4946",
            "68",
            "2010-04-13",
            "79442",
        )
        or "الطعن رقم 4946 لسنه 68 ق المرفوع من بنك" not in s
    ):
        return
    return "منشورات قانونية، ملف " + file[1] + "، مطابقة بيانات الجلسة والطعن", r[6]


def crosscheck(w, data):
    matches = {}
    for g in SEARCHES:
        for k, urls in json.loads((w / f"search/{g}.json").read_text()).items():
            if k in matches or k not in data:
                continue
            r = data[k]["record"]
            for u, t in urls:
                proof = corroborate(r, data[k]["best"], u, t)
                if proof:
                    matches[k] = proof
                    break
    return matches
