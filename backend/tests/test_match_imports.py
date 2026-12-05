"""Verify that dashboard setup saves the account and can retry an import.

Riot and season backfill are mocked so setup uses only temporary files.
"""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.routes import match_routes
from backend import config, server
from backend.infrastructure import riot_client
from backend.features.matches import repository, sync, imports as setup


class TestMatchSetup(unittest.TestCase):
    def test_update_with_no_new_matches_records_completion_time(self):
        with tempfile.TemporaryDirectory() as folder, patch.multiple(
            config, MATCH_DATABASE=Path(folder) / "matches.sqlite3",
            MATCH_ATLAS_POSTGRES_DSN="", API_KEY="test",
            PLAYER_PUUID="player", PLAYER_PUUID_ALIASES=(), PLAYER_PLATFORM="EUW1",
        ), patch.object(setup, "_progress", {}):
            config.MATCH_DATABASE.touch()
            with patch.object(sync, "sync_matches", return_value={"saved": 0}), \
                 patch.object(setup.time, "time", return_value=12345):
                setup.start_update(setup.DEFAULT_ID)
                with setup.sync_lock:
                    self.assertEqual(setup.status()["phase"], "complete")
            with patch.object(setup, "_progress", {}):
                self.assertEqual(setup.status()["lastUpdatedAt"], 12345)

    def test_oceania_account_lookup_uses_asia(self):
        with patch.object(riot_client, "riot_get", return_value={"puuid": "player"}) as lookup:
            setup.resolve_riot_id("Player#OC", "OC1")
        lookup.assert_called_once_with("asia", "/riot/account/v1/accounts/by-riot-id/Player/OC")
        self.assertEqual(riot_client.get_region("OC1"), "sea")

    def test_active_imports_only_include_followed_profiles_visible_to_owner(self):
        profiles = [{"id": name, "name": name, "platform": "EUW1"}
                    for name in ("active", "other-owner", "update", "finished")]
        progress = {
            "active": {"phase": "importing", "checked": 12, "saved": 6},
            "other-owner": {"phase": "starting", "follow_owner": "someone-else"},
            "update": {"phase": "importing", "update": True},
            "finished": {"phase": "complete"},
            "unfollowed": {"phase": "importing"},
        }
        with patch.object(setup, "_progress", progress), \
             patch.object(setup.account_registry, "read_account", return_value={}), \
             patch.object(setup, "list_accounts", return_value=profiles) as followed:
            self.assertEqual(setup.active_imports("viewer"), [
                {**profiles[0], "phase": "importing", "checked": 12, "saved": 6},
            ])
            followed.assert_called_once_with(owner="viewer")

    def test_interrupted_import_is_listed_after_restart(self):
        profile = {"id": "partial", "name": "Player#OC", "platform": "OC1"}
        with patch.object(setup, "_progress", {}), \
             patch.object(setup, "list_accounts", return_value=[profile]), \
             patch.object(setup.account_registry, "read_account",
                          return_value={"puuid": "player", "complete": False}):
            self.assertEqual(setup.active_imports("viewer"), [{**profile, "phase": "interrupted"}])

    def test_interrupted_import_reuses_saved_account_and_region(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "matches.sqlite3"

            def finish(platform, backfill, *, on_progress, account):
                self.assertEqual((platform, backfill), ("NA1", True))
                self.assertEqual(account.database, database)
                on_progress(3, 0)
                self.assertEqual(setup.status()["checked"], 3)
                database.touch()

            with patch.multiple(config, MATCH_DATABASE=database, MATCH_ATLAS_POSTGRES_DSN="", API_KEY="test",
                                PLAYER_PUUID="", PLAYER_PUUID_ALIASES=(), PLAYER_PLATFORM="EUW1"), \
                 patch.object(setup, "_progress", {"phase": "idle"}), \
                 patch.object(riot_client, "riot_get", return_value={"puuid": "player"}) as lookup, \
                 patch.object(sync, "sync_matches", side_effect=[riot_client.ApiError(429, "Retry later")]):
                setup.start("Player Name#1234", "NA1")
                with setup.sync_lock:
                    self.assertFalse(setup.status()["ready"])
                    self.assertEqual(setup.status()["phase"], "error")
                    self.assertEqual(config.read_setup_account()["puuid"], "player")
                with patch.object(sync, "sync_matches", side_effect=finish):
                    setup.start(None, None)
                    with setup.sync_lock:
                        self.assertTrue(setup.status()["ready"])
                lookup.assert_called_once_with("americas", "/riot/account/v1/accounts/by-riot-id/Player%20Name/1234")

    def test_added_account_reads_its_own_database(self):
        with tempfile.TemporaryDirectory() as folder, patch.multiple(
            config, MATCH_DATABASE=Path(folder) / "matches.sqlite3", MATCH_ATLAS_POSTGRES_DSN="", API_KEY="test",
            PLAYER_PUUID="original", PLAYER_PUUID_ALIASES=("original",), PLAYER_PLATFORM="EUW1",
        ), patch.object(setup, "_progress", {}):
            def save_match(account, match_id):
                row = {"matchId": match_id, "timestamp": config.active_ranked_season()[1] * 1000,
                       "queueId": 420, "champion": "Senna", "position": "UTILITY"}
                with repository.open_database(account=account) as database:
                    repository.prepare_sync_tables(database)
                    database.execute("INSERT INTO match_summaries VALUES (?, ?, ?, ?, json(?))",
                                     (account.platform, match_id, row["timestamp"], 420, json.dumps(row)))
                    database.commit()

            save_match(config.default_account(), "EUW1_original")
            with patch.object(riot_client, "riot_get", return_value={"puuid": "second"}), \
                 patch.object(sync, "sync_matches", side_effect=lambda *args, account, **kwargs: save_match(account, "NA1_second")):
                account_id = setup.start("Second#NA1", "NA1", add=True)
                with setup.sync_lock:
                    self.assertTrue(setup.status(account_id)["ready"])
                    self.assertEqual(len(setup.list_accounts()), 2)
                    self.assertEqual(setup.get_account(account_id).aliases, ("second",))
                    self.assertEqual(match_routes.get_saved_matches({})["matches"][0]["matchId"], "EUW1_original")
                    self.assertEqual(match_routes.get_saved_matches({"account": [account_id]})["matches"][0]["matchId"], "NA1_second")
