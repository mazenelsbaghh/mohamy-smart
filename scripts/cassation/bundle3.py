"""Keep raw evidence in a private local archive, separate from the review edition."""

import argparse
import hashlib
import sqlite3
import zipfile
from contextlib import closing
from pathlib import Path

CODE = Path(__file__).resolve().parent


def fingerprint(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def compress(target, members):
    building = target.with_suffix(".partial")
    if target.exists() or building.exists():
        raise FileExistsError(target)
    with zipfile.ZipFile(
        building, "x", zipfile.ZIP_DEFLATED, compresslevel=3, allowZip64=True
    ) as z:
        for name, file in sorted(members.items()):
            if file.is_symlink():
                raise ValueError(file)
            z.write(
                file,
                name,
                compress_type=zipfile.ZIP_STORED
                if file.suffix in (".gz", ".docx")
                else zipfile.ZIP_DEFLATED,
            )
    with zipfile.ZipFile(building) as z:
        assert sorted(z.namelist()) == sorted(members)
        for name, file in members.items():
            with z.open(name) as f:
                assert hashlib.file_digest(f, "sha256").hexdigest() == fingerprint(
                    file
                ), name
    building.rename(target)
    print(target.name, len(members), target.stat().st_size, flush=True)


def evidence(root, dest):
    members = {}
    for folder in (
        "cc",
        "laweg",
        "collected",
        "riwaq",
        "indexes",
        "extra",
        "more",
        "pdf",
        "ocr",
        "digits",
        "treatises",
    ):
        for file in (root / folder).rglob("*"):
            if file.is_file() and file.suffix not in (".tmp", ".part"):
                members[file.relative_to(root).as_posix()] = file
    for f in (root / "drive").glob("[0-9]*.json"):
        for item in (f, f.with_suffix(".txt"), f.with_suffix("")):
            members[item.relative_to(root).as_posix()] = item
    for file in (
        "drive_books.json",
        "morebooks.json",
        "drive/listing.json",
        "probes/maalem",
        "books.log",
        "fetch_books.py",
        "indexdrive.py",
        "drive/12",
        "drive-ar.log",
        "drive-digits.log",
        "harvest.log",
        "month.log",
        "indexes.log",
        "canonical.log",
        "mks.log",
        "retry.log",
        "linked.log",
        "original/wp",
    ):
        if (root / file).is_file():
            members[file] = root / file
    members["cassation-expansion-books.csv"] = (
        dest.parent / "cassation-expansion-books.csv"
    )
    members["previous.sha256"] = dest.parent / "cassation-wave2" / "SHA256SUMS"
    state = root / "frozen-jobs.db"
    with (
        closing(
            sqlite3.connect(
                (root / "jobs.db").resolve().as_uri() + "?mode=ro", uri=True
            )
        ) as active,
        closing(sqlite3.connect(state)) as backup,
    ):
        if active.execute(
            "SELECT 1 FROM jobs WHERE status in ('pending','fetching','blocked-429') OR (status='host-stop' AND host NOT IN ('lawhub.info','fahmqanon.com')) LIMIT 1"
        ).fetchone():
            raise RuntimeError("Collection unfinished")
        active.backup(backup)
        backup.execute("PRAGMA journal_mode=DELETE")
    members["jobs.db"] = state
    compress(dest / "evidence-cache.zip", members)


def deliver(dest):
    files = {
        p.name: p for p in dest.iterdir() if p.is_file() and p.name != "SHA256SUMS"
    }
    (dest / "SHA256SUMS").write_text(
        "".join(f"{fingerprint(p)}  {n}\n" for n, p in sorted(files.items()))
    )
    files.pop("evidence-cache.zip")
    files["SHA256SUMS"] = dest / "SHA256SUMS"
    files.update(
        {"scripts/cassation/" + f.name: f for f in CODE.iterdir() if f.is_file()}
    )
    compress(dest.with_suffix(".zip"), files)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dest", type=Path)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    if args.evidence:
        evidence(args.evidence, args.dest)
    else:
        deliver(args.dest)
