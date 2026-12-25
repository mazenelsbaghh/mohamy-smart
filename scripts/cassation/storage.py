import hashlib
import json
import sqlite3
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

from sources import digest, key, read_csv

SCHEMA = Path(__file__).with_name("schema.sql")


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(SCHEMA.read_text().replace("NVARCHAR(MAX)", "TEXT"))
        self.books = {}
        self.refs = {}
        self.entries = {}
        self.seen = {}
        self.stats = Counter()
        self.timestamp = datetime.now(UTC).isoformat()

    def add(self, table, *args):
        self.stats[table] += 1
        values = (self.stats[table], *args)
        self.db.execute(
            f"INSERT INTO {table} VALUES ({','.join('?' for _ in values)})", values
        )
        return values[0]

    def audit(self, entry, action, details):
        data = json.dumps(details, ensure_ascii=False, separators=(",", ":"))
        self.add("AuditEvent", entry, self.timestamp, action, digest(data), data)

    def reference(self, entry, title, url, role, page="", rule=""):
        host = urlsplit(url).hostname
        if not host or urlsplit(url).scheme not in ("http", "https"):
            raise ValueError("Invalid publication link")
        if url not in self.books:
            self.books[url] = self.add("Publication", title, url, digest(url), host)
        book = self.books[url]
        anchor = (entry, book, role, page)
        if anchor not in self.refs:
            self.refs[anchor] = self.add("ReferenceLink", entry, book, page, rule, role)
        return self.refs[anchor]

    def load_library(self, path):
        self.audit(
            None,
            "import",
            {
                "source": path.name,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            },
        )
        for row in read_csv(path):
            k = key(row)
            official = int(urlsplit(row[8]).hostname == "cc.gov.eg")
            eid = self.add("LibraryEntry", *k, row[5], row[3], official, row[11])
            self.entries[k] = (eid, row[5])
            self.reference(eid, row[4], row[8], "primary", row[7], row[6])
            if row[10] and row[10] != row[8]:
                self.reference(eid, row[4], row[10], "detail")
            if row[9] and row[9] != row[8]:
                self.reference(eid, row[4], row[9], "volume")

    def queue(self, k, reason, title, url, group):
        return self.add("ReviewQueue", *k, reason, title, url, group, "open")

    def insert_text(self, entry, ref, kind, text):
        fingerprint = digest(text)
        identity = (entry, fingerprint)
        if identity in self.seen:
            return None
        doc = self.add("DocumentText", entry, ref, kind, text, fingerprint, 0)
        self.seen[identity] = doc
        self.audit(
            entry, "added_text", {"reference": ref, "kind": kind, "sha256": fingerprint}
        )
        return doc
