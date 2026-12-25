"""Verify date boundaries, identity, read-only discovery and pinpoint citations."""

import csv
import hashlib
import json
import os
from datetime import date, timedelta
from pathlib import Path

import pytest

from inspect_copies import has_date, has_numbers
from labour import extract, words
from retrieve import retrieve, reviewed_cases
from timeline import parse_day, targets

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("LEGAL_DATA", HERE.parents[1] / "output/legal-knowledge"))
V = ROOT / "expansion"


def records(p):
    return json.loads(p.read_text()) if p.is_file() else []


def get(text, day):
    return retrieve(ROOT, {"text": text, "step": "AnalysisDefense", "asOf": day})[
        "sources"
    ]


def test_year_and_day_are_not_substrings():
    assert has_numbers("الطعن رقم ٢٤٤٥ لسنة ٦٥ القضائية", 2445, 65)
    assert not has_numbers("الطعن رقم ٢٤٤٥ لسنة ٦٥ القضائية", 445, 65)
    assert not has_numbers("الطعن رقم ٢٤٤٥ لسنة ٦٥ القضائية", 2445, 6)
    assert not has_date("21 / 6 / 2021", "2021-06-01")
    assert parse_day("٢٩ فبراير ٢٠٢٣") == ""
    assert parse_day("٢٩ فبراير ٢٠٢٤") == "2024-02-29"
    assert (
        targets({"number": "2", "year": "2020", "title": "تعديل مدة إلى 12/2024"}) == []
    )
    assert targets(
        {"number": "2", "year": "2020", "title": "تعديل أحكام القانون رقم ١٣ لسنة ١٩٦٨"}
    ) == [("13", "1968")]


@pytest.fixture(scope="module")
def gazette():
    return extract((V / "text/labour-sis.txt").read_text())


@pytest.mark.parametrize(
    "rule",
    records(V / "labour-versions.json"),
    ids=lambda r: r["article"] if isinstance(r, dict) else "",
)
def test_labor_scope(rule, gazette):
    n = rule["article"]
    q = "المادة " + n + " من قانون العمل"
    start = "2025-10-01" if 176 <= int(n) <= 187 else "2025-09-01"
    assert start == rule["from"]
    (source,) = get(q, start)
    assert source["number"] == n and source["id"] == "L142025" + n.zfill(3)
    raw, page = gazette[n]
    assert words(source["body"]) == words(raw) and source["proof"].endswith(
        "#page=" + str(page)
    )
    assert not get(q, str(date.fromisoformat(start) - timedelta(days=1)))
    assert not get(q, rule["until"])


@pytest.mark.skipif(
    not (V / "register.db").is_file(), reason="requires publication catalogue"
)
def test_registry_search_is_not_authority():
    q = lambda **kw: retrieve(ROOT, dict(registry=True, **kw))
    (r,) = q(kind="تشريع", number="١٧٤", year="٢٠٢٥")
    assert (
        not r["citable"]
        and r["start"] == "2027-10-01"
        and "alamiria.com/" in r["proof"]
    )
    assert not q(kind="نقض", number="٢٤٤٥", year=66)
    (court,) = q(kind="نقض", number="٢٤٤٥", year=65)
    assert court["issued"] == "2021-06-21" and not court["citable"]
    assert any(
        r["start"] == "2027-10-01" for r in q(kind="تشريع", text="الإجراءات الجنائية")
    )
    assert len(list(csv.reader((V / "coverage.csv").read_text().splitlines()))) == 1207


@pytest.mark.skipif(
    not (V / "labour-versions.json").exists(), reason="requires labour index"
)
def test_labour_exclusions():
    q = "المادة ٥٦ من قانون العمل"
    for when in ("2025-09-99", None, "2025-08-31", "2026-12-14", "20250902"):
        assert not get(q, when)
    for exclusion in (
        "رقم ١٢ لسنة ٢٠٠٣",
        "لموظف عام",
        "والقانون المدني",
        "في الخدمة المدنية",
    ):
        assert not get(q + " " + exclusion, "2025-10-01")
    assert get("صحيفة دعوى عمالية عن فترات الرضاعة", "2025-10-01")[0]["number"] == "56"


@pytest.mark.parametrize("r", records(HERE / "reviewed_cases.json"))
def test_page_binding(r, tmp_path):
    f = V / "copies" / (r["document"] + ".pdf")
    if not f.exists():
        pytest.skip("requires publication copies")
    assert hashlib.sha256(f.read_bytes()).hexdigest() == r["sha256"]
    (row,) = [
        row
        for row in csv.reader((V / "identities.csv").read_text().splitlines())
        if row[-1] == r["document"]
    ]
    assert row[:4] == [r["number"], r["year"], r["day"], r["link"]]
    assert row[5:7] == ["1", "1"] and row[7] == r["sha256"]
    (topic,) = [t for t in records(HERE / "topics.json") if t[1] == r["topic"]]
    sources = get(topic[2].split("|")[0], "2024-12-01")
    (hit,) = [s for s in sources if s["id"] == r["id"]]
    assert hit["body"] == r["body"] and hit["proof"].endswith(("#page=1", "#page=2"))
    assert not reviewed_cases(ROOT, r["branch"], [topic], [], "2018-05-01")
    corrupted = tmp_path / "expansion" / "copies" / f.name
    corrupted.parent.mkdir(parents=True)
    corrupted.write_bytes(b"bad")
    assert not reviewed_cases(tmp_path, r["branch"], [topic], [], "2024-12-01")
    if r["branch"] == "عمالي":
        assert not reviewed_cases(ROOT, r["branch"], [topic], [], "2025-09-01")


