"""Review the frozen set of 427 candidates without changing the historical case library."""

import gzip
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cassation"))

from cite_match import CLOSE, COURT, PANEL, correct_header
from lxml import html
from rag_rules import contextual_risk, extra_spans
from sources import normal, title_key

from court_sources import BAR, BLOG, find_urls, path_for, targets
from drive_review import normalize
from inspect_copies import has_date
from timeline import dbread

HERE = Path(__file__).resolve().parent


def archived(w, keys):
    db = dbread(w.parents[1] / "cassation-wave3/library.db")
    matches = defaultdict(list)
    q = """select Appeal,JudicialYear,SessionDay,Title,SourceUrl,Body,BodyHash from LibraryEntry e join DocumentText d on d.EntryId=e.Id join ReferenceLink l on l.Id=d.ReferenceId join Publication p on p.Id=l.PublicationId where Kind='reasons'"""
    for n, y, day, title, url, body, digest in db.execute(q):
        key = str(n), str(y), day
        if key in keys and hashlib.sha256(body.encode()).hexdigest() == digest:
            matches[key].append((title, url, body))
    db.close()
    return matches


def online(w, url):
    path = path_for(w, url)
    if not path.exists():
        return
    t = html.fromstring(gzip.decompress(path.read_bytes()).decode())
    blog = urlsplit(url).hostname == BLOG
    nodes = t.xpath(
        '//*[contains(concat(" ",normalize-space(@class)," ")," '
        + ("post-body" if blog else "entry-content")
        + ' ")]'
    )
    if len(nodes) != 1:
        return
    title = " ".join(t.findtext(".//title", "").split()).split(": ", 1)[-1]
    for e in nodes[0].xpath(".//script | .//style | .//aside | .//form"):
        e.drop_tree()
    for e in nodes[0].xpath(".//p | .//br | .//div | .//li | .//h2"):
        e.tail = " " + (e.tail or "")
    body = " ".join(nodes[0].text_content().split())
    return title, url, body


def index_words(text):
    skip = {
        "ان",
        "في",
        "علي",
        "من",
        "عن",
        "الي",
        "ما",
        "حكم",
        "النقض",
        "المحكمه",
        "الطعن",
        "حكمها",
        "الحكم",
        "محكمه",
        "قضت",
        "المطعون",
        "الدعوي",
        "طلب",
        "بحق",
        "بشان",
        "لا",
        "ذلك",
        "التي",
        "فيه",
        "تقضي",
        "وتؤيد",
        "وجوب",
        "يعتبر",
        "عدم",
        "الغاء",
        "بناء",
        "ضد",
        "نقض",
        "صدور",
        "اجراء",
        "احكام",
        "يكون",
        "هذا",
    }
    words = set()
    for a in re.findall("[ء-ي]+", normalize(text)):
        if a in skip:
            continue
        a = re.sub("^(?:[وبفل]?ال|لل)", "", a)
        if len(a) > 3 and a not in skip:
            words.add(a)
    return words


def identify_reason(k, body):
    t = normalize(body[:1250])
    if not ("محكمه النقض" in t and "باسم الشعب" in t):
        return False
    m = re.search(
        r"الموافق (.{5,50}?)اصدرت الحكم الاتي.{0,10}?في الطعن المقيد (?:في جدول|بجدول) المحكمه برقم (\d+) لسنه (\d+)",
        t,
    )
    return bool(
        m
        and m.groups()[1:] == k[:2]
        and has_date(
            m[1]
            .replace("لسنه", "سنه")
            .replace("يونيه", "يونيو")
            .replace("يوليه", "يوليو"),
            k[2],
        )
    )


def reasons(body):
    m = COURT.search(body) or PANEL.search(body)
    if m and len(body) - m.end() >= 420 and CLOSE.search(normal(body[-1250:])):
        return m.end()


def identity(k, pub, row):
    title, url, body = pub
    firm = urlsplit(url).hostname
    key = int(k[0]), int(k[1]), k[2]
    if firm == BLOG and title_key(title) != key:
        return None
    if firm not in (BLOG, BAR, "www.laweg.net"):
        return None
    data = {
        "appeal": key[0],
        "year": key[1],
        "day": k[2],
        "kind": "reasons",
        "trust": "review",
        "url": url,
        "body": body,
    }
    data["match"] = "متن وعنوان"
    if firm == BAR:
        "[ /.-]*".join(str(int(i)) for i in k[2].split("-")[::-1])
        d, m, y = k[2].split("-")[::-1]
        if not re.search(
            rf"الطعن (?:رقم )?{k[0]} لسنه {k[1]}(?!\d).{{0,50}}?0?{int(d)}\s*[/.-]\s*0?{int(m)}\s*[/.-]\s*{y}",
            normalize(body[:750]),
        ):
            return None
        return data
    if not correct_header(data) and not identify_reason(k, body):
        if (
            firm != BLOG
            or not re.search("مكتب فني", normalize(title))
            or not re.search("رياسه|برياسه", normalize(body[:100]))
        ):
            return None
        data["match"] = "عنوان العدد فقط"
    return data


def passages(data, start):
    if start:
        for lo, hi in extra_spans(data["body"], start):
            if not contextual_risk(data["body"], (lo, hi, None, "mined")):
                yield lo, hi, data["body"][lo:hi]


def collect(w):
    keys = targets(w)
    cache = archived(w, keys)
    refs = find_urls(w, keys)
    results = {}
    stats = Counter()
    for k, row in keys.items():
        pubs = [p for u in sorted(refs.get(k, [])) if (p := online(w, u))]
        candidates = []
        for pub in pubs + cache.get(k, []):
            data = identity(k, pub, row)
            if not data:
                continue
            title, url, body = pub
            start = reasons(body)
            overlap = sorted(index_words(row[4]) & index_words(body))
            extra = list(passages(data, start))
            if not overlap and data["match"] == "عنوان العدد فقط":
                continue
            candidates.append(
                {
                    "title": title,
                    "url": url,
                    "body": body,
                    "pieces": extra,
                    "full": bool(start),
                    "match": data["match"],
                    "words": overlap,
                    "live": pub in pubs,
                }
            )
        best = max(
            candidates,
            key=lambda x: (
                x["match"] != "عنوان العدد فقط",
                len(x["pieces"]),
                x["full"],
                x["live"],
            ),
            default=None,
        )
        results["-".join(k)] = {
            "record": row,
            "found": len(refs[k]),
            "downloaded": len(pubs),
            "cached": len(cache.get(k, [])),
            "best": best,
        }
        stats["covered"] += bool(best)
        if best:
            stats["full"] += best["full"]
            stats["with_quotes"] += bool(best["pieces"])
            stats["quotes"] += len(best["pieces"])
    (w / "court-check.json").write_text(json.dumps(results, ensure_ascii=False))
    print(stats)


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
