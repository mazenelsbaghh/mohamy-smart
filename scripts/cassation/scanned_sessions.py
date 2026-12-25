"""Identify judgments by printed docket, year and date. OCR only signals sections."""

import json
import re
from datetime import date
from pathlib import Path

from complete_identity import clean


def read_headers(lines):
    result = {}
    for line in lines:
        page, appeals, year, day = line.split()
        start = int(page)
        if start in result or start <= max(result, default=0):
            raise ValueError(page)
        result[start] = []
        dt = date.fromisoformat(day).isoformat()
        for item in appeals.split(","):
            a, y = item.split("/") if year == "-" else (item, year)
            result[start].append((int(a), int(y), dt))
    return result


# Printed section dividers and manually checked decrees missed by both OCR passes.
VISUAL = {
    59: {156: 160, 204: 207, 455: 463, 515: 519, 580: 584, 714: 717},
    60: {241: 244, 423: 426, 499: 502, 533: 537},
}


def scan(folder, k):
    pages = json.loads((folder / f"{k}read.json").read_text())
    headers = read_headers(
        (Path(__file__).with_name(f"printed-{k}.txt")).read_text().splitlines()
    )
    for start, stop in zip(headers, [*headers, len(pages) + 1][1:]):
        manual = VISUAL[k].get(start)
        if manual:
            stop = manual + 1
        span = [[clean(q) for q in pair] for pair in pages[start - 1 : stop - 1]]
        while span and max(map(len, span[-1])) < 58:
            span.pop()
        end = start + len(span) - 1
        flags = []
        if any(max(map(len, p)) < 58 for p in span):
            flags.append("فاصل")
        text = " ".join("".join(row) for row in zip(*span))
        if not re.search("الوقايع|الوقائع|تتحصل|تخلص|تتلخص|الواقعه|الواقعة", text):
            flags.append("وقائع")
        if not re.search("وحيث|وحبث|وحيت|لماكان|حيثان", text):
            flags.append("أسباب")
        tail = " ".join("".join(row)[-950:] for row in zip(*span[-2:]))
        if not manual and not re.search(
            "نقضتالمحكم|حكمتالمحكم|قضتالمحكم|رفضتالمحكم|قررتالمحكم|حكمتفي|لذلك.{0,12}(?:حكمت|نقضت|قضت)",
            tail,
        ):
            flags.append("منطوق")
        yield start, end, headers[start], flags, tail
