"""Test dashboard routes, static files, and match sync through local HTTP.
"""

import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
import tempfile
from pathlib import Path
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from backend.routes import match_routes
from backend.auth import sessions
from backend import config, server
from backend.infrastructure import riot_client
from backend.features.matches import repository, sync, imports as setup
from backend.features.matches import summary as match_summary


class TestRankedSeason(unittest.TestCase):
    def test_rollover_at_configured_start(self):
        next_start = datetime(2027, 1, 15, 11, tzinfo=timezone.utc)
        next_timestamp = int(next_start.timestamp())
        with patch.object(config, "RANKED_SEASON_STARTS", {2026: 1767830400, 2027: next_timestamp}):
            self.assertEqual(config.active_ranked_season(datetime(2027, 1, 1, tzinfo=timezone.utc))[0], 2026)
            self.assertEqual(config.active_ranked_season(next_start), (2027, next_timestamp))


def setUpModule():
    account = patch.multiple(config, PLAYER_PUUID="test-player", PLAYER_PUUID_ALIASES=("test-player", "test-legacy-player"))
    account.start()
    unittest.addModuleCleanup(account.stop)


class TestHelpers(unittest.TestCase):
    def test_region_routing(self):
        self.assertEqual(riot_client.get_region("EUW1"), "europe")
        self.assertEqual(riot_client.get_region("NA1"), "americas")
        self.assertEqual(riot_client.get_region("KR"), "asia")
        self.assertEqual(riot_client.get_region("OC1"), "sea")
        with self.assertRaises(riot_client.ApiError):
            riot_client.get_region("INVALID")

    def test_date_validation(self):
        self.assertEqual(match_routes.get_start_time("2026-07-29"), 1785283200)
        for bad in ("2026-02-30", "tomorrow", "2026-7-9", "2026-13-01"):
            with self.subTest(bad=bad), self.assertRaises(riot_client.ApiError):
                match_routes.get_start_time(bad)


class TestHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary_directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary_directory.cleanup)
        archive = temporary_directory.name
        database_patch = patch.object(config, "MATCH_DATABASE", Path(archive) / "matches.sqlite3")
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

    def test_update_uses_the_selected_account_and_rejects_guests(self):
        request = Request(self.base + "/api/matches/refresh?account=second", method="POST",
                          headers={"X-Match-Atlas": "refresh"})
        with patch.object(config, "AUTH_ENABLED", True), patch.object(
            sessions, "session_user", return_value=None
        ), patch.object(setup, "start_update") as start:
            with self.assertRaises(HTTPError) as error:
                urlopen(request, timeout=5)
            self.assertEqual(error.exception.code, 401)
            error.exception.close()
            start.assert_not_called()
        with patch.object(config, "AUTH_ENABLED", True), patch.object(
            sessions, "session_user", return_value="owner"
        ), patch.object(sessions, "select_account", return_value="second") as select, patch.object(
            setup, "start_update"
        ) as start, patch.object(setup, "status", return_value={"update": True, "phase": "starting"}):
            with urlopen(request, timeout=5) as response:
                self.assertEqual(response.status, 202)
                self.assertTrue(json.load(response)["update"])
            select.assert_called_once_with("owner", "second")
            start.assert_called_once_with("second", owner="owner")

    def test_profile_icon_uses_only_the_followed_account(self):
        endpoint = "/api/profile-icon?account=second"
        account = config.MatchAccount("test-puuid", (), "BR1", config.MATCH_DATABASE)
        with patch.object(config, "AUTH_ENABLED", True), patch.object(
            sessions, "session_user", return_value=None
        ), patch.object(riot_client, "get_profile_icon") as get_icon:
            self.assertEqual(self.request(endpoint)[0], 401)
            get_icon.assert_not_called()
        with patch.object(config, "AUTH_ENABLED", True), patch.object(
            sessions, "session_user", return_value="owner"
        ), patch.object(sessions, "select_account", return_value="second") as select, patch.object(
            setup, "get_account", return_value=account
        ), patch.object(riot_client, "get_profile_icon", return_value=685) as get_icon:
            status, body, _ = self.request(endpoint)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body), {"profileIconId": 685})
            select.assert_called_once_with("owner", "second")
            get_icon.assert_called_once_with("test-puuid", "BR1")

    def test_dashboard_insight_images(self):
        for name in (
            "flourish", "heading", "landscape", "filter", "composition", "ally-composition",
            "rank", "support", "adc", "champion",
            "matches", "win-rate", "kda", "support-impact",
        ):
            with self.subTest(name=name):
                status, body, headers = self.request(f"/features/dashboard/insight-{name}.png")
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_content_type(), "image/png")
                self.assertTrue(body.startswith(b"\x89PNG\r\n\x1a\n"))

    def test_team_composition_module_is_served(self):
        status, body, headers = self.request("/features/match-filters/team-composition.js")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get_content_type(), "text/javascript")
        self.assertIn(b"export function enemyCompositionTraits", body)

    def test_static_files(self):
        for endpoint, fragment in (("/", b'<script type="module" src="/app.js"></script>'),
                                    ("/draft", b'<script type="module" src="/app.js"></script>'),
                                    ("/draft.js", b"initializeAdvisorPanel("),
                                    ("/app.js", b"createRouter("),
                                    ("/router.js", b"function createRouter"),
                                    ("/shared/league-ui.js", b"function makeRuneRow"),
                                    ("/shared/league-items.js", b"function isCompletedItem"),
                                    ("/shared/league-ui.css", b".rune-icon"),
                                    ("/shared/site-header.js", b"function createSiteHeader"),
                                    ("/shared/site-header.css", b".site-header-account"),
                                    ("/hero-relic-cannon.png", b"\x89PNG\r\n\x1a\n"),
                                    ("/features/dashboard/dashboard.js", b"/api/matches"),
                                    ("/features/dashboard/dashboard.css", b".rank-card"),
                                    ("/features/dashboard/update-icon-48.png", b"\x89PNG\r\n\x1a\n"),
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

    def test_signed_in_routes_share_the_page_shell(self):
        with patch.object(config, "AUTH_ENABLED", True), patch.object(
            sessions, "session_user", return_value="owner"
        ):
            for path in ("/", "/draft?draftEnemies=Ashe", "/account"):
                with self.subTest(path=path):
                    status, body, _ = self.request(path)
                    self.assertEqual(status, 200)
                    self.assertEqual(body.count(b'id="site-header"'), 1)
                    self.assertIn(b'id="match-list"', body)
                    self.assertIn(b'id="draft-advisor"', body)
                    self.assertIn(b'id="account-password"', body)

    def test_legacy_draft_links_preserve_the_query_string(self):
        query = "draftAllies=Shen%2C%2C%2CCorki&draftEnemies=%2CJarvanIV&view=test"
        connection = HTTPConnection("127.0.0.1", self.webserver.server_port, timeout=5)
        self.addCleanup(connection.close)
        connection.request("GET", f"/?{query}")
        with connection.getresponse() as response:
            self.assertEqual(response.status, 302)
            self.assertEqual(response.getheader("Location"), f"/draft?{query}")
        self.assertEqual(self.request(f"/?{query}")[0], 200)

    def test_update_requires_dashboard_header(self):
        request = Request(self.base + "/api/matches/refresh", method="POST")
        with patch.object(setup, "start_update") as start:
            with self.assertRaises(HTTPError) as error:
                urlopen(request, timeout=5)
            self.assertEqual(error.exception.code, 403)
            error.exception.close()
            start.assert_not_called()

    def test_browser_reads_without_key_or_network(self):
        with patch.object(config, "API_KEY", ""), patch.object(riot_client, "riot_get") as upstream:
            status, body, _ = self.request("/api/matches?platform=OC1")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["matches"], [])
        upstream.assert_not_called()

    def test_validations_return_json_errors(self):
        with patch.object(config, "API_KEY", "TEST"):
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
                        {"puuid": config.PLAYER_PUUID, "championName": "Lux" if match_id == "EUW1_other" else "Senna", "teamId": 100,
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
                self.assertEqual(params["startTime"], config.active_ranked_season()[1])
                self.assertEqual(endpoint, f"/lol/match/v5/matches/by-puuid/{config.PLAYER_PUUID}/ids")
                start = params["start"]
                offsets.append(start)
                return match_ids[start:start + 100]
            if endpoint.endswith("/timeline"):
                return {"info": {
                    "participants": [{"puuid": config.PLAYER_PUUID, "participantId": 3}],
                    "frames": [{"events": [
                        {"type": "ITEM_PURCHASED", "participantId": 3, "itemId": 6620, "timestamp": 455000},
                    ]}],
                }}
            match_id = endpoint.rsplit("/", 1)[-1]
            detail_requests.append(match_id)
            if match_id == "EUW1_missing":
                raise riot_client.ApiError(404, "Missing match")
            return details(match_id)

        with patch.object(config, "read_setup_account", return_value={}), patch.object(
            config, "API_KEY", "FAKE-TEST-KEY"
        ), patch.object(
            riot_client, "riot_get", side_effect=upstream
        ), patch.object(sync, "item_catalog", return_value={"6620": {"name": "Echoes of Helia"}}):
            sync.get_match_details("europe", archive_id)
            detail_requests.clear()
            counts = sync.sync_matches("EUW1", backfill=True)
            self.assertEqual(offsets, [0, 100])
            self.assertEqual(counts, {"saved": 101, "existing": 0, "filtered": 2, "unavailable": 1})
            self.assertNotIn(archive_id, detail_requests)

            with closing(sqlite3.connect(config.MATCH_DATABASE)) as database, database:
                database.execute(
                    "UPDATE match_summaries SET payload = json_remove(payload, '$.outsideBotTakedownsBefore15') WHERE match_id = ?",
                    (archive_id,),
                )
            match_ids = ["EUW1_latest"] + list(reversed(match_ids))
            offsets.clear()
            detail_requests.clear()
            counts = sync.sync_matches("EUW1", backfill=False)
            self.assertEqual(offsets, [0])
            self.assertEqual(detail_requests, ["EUW1_latest", "EUW1_missing"])
            self.assertEqual(counts, {"saved": 1, "existing": 96, "filtered": 2, "unavailable": 1})

        # Remove the team role from summaries to exercise archive recovery.
        with closing(sqlite3.connect(config.MATCH_DATABASE)) as database, database:
            top_match = details("EUW1_top")
            repository.save_match_payload(database, "europe", "EUW1_top", top_match)
            legacy_top = match_summary.summarize_match(top_match, config.PLAYER_PUUID)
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

        with patch.object(config, "API_KEY", ""), patch.object(riot_client, "riot_get") as network:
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
            with closing(sqlite3.connect(config.MATCH_DATABASE)) as database:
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
