"""Mocked backend tests; no Riot API key or external network connection needed."""

import json
import sqlite3
from contextlib import closing
import tempfile
from pathlib import Path
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import server
import sync_matches


def setUpModule():
    account = patch.multiple(server, PLAYER_PUUID="test-player", PLAYER_PUUID_ALIASES=("test-player", "test-legacy-player"))
    account.start()
    unittest.addModuleCleanup(account.stop)


class TestHelpers(unittest.TestCase):
    def test_lobby_rank_snapshot_uses_visible_ranks_and_skips_old_matches(self):
        details = {"info": {"gameEndTimestamp": 100000000,
                            "participants": [{"puuid": key} for key in ("a", "b", "c", "d")]}}
        ranks = {
            "a": {"ranked": True, "tier": "EMERALD", "division": "I"},
            "b": {"ranked": True, "tier": "DIAMOND", "division": "III"},
            "c": {"ranked": True, "tier": "DIAMOND", "division": "I"},
            "d": {"ranked": False},
        }
        with patch.object(sync_matches, "time", return_value=100060), \
             patch.object(server, "get_solo_rank", side_effect=lambda puuid, platform: ranks[puuid]) as lookup:
            cache = {}
            snapshot = sync_matches.lobby_rank_snapshot(details, "EUW1", cache)
            self.assertEqual(snapshot["captureDelayMs"], 60000)
            self.assertEqual((snapshot["tier"], snapshot["division"], snapshot["rankedPlayers"]),
                             ("DIAMOND", "III", 3))
            self.assertEqual(snapshot, sync_matches.lobby_rank_snapshot(details, "EUW1", cache))
            details["info"]["gameEndTimestamp"] -= sync_matches.RANK_SNAPSHOT_MAX_AGE_MS
            self.assertIsNone(sync_matches.lobby_rank_snapshot(details, "EUW1", cache))
            self.assertEqual(lookup.call_count, 4)

    def test_region_routing(self):
        self.assertEqual(server.get_region("EUW1"), "europe")
        self.assertEqual(server.get_region("NA1"), "americas")
        self.assertEqual(server.get_region("KR"), "asia")
        self.assertEqual(server.get_region("OC1"), "sea")
        with self.assertRaises(server.ApiError):
            server.get_region("INVALID")

    def test_diadem_uses_circlet_purchase_time(self):
        player = {"puuid": server.PLAYER_PUUID, "participantId": 1}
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
        self.assertEqual(sync_matches.item_completion_times(timeline, [4642, 2530]), [1481963, 1232988])

    def test_date_validation(self):
        self.assertEqual(server.get_start_time("2026-07-29"), 1785283200)
        for bad in ("2026-02-30", "tomorrow", "2026-7-9", "2026-13-01"):
            with self.subTest(bad=bad), self.assertRaises(server.ApiError):
                server.get_start_time(bad)

    def test_summarize_match(self):
        result = server.summarize_match({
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
        self.assertIsNone(server.summarize_match({"info": {"participants": []}}, "mine"))


class TestHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary_directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary_directory.cleanup)
        archive = temporary_directory.name
        database_patch = patch.object(server, "MATCH_DATABASE", Path(archive) / "matches.sqlite3")
        database_patch.start()
        cls.addClassCleanup(database_patch.stop)
        cls.webserver = ThreadingHTTPServer(("127.0.0.1", 0), server.MatchAtlasHandler)
        cls.thread = threading.Thread(target=cls.webserver.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.webserver.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.webserver.shutdown()
        cls.webserver.server_close()
        cls.thread.join(timeout=3)

    def request(self, endpoint):
        try:
            with urlopen(self.base + endpoint, timeout=5) as resp:
                return resp.status, resp.read(), resp.headers
        except HTTPError as err:
            return err.code, err.read(), err.headers

    def test_static_files(self):
        for endpoint, fragment in (("/", b'<script type="module" src="/app.js"></script>'),
                                    ("/draft", b'<script type="module" src="/draft.js"></script>'),
                                    ("/draft.js", b"initializeAdvisorPanel("),
                                    ("/app.js", b"initializeDashboard()"),
                                    ("/shared/league-ui.js", b"function makeRuneRow"),
                                    ("/shared/league-items.js", b"function isCompletedItem"),
                                    ("/shared/league-ui.css", b".rune-icon"),
                                    ("/features/dashboard/dashboard.js", b"/api/matches"),
                                    ("/features/dashboard/dashboard.css", b".rank-card"),
                                    ("/features/dashboard/overview.js", b"/api/rank"),
                                    ("/features/support-impact/scoring.js", b"function calculateSupportComparison"),
                                    ("/features/support-impact/breakdown.js", b"function makeSupportImpactCell"),
                                    ("/features/support-impact/support-impact.css", b".support-score-ring"),
                                    ("/features/match-filters/match-filters.js", b"function selectHistoryMatches"),
                                    ("/features/performance/performance.js", b"function buildItemRecords"),
                                    ("/features/performance/performance-view.js", b"function createPerformanceView"),
                                    ("/features/performance/performance.css", b".build-win-rates"),
                                    ("/features/match-history/match-history.js", b"function createMatchHistory"),
                                    ("/features/match-history/match-history.css", b".history-panel"),
                                    ("/draft-advisor.js", b"function recommendSennaDraft"),
                                    ("/recall-advisor.js", b"function recommendRecallPurchase"),
                                    ("/features/draft-advisor/draft-advisor.js", b"function recommendSennaDraft"),
                                    ("/features/draft-advisor/draft-advisor-view.js", b"function initializeAdvisorPanel"),
                                    ("/features/draft-advisor/draft-advisor.css", b".draft-advisor"),
                                    ("/features/recall-advisor/recall-advisor.js", b"function recommendRecallPurchase"),
                                    ("/features/recall-advisor/recall-advisor-view.js", b"function mountRecallAdvisor"),
                                    ("/features/recall-advisor/recall-advisor.css", b".recall-plan"),
                                    ("/styles.css", b".shell")):
            with self.subTest(endpoint=endpoint):
                status, body, headers = self.request(endpoint)
                self.assertEqual(status, 200)
                self.assertIn(fragment, body)
                if endpoint.endswith(".js"):
                    self.assertEqual(headers.get_content_type(), "text/javascript")
        status, body, _ = self.request("/../../server.py")
        self.assertEqual(status, 404)
        self.assertNotIn(b"API_KEY", body)

    def test_dashboard_and_draft_have_separate_pages(self):
        dashboard = self.request("/?view=dashboard")[1]
        draft = self.request("/draft?draftEnemies=Ashe")[1]
        self.assertIn(b'id="match-list"', dashboard)
        self.assertIn(b'href="/draft"', dashboard)
        self.assertNotIn(b'id="draft-advisor"', dashboard)
        self.assertIn(b'id="draft-advisor"', draft)
        self.assertIn(b'href="/">Dashboard', draft)
        self.assertNotIn(b'id="match-list"', draft)

    def test_legacy_draft_links_preserve_the_query_string(self):
        query = "draftAllies=Shen%2C%2C%2CCorki&draftEnemies=%2CJarvanIV&view=test"
        connection = HTTPConnection("127.0.0.1", self.webserver.server_port, timeout=5)
        self.addCleanup(connection.close)
        connection.request("GET", f"/?{query}")
        with connection.getresponse() as response:
            self.assertEqual(response.status, 302)
            self.assertEqual(response.getheader("Location"), f"/draft?{query}")
        self.assertEqual(self.request(f"/?{query}")[0], 200)

    def test_update_runs_latest_match_sync(self):
        url = self.base + "/api/matches/refresh"
        counts = {"saved": 1, "existing": 99, "filtered": 0, "unavailable": 0}
        with patch.object(sync_matches, "sync_matches", return_value=counts) as sync:
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(url, method="POST"), timeout=5)
            self.assertEqual(error.exception.code, 403)
            error.exception.close()
            sync.assert_not_called()
            request = Request(url, headers={"X-Match-Atlas": "refresh"}, method="POST")
            with urlopen(request, timeout=5) as response:
                self.assertEqual(json.load(response), counts)
            sync.assert_called_once_with("EUW1", backfill=False)

    def test_browser_reads_without_key_or_network(self):
        with patch.object(server, "API_KEY", ""), patch.object(server, "riot_get") as upstream:
            status, body, _ = self.request("/api/matches?platform=OC1")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["matches"], [])
        upstream.assert_not_called()

    def test_validations_return_json_errors(self):
        with patch.object(server, "API_KEY", "TEST"):
            for params in (
                "platform=INVALID",
                "from=2026-02-30",
                "start=-3",
                "queue=999",
            ):
                with self.subTest(params=params):
                    status, body, headers = self.request("/api/matches?" + params)
                    self.assertEqual(status, 400)
                    self.assertTrue(json.loads(body)["error"])
                    self.assertIn("application/json", headers["Content-Type"])

    def test_backfill_refresh_and_local_history(self):
        archive_id = "EUW1_archived"
        existing_ids = [f"EUW1_{i}" for i in range(99)] + [archive_id]
        new_ids = ["EUW1_other", "EUW1_top", "EUW1_new", "EUW1_missing"]
        match_ids = existing_ids + new_ids
        detail_requests = []
        offsets = []

        def details(match_id):
            return {
                "metadata": {"matchId": match_id},
                "info": {
                    "queueId": 420, "gameVersion": "16.23.1",
                    "gameStartTimestamp": 1799000000000,
                    "participants": [
                        {"puuid": server.PLAYER_PUUID, "championName": "Lux" if match_id == "EUW1_other" else "Senna", "teamId": 100,
                         "teamPosition": "TOP" if match_id == "EUW1_top" else "UTILITY",
                         "win": True, "item0": 6620, "totalHealsOnTeammates": 25335,
                         "totalDamageShieldedOnTeammates": 13401,
                         "individualPosition": "BOTTOM" if match_id == archive_id else "UTILITY"},
                        {"teamId": 200, "teamPosition": "UTILITY", "championName": "Lulu"},
                    ],
                },
            }

        def upstream(cluster, endpoint, params=None):
            self.assertEqual(cluster, "europe")
            if endpoint.endswith("/ids"):
                self.assertEqual(params["count"], 100)
                self.assertEqual(params["queue"], 420)
                self.assertEqual(params["startTime"], 1785319200)
                self.assertEqual(endpoint, f"/lol/match/v5/matches/by-puuid/{server.PLAYER_PUUID}/ids")
                start = params["start"]
                offsets.append(start)
                return match_ids[start:start + 100]
            if endpoint.endswith("/timeline"):
                return {"info": {
                    "participants": [{"puuid": server.PLAYER_PUUID, "participantId": 3}],
                    "frames": [{"events": [
                        {"type": "ITEM_PURCHASED", "participantId": 3, "itemId": 6620, "timestamp": 455000},
                    ]}],
                }}
            match_id = endpoint.rsplit("/", 1)[-1]
            detail_requests.append(match_id)
            if match_id == "EUW1_missing":
                raise server.ApiError(404, "Missing match")
            return details(match_id)

        with patch.object(server, "API_KEY", "FAKE-TEST-KEY"), patch.object(
            server, "riot_get", side_effect=upstream
        ), patch.object(sync_matches, "item_catalog", return_value={"6620": {"name": "Echoes of Helia"}}):
            server.get_match_details("europe", archive_id)
            detail_requests.clear()
            counts = sync_matches.sync_matches("EUW1", backfill=True)
            self.assertEqual(offsets, [0, 100])
            self.assertEqual(counts, {"saved": 101, "existing": 0, "filtered": 2, "unavailable": 1})
            self.assertNotIn(archive_id, detail_requests)

            with closing(sqlite3.connect(server.MATCH_DATABASE)) as database, database:
                database.execute(
                    "UPDATE match_summaries SET payload = json_remove(payload, '$.outsideBotTakedownsBefore15') WHERE match_id = ?",
                    (archive_id,),
                )
            match_ids = ["EUW1_latest"] + list(reversed(match_ids))
            offsets.clear()
            detail_requests.clear()
            counts = sync_matches.sync_matches("EUW1", backfill=False)
            self.assertEqual(offsets, [0])
            self.assertEqual(detail_requests, ["EUW1_latest", "EUW1_missing"])
            self.assertEqual(counts, {"saved": 1, "existing": 96, "filtered": 2, "unavailable": 1})

        # Remove the team role from summaries to exercise archive recovery.
        with closing(sqlite3.connect(server.MATCH_DATABASE)) as database, database:
            top_match = details("EUW1_top")
            server.save_match_payload(database, "europe", "EUW1_top", top_match)
            legacy_top = server.summarize_match(top_match, server.PLAYER_PUUID)
            legacy_top.pop("teamPosition")
            legacy_top.pop("individualPosition")
            legacy_top["position"] = "UTILITY"
            database.execute(
                "INSERT INTO match_summaries VALUES (?, ?, ?, ?, ?)",
                ("EUW1", "EUW1_top", legacy_top["timestamp"], 420, json.dumps(legacy_top)),
            )

            archive_row = database.execute(
                "SELECT payload FROM match_summaries WHERE match_id = ?", (archive_id,)
            ).fetchone()
            legacy_support = json.loads(archive_row[0])
            legacy_support.pop("teamPosition")
            legacy_support.pop("allyHealing")
            legacy_support.pop("allyShielding")
            legacy_support["position"] = "BOTTOM"
            database.execute(
                "UPDATE match_summaries SET payload = ? WHERE match_id = ?",
                (json.dumps(legacy_support), archive_id),
            )

        with patch.object(server, "API_KEY", ""), patch.object(server, "riot_get") as network:
            status, body, _ = self.request("/api/matches?platform=EUW1&queue=420&from=2026-07-29")
            self.assertEqual(status, 200)
            page = json.loads(body)
            self.assertEqual(len(page["matches"]), 100)
            self.assertTrue(page["hasMore"])
            self.assertEqual(page["nextStart"], 100)
            match = page["matches"][0]
            self.assertEqual(match["opposingSupport"], "Lulu")
            self.assertTrue(match["win"])
            self.assertEqual(match["itemNames"][0], "Echoes of Helia")
            self.assertEqual(match["itemCompletionMs"], [455000, None, None, None, None, None, None])
            status, body, _ = self.request("/api/matches?platform=EUW1&queue=420&start=100")
            self.assertEqual(status, 200)
            self.assertEqual(len(json.loads(body)["matches"]), 2)
            self.assertFalse(json.loads(body)["hasMore"])
            matches_by_id = {match["matchId"]: match for match in page["matches"] + json.loads(body)["matches"]}
            self.assertEqual(matches_by_id[archive_id]["outsideBotTakedownsBefore15"], 0)
            self.assertEqual(matches_by_id[archive_id]["allyHealing"], 25335)
            self.assertEqual(matches_by_id[archive_id]["allyShielding"], 13401)
            self.assertNotIn("EUW1_top", matches_by_id)
            status, body, _ = self.request("/api/matches?all=1")
            self.assertEqual(status, 200)
            dashboard = json.loads(body)
            self.assertFalse(dashboard["hasMore"])
            self.assertEqual(dashboard["matches"], list(matches_by_id.values()))
            with closing(sqlite3.connect(server.MATCH_DATABASE)) as database:
                saved = database.execute(
                    "SELECT payload FROM match_summaries WHERE match_id = ?", (archive_id,)
                ).fetchone()
            self.assertIn("UTILITY", json.loads(saved[0])["enemyChampionsByRole"])
            status, body, _ = self.request("/api/matches?platform=EUW1&queue=440")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)["matches"], [])
        network.assert_not_called()


if __name__ == "__main__":
    unittest.main()
