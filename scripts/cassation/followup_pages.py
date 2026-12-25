"""Extract intact pages without web actions and compare every rendering to its source."""

import hashlib
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import pikepdf

from scan_pages import render


def piece(k, first, last):
    return f"pages/{k}-{first:04}-{last:04}.pdf"


def inspect(task):
    path, number, digest = task
    raw = render(path, number, 460)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError((path, number))
    return (path.name, number, digest)


def split(dest, work, ranges):
    (dest / "pages").mkdir(exist_ok=True)
    bybook = defaultdict(set)
    for k, start, end in ranges:
        bybook[k].add((start, end))
    rendered = {
        (ref, int(n)): digest
        for ref, n, digest, _ in (
            s.split("\t") for s in (work / "render.tsv").read_text().splitlines()
        )
    }
    tasks = []
    for k, spans in bybook.items():
        source = f"books/{k}.pdf"
        with pikepdf.open(dest / source) as pdf:
            for start, end in sorted(spans):
                if not 1 <= start <= end <= len(pdf.pages):
                    raise ValueError((k, start, end))
                path = dest / piece(k, start, end)
                with pikepdf.Pdf.new() as out:
                    out.pages.extend(pdf.pages[start - 1 : end])
                    for page in out.pages:
                        for field in ["/Annots", "/AA"]:
                            if field in page:
                                del page[field]
                    out.save(path)
                with pikepdf.open(path) as result:
                    assert len(result.pages) == end - start + 1
                tasks.extend(
                    (path, i - start + 1, rendered[source, i])
                    for i in range(start, end + 1)
                )
    with ThreadPoolExecutor(4) as pool, (work / "compare.tsv").open("w") as stream:
        for row in pool.map(inspect, tasks):
            print(*row, sep="\t", file=stream)
    return len(tasks)
