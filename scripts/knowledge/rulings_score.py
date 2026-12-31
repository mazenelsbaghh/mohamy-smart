"""Measure how many of the rulings the reader returns are on the subject of the question.

    python rulings_score.py <library folder> [retrieval_admin.json] [-v]

`about` in retrieval_rulings.json is what a ruling on the subject must say (searched in its normalized text).
It tells a ruling on the subject from one that is not; it does not tell the best ruling from a good one.
"""

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
import retrieve_all
from rag_words import normalize


def score(root, verbose=False, name="retrieval_rulings.json"):
    step = "AdminComplaintViolation" if "admin" in name else "AnalysisDefense"
    cases = json.loads((HERE / name).read_text(encoding="utf-8"))
    some = on = shown = recent = 0
    for case in cases:
        packet = retrieve_all.retrieve(root, {"step": step, "text": case["q"], "asOf": None})
        rulings = [s for s in packet["sources"] if s["kind"] != "تشريع"]
        hits = [bool(re.search(case["about"], normalize(s["body"]))) for s in rulings]
        some += any(hits)
        on += sum(hits)
        shown += len(rulings)
        recent += sum((s["day"] or "") >= "1990" for s in rulings)
        if verbose and not all(hits):
            print(f"{sum(hits)}/{len(hits)}", case["q"][:60], "|", [s["number"] + "/" + s["year"] for s, h in zip(rulings, hits) if not h])
    print(f"questions with a ruling on the subject {some}/{len(cases)}, rulings on the subject {on}/{shown}, since 1990 {recent}/{shown}")
    return some, on, shown


if __name__ == "__main__":
    score(Path(sys.argv[1]), "-v" in sys.argv, next((a for a in sys.argv[2:] if a.endswith(".json")), "retrieval_rulings.json"))
