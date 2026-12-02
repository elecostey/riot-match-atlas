"""Verify that migrated matches give the same dashboard data on PostgreSQL.

Run against the disposable PostgreSQL database configured by the CI workflow.
"""

import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from backend import config
from backend.commands.migrate_matches import migrate_account
from backend.features.matches import repository


@unittest.skipUnless(os.environ.get("TEST_POSTGRES_DSN"), "Requires PostgreSQL")
class PostgresStorageTests(unittest.TestCase):
    def test_migration_preserves_dashboard_and_allows_updates(self):
        import psycopg
        from psycopg import sql

        dsn = os.environ["TEST_POSTGRES_DSN"]
        account_id = uuid4().hex

        def drop_schema():
            with psycopg.connect(dsn, autocommit=True) as connection:
                connection.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(
                    sql.Identifier(f"match_atlas_{account_id}"),
                ))

        self.addCleanup(drop_schema)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / account_id / "matches.sqlite3"
            account = config.MatchAccount("test", ("test",), "EUW1", path)
            row = {
                "matchId": "EUW1_1", "timestamp": 1790000000000, "queueId": 420,
                "champion": "Senna", "teamPosition": "UTILITY", "win": True,
                "enemyChampionsByRole": {}, "allyHealing": 100, "allyShielding": 50,
                "remake": False, "items": [6620],
            }
            raw = {"info": {"gameEndTimestamp": 1790000001000}}
            page_args = ("EUW1", "europe", 0, 0, None)
            with patch.object(config, "MATCH_ATLAS_POSTGRES_DSN", ""):
                with repository.open_database(account=account) as database:
                    repository.prepare_match_archive(database)
                    repository.prepare_sync_tables(database)
                    repository.save_match_and_summary(database, "europe", "EUW1", row["matchId"], raw, row)
                    repository.save_role_exclusion(database, "europe", "EUW1_2")
                    repository.save_timeline_stats(database, "EUW1", row["matchId"], [60000], 1, [], 2, 1)
                    repository.save_imported_ranks(database, {row["matchId"]: "Diamond 4"})
                expected = repository.read_match_page(*page_args, account=account)
                self.assertEqual(len(expected), 1)
            with patch.object(config, "MATCH_ATLAS_POSTGRES_DSN", dsn):
                self.assertFalse(repository.database_exists(account))
                counts = dict.fromkeys(("matches", "match_summaries", "team_role_excluded_matches"), 1)
                self.assertEqual(migrate_account(account), counts)
                self.assertEqual(migrate_account(account), counts)
                self.assertTrue(repository.database_exists(account))
                self.assertEqual(repository.read_match_page(*page_args, account=account), expected)
                with repository.open_database(account=account) as database:
                    self.assertTrue(repository.is_role_excluded(database, "europe", "EUW1_2"))
                    self.assertEqual(repository.get_archived_match(database, "europe", row["matchId"]), raw)
                    self.assertFalse(repository.save_match_and_summary(
                        database, "europe", "EUW1", row["matchId"], raw, row,
                    ))
                    repository.store_lobby_rank(database, "EUW1", row["matchId"], {"tier": "DIAMOND"})
                    repository.store_lobby_rank(database, "EUW1", row["matchId"], {"tier": "EMERALD"})
                    repository.save_timeline_stats(database, "EUW1", row["matchId"], [90000], 2, [], 3, 1)
                    updated, end = repository.rank_import_candidates(database)[0]
                    self.assertEqual(end, raw["info"]["gameEndTimestamp"])
                    self.assertEqual(updated["lobbyRank"], {"tier": "DIAMOND"})
                    self.assertEqual(updated["importedLobbyRank"], "Diamond 4")
                    self.assertEqual(updated["outsideBotTakedownsBefore15"], 3)
                with self.assertRaisesRegex(ValueError, "conflicting row"):
                    migrate_account(account)
