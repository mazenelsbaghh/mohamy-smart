"""Check every copied passage, identity, publication, scope and link against both libraries."""

import base64
import gzip
import json
import sys
from collections import Counter
from pathlib import Path

from defense_citations import GROUP
from principle_rules import RULE
from sources import digest, read_csv
from wave_report import readonly


def check_record(library, row, source):
    body, kind, trust, url = library.execute(
        """SELECT d.Body,a.Content,a.Trust,p.SourceUrl FROM DocumentText d
    JOIN Assessment a ON d.Id=a.DocumentId JOIN ReferenceLink r ON d.ReferenceId=r.Id
    JOIN Publication p ON p.Id=r.PublicationId WHERE d.Id=? AND d.EntryId=?""",
        (row[11], row[0]),
    ).fetchone()
    assert kind == source and digest(body) == row[18] and row[9] == url
    assert row[5] == body[int(row[12]) : int(row[13])], row[14]
    if kind == "reasons":
        assert (
            trust == "supported" and row[10].startswith("https://") and row[10] != url
        )
    else:
        assert trust == "official" and url.startswith(
            "https://cc.gov.eg/heritage/documents/"
        )
    return body


def verify_rows(base, prior, dest, packed):
    with (
        readonly(base / "library.db") as library,
        readonly(prior / "review.db") as review,
    ):
        origin = {
            str(pid): (str(eid), str(a), str(y), day, decision)
            for pid, eid, a, y, day, decision in review.execute(
                "SELECT pid,eid,appeal,year,day,decision FROM decisions"
            )
        }
        screen = list(read_csv(dest / "screening.csv"))
        assert (
            len(origin) == len(screen) == 75784
            and {r[0] for r in screen} == origin.keys()
        )
        for name, kind in [("citations", "reasons"), ("official", "summary")]:
            rows = list(read_csv(dest / (name + ".csv")))
            for row in rows:
                old = origin[row[14]]
                assert tuple(row[:4]) == old[:4] and (row[15] == GROUP) == (
                    old[4] == RULE
                )
                body = check_record(library, row, kind)
                if kind == "reasons":
                    assert (
                        body
                        == gzip.decompress(
                            base64.b64decode(packed[row[11]], validate=True)
                        ).decode()
                    )
            print(
                kind,
                len(rows),
                "text spans checked",
                len({r[0] for r in rows}),
                "session keys",
            )


def verify(base, prior, dest):
    html = (dest / "index.html").read_text()
    (cards, packed, focus), _ = json.JSONDecoder().raw_decode(
        html.split("const [cards,bodies,focus]=", 1)[1]
    )
    rows = [r for c in cards for r in c[7]]
    assert focus == GROUP
    assert {r[11] for r in rows} == packed.keys()
    assert (
        len(cards)
        == len({c[0] for c in cards})
        == len(list(read_csv(dest / "judgments.csv")))
    )
    assert Counter(map(tuple, rows)) == Counter(
        map(tuple, read_csv(dest / "citations.csv"))
    )
    assert {r[14] for r in rows if r[15] == focus} == {
        r[-1] for r in read_csv(dest / "focus.csv")
    }
    verify_rows(base, prior, dest, packed)
    print("All 75784 decisions linked. No standalone summaries in reader.")


if __name__ == "__main__":
    verify(*map(Path, sys.argv[1:4]))
