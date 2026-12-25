"""Check structural coverage and final-order markers without certifying a court original."""

import csv
import re
import sys
from pathlib import Path

from cite_match import COURT, PANEL, correct_header
from sources import digest, normal
from wave_report import readonly

DOCS = """SELECT d.Id doc,d.EntryId eid,e.Appeal appeal,e.JudicialYear year,e.SessionDay day,
        a.Trust trust,a.Content kind,p.SourceUrl url,d.Body body,d.BodyHash sha
        FROM DocumentText d JOIN Assessment a ON d.Id=a.DocumentId JOIN LibraryEntry e ON d.EntryId=e.Id
        JOIN ReferenceLink r ON d.ReferenceId=r.Id JOIN Publication p ON r.PublicationId=p.Id
        WHERE d.Kind='reasons' ORDER BY d.Id"""
DECREE = re.compile(
    r"(?:ف?لهذه الاسباب|ف?لذلك|من اجل ذلك)[ :،؛.–-]*(?:حكمت|نقضت|قضت|قررت|رفضت|قبلت) (?:الهيئة|المحكمة|محكمة النقض)"
    r"|(?:ولما تقدم|لما تقدم|من ثم|لما سلف|لما كان ما تقدم|صالح للفصل فيه|يتعين لذلك)[ ،:؛.\-]*ف?تقضي (?:هذه )?المحكمة"
)
LOWER = re.compile(
    r"^(?: الاستئنافية| الابتدائية| الدستورية| الادارية| الجزئية| الاقتصادية| العليا| المطعون| التي| الابتدائيه| مصدرة الحكم)"
)
ENDING = re.compile(
    r"(?:حكمت المحكمة|قضت المحكمة|نقضت المحكمة|قررت المحكمة|تقضي المحكمة|نقضت الهيئة|قضت الهيئة|حكمت الهيئة)"
)
FACTS = re.compile(
    r"(?:الوقائع|الوقايع|تتحصل في|تخلص في|ادعي .{0,110}مباشر|اتهمت النيابة|الواقعة حسبما|تتلخص في|رفعت النيابة)"
)
REASONS = re.compile(
    r"بعد (?:الاطلاع|االطلاع|االطالع|مطالعة)|و?حيث ان |و?من حيث ان |و?لما كان "
)
CUT = re.compile(r"(?:الخ الخ|باقي الحكم|الي اخره|تابع الحكم|يتبع|\.\.\.)[. ،]*$")
REPORT = re.compile(r"(?:نقضه|يتعين|واجب النقض|غير سديد|غير مقبول|علي غير اساس|يستوجب)")


def order_marker(text):
    tail = text[-2000:]
    for m in reversed(list(DECREE.finditer(tail))):
        after = tail[m.end() :]
        if LOWER.match(after) or len(after) < 17 or CUT.search(after):
            continue
        if REPORT.search(after[-150:]) and len(after) > 250:
            continue
        return tail[m.start() :]
    return ""


def inspect(pub):
    raw = pub["body"]
    if digest(raw) != pub["sha"]:
        raise ValueError(pub["doc"])
    text = normal(raw).replace("االسباب", "الاسباب")
    order = order_marker(text)
    start = text[: -len(order)] if order else text
    parts = (
        correct_header(pub),
        bool(FACTS.search(start)),
        bool(REASONS.search(start)),
        bool(order),
    )
    return [
        pub["doc"],
        pub["eid"],
        pub["trust"],
        *map(int, parts),
        int(bool(ENDING.search(text[-800:]))),
        int(bool(COURT.search(text) or PANEL.search(text))),
        len(order),
    ]


def scan(base, dest):
    import sqlite3

    with (
        readonly(base / "library.db") as db,
        dest.open("w", encoding="utf-8", newline="") as out,
    ):
        db.row_factory = sqlite3.Row
        writer = csv.writer(out)
        writer.writerow(
            [
                "doc",
                "eid",
                "trust",
                "header",
                "facts",
                "reasoning",
                "explicit",
                "possible",
                "court",
                "tail",
            ]
        )
        for pub in db.execute(DOCS):
            writer.writerow(inspect(pub))


if __name__ == "__main__":
    scan(*map(Path, sys.argv[1:3]))
