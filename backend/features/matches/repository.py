"""Read and write saved matches, timeline stats, and lobby ranks in SQLite.

The dashboard reads summaries here. Sync and rank import use the same tables.
"""

import json
import sqlite3
from contextlib import closing

from backend import config

from . import summary as match_summary

MATCH_PAGE_SIZE = 100


def open_database(*, existing=False):
    if existing:
        return closing(sqlite3.connect(config.MATCH_DATABASE.as_uri() + "?mode=rw", uri=True))
    config.MATCH_DATABASE.parent.mkdir(parents=True, exist_ok=True)
    return closing(sqlite3.connect(config.MATCH_DATABASE))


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
        "INSERT OR IGNORE INTO matches VALUES (?, ?, ?)",
        (cluster, match_id, json.dumps(details, ensure_ascii=False)),
    )


def prepare_match_summaries(database):
    database.execute("""
        CREATE TABLE IF NOT EXISTS match_summaries (
            platform TEXT NOT NULL,
            match_id TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            queue INTEGER NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (platform, match_id)
        )
    """)
    database.execute("""
        CREATE INDEX IF NOT EXISTS match_summaries_by_date
        ON match_summaries (platform, timestamp DESC, match_id DESC)
    """)


def upgrade_match_summaries(database, platform, cluster):
    missing_fields = """
        json_type(summary.payload, '$.enemyChampionsByRole') IS NULL
        OR json_type(summary.payload, '$.teamPosition') IS NULL
        OR json_type(summary.payload, '$.allyHealing') IS NULL
        OR json_type(summary.payload, '$.allyShielding') IS NULL
        OR json_type(summary.payload, '$.remake') IS NULL
    """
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
    with database:
        database.execute("BEGIN IMMEDIATE")
        rows = database.execute(
            f"""SELECT summary.match_id, summary.payload,
                (SELECT payload FROM matches WHERE cluster = ? AND match_id = summary.match_id)
                {candidates}""",
            (cluster, platform, cluster),
        ).fetchall()
        for match_id, saved, raw in rows:
            summary = match_summary.summarize_match(json.loads(raw), config.PLAYER_PUUID)
            if summary is None:
                continue
            match = {**json.loads(saved), **summary, "matchId": match_id}
            database.execute(
                "UPDATE match_summaries SET payload = ? WHERE platform = ? AND match_id = ?",
                (json.dumps(match), platform, match_id),
            )


def read_match_page(platform, cluster, start_time, start, page_size):
    rows = []
    if config.MATCH_DATABASE.is_file():
        with open_database(existing=True) as database:
            tables = {name for (name,) in database.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )}
            if "match_summaries" in tables:
                if "matches" in tables:
                    upgrade_match_summaries(database, platform, cluster)
                rows = database.execute(
                    """
                    SELECT payload FROM match_summaries
                    WHERE platform = ? AND timestamp >= ? AND queue = ?
                      AND json_extract(payload, '$.champion') = ?
                      AND COALESCE(NULLIF(json_extract(payload, '$.teamPosition'), ''),
                                   NULLIF(json_extract(payload, '$.individualPosition'), ''),
                                   json_extract(payload, '$.position')) = ?
                    ORDER BY timestamp DESC, match_id DESC LIMIT ? OFFSET ?
                    """,
                    (platform, start_time * 1000, config.SOLO_QUEUE, config.TARGET_CHAMPION,
                     config.SUPPORT_POSITION, -1 if page_size is None else page_size + 1, start),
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


def is_role_excluded(database, cluster, match_id):
    return database.execute(
        "SELECT 1 FROM team_role_excluded_matches WHERE cluster = ? AND match_id = ?",
        (cluster, match_id),
    ).fetchone() is not None


def save_role_exclusion(database, cluster, match_id):
    with database:
        database.execute(
            "INSERT OR IGNORE INTO team_role_excluded_matches VALUES (?, ?)", (cluster, match_id)
        )


def save_match_and_summary(database, cluster, platform, match_id, details, row):
    with database:
        save_match_payload(database, cluster, match_id, details)
        cursor = database.execute(
            "INSERT OR IGNORE INTO match_summaries VALUES (?, ?, ?, ?, ?)",
            (platform, match_id, row["timestamp"], row["queueId"], json.dumps(row)),
        )
    return bool(cursor.rowcount)


def save_timeline_stats(database, platform, match_id, times, timing_version, purchases,
                        outside_bot, enemy_outside_bot):
    with database:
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
        with database:
            database.execute(
                "UPDATE match_summaries SET payload = json_set(payload, '$.lobbyRank', json(?)) "
                "WHERE platform = ? AND match_id = ? AND json_extract(payload, '$.lobbyRank') IS NULL",
                (json.dumps(snapshot), platform, match_id),
            )


def rank_import_candidates(database):
    rows = database.execute(
        "SELECT s.payload, json_extract(m.payload, '$.info.gameEndTimestamp') "
        "FROM match_summaries s LEFT JOIN matches m "
        "ON m.match_id = s.match_id AND m.cluster = 'europe' "
        "WHERE s.platform = 'EUW1' AND s.queue = ?", (config.SOLO_QUEUE,)
    )
    return [(json.loads(raw), end) for raw, end in rows]


def save_imported_ranks(database, updates):
    with database:
        database.executemany(
            "UPDATE match_summaries SET payload = json_set(payload, '$.importedLobbyRank', ?) "
            "WHERE platform = 'EUW1' AND match_id = ?",
            ((rank, match_id) for match_id, rank in updates.items()),
        )
