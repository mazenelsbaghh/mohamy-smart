"""Local second reading, keeping identification evidence separate from operative text."""

import csv
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from drive_review import normalize
from register_search import read
from timeline import save

HERE = Path(__file__).parent


def records(name):
    with (HERE / (name + ".tsv")).open() as stream:
        yield from csv.reader(stream, delimiter="\t")


def verify_bytes(data, expected):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Changed source. Re-read before using.")


def matches(w, data):
    proofs = {}
    cache = {}
    for key, group, index, j, sha, title in records("identity_review"):
        if group not in cache:
            cache[group] = json.loads((w / "third" / f"{group}.json").read_text())
        url, meta = cache[group][index][int(j)]
        verify_bytes((url + meta).encode(), sha)
        n, y, day = data[key]["record"][:3]
        if (
            urlsplit(url).scheme != "https"
            or "token=" in url
            or f"{n} لسنه {y}" not in normalize(meta)
            or not any(
                dt in meta
                for dt in [
                    day.replace("-", "/"),
                    day[-2:] + " فبراير " + day[:4] if day[5:7] == "02" else day,
                    "/".join(str(int(x)) for x in day.split("-")[::-1]),
                ]
            )
        ):
            raise ValueError(key)
        proofs[key] = (title, unquote(url) if "%25D8" in url else url)
    key = "1173-74-2010-12-01"
    copy = (w / "third/copies/court218.txt").read_bytes()
    verify_bytes(
        copy, "a9c7ed0abfc385e5160bb10380eb58c96f9d74c3783e8610398e2a203eba3a05"
    )
    proofs[key] = (
        "منشورات قانونية، ص 931 ق 156، صدر نسخة الناشر",
        data[key]["record"][6],
    )
    return proofs


def add_readings(w, add):
    root = w / "third"
    for key, sha, src, topic, note, session, anchor, url in records("publisher_notes"):
        n, y, *_ = key.split("-")
        raw = (root / "sources" / f"reader{n}.txt").read_bytes()
        verify_bytes(raw, sha)
        text = normalize(raw.decode())
        if (
            not re.search(rf"(?<!\d){n}(?!\d).{{0,40}}لسنه {y}(?!\d)", text)
            or session not in text
            or anchor not in text
            or urlsplit(url).hostname not in {"lawhub.info", "azizavocate.com"}
        ):
            raise ValueError(key)
        add(
            key,
            "نص منقول بنشر قانوني",
            topic,
            note,
            url,
            src,
            "",
            sha,
            "البصمة لنطاق الحكم المقروء في النشر القانوني، راجع الأصل قبل الاستشهاد",
        )
    months = ["يناير", "فبراير", "مارس", "ابريل", "مايو", "يونيه", "يوليه", "اغسطس", "سبتمبر", "اكتوبر", "نوفمبر", "ديسمبر"]
    for key, file, sha, url, page, topic, note, loc, anchor in records(
        "published_cases"
    ):
        raw = (root / "sources" / f"{file}.txt").read_bytes()
        verify_bytes(raw, sha)
        n, y, day = key.split("-", 2)
        year, month, num = map(int, day.split("-"))
        text = normalize(raw.decode())
        pattern = rf"(?<!\d){n}(?!\d).{{0,45}}لسنه {y}(?!\d)"
        if (
            not re.search(pattern, text[:460])
            or f"جلسه {num} من {months[month - 1]} سنه {year}" not in text[:95]
            or anchor not in text
            or not url.startswith("https://manshurat.org/node/")
        ):
            raise ValueError(key)
        add(
            key,
            "قراءة نص الناشر",
            topic,
            note,
            url,
            "منشورات قانونية، ملف " + file,
            page,
            sha,
            loc + "، البصمة للنص المقروء",
        )
    for key, file, sha, src, topic, note, url in records("additional_sources"):
        raw = (root / "sources" / (file + ".txt")).read_bytes()
        verify_bytes(raw, sha)
        n, y, *_ = key.split("-")
        if f"{n} لسنه {y}" not in normalize(raw.decode()):
            raise ValueError(key)
        add(
            key,
            "إحالة من شرح منشور",
            topic,
            note,
            url,
            src,
            "",
            sha,
            "نقل ثانوي، راجع نص الحكم قبل الاستشهاد",
        )
    [r] = [r for r in read(root, "volumes.csv") if r[-1] == "7468.pdf"]
    sha = "c00ca2ea6536c9967b4882c6d4b246f6c23a6d5d9d4cb983f7e247235cacd9c6"
    verify_bytes((root / "drive/7468.pdf").read_bytes(), sha)
    if r[5] != sha or r[0] not in r[2]:
        raise ValueError("7468")
    add(
        "6210-70-2001-11-27",
        "كتاب أو موسوعة",
        "التقادم الخمسي وشهر الصحيفة",
        "افحص تسجيل سند الشراء وحسن النية، وتاريخ تسجيل صحيفة صحة التعاقد والتأشير بمنطوق الحكم. ورد مع الطعن 6223 في جلسة واحدة، ويبدأ حكم آخر في الصفحة 60.",
        r[2],
        r[1],
        "56–60",
        sha,
        "الهوية ص 56 وخاتمة الأسباب أعلى ص 60، المكتب الفني س 52 ص 1222 ق 236",
    )


def resolve(w, data, cards):
    reviewed = []
    for key, sha, formal, anchor, note in records("court_results"):
        row = cards[key]
        body = data[key]["best"]["body"]
        verify_bytes(body.encode(), sha)
        # Keep offsets in the original text. Headings contain tatweel and vocalisation.
        marks = list(re.finditer("ـ*".join("المداول") + "ـ*[ةه]", body))
        if len(marks) != 1 or row[6] != sha:
            raise ValueError(key)
        start = marks[0].end()
        end = len(body.rstrip("ـ -\n"))
        tail = normalize(body[start:end])
        if anchor not in tail or any(
            z in tail[-1050:] for z in ("حكمت المحكمه", "نقضت المحكمه")
        ) != (formal == "1"):
            raise ValueError(key)
        status = "منطوق مستقل في النسخة" if formal == "1" else "نتيجة في ختام الأسباب"
        row[7] = f"{status}، نطاق القراءة {start}–{end} من نص الناشر. " + note
        reviewed.append(
            [
                *data[key]["record"][:3],
                status,
                row[1],
                note,
                row[4],
                row[3],
                start,
                end,
                sha,
            ]
        )
    save(
        w,
        "outcomes.csv",
        [
            "الطعن",
            "السنة",
            "الجلسة",
            "موضع النتيجة",
            "الموضوع",
            "خلاصة بحثية",
            "الناشر",
            "الرابط",
            "بدء القراءة",
            "آخر النص",
            "بصمة النص",
        ],
        reviewed,
    )
