import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from harvest import LAW, MAAL, collect_host, init, read_doc


def originals(root):
    for file in sorted((root / "collected" / MAAL).glob("*.gz")):
        ref, text, _title = read_doc(file)
        for match in re.finditer(
            r"https://www\.laweg\.net/framePlain\.aspx\?[^ )\n]+", text
        ):
            q = parse_qs(urlsplit(match[0]).query)
            if not all(q.get(k, [""])[0].isdigit() for k in ["JID", "NID"]):
                continue
            yield (
                ref,
                "https://www.laweg.net/framePlain.aspx?JID="
                + q["JID"][0]
                + "&NID="
                + q["NID"][0]
                + "&Type=16&action=LawEg",
            )


if __name__ == "__main__":
    root = Path(sys.argv[1])
    urls = sorted({v for _, v in originals(root)})
    db = init(root)
    with db:
        db.executemany(
            "INSERT OR IGNORE INTO jobs VALUES(?,?,'pending',0,'','',0)",
            [(u, LAW) for u in urls],
        )
    db.close()
    collect_host(root, LAW, urls)
