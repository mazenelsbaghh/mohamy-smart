import argparse
import json
from pathlib import Path

from expansion import expand
from ingest import base_data, import_articles, import_books, import_court
from pilot import pilot
from storage import Store


def build(folder, work, path):
    if path.exists():
        raise FileExistsError(path)
    staging = path.with_suffix(".building")
    if staging.exists():
        raise FileExistsError(staging)
    store = Store(staging)
    try:
        with store.db:
            base_data(store, folder)
            import_court(store, work)
            import_articles(store, work)
            import_books(store, work, folder)
            if (work / "wave2").exists():
                expand(store, work, folder)
            metrics = pilot(store)
            store.audit(None, "classifier", metrics)
    finally:
        store.db.close()
    staging.rename(path)
    print(json.dumps(metrics), store.stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    parser.add_argument(
        "--input", type=Path, default=Path(__file__).resolve().parents[2] / "output"
    )
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    build(args.input, args.cache, args.path)
