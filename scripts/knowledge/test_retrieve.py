"""Offline regression checks against the two local indexes and optional fictional outputs."""

import json
import os
import re
import sqlite3
from html import unescape
from pathlib import Path

import pytest

from retrieve import Library, classify, read_db, research, retrieve, statutes

ROOT = Path(
    os.environ.get(
        "LEGAL_DATA", Path(__file__).resolve().parents[2] / "output/legal-knowledge"
    )
)
RULES = (
    json.loads((ROOT / "versions.json").read_text())
    if (ROOT / "versions.json").exists()
    else []
)
pytestmark = pytest.mark.skipif(
    not (ROOT / "laws.db").exists(), reason="requires local research database"
)


def query(text, when="2024-03-12", step="AnalysisDefense"):
    return retrieve(ROOT, {"text": text, "asOf": when, "step": step})


@pytest.mark.parametrize(
    "version", RULES, ids=lambda x: x["article"] if isinstance(x, dict) else ""
)
def test_law_boundaries(version):
    n = version["article"]
    text = "المادة " + n + " من القانون المدني"
    with read_db(ROOT) as db:

        def get(day):
            return statutes(db, ROOT, [], day, [], text, "مدني")

        assert not get(None) and not get("1949-10-14") and not get(version["until"])
        (source,) = get(version["from"])
        assert source["id"] == "L" + n and source["history"] == version["history"]
        assert source["body"] == research(db, "", "civil", n)[0]["body"]
        assert source["proof"].endswith(version["proof"].split("/")[-1])


@pytest.mark.parametrize(
    "text",
    [
        "مدني المادة ٣",
        "المادة ٣ من قانون العقوبات",
        "المادة ٢٠٨ من القانون المدني",
        "المادة ٢٠٢ من القانون المدني",
        "المادة ١٥٧ من القانون المدني",
        "بيع ملك الغير في جنحة نصب",
        "نية القتل وطلب تسليم العين المؤجرة",
        "طلب تسليم العين المؤجرة في نزاع عمالي",
        "طلب تسليم العين المؤجرة في دعوى طلاق",
        "جنحة إتلاف عمدي",
        "طلب تنفيذ العقد بحسن نية",
        "عقد الإيجار",
        "عبء الإثبات",
        "طلب مناقشة الخبير في نزاع مدني",
    ],
)
def test_abstains(text):
    result = query(text)
    assert not result["sources"] and result["warnings"]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("نية القتل", "Q1414"),
        ("بيع ملك الغير", "Q828"),
        ("تسليم العين المؤجرة", "L564"),
        ("المادة (٣) من القانون المدني", "L3"),
        ("الضرر المادي", "Q1891"),
        ("نقل حق عيني", "L206"),
        ("التعبير عن الإرادة", "L91"),
        ("فسخ العقد", "Q2299"),
    ],
)
def test_on_scope(text, expected):
    sources = query(text)["sources"]
    assert len(sources) == (2 if text == "بيع ملك الغير" else 1)
    source = sources[0]
    assert source["id"] == expected
    assert source["link"].startswith("https://") and source["proof"].startswith(
        "https://"
    )


def test_route_and_focus():
    assert classify("طلب تنفيذ العقد", "AnalysisDefense")[0] == "مدني"
    assert classify("تسليم العين المؤجرة", "ExecRequestDrafting")[0] == "تنفيذ"
    assert not query("فسخ العقد", step="AdminComplaintViolation")["sources"]
    assert not query("المادة ٣ من القانون المدني", when=None)["sources"]
    assert (
        classify(
            "تسليم العين المؤجرة وفسخ العقد\nDefense Title: فسخ العقد",
            "AnalysisDefense",
        )[1][0][1]
        == "فسخ العقد"
    )


def test_publication_isolation():
    with read_db(ROOT) as db:
        assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
        with pytest.raises(ValueError):
            research(db, "", article="3")
        assert (
            research(db, "", "civil", "٣")[0]["body"]
            != research(db, "", "penal", "3")[0]["body"]
        )
        assert (
            research(db, "", "crpc", "1")[0]["title"]
            != research(db, "", "crpc2025", "1")[0]["title"]
        )
        result = research(db, "نقل حق عيني")
        assert result and all(not item["citable"] for item in result)
        with pytest.raises(sqlite3.OperationalError):
            db.execute("delete from edition where 0")
        assert not research(db, "", "civil", "99990000")


def test_tamper_protection():
    from build_laws import SCHEMA

    with sqlite3.connect(":memory:") as db:
        db.row_factory = sqlite3.Row
        db.executescript(SCHEMA)
        db.execute("insert into edition(id) values ('civil')")
        db.execute("insert into part values ('civil','3','تغيير','link','bad')")
        with pytest.raises(ValueError, match="publication"):
            research(db, "", "civil", "3")


@pytest.mark.skipif(
    not (ROOT / "live-verified").is_dir(), reason="optional paid examples"
)
def test_live_examples():
    folder = ROOT / "live-verified"
    assert len(list(folder.glob("*.review.json"))) == 7 and not list(
        folder.glob("*.error")
    )
    lib = Library(ROOT.parent / "cassation-rag")
    try:
        with read_db(ROOT) as db:
            hit = lib.evidence(828)
            assert lib.validates(hit)

            def output(name):
                data = json.loads((folder / f"{name}.{name}.json").read_text())
                assert data["usage"]["totalTokens"] > 0
                return json.loads(data["content"])

            d = output("AnalysisDefense")["memorandum"]["cassation_precedents_full"][0]
            a = output("AppealBriefLegalBasis")["legal_basis"][0][
                "cassation_principles"
            ][0]
            assert d["full_text"] == a["text"] == hit["quote"]
            assert d["appeal_number"] == a["case_no"] == str(hit["appeal"])
            assert d["judicial_year"] == a["year"] == str(hit["year"])
            assert d["session_date"] == a["date"] == hit["day"]
            html = unescape((folder / "AnalysisDefense.html").read_text())
            assert hit["quote"] in html and hit["reference"] in html
            law = output("LawsuitLegalBasis")["legal_texts"][0]
            assert (
                law["article_number"] == "564"
                and law["article_text"] == research(db, "", "civil", "564")[0]["body"]
            )
            assert research(db, "", "civil", "206")[0]["body"] in str(
                output("LegalWarningBodyDraft")
            )
            for f in folder.glob("*.review.json"):
                report = json.loads(f.read_text())["report"]
                assert report["summary"] and not re.search(
                    r"\[\[|\]\]|\b[QL]\d+\b", str(report)
                )
                assert all(
                    row["link"].startswith("https://") for row in report["sources"]
                )
                if f.name.startswith(("ExecRequest", "AdminComplaint")):
                    assert not report["sources"]
    finally:
        lib.close()
