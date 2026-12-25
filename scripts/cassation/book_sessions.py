"""Index page ranges in untouched Technical Office publications from the frozen library."""

import hashlib
import json
import re
import zipfile

from complete_identity import clean
from sources import arabic_date, normal

CIVIL = {
    37127: (34, 167, 176, 18532, 84, "2020-02-20"),
    37326: (34, 566, 571, 9869, 84, "2020-10-05"),
    38486: (19, 588, 593, 19041, 92, "2023-06-15"),
    38572: (19, 704, 720, 5436, 86, "2023-10-18"),
}
HEADER = re.compile(r"الطعن\s*رقم\s*(\d+)\s*لسنة\s*(\d+)\s*القضائية\s*جلسة")
ORDER = re.compile(r"لهة*ذهاالسة*بة*اب|لهة*ذهالاسة*بة*اب|حكمة*تالمحكم")
FACTS = re.compile("واقع[ةه]|الوقائع|تتحصل|تتلخص|واقعات|الوقايع|تخلص|المتهم|اسنداليه")


def load_book(archive, meta, dest):
    ref, title, _url, sha = meta
    blob = archive.read(ref)
    if hashlib.sha256(blob).hexdigest() != sha:
        raise ValueError(title)
    dest.write_bytes(blob)
    pages = archive.read(ref + ".txt").decode().split("\f")
    return [normal(s) for s in pages[:-1]]


def headings(pages):
    for n, p in enumerate(pages, 1):
        if not (m := HEADER.search(p[:285])):
            continue
        label = (
            p[m.end() : m.end() + 58]
            .replace("االول من", "1 من")
            .replace("يونية", "يونيو")
            .replace("يولية", "يوليو")
        )
        yield n, int(m[1]), int(m[2]), arabic_date(label)


def locate_terminal(pages, start, stop):
    endings = [n for n in range(start, stop) if ORDER.search(clean(pages[n - 1]))]
    if len(endings) != 1:
        return None
    return endings[0]


def concerns(pages, start, last):
    if last is None:
        return ["لم ينفرد المنطوق بنهاية واضحة"]
    span = [clean(t) for t in pages[start - 1 : last]]
    raw = "".join(span)
    issues = []
    if min(map(len, span)) < 80:
        issues.append("صفحة قصيرة")
    if len(span) != len(set(span)):
        issues.append("تكرار")
    if not FACTS.search(raw):
        issues.append("وقائع")
    if not re.search("وحيثان|منحيثان|لماكان|حيثان", raw):
        issues.append("أسباب")
    tail = span[-1][ORDER.search(span[-1]).start() :]
    if not re.search("المحكم|محكم", tail) or not re.search(
        "بعق|معاق|عقوب|الحبس|حبس|قبول|السجن|بنقض|الزام|بتعديل|تغريم|بمعا", tail
    ):
        issues.append("صيغة المنطوق")
    return issues


def cases(pages, keys):
    starts = list(headings(pages))
    for pos, (start, a, y, day) in enumerate(starts):
        stop = starts[pos + 1][0] if pos + 1 < len(starts) else len(pages) + 1
        last = locate_terminal(pages, start, stop)
        flags = concerns(pages, start, last)
        key = keys.get((a, y, day))
        if not key:
            flags.append("خارج فهرس الجلسات")
        elif key[1] not in ("جنائي", ""):
            flags.append("اختلاف الفرع")
        label = pages[start - 1].split("الطعن رقم")[0].strip()
        label = re.sub(r"\b" + str(start - 3) + r"\b", "", label).strip()
        yield [
            key[0] if key else None,
            a,
            y,
            day,
            9,
            start,
            last,
            label,
            "، ".join(flags),
        ]


def edition(base, folder, dest, db):
    keys = {
        (a, y, d): (i, b)
        for i, a, y, d, b in db.execute(
            "SELECT Id,Appeal,JudicialYear,SessionDay,Branch FROM LibraryEntry"
        )
    }
    catalog = json.loads((folder / "catalog.json").read_text())
    dest.mkdir(exist_ok=True)
    with zipfile.ZipFile(base / "evidence-cache.zip") as archive:
        pages = {
            k: load_book(archive, catalog[str(k)], dest / f"{k}.pdf")
            for k in (9, 19, 34)
        }
    decisions = list(cases(pages[9], keys))
    for i, (k, start, last, a, y, d) in CIVIL.items():
        if keys[a, y, d][0] != i or str(a) not in pages[k][start - 1][:390]:
            raise ValueError(i)
        decisions.append([i, a, y, d, k, start, last, "", ""])
    return decisions
