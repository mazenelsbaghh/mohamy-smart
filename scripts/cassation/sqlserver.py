"""Provision a fresh, isolated SQL Server database from the verified staging file."""

import argparse
import json
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pymssql

from storage import SCHEMA


def open_server(port):
    return pymssql.connect(
        server="127.0.0.1",
        port=port,
        user="sa",
        password=os.environ["MSSQL_SA_PASSWORD"],
        login_timeout=8,
        autocommit=True,
        charset="UTF-8",
    )


def make_db(server, name):
    if not re.fullmatch("CassationPilot_[a-zA-Z0-9_]{1,40}", name):
        raise ValueError("A new CassationPilot_ database is required")
    cursor = server.cursor()
    cursor.execute(f"CREATE DATABASE [{name}] COLLATE Latin1_General_100_BIN2")
    cursor.execute(f"USE [{name}]")
    cursor.execute(SCHEMA.read_text())
    cursor.execute("SELECT DB_NAME()")
    if cursor.fetchone()[0] != name:
        raise RuntimeError("Unexpected database")


def row_projection(source, table):
    fields = []
    for pos, column in enumerate(source.execute(f"PRAGMA table_info([{table}])")):
        col, type_name = column[1:3]
        if type_name == "TEXT":
            type_name = "NVARCHAR(MAX)"
        fields.append(f"[{col}] {type_name} '$[{pos}]'")
    return ",".join(fields)


def export_table(source, server, table):
    rows = source.execute(f"SELECT * FROM [{table}]")
    sql = f"INSERT INTO [{table}] SELECT * FROM OPENJSON(%s) WITH ({row_projection(source, table)})"
    writer = server.cursor()
    total = 0
    while batch := rows.fetchmany(500):
        writer.execute(sql, (json.dumps(batch, ensure_ascii=False),))
        total += len(batch)
    cursor = server.cursor()
    cursor.execute(f"SELECT COUNT_BIG(*) FROM [{table}]")
    if cursor.fetchone()[0] != total:
        raise ValueError(table)
    print(table, total, flush=True)


def verify_text(source, server):
    import hashlib

    c = server.cursor()
    c.execute(
        "SELECT Body, BodyHash FROM DocumentText UNION ALL SELECT Body, BodyHash FROM PendingText"
    )
    for body, fingerprint in c:
        if hashlib.sha256(body.encode()).hexdigest() != fingerprint:
            raise ValueError("Source text changed in transit")
    c.execute("DBCC CHECKCONSTRAINTS WITH ALL_CONSTRAINTS")
    if c.description and c.fetchone():
        raise ValueError("SQL Server integrity check failed")
    query = "SELECT Topic, COUNT(*) FROM Pilot GROUP BY Topic"
    c.execute(query)
    if dict(c.fetchall()) != dict(source.execute(query)):
        raise ValueError("Pilot distribution changed in transit")


def publish(path, port, name):
    with (
        closing(
            sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
        ) as source,
        closing(open_server(port)) as server,
    ):
        make_db(server, name)
        for table in re.findall(r"CREATE TABLE (\w+)", SCHEMA.read_text()):
            export_table(source, server, table)
        verify_text(source, server)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--database", required=True)
    args = parser.parse_args()
    publish(args.source, args.port, args.database)
