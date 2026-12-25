"""Link references in the public issue abstracts. Never equate mention with enactment."""

import re
import sys
from pathlib import Path

from register_search import read
from timeline import norm, save


def references(summary, day):
    s = norm(summary)
    law = re.compile(
        r"(?<![ء-ي])قانون\s*رقم\s*[(]?([0-9]{1,4})[)]?\s*لسنه\s*([0-9]{4})(?!\d)"
    )
    return {(n, y) for n, y in law.findall(s) if int(n) > 0 and y == day[:4]}


def build(v):
    hits = []
    for title, day, note, url, group in read(v, "gazette.csv"):
        for n, y in sorted(references(note, day)):
            hits.append(
                [
                    n,
                    y,
                    day,
                    title,
                    note,
                    url,
                    "ورد في وصف العدد. يلزم مطابقة النص وتحديد هل هو تشريع أصلي أو إشارة إليه.",
                ]
            )
    save(
        v,
        "issue-links.csv",
        [
            "رقم",
            "سنة",
            "تاريخ العدد في الفهرس",
            "العدد",
            "الوصف",
            "الرابط",
            "حدود الاستعمال",
        ],
        hits,
    )
    print(len(hits), "mentions", len({tuple(r[:2]) for r in hits}), "distinct pairs")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
