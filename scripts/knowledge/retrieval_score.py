"""Measure the reader on questions whose governing articles are known.

    python retrieval_score.py <library folder> [retrieval_heldout.json] [-v]

retrieval_gold.json is the set the ranking and the concept index were tuned on; retrieval_heldout.json was
written afterwards and tunes nothing, so it is the honest measure.
retrieval_admin.json holds disputes with the administration, asked as the administrative complaint asks. For every question: `want` are articles that must come back, `laws` are the
editions a correct answer may draw on. Prints how many questions got one wanted article, the share of
wanted articles returned, and the share of returned articles that came from another law.
"""

import json
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "cassation"), str(HERE)]
import retrieve_all


def score(root, verbose=False, name="retrieval_gold.json"):
    step = "AdminComplaintViolation" if "admin" in name else "AnalysisDefense"
    gold = json.loads((HERE / name).read_text(encoding="utf-8"))
    db = sqlite3.connect((root / "statutes.db").resolve().as_uri() + "?mode=ro", uri=True)
    one = found = wanted = stray = returned = 0
    for case in gold:
        packet = retrieve_all.retrieve(root, {"step": step, "text": case["q"], "asOf": None})
        got = []
        for s in packet["sources"]:
            if s["kind"] == "تشريع":
                got.append(":".join(db.execute("select edition,item from article where id=?", (int(s["id"][1:]),)).fetchone()))
        hit = [w for w in case["want"] if w in got]
        off = [g for g in got if g.split(":")[0] not in case["laws"]]
        one += bool(hit)
        found += len(hit)
        wanted += len(case["want"])
        stray += len(off)
        returned += len(got)
        if verbose and (len(hit) < len(case["want"]) or off):
            print(("ok  " if hit else "MISS"), case["q"][:70], "| missing", [w for w in case["want"] if w not in hit], "| got", got)
    print(f"questions with a wanted article {one}/{len(gold)}, wanted articles returned {found}/{wanted}, from another law {stray}/{returned}")
    return one, found, stray


if __name__ == "__main__":
    score(Path(sys.argv[1]), "-v" in sys.argv, next((a for a in sys.argv[2:] if a.endswith(".json")), "retrieval_gold.json"))
