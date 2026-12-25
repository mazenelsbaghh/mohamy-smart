"""Collect public Bar catalogue metadata only. Do not crawl upload directories."""

import json
import sys
import time
from pathlib import Path

import requests

ROOT = "https://egyls.com/wp-json/wp/v2/"


def fetch(folder, resource, stem, params):
    dest = folder / (stem + ".json")
    if dest.is_file():
        return json.loads(dest.read_text())
    for retry in range(3):
        time.sleep(2.2 + retry * 3)
        try:
            reply = requests.get(ROOT + resource, params=params, timeout=(10, 55))
        except requests.RequestException as exc:
            print(type(exc).__name__, flush=True)
            continue
        if reply.status_code in (429, 401, 403, 451):
            raise SystemExit("Access limited")
        if reply.status_code >= 500:
            continue
        reply.raise_for_status()
        payload = reply.json()
        dest.write_text(json.dumps(payload, ensure_ascii=False))
        print(stem, len(payload), flush=True)
        return payload
    raise RuntimeError(stem)


def collect(folder):
    folder.mkdir(exist_ok=True)
    for page in range(1, 41):
        fetch(
            folder,
            "media",
            "bar-" + str(page),
            {
                "mime_type": "application/pdf",
                "per_page": 100,
                "page": page,
                "_fields": "id,description,title,caption,post,link,source_url,date",
            },
        )


SEARCH = {
    "judgment": "فلهذه الأسباب",
    "verdict": "حكمت المحكمة",
    "dispo": "نقضت المحكمة",
    "docket": "الطعن رقم",
    "secretary": "أمين السر",
    "pled": "الطعن المقيد",
    "cassation": "في حكمها",
    "chamber": "المحكمة بعد الاطلاع",
    "appeal": "الطعن بالنقض",
    "verdict2": "رفضت المحكمة",
    "court": "محكمة النقض",
}


def posts(folder):
    for stem, phrase in SEARCH.items():
        for page in range(1, 501):
            try:
                rows = fetch(
                    folder,
                    "posts",
                    stem + "-" + str(page),
                    {
                        "search": '"' + phrase + '"',
                        "per_page": 100,
                        "page": page,
                        "_fields": "id,title,link,content,date",
                    },
                )
            except requests.HTTPError as exc:
                if (
                    exc.response.status_code == 400
                    and "rest_post_invalid_page_number" in exc.response.text
                ):
                    break
                raise
            if len(rows) < 100:
                break


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    collect(folder)
    posts(folder)
