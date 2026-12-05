"""Store Riot account names, regions, player IDs, and import completion.

SQLite mode uses the existing JSON files. PostgreSQL stores the same accounts
in a registry while their match schemas keep the original account IDs.
"""

import json
import re

from backend import config
from backend.infrastructure import riot_client
from backend.infrastructure.postgres import open_postgres_schema


DEFAULT_ID = "default"
REGISTRY_SCHEMA = "match_atlas_registry"


def database_path(account_id):
    if account_id == DEFAULT_ID:
        return config.MATCH_DATABASE
    if not isinstance(account_id, str) or not re.fullmatch(r"[a-f0-9]{32}", account_id):
        raise riot_client.ApiError(404, "Account not found.")
    return config.MATCH_DATABASE.parent / "accounts" / account_id / "matches.sqlite3"


def metadata_path(account_id):
    return database_path(account_id).with_name("match-atlas-account.json")


def read_legacy_account(account_id):
    path = metadata_path(account_id)
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def legacy_accounts():
    account = config.legacy_default_account()
    if account.puuid:
        saved = read_legacy_account(DEFAULT_ID)
        yield DEFAULT_ID, account, saved
    root = config.MATCH_DATABASE.parent / "accounts"
    for path in sorted(root.glob("*/match-atlas-account.json")):
        account_id = path.parent.name
        if re.fullmatch(r"[a-f0-9]{32}", account_id):
            saved = read_legacy_account(account_id)
            yield account_id, match_account(account_id, saved), saved


def match_account(account_id, saved):
    return config.MatchAccount(saved["puuid"], tuple(saved.get("aliases", (saved["puuid"],))),
                               saved["platform"], database_path(account_id))


def prepare_registry(database):
    database.execute("SELECT pg_advisory_xact_lock(hashtext(current_schema()::text))")
    database.execute("""
        CREATE TABLE IF NOT EXISTS accounts (
            account_id TEXT PRIMARY KEY,
            puuid TEXT NOT NULL UNIQUE,
            aliases TEXT[] NOT NULL,
            platform TEXT NOT NULL,
            name TEXT,
            complete BOOLEAN NOT NULL
        )
    """)


def postgres_accounts(account_id=None, *, owner=None):
    with open_postgres_schema(REGISTRY_SCHEMA, existing=True) as database:
        if not database.execute("SELECT to_regclass('accounts') IS NOT NULL").fetchone()[0]:
            return {}
        columns = """SELECT account_id, puuid, aliases, platform, name, complete,
                     (to_jsonb(accounts)->>'last_updated_at')::bigint FROM accounts"""
        conditions = []
        parameters = []
        if account_id is not None:
            conditions.append("account_id = ?")
            parameters.append(account_id)
        if owner is not None:
            conditions.append("""
                EXISTS (SELECT 1 FROM followed_accounts
                        WHERE followed_accounts.account_id = accounts.account_id AND username = ?)
            """)
            parameters.append(owner)
        where = " WHERE " + " AND ".join(conditions) if conditions else ""
        rows = database.execute(columns + where + " ORDER BY account_id", parameters).fetchall()
    return {key: {"puuid": puuid, "aliases": aliases, "platform": platform,
                  "name": name, "complete": complete, "last_updated_at": last_updated_at}
            for key, puuid, aliases, platform, name, complete, last_updated_at in rows}


def read_account(account_id):
    if not config.MATCH_ATLAS_POSTGRES_DSN:
        return read_legacy_account(account_id)
    database_path(account_id)  # Validate the account ID the same way as SQLite mode.
    return postgres_accounts(account_id).get(account_id, {})


def get_account(account_id=DEFAULT_ID, *, saved=None):
    if account_id == DEFAULT_ID and not config.MATCH_ATLAS_POSTGRES_DSN:
        return config.legacy_default_account()
    saved = read_account(account_id) if saved is None else saved
    if saved:
        return match_account(account_id, saved)
    if account_id == DEFAULT_ID:
        return config.MatchAccount("", (), config.PLAYER_PLATFORM, database_path(account_id))
    raise riot_client.ApiError(404, "Account not found.")


def save_account(account_id, saved, *, aliases, owner=None):
    if config.MATCH_ATLAS_POSTGRES_DSN:
        with open_postgres_schema(REGISTRY_SCHEMA) as database, database.transaction():
            prepare_registry(database)
            values = postgres_account_values(account_id, saved, aliases)
            database.execute("""
                INSERT INTO accounts (account_id, puuid, aliases, platform, name, complete)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (account_id) DO UPDATE SET
                    puuid = excluded.puuid, aliases = excluded.aliases,
                    platform = excluded.platform, name = excluded.name, complete = excluded.complete
            """, values)
            if owner is not None:
                follow_account(database, owner, account_id)
        return
    path = metadata_path(account_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(saved), encoding="utf-8")
    temporary.replace(path)


def postgres_account_values(account_id, saved, aliases):
    return (account_id, saved["puuid"], list(aliases), saved["platform"],
            saved.get("name"), bool(saved.get("complete")))


def record_match_update(account_id, timestamp):
    if config.MATCH_ATLAS_POSTGRES_DSN:
        with open_postgres_schema(REGISTRY_SCHEMA) as database, database.transaction():
            prepare_registry(database)
            database.execute("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_updated_at BIGINT")
            database.execute("UPDATE accounts SET last_updated_at = ? WHERE account_id = ?",
                             (timestamp, account_id))
        return
    saved = read_legacy_account(account_id)
    save_account(account_id, {**saved, "last_updated_at": timestamp}, aliases=())


def follow_account(database, username, account_id):
    database.execute("""
        INSERT INTO followed_accounts (username, account_id)
        VALUES (?, ?) ON CONFLICT DO NOTHING
    """, (username, account_id))


def follow_existing_account(username, account_id):
    with open_postgres_schema(REGISTRY_SCHEMA, existing=True) as database:
        follow_account(database, username, account_id)


def unfollow_account(username, account_id):
    with open_postgres_schema(REGISTRY_SCHEMA, existing=True) as database:
        database.execute("DELETE FROM followed_accounts WHERE username = ? AND account_id = ?",
                         (username, account_id))


def list_accounts(*, owner=None):
    if config.MATCH_ATLAS_POSTGRES_DSN:
        records = postgres_accounts(owner=owner)
        return [{"id": key, "name": records[key].get("name") or "Existing account",
                 "platform": records[key]["platform"]}
                for key in sorted(records, key=lambda key: (key != DEFAULT_ID, key))]
    return [{"id": key, "name": saved.get("name") or "Existing account", "platform": account.platform}
            for key, account, saved in legacy_accounts()]
