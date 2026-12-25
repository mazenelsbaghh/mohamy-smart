"""Rebuild the independent review using only the local evidence snapshots."""

import sys
from pathlib import Path

import court_review
import drive_cases
import drive_crosscheck
import law_review
import memo_review
import review_bundle
import third_drive


def rebuild(root):
    """No HTTP, production database connections, migrations, or AI inference."""
    for file in (
        "drive.csv",
        "drive-list.jsonl",
        "search/paired.json",
        "official/sites.json",
    ):
        if not (root / file).is_file():
            raise FileNotFoundError(file)
    third_drive.scan(root / "third")
    drive_cases.scan(root)
    court_review.collect(root)
    drive_crosscheck.compare(root)
    law_review.build(root)
    memo_review.classify(root)
    review_bundle.working_set(root)


if __name__ == "__main__":
    rebuild(Path(sys.argv[1]).resolve())
