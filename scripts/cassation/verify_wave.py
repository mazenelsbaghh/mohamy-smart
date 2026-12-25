"""Validate the offline catalog against the DB, and PDF passages against archived page text."""

import base64
import gzip
import json
import sys
from pathlib import Path

from sources import digest, normal, read_csv
from wave_report import readonly


def check_catalog(db, path):
    raw = path.read_text().split("const [info,rows,kinds,bodies]=", 1)[1]
    (info, cards, _, bodies), _ = json.JSONDecoder().raw_decode(raw)
    data = {r[15]: r for r in cards}
    total = 0
    for doc, body, sha in db.execute(
        "SELECT Id,Body,BodyHash FROM DocumentText WHERE Kind IN ('official_summary','reasons','extract')"
    ):
        card = data[doc]
        archived = gzip.decompress(
            base64.b64decode(bodies[str(doc)], validate=True)
        ).decode()
        assert (
            archived == body and card[6] in body and digest(archived) == card[10] == sha
        ), doc
        total += 1
    assert len(data) == len(cards) == len(bodies) == total
    assert len({tuple(r[:3]) for r in cards}) == info["withPublishedText"]
    print("Checked stored texts, previews and hashes", total)


def check_books(db, work, original):
    by_url = {r[3]: work / "pdf" / f"{i}.txt" for i, r in enumerate(read_csv(original))}
    for file in (work / "more").glob("*.json"):
        by_url[json.loads(file.read_text())[1]] = file.with_suffix(".txt")
    assert set(by_url) == {r[0] for r in db.execute("SELECT SourceUrl FROM SourceBook")}
    count = 0
    for url, path in by_url.items():
        pages = path.read_text().split("\f")[:-1]
        for source, location, body, kind in db.execute(
            """SELECT b.SourceUrl,r.SourcePage,d.Body,d.Kind FROM DocumentText d
          JOIN ReferenceLink r ON r.Id=d.ReferenceId JOIN Publication b ON b.Id=r.PublicationId
          WHERE substr(b.SourceUrl,1,?)=?""",
            (len(url) + 6, url + "#page="),
        ):
            span = list(map(int, location.split("-")))
            assert source == f"{url}#page={span[0]}" and 1 <= span[0] <= span[
                -1
            ] <= len(pages)
            material = normal(" ".join(pages[span[0] - 1 : span[-1]]))
            assert normal(body) in material, (path.name, location, kind)
            count += 1
    assert count >= 659
    print("Checked PDF passages", count, "across inventory of", len(by_url))


if __name__ == "__main__":
    dest, work = map(Path, sys.argv[1:3])
    with readonly(dest / "library.db") as db:
        check_catalog(db, dest / "catalog.html")
        check_books(db, work, dest.parent / "cassation-expansion-books.csv")
