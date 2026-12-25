"""Package an offline copy independently of the private publisher response cache."""

import json
from pathlib import Path
from urllib.parse import urlsplit

from bundle3 import compress, fingerprint
from complete_bundle import readrows


def package(dest):
    w = dest / "work"
    stats = json.loads((dest / "counts.json").read_text())
    sources = readrows(dest, "sources.csv")
    fragments = set()
    references = set()
    compared = {
        tuple(pair.split("\t")[:2]): pair.split("\t")[2]
        for pair in (w / "compare.tsv").read_text().splitlines()
    }
    original = {
        tuple(pair.split("\t")[:2]): pair.split("\t")[2]
        for pair in (w / "render.tsv").read_text().splitlines()
    }
    assert len(original) == stats["checkedPages"]
    for r in sources:
        path = r[7].split("#")[0]
        assert fingerprint(dest / path) == r[14]
        assert urlsplit(r[9]).scheme in {"http", "https"}
        if not r[12]:
            continue
        fragments.add(path)
        book = r[12].split("#")[0]
        assert r[12].endswith("#page=" + r[10])
        for j, i in enumerate(range(int(r[10]), int(r[11]) + 1), 1):
            key = Path(path).name, str(j)
            assert original[book, str(i)] == compared[key]
            references.add(key)
    assert fragments == {
        str(f.relative_to(dest)) for f in (dest / "pages").glob("*.pdf")
    }
    assert set(compared) == references and len(compared) == stats["comparedPages"]
    tools = Path(__file__).parent
    private = {str(p.relative_to(w)): p for p in (w / "bar").glob("*.json")}
    for gl in [
        "*.py",
        "*.log",
        "*.tsv",
        "*.json",
        "map",
        "robot",
        "jrobots",
        "r59",
        "r60",
        "ending59",
        "ending60",
    ]:
        private.update({p.name: p for p in w.glob(gl)})
    private.update(
        {
            "code/" + p.name: p
            for p in tools.iterdir()
            if p.is_file() and p.suffix in {".py", ".cjs", ".tpl", ".txt"}
        }
    )
    compress(dest / "evidence.zip", private)
    files = {
        str(p.relative_to(dest)): p
        for p in dest.rglob("*")
        if p.is_file()
        and w not in p.parents
        and p.name not in {"SHA256SUMS", ".DS_Store", "evidence.zip"}
    }
    (dest / "SHA256SUMS").write_text(
        "".join(f"{fingerprint(p)}  {name}\n" for name, p in sorted(files.items()))
    )
    files["SHA256SUMS"] = dest / "SHA256SUMS"
    compress(dest.parent / "cassation-published-pages.zip", files)
