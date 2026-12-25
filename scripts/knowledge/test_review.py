"""Offline unit checks and integrity checks for the opt-in local evidence bundle."""

import csv
import hashlib
import io
import json
import os
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

import pytest

from court_sources import safe, targets
from drive_cases import scan_page
from issue_tags import anchors
from law_review import tomorrow
from register_search import read
from second_pass import corroborate


def test_court_copy_needs_subject_identity_and_session():
    r = [
        "8092",
        "64",
        "2010-12-28",
        "",
        "رد رسوم الجمارك",
        "",
        "https://manshurat.org/copy.pdf",
    ]
    url = "https://manshurat.org/file/79418/download?token=private"
    text = "جلسة ٢٨ من ديسمبر سنة ٢٠١٠ الطعن رقم ٨٠٩٢ لسنة ٦٤ القضائية الجمارك"
    assert corroborate(r, None, url, text)[1] == r[6]
    for part in ("٢٨", "٨٠٩٢", "٦٤", "٢٠١٠", "الجمارك"):
        assert not corroborate(r, None, url, text.replace(part, "٠"))
    assert not corroborate(r, None, url.replace("org/", "org.example/"), text)


def test_edition_day():
    assert tomorrow("1992-02-28") == "1992-02-29"
    assert tomorrow("1992-12-31") == "1993-01-01"


@pytest.mark.parametrize(
    "u",
    [
        "https://egyls.com.example.org/a",
        "https://egyls.com@bad.example/a",
        "file:///tmp/document",
        "http://egyls.com/xxxxxxxxxxxxx",
    ],
)
def test_publisher_boundary(u):
    assert not safe(u)


def test_case_year_and_date():
    k = ("814", "72", "2014-02-25")
    keys = {k[:2]: {k}}
    assert not list(scan_page(keys, "الطعن رقم ٨١٤ لسنة ٨٢ جلسة ٢٥/٢/٢٠١٤"))
    assert not next(iter(scan_page(keys, "الطعن رقم ٨١٤ لسنة ٧٢ جلسة ٢٥/٢/٢٠١٣")))[2]
    assert next(iter(scan_page(keys, "الطعن رقم ٨١٤ لسنة ٧٢ جلسة ٢٥/٢/٢٠١٤")))[2]


def test_party_words_do_not_make_reasons():
    assert not anchors({"body": "المدعي يقول إن عقد الإيجار لم ينته"})


@pytest.fixture(scope="module")
def bundle():
    path = os.environ.get("LEGAL_REVIEW")
    if not path:
        pytest.skip("local snapshot not requested")
    return Path(path)


def test_bundle(bundle):
    w = bundle
    with zipfile.ZipFile(w / "defense-review.zip") as z:
        assert z.testzip() is None
        assert set(z.namelist()) == {
            "index.html",
            "README.md",
            "SHA256SUMS",
            "memo.csv",
            "outcomes.csv",
            "volumes.csv",
            "case_review.csv",
            "date_review.csv",
            "pending.csv",
            "reviewed.csv",
            "topics.csv",
            "inventory.csv",
            "editions.csv",
            "conflicts.csv",
            "laws.csv",
            "books.csv",
            "changes.csv",
            "drive.csv",
        }
        for item in z.read("SHA256SUMS").decode().splitlines():
            sha, name = item.split("  ")
            assert hashlib.sha256(z.read(name)).hexdigest() == sha
            assert z.read(name) == (w / name).read_bytes()
            assert (
                b"download_url" not in z.read(name)
                and b"X-Goog-Signature" not in z.read(name)
                and b"?token=" not in z.read(name)
            )
    for r in read(w, "drive.csv"):
        assert hashlib.sha256((w / "drive" / r[0]).read_bytes()).hexdigest() == r[6]


def test_court_partition(bundle):
    w = bundle
    all_cases = list(read(w, "reviewed.csv"))
    memo = list(read(w, "memo.csv"))
    pending = list(read(w, "pending.csv"))

    def keys(rows):
        return {tuple(r[:3]) for r in rows}

    assert set(targets(w)) == keys(all_cases)
    assert len(all_cases) == len(keys(all_cases)) == 427
    assert len(keys(memo)) == len(memo)
    assert keys(memo).isdisjoint(keys(pending))
    assert all(
        r[14] and r[15].startswith("https://")
        for r in memo
        if r[7] == "بيانات مؤيدة بنشر آخر"
    )
    assert all(len(r) == 16 for r in memo + pending)
    assert len([r for r in all_cases if r[10]]) == 7
    assert len(memo) == 390 and len(pending) == 1
    assert {r[0] for r in pending} == {"1658"}
    assert sum(bool(r[14]) for r in memo) == 84
    assert sum(r[13].startswith("قراءة موضعية") for r in memo) == 0
    assert all("%25D8" not in r[15] for r in memo)
    assert ("35", "67", "2002-04-09") not in keys(memo)
    assert keys(memo) == keys(r for r in all_cases if r[5] == "للمراجعة بالمذكرة")
    assert keys(pending) == keys(r for r in all_cases if r[5] == "للمقابلة")
    assert keys(read(w, "topics.csv")) == keys(
        r for r in all_cases if r[5] == "بحث في الأسباب"
    )
    assert all(
        r[9].startswith("https://") and r[4] and r[5] and r[2] in r[6]
        for r in memo + pending
    )
    assert all(r[7] != "عنوان الناشر فقط" for r in memo)
    assert ("814", "82", "2014-02-25") not in keys(memo)
    assert not any(r[0] == "16252" for r in memo)
    assert len(list((w / "court-search").glob("*.json"))) == 427
    checks = json.loads((w / "court-check.json").read_text())
    for rec in checks.values():
        b = rec["best"]
        if b:
            for lo, hi, txt in b["pieces"]:
                assert 0 <= lo < hi <= len(b["body"]) and txt == b["body"][lo:hi]


