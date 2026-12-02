"""Copy local Riot account details into the PostgreSQL account registry.

Keep the account IDs that link to existing match schemas and preserve any
account details already updated in PostgreSQL.
"""

import argparse

from backend import config
from backend.features.matches import account_registry, repository
from backend.infrastructure.postgres import StorageError, open_postgres_schema


def migrate_accounts():
    rows = []
    for account_id, account, saved in account_registry.legacy_accounts():
        record = {"puuid": account.puuid, "platform": account.platform, **saved}
        if "complete" not in record:
            record["complete"] = repository.database_exists(account)
        rows.append(account_registry.postgres_account_values(account_id, record, account.aliases))

    with open_postgres_schema(account_registry.REGISTRY_SCHEMA) as database, database.transaction():
        account_registry.prepare_registry(database)
        for row in rows:
            database.execute("""
                INSERT INTO accounts (account_id, puuid, aliases, platform, name, complete)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (account_id) DO NOTHING
            """, row)
            registered = database.execute(
                "SELECT puuid, platform FROM accounts WHERE account_id = ?", (row[0],),
            ).fetchone()
            if registered != (row[1], row[3]):
                raise ValueError(f"Account {row[0]} conflicts with the PostgreSQL registry.")
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    if not config.MATCH_ATLAS_POSTGRES_DSN:
        parser.error("Set MATCH_ATLAS_POSTGRES_DSN before migrating.")
    try:
        print(f"Verified {migrate_accounts()} account records in PostgreSQL.")
    except (StorageError, ValueError, OSError) as exc:
        parser.exit(1, f"Account migration stopped: {exc}\n")


if __name__ == "__main__":
    main()
