"""Audit the latest successful fictional run per route. No AI calls or application DB connections."""

import hashlib
import html
import json
import re
import sys
from pathlib import Path

from retrieve import Library, read_db, research
from timeline import save

ROUTES = [
    "defense-memo",
    "preparing-statement-of-claims",
    "appeal-brief",
    "admin-complaint",
    "ruling-analysis",
    "legal-warning",
    "exec-request",
]
EXPECTED = {
    "defense-memo": {"243", "2445"},
    "appeal-brief": {"243", "2445"},
    "legal-warning": {"206"},
    "preparing-statement-of-claims": {"564"},
}


def read(path):
    return json.loads(path.read_text())


def clean(text):
    return " ".join(re.sub("<[^>]*>", " ", html.unescape(text)).split())


def check(v):
    rows = []
    files = {}
    lib = Library(v.parents[1] / "cassation-rag")
    try:
        quote = lib.evidence(828)
    finally:
        lib.close()
    with read_db(v.parent) as db:
        authorities = {
            str(n): research(db, "", "civil", str(n))[0]["body"]
            for n in (206, 138, 564)
        }
    authorities.update(
        {
            "243": quote["quote"],
            "2445": next(
                r["body"]
                for r in read(Path(__file__).with_name("reviewed_cases.json"))
                if r["number"] == "2445"
            ),
        }
    )
    for route in ROUTES:
        root = v / "runs" / route
        path = max(root.glob("*/passed.json"), key=lambda x: x.stat().st_mtime)
        d = path.parent
        assert not any(
            p.stat().st_mtime > path.stat().st_mtime for p in root.glob("*/failure.txt")
        ), route
        info = read(path)
        steps = info["steps"]
        assert route == info["route"] and not (d / "failure.txt").exists()
        assert info["points"] == len(steps) + 1 and steps.count("WorkflowReview") == 1
        assert steps[-1] == "WorkflowReview" or steps[-2] == "WorkflowReview"
        for i, step in enumerate(["clarify", *steps]):
            p = d / f"{i:02d}-{step}.json"
            assert read(p)
            files[str(p.relative_to(v))] = hashlib.sha256(p.read_bytes()).hexdigest()
        if route == "preparing-statement-of-claims":
            p = d / "claim.json"
            files[str(p.relative_to(v))] = hashlib.sha256(p.read_bytes()).hexdigest()
        result = read(p)
        if isinstance(result.get("output"), str):
            result = json.loads(result["output"])
        if route == "appeal-brief":
            assert result["fullAppealText"].strip() and "full_appeal_text" not in result
        if route in ("exec-request", "legal-warning", "admin-complaint"):
            assert result["documentText"].strip()
        text = clean(" ".join(s for s in result.values() if isinstance(s, str)))
        assert (
            len(text) > 150 and "[[" not in text and not re.search(r"\b[QL]\d+\b", text)
        )
        if route == "exec-request":
            assert (
                "الجيزة الجزئية" in text
                and "التنفيذ بمحكمة الجيزة الابتدائية" not in text
            )
        if route == "preparing-statement-of-claims":
            assert "درجتي التقاضي" not in text
        review = read(next(d.glob("*WorkflowReview.json")))
        assert review["summary"]
        used = set(re.findall(r"(?:الطعن رقم|المادة)\s*\(?(\d+)", text))
        assert EXPECTED.get(route, set()) <= used, (route, used)
        for number in used:
            assert number in authorities and clean(authorities[number]) in text, (
                route,
                number,
            )
            assert any(
                number in s["label"] and s["link"].startswith("https://")
                for s in review["sources"]
            )
        for n, stamp in [
            ("243", "243 لسنة 28 ق، جلسة 1963-03-14"),
            ("2445", "2445 لسنة 65 ق، جلسة 2021-06-21"),
        ]:
            if n in used:
                assert text.count("الطعن رقم " + stamp) == text.count("الطعن رقم " + n)
        responses = list(d.glob("response-*.txt"))
        assert len(responses) >= info["points"] and all(
            p.stat().st_size > 10 for p in responses
        )
        rows.append(
            [
                route,
                info["Model"],
                info["points"],
                steps.count("AnalysisDefense"),
                len(responses),
                len(review["findings"]),
                len(text),
                "، ".join(sorted(used)),
                " / ".join(["clarify", *steps]),
                str(p.relative_to(v)),
            ]
        )
    save(
        v,
        "runs.csv",
        [
            "المسار",
            "النموذج",
            "نقط اختبار",
            "تحليل دفوع",
            "ردود النموذج المحفوظة",
            "ملاحظات المراجعة",
            "طول النص",
            "أرقام الإحالات في النص",
            "التسلسل",
            "الملف النهائي",
        ],
        rows,
    )
    (v / "checks/run-files.json").write_text(json.dumps(files, indent=2))
    print(
        len(rows),
        "passed",
        sum(r[2] for r in rows),
        "points",
        sum(r[4] for r in rows),
        "provider responses",
    )


if __name__ == "__main__":
    check(Path(sys.argv[1]))
