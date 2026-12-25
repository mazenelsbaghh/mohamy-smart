"""Use explicit edition, page and paragraph headings in the user's named compilations."""

import hashlib
import json
import re
import zipfile

from lxml import etree

from evidence3 import valid
from sources import Evidence, day, normal

HEADING = re.compile(
    r"^الطعن رقم (\d+) لسنة (\d{1,2}) (مكتب فني|مجموعة عمر) (\d+ع?) صفحة رقم (\d+)$"
)
DATE = re.compile(r"^بتاريخ (\d{1,2})[-/](\d{1,2})[-/](\d{4})$")
PARA = re.compile(r"^فقرة رقم\s*:\s*(\d+)$")
FOOTER = re.compile(
    r"\s*\(?\s*الطعن رقم (\d+) ل?سنة (\d+) ق\s*[،,]?\s*جلسة (\d+)\s*/\s*(\d+)\s*/\s*(\d+)\s*\)?\s*\.?$"
)


def paragraphs(path):
    with zipfile.ZipFile(path) as archive:
        if archive.getinfo("word/document.xml").file_size > 100_000_000:
            raise ValueError("Unexpectedly large Word document")
        with archive.open("word/document.xml") as doc:
            for _, p in etree.iterparse(
                doc, events=["end"], tag="{*}p", resolve_entities=False, no_network=True
            ):
                text = "".join(x.text or "" for x in p.iter("{*}t")).strip()
                if text:
                    yield text
                p.clear()


def blocks(lines):
    block = []
    for line in lines:
        n = normal(line)
        if HEADING.fullmatch(n):
            block = [line]
        elif n.startswith(("===", "___", "---")):
            if block:
                yield block
            block = []
        elif block:
            if len(block) > 20 or n.startswith("الطعن رقم") and "مكتب فني" in n:
                block = []
            else:
                block.append(line)


def parse_heading(block, name, url):
    if len(block) < 6:
        return None
    head, dt, topic, subtopic, paragraph = map(normal, block[:5])
    h = HEADING.fullmatch(head)
    d = DATE.fullmatch(dt)
    par = PARA.fullmatch(paragraph)
    if not (
        h
        and d
        and par
        and topic.startswith("الموضوع")
        and subtopic.startswith("الموضوع الفرعي")
    ):
        return None
    k = int(h[1]), int(h[2]), day(*d.groups())
    if not valid(k) or int(h[5]) < 1:
        return None
    last = normal(block[-1])
    foot = FOOTER.fullmatch(last)
    issue = ""
    if foot:
        if (int(foot[1]), int(foot[2]), day(*foot.groups()[2:])) != k:
            issue = "تعارض رأس الفقرة مع الإحالة الختامية في الملف"
    elif "الطعن رقم" in last and "جلسة" in last:
        issue = "الإحالة داخل الفقرة تحتاج مقابلة"
    content = "\n".join(block[5:-1] if foot else block[5:])
    if len(content) < 45 or len(content) > 12000 or "البسيوني" in normal(content):
        return None
    if re.search(r"الطعن رقم \d+ ل?سنة \d+", normal(content)):
        issue = "داخل المقتطف إحالة أخرى تستلزم المراجعة"
    branch = (
        "جنائي" if "جنائي" in normal(name) else "مدني" if "مدني" in normal(name) else ""
    )
    locator = f"{int(h[5])} · {h[3]} {h[4]} · فقرة {int(par[1])}"
    return (
        Evidence(k, name, url, branch, "\n".join(block), "extract", locator),
        issue,
        content,
    )


def collect(store, root):
    seen = set()
    for i, (file_id, name, url, _, _) in enumerate(
        json.loads((root / "drive_books.json").read_text())
    ):
        path = root / "treatises" / f"{i}.docx"
        if not path.exists():
            store.db.execute(
                "INSERT INTO Compilation VALUES(?,?,NULL,0,'unavailable')", (url, name)
            )
            continue
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        if not url.startswith("https://docs.google.com/document/d/" + file_id + "/"):
            raise ValueError("Source mismatch")
        lines = list(paragraphs(path))
        signed = "البسيوني" in normal(" ".join(lines[:36]))
        count = 0
        if signed and sha not in seen:
            seen.add(sha)
            for block in blocks(lines):
                parsed = parse_heading(block, name, url)
                if parsed:
                    count += 1
                    yield parsed
        store.db.execute(
            "INSERT INTO Compilation VALUES(?,?,?,?,?)",
            (url, name, sha, count, "indexed" if count else "manual"),
        )
