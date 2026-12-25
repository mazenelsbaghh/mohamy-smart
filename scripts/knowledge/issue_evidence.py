"""Verify selected issue headers separately from commencement and article exceptions."""

import csv
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

from lxml import html

from drive_review import normalize


def dated_sources(w):
    root = w / "third"
    data = {}
    with Path(__file__).with_name("portal_dates.tsv").open() as fp:
        for key, pub, effect, locator, doc, sha, ref in csv.reader(fp, delimiter="\t"):
            raw = (root / "portal" / f"page{doc}.html").read_bytes()
            s = normalize(html.fromstring(raw.decode()).text_content())
            n, y = key.split("/")
            if (
                hashlib.sha256(raw).hexdigest() != sha
                or f"رقم {n} لسنه {y}" not in s[:200]
                or "يعمل به" not in s
                or f"ItemID={doc}&" not in ref
            ):
                raise ValueError(key)
            data[key] = (
                pub,
                effect,
                "بوابة مصر للقانون والقضاء، العدد " + locator,
                ref,
            )
    return data


def cross_dates(w):
    root = w / "third"
    cited = json.loads((root / "focused.json").read_text())
    issues = json.loads((root / "issues.json").read_text())
    out = {}
    for ix, key, src, proof, pub, start, note in [
        (
            "15",
            "23/1994",
            3,
            0,
            "1994-03-03",
            "1994-03-04",
            "العدد 9 تابع. يتفق هامش تعديل قانون الشرطة مع تاريخ العدد في فهرس أحكام الدستورية. ورد 30 مارس في نسخة أخرى.",
        ),
        (
            "52",
            "120/1974",
            5,
            1,
            "1974-10-03",
            "1974-10-03",
            "العدد 40. يطابق هامش المادة 69 ترويسة العدد في وثيقة أخرى. ورد 30 أكتوبر في نسخ جامعية و2 أكتوبر في العنوان.",
        ),
        (
            "55",
            "74/2013",
            4,
            2,
            "2013-07-14",
            "2013-07-15",
            "العدد 28 مكرر، إنشاء كلية طب القوات المسلحة. يطابق نشر الدهشان نص قرار الإنشاء لدى أشرف سعد الدين.",
        ),
    ]:
        url, meta = cited[ix][src]
        alt, heading = issues[ix][proof]
        if (
            key.replace("/", " لسنه ") not in normalize(meta)
            or "العدد" not in normalize(heading)
            or not all(
                urlsplit(x).scheme == "https" and "?token=" not in x for x in [url, alt]
            )
        ):
            raise ValueError(key)
        out[key] = (pub, start, note, url, alt)
    return out
