"""Read and write saved matches, timeline stats, and lobby ranks.

The dashboard, sync, and rank import use the same tables in SQLite or PostgreSQL.
"""

import json
import sqlite3
from contextlib import closing, contextmanager

from backend import config
from backend.infrastructure.postgres import PostgresDatabase, open_postgres

from . import summary as match_summary

MATCH_PAGE_SIZE = 100


def open_database(*, existing=False, account=None):
    path = (account or config.default_account()).database
    if config.MATCH_ATLAS_POSTGRES_DSN:
        return open_postgres_database(path, existing=existing)
    if existing:
        return closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True))
    path.parent.mkdir(parents=True, exist_ok=True)
    return closing(sqlite3.connect(path))


@contextmanager
def open_postgres_database(path, *, existing):
    with open_postgres(path, existing=existing) as database:
        if not existing:
            with database.transaction():
                database.execute("SELECT pg_advisory_xact_lock(hashtext(current_schema()::text))")
                prepare_match_archive(database)
                prepare_sync_tables(database)
        yield database


def has_table(database, name):
    if isinstance(database, PostgresDatabase):
        return database.execute("SELECT to_regclass(?) IS NOT NULL", (name,)).fetchone()[0]
    return database.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,),
    ).fetchone() is not None


def database_exists(account):
    if not config.MATCH_ATLAS_POSTGRES_DSN:
        return account.database.is_file()
    with open_database(existing=True, account=account) as database:
        return has_table(database, "match_summaries")


def transaction(database):
    return database.transaction() if isinstance(database, PostgresDatabase) else database


def json_field(database, column, field):
    if isinstance(database, PostgresDatabase):
        return f"({column}::jsonb ->> '{field}')"
    return f"json_extract({column}, '$.{field}')"


def prepare_match_archive(database):
    database.execute(
        "CREATE TABLE IF NOT EXISTS matches ("
        "cluster TEXT, match_id TEXT, payload TEXT NOT NULL, "
        "PRIMARY KEY (cluster, match_id))"
    )


def get_archived_match(database, cluster, match_id):
    row = database.execute(
        "SELECT payload FROM matches WHERE cluster = ? AND match_id = ?",
        (cluster, match_id),
    ).fetchone()
    return json.loads(row[0]) if row is not None else None


def save_match_payload(database, cluster: str, match_id: str, details: dict) -> None:
    database.execute(
        "INSERT INTO matches VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        (cluster, match_id, json.dumps(details, ensure_ascii=False)),
    )


def prepare_match_summaries(database):
    database.execute("""
        CREATE TABLE IF NOT EXISTS match_summaries (
            platform TEXT NOT NULL,
            match_id TEXT NOT NULL,
            timestamp BIGINT NOT NULL,
            queue INTEGER NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (platform, match_id)
        )
    """)
    database.execute("""
        CREATE INDEX IF NOT EXISTS match_summaries_by_date
        ON match_summaries (platform, timestamp DESC, match_id DESC)
    """)


def upgrade_match_summaries(database, platform, cluster, account):
    postgres = isinstance(database, PostgresDatabase)
    fields = ("enemyChampionsByRole", "teamPosition", "allyHealing", "allyShielding", "remake")
    missing_fields = " OR ".join(
        (f"(summary.payload::jsonb -> '{field}')" if postgres
         else f"json_type(summary.payload, '$.{field}')") + " IS NULL"
        for field in fields
    )
    candidates = f"""
        FROM match_summaries AS summary
        WHERE summary.platform = ? AND ({missing_fields})
          AND EXISTS (
            SELECT 1 FROM matches AS archive
            WHERE archive.cluster = ? AND archive.match_id = summary.match_id
          )
    """
    if database.execute(f"SELECT 1 {candidates} LIMIT 1", (platform, cluster)).fetchone() is None:
        return

    # Take the write lock before reading summaries so concurrent sync updates survive.
    with transaction(database):
        if not postgres:
            database.execute("BEGIN IMMEDIATE")
        lock_rows = "FOR UPDATE OF summary" if postgres else ""
        rows = database.execute(
            f"""SELECT summary.match_id, summary.payload,
                (SELECT payload FROM matches WHERE cluster = ? AND match_id = summary.match_id)
                {candidates} {lock_rows}""",
            (cluster, platform, cluster),
        ).fetchall()
        for match_id, saved, raw in rows:
            summary = match_summary.summarize_match(json.loads(raw), account.puuid, aliases=account.aliases)
            if summary is None:
                continue
            match = {**json.loads(saved), **summary, "matchId": match_id}
            database.execute(
                "UPDATE match_summaries SET payload = ? WHERE platform = ? AND match_id = ?",
                (json.dumps(match), platform, match_id),
            )


def read_match_page(platform, cluster, start_time, start, page_size, *, account=None):
    account = account or config.default_account()
    rows = []
    if config.MATCH_ATLAS_POSTGRES_DSN or account.database.is_file():
        with open_database(existing=True, account=account) as database:
            if has_table(database, "match_summaries"):
                if has_table(database, "matches"):
                    upgrade_match_summaries(database, platform, cluster, account)
                champion, team, individual, position = (
                    json_field(database, "payload", field)
                    for field in ("champion", "teamPosition", "individualPosition", "position")
                )
                limit = None if isinstance(database, PostgresDatabase) else -1
                rows = database.execute(
                    f"""
                    SELECT payload FROM match_summaries
                    WHERE platform = ? AND timestamp >= ? AND queue = ?
                      AND {champion} = ?
                      AND COALESCE(NULLIF({team}, ''), NULLIF({individual}, ''), {position}) = ?
                    ORDER BY timestamp DESC, match_id DESC LIMIT ? OFFSET ?
                    """,
                    (platform, start_time * 1000, config.SOLO_QUEUE, config.TARGET_CHAMPION,
                     config.SUPPORT_POSITION, limit if page_size is None else page_size + 1, start),
                ).fetchall()
    return [json.loads(payload) for (payload,) in rows]


