"""Check lobby rank snapshots taken during match sync.
"""

import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch

from backend import config, riot_client
from backend.features.matches import sync


class TestMatchSync(unittest.TestCase):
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
