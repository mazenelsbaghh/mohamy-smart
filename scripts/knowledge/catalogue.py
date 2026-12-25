"""Build a single offline, searchable file. Do not embed lawyer data or AI replies."""

import base64
import gzip
import json
import sys
from pathlib import Path

from retrieve import read_db


def encode(data):
    return base64.b64encode(data).decode("ascii")


def write(root):
    here = Path(__file__).resolve().parent
    fonts = here.parents[1] / "apps/lawyer-dashboard/public/fonts/Tajawal"
    template = (here / "catalogue.html").read_text()
    template = template.replace(
        "@REGISTRY@",
        '<a style="margin-bottom:20px" href="expansion/index.html">سجل التعديلات والأحكام ومصادرها</a>'
        if (root / "expansion/index.html").is_file()
        else "",
    )
    for weight in ["Regular", "Bold"]:
        template = template.replace(
            f"@{weight}@", encode((fonts / f"Tajawal-{weight}.ttf").read_bytes())
        )
    template = template.replace("@OFL@", (fonts / "OFL.txt").read_text())
    with read_db(root) as db:
        versions = json.loads((root / "versions.json").read_text())
        labour = root / "expansion" / "labour-versions.json"
        if labour.exists():
            versions.extend(json.loads(labour.read_text()))
        editions = {row["id"]: dict(row) for row in db.execute("select * from edition")}
        rows = [
            list(row)
            for row in db.execute(
                "select edition,item,body,link,digest from part order by rowid"
            )
        ]
    payload = json.dumps(
        [editions, rows, versions], ensure_ascii=False, separators=(",", ":")
    ).encode()
    (root / "index.html").write_text(
        template.replace("@DATA@", encode(gzip.compress(payload, mtime=0)))
    )


if __name__ == "__main__":
    write(Path(sys.argv[1]))
