"""Check item completion times and roaming takedowns from Riot timelines.
"""

import unittest
from unittest.mock import patch

from backend import config
from backend.features.matches import timeline as match_timeline


def setUpModule():
    account = patch.multiple(config, PLAYER_PUUID="test-player", PLAYER_PUUID_ALIASES=("test-player", "test-legacy-player"))
    account.start()
    unittest.addModuleCleanup(account.stop)


class TestMatchTimeline(unittest.TestCase):
    def test_diadem_uses_circlet_purchase_time(self):
        player = {"puuid": config.PLAYER_PUUID, "participantId": 1}
        events = [
            {"type": "ITEM_PURCHASED", "itemId": 2526, "timestamp": 1200000},
            {"type": "ITEM_SOLD", "itemId": 2526, "timestamp": 1210000},
            {"type": "ITEM_PURCHASED", "itemId": 2526, "timestamp": 1232988},
            {"type": "ITEM_DESTROYED", "itemId": 2526, "timestamp": 1233155},
            {"type": "ITEM_PURCHASED", "itemId": 2530, "timestamp": 1233155},
            {"type": "ITEM_PURCHASED", "itemId": 4642, "timestamp": 1481963},
        ]
        timeline = {"info": {"participants": [player], "frames": [
            {"events": [dict(event, participantId=1) for event in events]}
        ]}}
        self.assertEqual(match_timeline.item_completion_times(timeline, [4642, 2530]), [1481963, 1232988])

    def test_roaming_counts_only_early_takedowns_outside_bot_side(self):
        events = [
            {"timestamp": 899999, "killerId": 1, "position": {"x": 7000, "y": 7000}},
            {"timestamp": 500000, "killerId": 3, "assistingParticipantIds": [1],
             "position": {"x": 3000, "y": 12000}},
            {"timestamp": 500000, "killerId": 1, "position": {"x": 11000, "y": 4200}},
            {"timestamp": 500000, "killerId": 1, "position": {"x": 1600, "y": 1600}},
            {"timestamp": 500000, "killerId": 1},
            {"timestamp": 900000, "killerId": 1, "position": {"x": 7000, "y": 7000}},
        ]
        timeline = {"info": {
            "participants": [{"puuid": config.PLAYER_PUUID, "participantId": 1}],
            "frames": [{"events": [dict(event, type="CHAMPION_KILL") for event in events]}],
        }}
        self.assertEqual(match_timeline.roaming_takedowns(timeline), 2)
        self.assertEqual(match_timeline.roaming_takedowns(timeline, 3), 1)
        self.assertIsNone(match_timeline.roaming_takedowns({}))
