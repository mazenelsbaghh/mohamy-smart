"""Use exact printed locators as secondary metadata, never as decision text."""

import re
from collections import defaultdict

from harvest import BLOG, read_doc
from sources import day, normal

ROW = re.compile(
    r"(?<!\w)الطعن\s+(?:رقم\s+)?(\d{1,6})\s+ل?سنة\s+(\d{1,2})\s+ق\s+جلسة\s+"
    r"(\d{1,4})\s*/\s*(\d{1,2})\s*/\s*(\d{1,4})\s+مكتب فني (\d{1,2})"
    r"(?: ج \d+)? ق \d+ ص (\d{1,5})(?![\w/])"
)
YEAR = re.compile(r"(?:مكتب|المكتب) (?:ال)?فني (?:سنة )?(\d{1,2})(?!\d)")
LOCATOR = re.compile(r"(\d+) · مكتب فني (\d+) · فقرة \d+")


def lines(title, body):
    name = normal(title)
    year = YEAR.search(name)
    branches = [b for b in ("جنائي", "مدني") if b in name]
    if not year or len(branches) != 1:
        return
    for m in ROW.finditer(normal(body)):
        date = day(*m.groups()[2:5])
        if date and int(m[6]) == int(year[1]) and int(m[7]) > 0:
            yield (int(m[1]), int(m[2]), date), branches[0], int(m[6]), int(m[7]), m[0]


def locate(store, root):
    matches = defaultdict(dict)
    for url, path in store.db.execute(
        """SELECT Url,CachedFile FROM Retrieval WHERE Host=? AND Status='saved' AND Url IN (
    SELECT p.SourceUrl FROM Publication p JOIN ReferenceLink r ON p.Id=r.PublicationId WHERE p.SourceHost=? GROUP BY p.SourceUrl HAVING count(distinct r.EntryId)>=5)
    ORDER BY Url""",
        (BLOG, BLOG),
    ):
        for href, title, body, _ in read_doc(root / path)[0]:
            if href != url:
                continue
            for k, branch, volume, page, line in lines(title, body):
                if k not in store.entries:
                    continue
                eid, known = store.entries[k]
                if branch == known:
                    matches[eid][volume, page] = (url, title, line)
    return {
        eid: next(iter(data.items())) for eid, data in matches.items() if len(data) == 1
    }


def corroborate(store, located, eid, doc, locator):
    m = LOCATOR.fullmatch(normal(locator))
    if not m or eid not in located:
        return False
    (volume, page), (url, title, line) = located[eid]
    if (volume, page) != (int(m[2]), int(m[1])):
        return False
    rid = store.reference(eid, title, url, "volume_index", str(page), line)
    store.db.execute(
        "INSERT INTO VolumeSupport VALUES(?,?,?,?,?)", (doc, rid, volume, page, line)
    )
    return True
