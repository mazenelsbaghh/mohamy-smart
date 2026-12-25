"""Build an isolated, restartable snapshot and leave the previous library immutable."""

import hashlib
import sys
from pathlib import Path

from assess import evaluate, reference_status
from harvest import read_doc
from library3 import Expanded, images, load_access, screen


def build(old, root, dest):
    temp = dest.with_suffix(".building")
    if temp.exists() or dest.exists():
        raise FileExistsError(dest)
    store = Expanded(old / "library.db", temp)
    db = store.db
    try:
        with db:
            for f in sorted((root / "drive").glob("[0-9]*.json")):
                title, url, sha, n = read_doc(f)
                if hashlib.sha256(f.with_suffix("").read_bytes()).hexdigest() != sha:
                    raise ValueError("Changed Drive book")
                store.add("SourceBook", title.lstrip("'"), url, n, sha, 0)
            print("Scanning publications", flush=True)
            screen(store, root, old)
            print("Matching source records", flush=True)
            load_access(db, root)
            images(store, root, old.parent)
            evaluate(store, root)
            db.execute("""UPDATE SourceBook SET ImportedPages=(SELECT count(distinct substr(p.SourceUrl,instr(p.SourceUrl,'#page=')+6))
                  FROM Publication p JOIN ReferenceLink r ON r.PublicationId=p.Id
                  WHERE p.SourceUrl LIKE SourceBook.SourceUrl||'#page=%' AND r.SourceRole IN ('reasons','extract','book_page','visual')) WHERE Id>58""")
            store.audit(None, "wave3", {"baseline": "cassation-wave2", "version": 3})
        reference_status(db)
        for sql in [
            "select BestType,count(*)from Progress group by 1",
            "select Result,PrevLead,count(*)from CandidateReview group by 1,2",
            "select Trust,count(*)from Assessment group by 1",
            "select count(*) from ImagePage",
        ]:
            print(db.execute(sql).fetchall(), flush=True)
    finally:
        db.close()
    temp.rename(dest)


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:4]))