@pytest.mark.parametrize("label", records(HERE / "passage_ids.json"))
def test_pinned_passage(label):
    if not (ROOT.parent / "cassation-rag/rag.db").exists():
        pytest.skip("requires local cassation database")
    (topic,) = [t for t in records(HERE / "topics.json") if t[1] == label]
    idx, number, year, day, digest = records(HERE / "passage_ids.json")[label]
    (item,) = [
        s
        for s in get(topic[2].split("|")[0], "2025-06-01")
        if s["id"] == "Q" + str(idx)
    ]
    assert (item["number"], item["year"], item["day"]) == (str(number), str(year), day)
    assert hashlib.sha256(item["body"].encode()).hexdigest() == digest


def test_absolute_date_and_relative_clause():
    from commencement import rule

    assert rule("اعتبارا من اول يوليو سنه 1999", "")[1] == "1999-07-01"
    assert rule("من اليوم التالي لتاريخ نشره.", "2024-02-28")[1] == "2024-02-29"
    assert not rule("من اليوم التالي لتاريخ نشره.", "")[1]
    assert not rule("بعد سته اشهر من تاريخ نشره.", "2024-02-28")[1]
    assert not rule("من ٣١/٢/١٩٩٩", "")[1]


def test_references_in_issues_are_not_editions():
    from issue_links import references

    assert references(
        "قانون رقم ١٦٠ لسنة ٢٠٢٦ بتعديل القانون رقم ١٧٤ لسنة ٢٠٢٥", "2026-09-30"
    ) == {("160", "2026")}
    assert not references("قرار رقم ١٦٠ لسنة ٢٠٢٦", "2026-09-30")


def test_referenced_law_is_not_the_amendment():
    if not (V / "commencement.csv").exists():
        pytest.skip("offline archive not installed")
    with (V / "commencement.csv").open(encoding="utf-8-sig") as stream:
        editions = {r[0]: r for r in csv.reader(stream)}
    for key in ["mks-16782", "mks-16783", "mks-16785"]:
        r = editions[key]
        assert not any([r[2], r[3], r[5], r[8], r[11]])
    assert editions["environment"][8] == "1994-02-04"
    assert editions["crpc2025"][8] == "2027-10-01"


@pytest.mark.parametrize(
    "topic", records(HERE / "topics.json"), ids=lambda topic: topic[1]
)
def test_primary_topic_routes(topic):
    from retrieve import classify, guidance

    branch, choices, mixed = classify(topic[2].split("|")[0], "AnalysisDefense")
    assert not mixed and branch == topic[0] and topic in choices
    assert any(c["title"] == topic[1] and c["note"] for c in guidance(branch, choices))


@pytest.mark.parametrize(
    "query",
    [
        "المادة ٥٦ من قانون العمل رقم ١٤ لسنة ٢٠٢٤",
        "المادة ٣ من القانون المدني ١٣١/١٩٨٤",
        "فترات الرضاعة وفق المادة ٥٦ مكرر من قانون العمل",
    ],
)
def test_conflicting_identity_excludes_statutes(query):
    if not (ROOT / "laws.db").exists():
        pytest.skip("offline catalogue required")
    assert not any(r["kind"] == "تشريع" for r in get(query, "2025-10-01"))


@pytest.mark.skipif(
    not (V / "issue-links.csv").exists(), reason="requires public issue records"
)
def test_gazette_cutoff_and_provenance():
    from register_search import read

    records = list(read(V, "gazette.csv"))
    assert len({r[3] for r in records}) == len(records)
    assert all(
        r[1] <= "2026-12-13" and r[3].startswith("https://dspace.id.com.eg/items/")
        for r in records
    )
    matches = retrieve(
        ROOT,
        {
            "registry": True,
            "kind": "إشارات التشريعات بالأعداد",
            "number": "160",
            "year": "2026",
        },
    )
    assert matches and all(
        r["publication"] == "2026-09-30" and not r["citable"] and not r["start"]
        for r in matches
    )


@pytest.mark.skipif(not (V / "runs.csv").exists(), reason="requires fictional outputs")
def test_final_outputs():
    import hashlib

    files = records(V / "checks" / "run-files.json")
    assert len(files) == 49
    for f, digest in files.items():
        assert hashlib.sha256((V / f).read_bytes()).hexdigest() == digest
