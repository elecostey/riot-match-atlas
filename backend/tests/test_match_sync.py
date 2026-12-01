"""Check lobby rank snapshots taken during match sync.
"""

import unittest
from unittest.mock import patch

from backend import riot_client
from backend.features.matches import sync


class TestMatchSync(unittest.TestCase):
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
