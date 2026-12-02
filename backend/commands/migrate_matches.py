"""Copy registered accounts' saved matches from SQLite to PostgreSQL.

Copy and verify archive, summary, and exclusion rows in one transaction
per account. Dashboard data such as item order and ranks travels in the summaries.
"""

import argparse
import sqlite3
from contextlib import closing

from backend import config
from backend.features.matches import repository, setup
from backend.match_storage import StorageError, open_postgres


TABLES = {
    "matches": "cluster, match_id, payload",
    "match_summaries": "platform, match_id, timestamp, queue, payload",
    "team_role_excluded_matches": "cluster, match_id",
}


def migrate_account(account):
    uri = account.database.as_uri() + "?mode=ro"
    counts = dict.fromkeys(TABLES, 0)
    with closing(sqlite3.connect(uri, uri=True)) as source, open_postgres(account.database) as target:
        source.execute("BEGIN")
        with target.transaction():
            target.execute("SELECT pg_advisory_xact_lock(hashtext(current_schema()::text))")
            repository.prepare_match_archive(target)
            repository.prepare_sync_tables(target)
            for table, columns in TABLES.items():
                if not repository.has_table(source, table):
                    continue
                rows = source.execute(f"SELECT {columns} FROM {table}").fetchall()
                placeholders = ", ".join("?" for _ in columns.split(","))
                target.executemany(
                    f"INSERT INTO {table} ({columns}) VALUES ({placeholders}) ON CONFLICT DO NOTHING",
                    rows,
                )
                copied = set(target.execute(f"SELECT {columns} FROM {table}").fetchall())
                if any(row not in copied for row in rows):
                    raise ValueError(f"{table} contains a conflicting row in PostgreSQL.")
                counts[table] = len(rows)
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    if not config.MATCH_ATLAS_POSTGRES_DSN:
        parser.error("Set MATCH_ATLAS_POSTGRES_DSN before migrating.")
    if config.MATCH_DATABASE.is_file() and not setup.get_account().puuid:
        parser.error("Configure the original Riot account for the default SQLite database.")
    try:
        accounts = [(entry["id"], setup.get_account(entry["id"])) for entry in setup.list_accounts()]
        sources = [(account_id, account) for account_id, account in accounts if account.database.is_file()]
        if not sources:
            parser.error("No registered SQLite databases found.")
        for account_id, account in sources:
            counts = migrate_account(account)
            print(f"{account_id}: verified {counts['match_summaries']} summaries, "
                  f"{counts['matches']} archived matches and "
                  f"{counts['team_role_excluded_matches']} excluded matches.")
    except (StorageError, sqlite3.Error, OSError, ValueError) as exc:
        parser.exit(1, f"Migration stopped: {exc}\n")


if __name__ == "__main__":
    main()