def test_laws_partition(bundle):
    w = bundle
    before = list(read(w.parent / "expansion", "conflicts.csv"))
    rows = list(read(w, "conflicts.csv"))
    assert len(rows) == 81 and Counter(r[0] for r in before) == Counter(
        r[17] for r in rows
    )
    assert len(list(read(w, "laws.csv"))) == 1206
    assert len(list(read(w, "inventory.csv"))) == 16403
    assert all(
        (not r[5] and not r[4]) or (r[4] and r[8].startswith("https://") and not r[6])
        for r in rows
    )
    starts = {tuple(r[:2]): r[5] for r in rows}
    assert starts["38", "1994"] == "1994-06-03"
    assert starts["104", "1992"] == "1992-07-31"
    assert starts["287", "1959"] == ""
    assert sum(bool(r[5]) for r in rows) == 43
    assert starts["15", "1992"] == "1993-06-18"
    assert starts["16", "1992"] == "1993-07-30"
    assert starts["216", "1994"] == "1994-06-19"
    assert starts["4", "1991"] == "1990-05-01"
    assert starts["214", "1991"] == "1991-10-18"
    for r in read(w, "editions.csv"):
        if "tile.loc.gov/" in r[5]:
            pdf = w / "recheck/loc" / r[5].split("#")[0].split("/")[-1]
            assert hashlib.sha256(pdf.read_bytes()).hexdigest() == r[7]
    assert not any(r[5] for r in read(w, "laws.csv") if r[17] == "income_tax_regs")
    for r in read(w, "editions.csv"):
        date.fromisoformat(r[1])
        if r[2]:
            date.fromisoformat(r[2])
        assert r[5].startswith("https://") and len(r[7]) == 64


def test_followup_decisions(bundle):
    w = bundle

    def ids(rows):
        return {tuple(r[:3]) for r in rows}

    with zipfile.ZipFile(w / "third/before.zip") as z:

        def old(name):
            return list(
                csv.reader(io.StringIO(z.read(name + ".csv").decode("utf-8-sig")))
            )[1:]

        prior = old("memo")
        dates = old("conflicts")
    previous = ids(prior)
    now = ids(read(w, "memo.csv"))
    changes = list(read(w, "case_review.csv"))
    assert len(changes) == 72
    assert previous < now and len(now - previous) == 35
    assert ids(changes) == ids(read(w, "reviewed.csv")) - previous
    assert now - previous == ids(r for r in changes if r[3] == "للمراجعة بالمذكرة")
    assert all(r[5] and r[6].startswith("https://") for r in changes)
    assert ("6286", "79", "2011-04-22") not in now
    assert ("6210", "70", "2001-11-27") in now
    checked = list(read(w, "outcomes.csv"))
    assert ids(checked) == ids(r for r in prior if r[13].startswith("قراءة موضعية"))
    assert Counter(r[3] for r in checked) == {
        "منطوق مستقل في النسخة": 5,
        "نتيجة في ختام الأسباب": 21,
    }
    memo = {tuple(r[:3]): r for r in read(w, "memo.csv")}
    for r in checked:
        m = memo[tuple(r[:3])]
        assert r[3] in m[13] and r[5] in m[13] and r[10] == m[12]
        assert 0 < int(r[8]) < int(r[9])
    reviews = list(read(w, "date_review.csv"))
    assert {(r[0], r[1]) for r in reviews} == {(r[0], r[1]) for r in dates if not r[5]}
    assert Counter(r[3] for r in reviews) == {
        "سند للبدء": 10,
        "ترجيح فقط": 2,
        "نشر فقط": 1,
        "بانتظار الدليل": 35,
    }
    for r in read(w, "conflicts.csv"):
        if "ترجيح" in r[3]:
            assert not r[4] and not r[5] and r[6]
        if r[:2] == ["287", "1959"]:
            assert r[4] == "1959-12-31" and not r[5]
    assert all(
        not r[3] and not r[4]
        for r in read(w, "changes.csv")
        if r[1] in ("23/1994", "120/1974")
    )
    volumes = list(read(w, "volumes.csv"))
    assert len({v[5] for v in volumes}) == len(volumes) == 28
    assert sum(int(v[3]) for v in volumes) == 4760
    assert sum(int(v[4]) for v in volumes) == 839
    assert not {r[2] for r in read(w, "books.csv")}.intersection(v[5] for v in volumes)