def get_match_summary(database, platform, match_id):
    row = database.execute(
        "SELECT payload FROM match_summaries WHERE platform = ? AND match_id = ?",
        (platform, match_id),
    ).fetchone()
    return json.loads(row[0]) if row is not None else None


def prepare_sync_tables(database):
    prepare_match_summaries(database)
    database.execute(
        "CREATE TABLE IF NOT EXISTS team_role_excluded_matches ("
        "cluster TEXT NOT NULL, match_id TEXT NOT NULL, PRIMARY KEY (cluster, match_id))"
    )
    database.execute(
        "CREATE TABLE IF NOT EXISTS season_sync_progress ("
        "platform TEXT PRIMARY KEY, season_start BIGINT NOT NULL, newest_match_id TEXT NOT NULL)"
    )


def season_sync_checkpoint(database, platform, season_start):
    row = database.execute(
        "SELECT newest_match_id FROM season_sync_progress WHERE platform = ? AND season_start = ?",
        (platform, season_start),
    ).fetchone()
    return row[0] if row else None


def save_season_sync_checkpoint(database, platform, season_start, match_id):
    with transaction(database):
        database.execute(
            "INSERT INTO season_sync_progress VALUES (?, ?, ?) ON CONFLICT (platform) DO UPDATE "
            "SET season_start = excluded.season_start, newest_match_id = excluded.newest_match_id",
            (platform, season_start, match_id),
        )


def is_role_excluded(database, cluster, match_id):
    return database.execute(
        "SELECT 1 FROM team_role_excluded_matches WHERE cluster = ? AND match_id = ?",
        (cluster, match_id),
    ).fetchone() is not None


def save_role_exclusion(database, cluster, match_id):
    with transaction(database):
        database.execute(
            "INSERT INTO team_role_excluded_matches VALUES (?, ?) ON CONFLICT DO NOTHING", (cluster, match_id)
        )


def save_match_and_summary(database, cluster, platform, match_id, details, row):
    with transaction(database):
        save_match_payload(database, cluster, match_id, details)
        cursor = database.execute(
            "INSERT INTO match_summaries VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
            (platform, match_id, row["timestamp"], row["queueId"], json.dumps(row)),
        )
    return bool(cursor.rowcount)


def save_timeline_stats(database, platform, match_id, times, timing_version, purchases,
                        outside_bot, enemy_outside_bot):
    with transaction(database):
        if isinstance(database, PostgresDatabase):
            update_postgres_summary(database, platform, match_id, {
                "itemCompletionMs": times, "itemTimingVersion": timing_version,
                "completedItemPurchases": purchases, "outsideBotTakedownsBefore15": outside_bot,
                "enemySupportRoamingBefore15": enemy_outside_bot,
            })
            return
        database.execute(
            "UPDATE match_summaries SET payload = json_set("
            "payload, '$.itemCompletionMs', json(?), '$.itemTimingVersion', ?, "
            "'$.completedItemPurchases', json(?), "
            "'$.outsideBotTakedownsBefore15', ?, '$.enemySupportRoamingBefore15', ?) WHERE platform = ? AND match_id = ?",
            (json.dumps(times), timing_version, json.dumps(purchases),
             outside_bot, enemy_outside_bot, platform, match_id),
        )


def store_lobby_rank(database, platform, match_id, snapshot):
    if snapshot:
        with transaction(database):
            if isinstance(database, PostgresDatabase):
                update_postgres_summary(database, platform, match_id, {"lobbyRank": snapshot},
                                        only_if_rank_missing=True)
                return
            database.execute(
                "UPDATE match_summaries SET payload = json_set(payload, '$.lobbyRank', json(?)) "
                "WHERE platform = ? AND match_id = ? AND json_extract(payload, '$.lobbyRank') IS NULL",
                (json.dumps(snapshot), platform, match_id),
            )

def update_postgres_summary(database, platform, match_id, fields, *, only_if_rank_missing=False):
    condition = "AND (payload::jsonb ->> 'lobbyRank') IS NULL" if only_if_rank_missing else ""
    database.execute(
        "UPDATE match_summaries SET payload = (payload::jsonb || ?::jsonb)::text "
        f"WHERE platform = ? AND match_id = ? {condition}",
        (json.dumps(fields), platform, match_id),
    )


def rank_import_candidates(database):
    rows = database.execute(
        ("SELECT s.payload, (m.payload::jsonb #>> '{info,gameEndTimestamp}') "
         if isinstance(database, PostgresDatabase)
         else "SELECT s.payload, json_extract(m.payload, '$.info.gameEndTimestamp') ") +
        "FROM match_summaries s LEFT JOIN matches m "
        "ON m.match_id = s.match_id AND m.cluster = 'europe' "
        "WHERE s.platform = 'EUW1' AND s.queue = ?", (config.SOLO_QUEUE,)
    )
    return [(json.loads(raw), int(end) if end is not None else None) for raw, end in rows]


def save_imported_ranks(database, updates):
    with transaction(database):
        if isinstance(database, PostgresDatabase):
            for match_id, rank in updates.items():
                update_postgres_summary(database, "EUW1", match_id, {"importedLobbyRank": rank})
            return
        database.executemany(
            "UPDATE match_summaries SET payload = json_set(payload, '$.importedLobbyRank', ?) "
            "WHERE platform = 'EUW1' AND match_id = ?",
            ((rank, match_id) for match_id, rank in updates.items()),
        )
