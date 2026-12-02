"""Check lobby rank snapshots taken during match sync.
"""

import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch

from backend import config
from backend.infrastructure import riot_client
from backend.features.matches import repository, sync


class TestMatchSync(unittest.TestCase):
    def test_remake_skips_enrichment_on_import_and_refresh(self):
        _, season_start = config.active_ranked_season()
        details = {"info": {
            "queueId": 420, "gameStartTimestamp": season_start * 1000, "gameVersion": "16.23.1",
            "participants": [{"puuid": "player", "championName": "Senna", "teamPosition": "UTILITY",
                              "gameEndedInEarlySurrender": True, "item0": 2003}],
        }}
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(sync, "get_match_details", return_value=details) as fetch, \
             patch.object(sync, "item_catalog") as catalog, \
             patch.object(sync, "lobby_rank_snapshot") as rank, \
             patch.object(sync, "save_item_order") as timeline:
            account = config.MatchAccount("player", ("player",), "EUW1", Path(folder) / "matches.sqlite3")
            with repository.open_database(account=account) as database:
                repository.prepare_sync_tables(database)
                repository.prepare_match_archive(database)
                args = (database, "europe", "EUW1_remake", season_start, {}, account)
                self.assertEqual(sync.save_match(*args), "saved")
                row = repository.get_match_summary(database, "EUW1", "EUW1_remake")
                self.assertTrue(row["remake"])
                self.assertFalse(sync.needs_timeline_data(row))
                self.assertEqual(sync.save_match(*args), "existing")
            fetch.assert_called_once()
            catalog.assert_not_called()
            rank.assert_not_called()
            timeline.assert_not_called()

    def test_update_scans_to_cutoff_then_pages_until_previous_checkpoint(self):
        games = ["EUW1_4", "EUW1_3", "EUW1_2", "EUW1_1"]
        offsets = []

        def list_matches(cluster, endpoint, params):
            offsets.append(params["start"])
            return games[params["start"]:params["start"] + params["count"]]

        def exclude(database, cluster, match_id, *_):
            repository.save_role_exclusion(database, cluster, match_id)
            return "filtered"

        with tempfile.TemporaryDirectory() as folder, patch.object(config, "API_KEY", "test"), \
             patch.object(sync, "BATCH_SIZE", 2), patch.object(sync, "save_match", side_effect=exclude), \
             patch.object(riot_client, "riot_get", side_effect=list_matches):
            account = config.MatchAccount("player", ("player",), "EUW1", Path(folder) / "matches.sqlite3")
            with repository.open_database(account=account) as database:
                repository.prepare_sync_tables(database)
                repository.save_role_exclusion(database, "europe", "EUW1_3")
            sync.sync_matches("EUW1", backfill=False, adaptive=True, account=account)
            self.assertEqual(offsets, [0, 2, 4])
            offsets.clear()
            games[:0] = ["EUW1_6", "EUW1_5"]
            sync.sync_matches("EUW1", backfill=False, adaptive=True, account=account)
            self.assertEqual(offsets, [0, 2])
            offsets.clear()
            sync.sync_matches("EUW1", backfill=False, adaptive=True, account=account)
            self.assertEqual(offsets, [0])
            offsets.clear()
            with patch.object(config, "active_ranked_season", return_value=(2027, 1800000000)):
                sync.sync_matches("EUW1", backfill=False, adaptive=True, account=account)
            self.assertEqual(offsets, [0, 2, 4, 6])

    def test_import_reports_each_match_as_it_is_processed(self):
        requests = []
        progress = []

        def riot_request(cluster, endpoint, params=None):
            requests.append(endpoint)
            if endpoint.endswith("/ids"):
                return ["EUW1_senna", "EUW1_lux"]
            champion = "Senna" if endpoint.endswith("senna") else "Lux"
            return {"info": {"queueId": 420, "gameStartTimestamp": config.active_ranked_season()[1] * 1000,
                             "participants": [{"puuid": "player", "championName": champion,
                                               "teamPosition": "UTILITY"}]}}

        with tempfile.TemporaryDirectory() as folder, patch.object(config, "API_KEY", "test"), \
             patch.object(riot_client, "riot_get", side_effect=riot_request), \
             patch.object(sync, "save_item_order"):
            account = config.MatchAccount("player", ("player",), "EUW1", Path(folder) / "matches.sqlite3")
            counts = sync.sync_matches("EUW1", backfill=True, account=account,
                                        on_progress=lambda *values: progress.append(values))

        self.assertEqual(progress, [(1, 1), (2, 1)])
        self.assertEqual(counts["saved"], 1)
        self.assertEqual(len(requests), 3)

    def test_lobby_rank_snapshot_uses_visible_ranks_and_skips_old_matches(self):
        details = {"info": {"gameEndTimestamp": 100000000,
                            "participants": [{"puuid": key} for key in ("a", "b", "c", "d")]}}
        ranks = {
            "a": {"ranked": True, "tier": "EMERALD", "division": "I"},
            "b": {"ranked": True, "tier": "DIAMOND", "division": "III"},
            "c": {"ranked": True, "tier": "DIAMOND", "division": "I"},
            "d": {"ranked": False},
        }
        with patch.object(sync, "time", return_value=100060), \
             patch.object(riot_client, "get_solo_rank", side_effect=lambda puuid, platform: ranks[puuid]) as lookup:
            cache = {}
            snapshot = sync.lobby_rank_snapshot(details, "EUW1", cache)
            self.assertEqual(snapshot["captureDelayMs"], 60000)
            self.assertEqual((snapshot["tier"], snapshot["division"], snapshot["rankedPlayers"]),
                             ("DIAMOND", "III", 3))
            self.assertEqual(snapshot, sync.lobby_rank_snapshot(details, "EUW1", cache))
            details["info"]["gameEndTimestamp"] -= sync.RANK_SNAPSHOT_MAX_AGE_MS
            self.assertIsNone(sync.lobby_rank_snapshot(details, "EUW1", cache))
            self.assertEqual(lookup.call_count, 4)
