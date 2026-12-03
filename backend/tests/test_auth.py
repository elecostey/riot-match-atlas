"""Verify sign-in, session revocation, and match access through HTTP.

Use an isolated PostgreSQL registry and mock Riot and match reads.
"""

import json
import os
import threading
import unittest
from contextlib import closing
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from uuid import uuid4

from backend import config, server
from backend.auth import sessions as auth
from backend.auth import email_challenges as email_auth
from backend.infrastructure import riot_client
from backend.features.matches import account_registry, repository, sync, imports as setup


class TestAccountEmail(unittest.TestCase):
    def test_keep_signed_in_controls_cookie_persistence(self):
        self.assertIn(f"Max-Age={auth.SESSION_SECONDS}", auth.session_cookie("token"))
        session_cookie = auth.session_cookie("token", persistent=False)
        self.assertNotIn("Max-Age", session_cookie)
        self.assertIn("HttpOnly; SameSite=Lax", session_cookie)
        self.assertIn("Max-Age=0", auth.session_cookie(None, persistent=False))

    def test_signed_out_page_links_to_featured_players_and_account_forms(self):
        with patch.multiple(config, AUTH_ENABLED=True, SIGN_UP_ENABLED=True), \
             ThreadingHTTPServer(("127.0.0.1", 0), server.MatchAtlasHandler) as http:
            worker = threading.Thread(target=http.serve_forever)
            worker.start()
            try:
                with closing(HTTPConnection("127.0.0.1", http.server_port, timeout=5)) as connection:
                    for path in ("/", "/sign-in", "/sign-up"):
                        connection.request("GET", path)
                        response = connection.getresponse()
                        self.assertEqual(response.status, 200)
                        page = response.read().decode()
                        self.assertIn('id="welcome-content"', page)
                    for asset in ("senna-portrait.png", "signup-mist.png"):
                        connection.request("GET", f"/features/auth/{asset}")
                        response = connection.getresponse()
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.getheader("Content-Type"), "image/png")
                        self.assertTrue(response.read().startswith(b"\x89PNG\r\n\x1a\n"))
                for href in ("/featured/sindrelolpro2345", "/featured/divine", "/sign-in",
                             "/sign-up", "/sign-in?mode=reset"):
                    self.assertIn(f'href="{href}"', page)
                self.assertIn('data-email-options="on"', page)
                self.assertNotIn("<select", page)
                self.assertNotIn("DodgeIfNoSenna", page)
            finally:
                http.shutdown()
                worker.join()

    def test_featured_player_reads_only_the_curated_saved_account(self):
        accounts = [
            {"id": "other", "name": "sindrelolpro2345#EUW", "platform": "NA1"},
            {"id": "featured", "name": "sindrelolpro2345#EUW", "platform": "EUW1"},
        ]
        matches = [{"matchId": f"EUW1_{number}"} for number in range(120)]
        account = config.MatchAccount("test-puuid", ("test-puuid",), "EUW1", config.MATCH_DATABASE)
        rank = {"ranked": True, "tier": "MASTER", "division": "I", "lp": 100}
        with patch.object(account_registry, "list_accounts", return_value=accounts), \
             patch.object(account_registry, "get_account", return_value=account) as lookup, \
             patch.object(repository, "read_match_page", return_value=[{"remake": True}, *matches]) as read, \
             patch.object(riot_client, "get_solo_rank", return_value=rank) as rank_lookup, \
             ThreadingHTTPServer(("127.0.0.1", 0), server.MatchAtlasHandler) as http:
            worker = threading.Thread(target=http.serve_forever)
            worker.start()
            try:
                with closing(HTTPConnection("127.0.0.1", http.server_port, timeout=5)) as connection:
                    connection.request("GET", "/api/featured/sindrelolpro2345?account=other")
                    response = connection.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertEqual(json.loads(response.read()), {
                        "matches": matches, "count": 120, "hasMore": False,
                    })
                    for _ in range(2):
                        connection.request("GET", "/api/featured/sindrelolpro2345/rank?account=other")
                        response = connection.getresponse()
                        self.assertEqual(response.status, 200)
                        self.assertEqual(json.loads(response.read()), rank)
                    connection.request("GET", "/featured/preview")
                    self.assertEqual(connection.getresponse().status, 404)
                self.assertEqual([call.args for call in lookup.call_args_list], [("featured",)] * 3)
                self.assertIsNone(read.call_args.args[4])
                self.assertIs(read.call_args.kwargs["account"], account)
                rank_lookup.assert_called_once_with("test-puuid", "EUW1")
            finally:
                http.shutdown()
                worker.join()

    def test_account_emails_include_a_button_and_plain_text_link(self):
        for purpose, action, minutes in (
            ("sign-up", "Verify email", 60),
            ("reset", "Reset password", 30),
        ):
            with self.subTest(purpose=purpose), patch.object(
                config, "PUBLIC_URL", "https://sennalab.example"
            ), patch.object(config, "SMTP_FROM", "Senna Lab <sender@example.com>"), patch.object(
                email_auth.smtplib, "SMTP"
            ) as smtp:
                email_auth.send_link("recipient@example.com", purpose, "test-token")
                message = smtp.return_value.__enter__.return_value.send_message.call_args.args[0]
                plain, html = [part.get_content() for part in message.iter_parts()]
                link = f"https://sennalab.example/sign-in?mode={purpose}-complete#test-token"
                self.assertIn(link, plain)
                self.assertIn(f'href="{link}"', html)
                self.assertIn(action, html)
                self.assertIn(f"expires in {minutes} minutes", html)
                self.assertIn("Opens sennalab.example", html)


