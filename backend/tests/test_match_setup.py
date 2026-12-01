"""Verify that dashboard setup saves the account and can retry an import.

Riot and season backfill are mocked so setup uses only temporary files.
"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import config, riot_client
from backend.features.matches import setup, sync


class TestMatchSetup(unittest.TestCase):
    def test_interrupted_import_reuses_saved_account_and_region(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "matches.sqlite3"

            def finish(platform, backfill, *, on_progress):
                self.assertEqual((platform, backfill), ("NA1", True))
                on_progress(3, 0)
                self.assertEqual(setup.status()["checked"], 3)
                database.touch()

            with patch.multiple(config, MATCH_DATABASE=database, API_KEY="test",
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
