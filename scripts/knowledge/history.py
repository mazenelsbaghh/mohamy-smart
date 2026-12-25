"""Crosswalk article numbers against a second published status index, without filling gaps by inference."""

import csv
import sys
import time
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE = "https://mohamedhamadlaw.com/legislation/"
IDS = {
    "civil-code": "civil",
    "evidence-law": "evidence",
    "penal-code": "penal",
    "criminal-procedure": "crpc",
    "criminal-procedure-174-2025": "crpc2025",
    "civil-commercial-procedure": "cpc",
    "agrarian-reform-law-178-1952": "agrarian",
}


def build(root):
    folder = root / "history"
    folder.mkdir(exist_ok=True)
    with (
        requests.Session() as session,
        (root / "history.csv").open("w", encoding="utf-8-sig") as f,
    ):
        w = csv.writer(f)
        w.writerow(["الإصدار", "المادة", "الحالة في الفهرس المساند", "المصدر"])
        for slug, key in IDS.items():
            url = BASE + slug
            page = 1
            while url:
                p = folder / f"{key}-{page}.html"
                if not p.exists():
                    time.sleep(0.55)
                    r = session.get(url, timeout=25)
                    r.raise_for_status()
                    p.write_bytes(r.content)
                soup = BeautifulSoup(p.read_bytes(), "lxml", from_encoding="utf8")
                for a in soup.select('tr a[href*="/article-"]'):
                    status = a.find_parent("tr").select_one(".lk-status")
                    if status:
                        w.writerow(
                            [
                                key,
                                a.get_text(strip=True).removeprefix("المادة "),
                                status.get_text(strip=True),
                                a["href"],
                            ]
                        )
                nav = soup.select_one('a[rel="next"]')
                page += 1
                url = nav["href"] if nav else None
                if url and url != BASE + slug + "?page=" + str(page):
                    raise ValueError(url)
            print(key, page - 1, flush=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
