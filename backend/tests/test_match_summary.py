"""Check how Riot match details become dashboard summaries.
"""

import unittest

from backend.features.matches import summary as match_summary


class TestMatchSummary(unittest.TestCase):
    def test_remake_is_independent_of_win_flag(self):
        player = {"puuid": "mine", "win": True, "gameEndedInEarlySurrender": True}
        match = {"info": {"participants": [player]}}
        self.assertTrue(match_summary.summarize_match(match, "mine")["remake"])
        player["gameEndedInSurrender"] = True
        self.assertFalse(match_summary.summarize_match(match, "mine")["remake"])

    def test_summarize_match(self):
        result = match_summary.summarize_match({
            "metadata": {"matchId": "EUW1_TEST"},
            "info": {"queueId": 420, "gameDuration": 1200, "gameStartTimestamp": 1790000000000,
                     "participants": [{"puuid": "mine", "championName": "Ahri", "win": True,
                                       "item0": 3070, "item6": 3364, "teamId": 100,
                                       "kills": 8, "deaths": 2, "assists": 7,
                                       "totalMinionsKilled": 190, "neutralMinionsKilled": 15,
                                       "totalDamageDealtToChampions": 20500},
                                      {"teamId": 200, "teamPosition": "UTILITY", "championName": "Lulu"}]}
        }, "mine")
        self.assertEqual(result["champion"], "Ahri")
        self.assertEqual(result["cs"], 205)
        self.assertEqual(result["matchId"], "EUW1_TEST")
        self.assertEqual(result["damage"], 20500)
        self.assertEqual(result["items"], [3070, 0, 0, 0, 0, 0, 3364])
        self.assertEqual(result["opposingSupport"], "Lulu")
        self.assertIsNone(match_summary.summarize_match({"info": {"participants": []}}, "mine"))
