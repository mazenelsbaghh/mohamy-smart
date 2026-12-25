"""Create research cards only from selected sources and keep doubtful identities isolated."""

import hashlib
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

import close_reading
from court_review import online, reasons
from court_sources import BLOG, path_for
from register_search import read
from second_pass import crosscheck
from supplements import candidates
from timeline import save

HERE = Path(__file__).parent


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def notes(name, fields):
    for line in (HERE / (name + ".txt")).read_text().splitlines():
        *head, s = line.split(" ", fields)
        yield (*head, *s.split("|", 1))


def verify(path, sha):
    if not sha or digest(path.read_bytes()) != sha:
        raise ValueError(path.name)


def classify(w):
    v = w.parent / "expansion"
    data = json.loads((w / "court-check.json").read_text())
    folders = {r[8]: r for r in read(v, "identities.csv")}
    books = list(read(w, "book-matches.csv"))
    special = {
        "814-82-2014-02-25": "ص 1 تذكر سنة 72 لا 82. أحيل إلى سجل 814 لسنة 72 بنفس الجلسة",
        "16252-88-2019-07-06": "ص 1 تذكر رقم 16525 لا 16252. أحيل إلى سجل 16525 بنفس الجلسة",
        "2427-87-2018-04-11": "ص 1 مؤرخة 11 فبراير 2018 لا 11 أبريل. يلزم التحقق من الخاتمة",
        "2661-81-2018-03-03": "ص 1 مؤرخة 13 مارس 2018 لا 3 مارس. يلزم التحقق من الخاتمة",
        "1519-82-2013-01-12": "الدائرة جنائية في النص والفهرس يصفه بالمدني. يحتمل التباس طعنين",
        "3339-85-2015-12-15": "ورد بصفته دعوى لا طعنًا. ملفان للمرجع نفسه",
        "96-85-2015-09-08": "منازعة تنفيذ تخص رجال القضاء",
        "654-83-2013-07-02": "رجال القضاء، يُفصل عن الطعون المدنية العامة",
        "75-85-2016-06-27": "طعون مجلس النواب، مسار خاص",
        "1223-86-2017-03-28": "قرار في غرفة المشورة لم يتحدد منه مبدأ مستقل",
        "1458-89-2019-12-24": "قرار إحالة دستورية لا يحسم الدستورية أو الموضوع",
        "8712-85-2016-01-19": "أمر تقدير رسوم. تعذرت قراءة موضع القاعدة بأمان",
    }
    rows = {}

    def add(k, kind, topic, note, url, src, page, sha="", locator=""):
        if k in rows or k in special:
            raise ValueError(k)
        r = data[k]["record"]
        if not url.startswith("https://"):
            raise ValueError(k)
        cite = f"نقض، الطعن رقم {r[0]} لسنة {r[1]} ق، جلسة {r[2]}"
        rows[k] = [kind, topic, note, url, src, str(page), sha, locator, cite]

    for k, sha, page, topic, note in notes("pdf_notes", 3):
        [r] = [r for r in folders.values() if "-".join(r[:3]) == k and r[7] == sha]
        verify(v / "copies" / (r[8] + ".pdf"), sha)
        if r[3] != data[k]["record"][5]:
            raise ValueError(k)
        mode = "ملف الناشر" if page == "1" else "صورة الأسباب"
        add(
            k,
            mode,
            topic,
            note,
            data[k]["record"][6] + "#page=" + page,
            "منشورات قانونية",
            page,
            sha,
        )
    for obj in json.loads((HERE / "reviewed_cases.json").read_text()):
        k = "-".join(obj[f] for f in ["number", "year", "day"])
        if k not in data:
            continue
        verify(v / "copies" / (obj["document"] + ".pdf"), obj["sha256"])
        add(
            k,
            "مقتطف مقابل سابقًا",
            obj["topic"],
            obj["body"],
            obj["proof"],
            "منشورات قانونية",
            obj["proof"].split("#page=")[-1],
            obj["sha256"],
        )

    def from_text(k, sha, topic, note, marker=None):
        b = data[k]["best"]
        if digest(b["body"].encode()) != sha:
            raise ValueError(k)
        for lo, hi, p in b["pieces"]:
            if b["body"][lo:hi] != p or lo < (reasons(b["body"]) or len(b["body"])):
                raise ValueError(k)
        src = {
            BLOG: "رواق الجمل",
            "www.laweg.net": "بوابة مصر للقانون والقضاء",
            "egyls.com": "نقابة المحامين المصرية",
        }[urlsplit(b["url"]).hostname]
        mode = "نشر قانوني مطابق" if b["match"] == "متن وعنوان" else "عنوان الناشر فقط"
        loc = (
            "، ".join(sorted({f"{lo}–{hi}" for lo, hi, _ in b["pieces"]}))
            or "راجع القسم الأخير من الأسباب"
        )
        if marker:
            start, end = map(int, marker.split("-"))
            if not 0 <= start < end <= len(b["body"]) or start < (
                reasons(b["body"]) or 0
            ):
                raise ValueError(k)
            loc = f"نطاق القراءة {start}–{end} من نص الناشر"
            if not b["full"]:
                loc = "قراءة موضعية، تحقق من كامل الأسباب والمنطوق. " + loc
        add(k, mode, topic, note, b["url"], src, "", sha, loc)

    for k, sha, topic, note in notes("memo_notes", 2):
        from_text(k, sha, topic, note)
    matches = crosscheck(w, data)
    matches.update(close_reading.matches(w, data))
    close_reading.add_readings(w, add)
    for k, sha, topic, note in close_reading.records("new_cards"):
        if k not in matches:
            raise ValueError(k)
        from_text(k, sha, topic, note)
        if k.startswith(("3121-67-", "13995-78-")):
            rows[k][7] = "اختلف ترقيم القاعدة، استخدم رقم الطعن والسنة والجلسة فقط."
    for k, sha, marker, topic, note in notes("followup_notes", 3):
        from_text(k, sha, topic, note, marker)
    close_reading.resolve(w, data, rows)
    extra = list(candidates(w))
    hub = json.loads((w / "search/hub.json").read_text())
    for k, marker, topic, note in notes("add_notes", 2):
        if marker == "body":
            from_text(k, digest(data[k]["best"]["body"].encode()), topic, note)
        elif marker == "blog":
            url = next(
                u
                for key, day, u, same in extra
                if key == k
                and same
                and urlsplit(u).hostname == BLOG
                and path_for(w, u).exists()
            )
            body = online(w, url)[2]
            add(
                k,
                "نشر قانوني مطابق" if k.startswith("895-") else "عنوان الناشر فقط",
                topic,
                note,
                url,
                "رواق الجمل",
                "",
                digest(body.encode()),
            )
        elif marker == "hub":
            url, lines = hub[k]
            if len(lines) < 2:
                raise ValueError(k)
            add(
                k,
                "نشر قانوني مطابق",
                topic,
                note,
                url,
                "الموسوعة القانونية LAW HUB",
                "",
                locator="الجلسة ورقم الطعن في صدر النص",
            )
        else:
            [r] = [r for r in books if r[8].startswith(marker) and "-".join(r[:3]) == k]
            add(k, "كتاب أو موسوعة", topic, note, r[4], r[3], r[5], r[8])
    corroborated = {
        "6764-64-2010-12-26": ("egyls.com", "نقابة المحامين المصرية، س 61 ص 1017"),
        "530-67-2010-03-28": ("www.eastlaws.com", "شرق القوانين، س 61 ص 442 قاعدة 72"),
        "3199-79-2010-04-04": ("www.eastlaws.com", "شرق القوانين، س 61 ص 458 قاعدة 75"),
        "2396-65-2006-05-27": (
            "lawhub.info",
            "الموسوعة القانونية، تصرف سابق على تسجيل الحجر",
        ),
    }
    paired = json.loads((w / "search/paired.json").read_text())
    risk = {"عنوان الناشر فقط"}
    all_rows = []
    memo = []
    queue = []
    for k, entry in data.items():
        r = entry["record"]
        b = entry["best"]
        proof = [
            row
            for row in books
            if "-".join(row[:3]) == k
            and (row[7].startswith("توافق") or row[0] == "895")
        ]
        url = b["url"] if b else ""
        if k == "4563-65-2007-02-20" and proof and k in rows:
            rows[k][0] = "نشر مؤيد بكتاب"
        extra_url = extra_title = ""
        if k in corroborated:
            domain, extra_title = corroborated[k]
            [extra_url] = [
                item[1] for item in paired[k] if urlsplit(item[1]).hostname == domain
            ]
            rows[k][0] = "بيانات مؤيدة بنشر آخر"
        elif k in matches and k in rows and rows[k][0] in risk:
            extra_title, extra_url = matches[k]
            rows[k][0] = "بيانات مؤيدة بنشر آخر"
        elif k == "6210-70-2001-11-27":
            extra_title = "إحالة موازية في الموسوعة القانونية"
            extra_url = json.loads((w / "third/caseurls.json").read_text())[
                "384_a46a4ecd"
            ]
        if k in special:
            status = "معزول"
            reason = special[k]
        elif k in rows:
            mode, topic, note, link, src, page, sha, loc, cite = rows[k]
            status = "للمقابلة" if mode in risk else "للمراجعة بالمذكرة"
            reason = mode
            target = queue if mode in risk else memo
            target.append(
                [
                    *r[:4],
                    topic,
                    note,
                    cite,
                    mode,
                    src,
                    link,
                    page,
                    r[5],
                    sha,
                    loc,
                    extra_title,
                    extra_url,
                ]
            )
            url = link
        elif b:
            status = "بحث في الأسباب" if b["full"] else "فحص النص"
            reason = (
                b["match"] + "، لم يُعتمد مقطع مستقل بسياقه"
                if b["full"]
                else b["match"] + "، لم تتحدد حدود الأسباب والمنطوق بأمان"
            )
        else:
            status = "مصدر غير مكتمل"
            reason = "لم يثبت تطابق المصدر والنص مع جلسة هذا القيد"
            other = next(
                ((dt, u) for key, dt, u, same in extra if key == k and same), None
            )
            if other:
                reason = "إحالة عنوان تتطلب قراءة النص"
                url = other[1]
            elif k.startswith(("4939-66-", "6286-79-")):
                dt, url = next(
                    (dt, u) for key, dt, u, same in extra if key == k and not same
                )
                reason = "جلسة أخرى لدى الناشر " + dt + "، يلزم التحقق من اتحاد الموضوع"
            if k in matches:
                name, url = matches[k]
                reason = name + "، يلزم استكمال قراءة الأسباب"
                if k.startswith("35-67-"):
                    status = "معزول"
                    reason += "، رجال القضاء"
            if k == "6286-79-2011-04-22":
                status = "معزول"
                reason = "تؤيد إحالة الويبو رقم 244، ص 69 المطبوعة، جلسة 22 مارس 2011 في نزاع علامة تجارية. القيد مؤرخ 22 أبريل. لا تنسب اسم منتج إلى نسخة حُجبت فيها الأسماء."
                url = "https://www.wipo.int/edocs/pubdocs/ar/wipo_pub_1068.pdf#page=71"
        all_rows.append(
            [
                *r[:5],
                status,
                reason,
                url,
                r[5],
                r[6],
                " • ".join(x[3] for x in proof),
                " ".join(x[4] for x in proof),
                k,
            ]
        )
    header = [
        "الطعن",
        "السنة",
        "الجلسة",
        "الدائرة بالفهرس",
        "وجه البحث",
        "الصياغة البحثية",
        "بيانات الإحالة",
        "مستوى السند",
        "المصدر",
        "الرابط",
        "صفحة",
        "فهرس الطعن",
        "البصمة إن توفرت",
        "موضع في النص المحلي",
        "مرجع مقابل للهوية",
        "رابط المقابلة",
    ]
    save(w, "memo.csv", header, memo)
    save(w, "pending.csv", header, queue)
    save(
        w,
        "reviewed.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "الدائرة بالفهرس",
            "عنوان الفهرس",
            "التصنيف",
            "الأساس",
            "النص أو المرجع المساند",
            "الفهرس",
            "نسخة الناشر",
            "الكتب",
            "روابط الكتب",
            "المفتاح",
        ],
        all_rows,
    )
    from collections import Counter

    print(
        len(rows), Counter(x[5] for x in all_rows), Counter(r[7] for r in memo + queue)
    )


if __name__ == "__main__":
    classify(Path(sys.argv[1]))