@unittest.skipUnless(os.environ.get("TEST_POSTGRES_DSN"), "Requires PostgreSQL")
class TestAuthenticatedDashboard(unittest.TestCase):
    def test_accounts_stay_private_across_dashboard_routes(self):
        import psycopg
        from psycopg import sql

        schema = f"match_atlas_auth_test_{uuid4().hex}"
        dsn = os.environ["TEST_POSTGRES_DSN"]
        second_id = uuid4().hex

        def drop_schema():
            with psycopg.connect(dsn, autocommit=True) as database:
                database.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))

        self.addCleanup(drop_schema)
        with patch.multiple(config, MATCH_ATLAS_POSTGRES_DSN=dsn, AUTH_ENABLED=True, API_KEY="test",
                            AUTH_SECURE_COOKIE=True, SIGN_UP_ENABLED=True), \
             patch.object(account_registry, "REGISTRY_SCHEMA", schema), \
             patch.object(repository, "database_exists", return_value=True), \
             patch.object(repository, "read_match_page", side_effect=lambda *args, account: [{"matchId": account.puuid}]), \
             patch.object(riot_client, "riot_get", return_value={"puuid": "new-player"}) as lookup, \
             patch.object(sync, "sync_matches", return_value={"saved": 1}) as refresh, \
             patch.object(setup, "_progress", {}), patch.object(email_auth, "send_link") as mail:
            auth.initialize()
            for key, puuid in (("default", "first-player"), (second_id, "second-player")):
                account_registry.save_account(key, {
                    "puuid": puuid, "platform": "EUW1", "name": puuid, "complete": True,
                }, aliases=(puuid,))
            password = "test password for sign-in"
            auth.create_user("First", password, ["default"])
            with self.assertRaisesRegex(ValueError, "username already exists"):
                auth.create_user("fIrSt", password)
            auth.create_user("second", password, [second_id])
            auth.create_user("new-user", password)
            with auth.open_registry() as database, database.transaction():
                database.execute("DELETE FROM followed_accounts WHERE username = ?", ("second",))
                database.execute("UPDATE accounts SET owner = ? WHERE account_id = ?", ("second", second_id))
            auth.initialize()

            with ThreadingHTTPServer(("127.0.0.1", 0), server.MatchAtlasHandler) as http:
                worker = threading.Thread(target=http.serve_forever)
                worker.start()

                def request(method, path, cookie=None, action=None, body=None):
                    conn = HTTPConnection("127.0.0.1", http.server_port, timeout=5)
                    headers = {}
                    if cookie:
                        headers["Cookie"] = cookie
                    if action:
                        headers["X-Match-Atlas"] = action
                    try:
                        conn.request(method, path, None if body is None else json.dumps(body), headers)
                        response = conn.getresponse()
                        data = response.read()
                        if data and response.headers.get_content_type() == "application/json":
                            data = json.loads(data)
                        return response.status, response.headers, data or {}
                    finally:
                        conn.close()

                def sign_in(username):
                    status, headers, _ = request("POST", "/api/sign-in", action="auth",
                                                 body={"username": username, "password": password})
                    self.assertEqual(status, 200)
                    self.assertIn("HttpOnly; SameSite=Lax; Secure", headers["Set-Cookie"])
                    return headers["Set-Cookie"].split(";", 1)[0]

                try:
                    self.assertEqual(request("GET", "/")[0], 200)
                    self.assertEqual(request("GET", "/account")[0], 303)
                    self.assertEqual(request("GET", "/api/matches")[0], 401)
                    self.assertEqual(request("POST", "/api/sign-in", body={})[0], 403)
                    self.assertEqual(request("POST", "/api/sign-in", action="auth",
                                             body={"username": "first", "password": "wrong"})[0], 401)
                    first, second, new_user = (sign_in(name) for name in ("first", "second", "new-user"))
                    for cookie, owned, other, puuid in (
                        (first, "default", second_id, "first-player"),
                        (second, second_id, "default", "second-player"),
                    ):
                        status, _, page = request("GET", "/api/matches", cookie)
                        self.assertEqual(status, 200)
                        self.assertEqual(page["matches"], [{"matchId": puuid}])
                        self.assertEqual([entry["id"] for entry in page["setup"]["accounts"]], [owned])
                        for endpoint in ("matches", "setup", "rank", "account-name"):
                            self.assertEqual(request("GET", f"/api/{endpoint}?account={other}", cookie)[0], 404)
                        self.assertEqual(request("POST", f"/api/matches/refresh?account={other}", cookie, "refresh")[0], 404)
                        self.assertEqual(request("POST", "/api/setup", cookie, "setup",
                                                 {"account": other, "add": True})[0], 404)
                    refresh.assert_not_called()
                    lookup.assert_not_called()
                    self.assertEqual(request("GET", "/api/account")[0], 401)
                    self.assertEqual(request("GET", "/api/account", first)[2]["username"], "first")
                    finish_refresh = threading.Event()

                    def delayed_refresh(*args, **kwargs):
                        finish_refresh.wait(timeout=5)
                        return {"saved": 1}

                    refresh.side_effect = delayed_refresh
                    try:
                        with patch.object(riot_client, "riot_get", return_value={"puuid": "second-player"}):
                            status, _, shared = request("POST", "/api/setup", first, "setup",
                                                        {"riotId": "Second#EUW", "platform": "EUW1", "add": True})
                        self.assertEqual(status, 202)
                        self.assertEqual(shared["accountId"], second_id)
                        self.assertFalse(shared["ready"])
                        self.assertTrue(shared["checkingLatest"])
                        self.assertTrue(request("GET", f"/api/setup?account={second_id}", second)[2]["ready"])
                    finally:
                        finish_refresh.set()
                        with setup.sync_lock:
                            refresh.side_effect = None
                    refresh.assert_called_once()
                    self.assertFalse(refresh.call_args.kwargs["backfill"])
                    self.assertTrue(refresh.call_args.kwargs["adaptive"])
                    self.assertTrue(request("GET", f"/api/setup?account={second_id}", first)[2]["ready"])
                    self.assertEqual(request("GET", f"/api/matches?account={second_id}", first)[2]["matches"],
                                     [{"matchId": "second-player"}])
                    self.assertEqual(request("POST", "/api/account/unfollow", first, "auth",
                                             {"accountId": second_id})[0], 200)
                    auth.initialize()
                    self.assertEqual(request("GET", f"/api/matches?account={second_id}", first)[0], 404)
                    self.assertEqual(request("GET", f"/api/matches?account={second_id}", second)[0], 200)
                    refresh.assert_called_once()
                    other_session = sign_in("second")
                    replacement = "replacement password"
                    self.assertEqual(request("POST", "/api/account/password", second, "auth", {
                        "currentPassword": password, "newPassword": replacement,
                    })[0], 200)
                    self.assertEqual(request("GET", "/api/account", second)[0], 200)
                    self.assertEqual(request("GET", "/api/account", other_session)[0], 401)
                    self.assertEqual(request("POST", "/api/sign-in", action="auth", body={
                        "username": "second", "password": replacement,
                    })[0], 200)
                    self.assertEqual(request("GET", "/api/matches", new_user)[2]["matches"], [])
                    status, _, result = request("POST", "/api/setup", new_user, "setup",
                                                 {"riotId": "New#EUW", "platform": "EUW1"})
                    self.assertEqual(status, 202)
                    with setup.sync_lock:
                        self.assertEqual(len(result["accounts"]), 1)
                        new_id = result["accountId"]
                        self.assertNotEqual(new_id, "default")
                        self.assertEqual(request("GET", f"/api/setup?account={new_id}", first)[0], 404)
                        self.assertTrue(request("GET", f"/api/setup?account={new_id}", new_user)[2]["ready"])
                    self.assertEqual(request("POST", "/api/sign-out", first, "auth")[0], 200)
                    self.assertEqual(request("GET", "/api/setup", first)[0], 401)

                    email = "player@example.test"
                    credentials = {"username": email, "password": password}
                    self.assertEqual(request("POST", "/api/sign-up", action="auth", body={"email": email})[0], 200)
                    self.assertEqual(request("POST", "/api/sign-in", action="auth", body=credentials)[0], 401)
                    _, purpose, token = mail.call_args.args
                    self.assertEqual(purpose, "sign-up")
                    form = {"token": token, "password": password}
                    self.assertEqual(request("POST", "/api/reset-complete", action="auth", body=form)[0], 400)
                    self.assertEqual(request("POST", "/api/sign-up-complete", action="auth", body=form)[0], 200)
                    self.assertEqual(request("POST", "/api/sign-up-complete", action="auth", body=form)[0], 400)
                    email_session = sign_in(email)
                    self.assertEqual(request("POST", "/api/reset", action="auth", body={"email": email})[0], 200)
                    _, purpose, token = mail.call_args.args
                    self.assertEqual(purpose, "reset")
                    reset = {"token": token, "password": "a different password"}
                    self.assertEqual(request("POST", "/api/reset-complete", action="auth", body=reset)[0], 200)
                    self.assertEqual(request("GET", "/api/setup", email_session)[0], 401)
                    self.assertEqual(request("POST", "/api/sign-in", action="auth", body=credentials)[0], 401)
                    credentials["password"] = reset["password"]
                    self.assertEqual(request("POST", "/api/sign-in", action="auth", body=credentials)[0], 200)
                finally:
                    http.shutdown()
                    worker.join()
