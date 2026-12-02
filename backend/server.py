"""Senna Lab: dependency-free Python backend for Riot Match-V5.

Start with: python -m backend.server
Serves the existing HTML/CSS/JS frontend plus GET /api/matches.
"""

from __future__ import annotations

import json
import re
import sqlite3
from backend.match_storage import StorageError
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from backend import auth, config, email_auth, riot_client
from backend.features.matches import repository, setup, sync
from backend.riot_client import ApiError

FRONTEND = config.ROOT / "frontend"

STATIC_FILES = {
    "/featured/divine": ("index.html", "text/html; charset=utf-8"),
    "/featured/preview": ("index.html", "text/html; charset=utf-8"),
    "/sign-in": ("features/auth/sign-in.html", "text/html; charset=utf-8"),
    "/features/auth/sign-in.css": ("features/auth/sign-in.css", "text/css; charset=utf-8"),
    "/features/auth/sign-in.js": ("features/auth/sign-in.js", "text/javascript; charset=utf-8"),
    "/draft": ("draft.html", "text/html; charset=utf-8"),
    "/draft.js": ("draft.js", "text/javascript; charset=utf-8"),
    "/": ("index.html", "text/html; charset=utf-8"),
    "/features/support-impact/scoring.js": ("features/support-impact/scoring.js", "text/javascript; charset=utf-8"),
    "/features/support-impact/breakdown.js": ("features/support-impact/breakdown.js", "text/javascript; charset=utf-8"),
    "/features/support-impact/support-impact.css": ("features/support-impact/support-impact.css", "text/css; charset=utf-8"),
    "/features/match-filters/match-filters.js": ("features/match-filters/match-filters.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance.js": ("features/performance/performance.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance-view.js": ("features/performance/performance-view.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance.css": ("features/performance/performance.css", "text/css; charset=utf-8"),
    "/features/match-history/match-history.js": ("features/match-history/match-history.js", "text/javascript; charset=utf-8"),
    "/features/match-history/match-history.css": ("features/match-history/match-history.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/shared/league-ui.js": ("shared/league-ui.js", "text/javascript; charset=utf-8"),
    "/shared/league-items.js": ("shared/league-items.js", "text/javascript; charset=utf-8"),
    "/shared/league-ui.css": ("shared/league-ui.css", "text/css; charset=utf-8"),
    "/features/dashboard/dashboard.js": ("features/dashboard/dashboard.js", "text/javascript; charset=utf-8"),
    "/features/dashboard/dashboard.css": ("features/dashboard/dashboard.css", "text/css; charset=utf-8"),
    "/features/dashboard/overview.js": ("features/dashboard/overview.js", "text/javascript; charset=utf-8"),
    "/draft-advisor.js": ("features/draft-advisor/draft-advisor.js", "text/javascript; charset=utf-8"),
    "/recall-advisor.js": ("features/recall-advisor/recall-advisor.js", "text/javascript; charset=utf-8"),
    "/features/draft-advisor/draft-advisor.js": ("features/draft-advisor/draft-advisor.js", "text/javascript; charset=utf-8"),
    "/features/draft-advisor/draft-advisor-view.js": ("features/draft-advisor/draft-advisor-view.js", "text/javascript; charset=utf-8"),
    "/features/draft-advisor/draft-advisor.css": ("features/draft-advisor/draft-advisor.css", "text/css; charset=utf-8"),
    "/features/recall-advisor/recall-advisor.js": ("features/recall-advisor/recall-advisor.js", "text/javascript; charset=utf-8"),
    "/features/recall-advisor/recall-advisor-view.js": ("features/recall-advisor/recall-advisor-view.js", "text/javascript; charset=utf-8"),
    "/features/recall-advisor/recall-advisor.css": ("features/recall-advisor/recall-advisor.css", "text/css; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
}
for tier in ("iron", "bronze", "silver", "gold", "platinum", "emerald", "diamond", "master", "grandmaster", "challenger"):
    STATIC_FILES[f"/rank-emblems/{tier}.png"] = (f"rank-emblems/{tier}.png", "image/png")


def get_start_time(value: str) -> int:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ApiError(400, "Choose a valid starting date.")
    try:
        day = date.fromisoformat(value)
    except ValueError as exc:
        raise ApiError(400, "Choose a valid starting date.") from exc
    return int(datetime(day.year, day.month, day.day, tzinfo=timezone.utc).timestamp())


def get_saved_matches(query: dict[str, list[str]]) -> dict:
    account = setup.get_account(query.get("account", [setup.DEFAULT_ID])[0])
    platform = query.get("platform", [account.platform])[0].strip().upper()
    cluster = riot_client.get_region(platform)
    from_date = query.get("from", [""])[0].strip()
    season_year, season_start = config.active_ranked_season()
    start_time = max(get_start_time(from_date), season_start) if from_date else season_start
    start_value = query.get("start", ["0"])[0]
    if not re.fullmatch(r"[0-9]{1,9}", start_value):
        raise ApiError(400, "Invalid pagination offset.")
    start = int(start_value)
    queue = query.get("queue", [""])[0]
    if queue and queue not in ("420", "440", "400", "450"):
        raise ApiError(400, "Unsupported queue filter.")

    page_size = None if query.get("all") == ["1"] else repository.MATCH_PAGE_SIZE
    rows = []
    if not queue or int(queue) == config.SOLO_QUEUE:
        rows = repository.read_match_page(platform, cluster, start_time, start, page_size, account=account)
    matches = rows[:page_size]
    return {
        "platform": platform, "matches": matches, "count": len(matches), "seasonYear": season_year,
        "nextStart": start + len(matches), "hasMore": page_size is not None and len(rows) > page_size,
    }


class MatchAtlasHandler(BaseHTTPRequestHandler):
    def send_json(self, status: int, data: dict, *, cookie=None) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def session_token(self):
        return auth.read_token(self.headers.get("Cookie"))

    def account_context(self, requested):
        if not config.AUTH_ENABLED:
            return None, setup.DEFAULT_ID if requested is None else requested
        owner = auth.session_user(self.session_token())
        if owner is None:
            raise ApiError(401, "Sign in to Senna Lab.")
        return owner, auth.select_account(owner, requested)

    def read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2048:
                raise ValueError()
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError()
            return body
        except ValueError as exc:
            raise ApiError(400, "Invalid request.") from exc

    def do_GET(self) -> None:
        try:
            url = urlsplit(self.path)
            if url.path == "/riot.txt":
                # Render mounts the Riot domain verification file here.
                verification_file = Path("/etc/secrets/riot.txt")
                if not verification_file.is_file():
                    raise ApiError(404, "Riot verification file is not configured.")
                body = verification_file.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(body)
                return
            query = parse_qs(url.query, keep_blank_values=True)
            if url.path in ("/api/featured/divine", "/api/featured/preview"):
                # Guest views read fixed exports and never query private accounts.
                snapshot = config.FEATURED_DIVINE_SNAPSHOT
                if url.path == "/api/featured/preview":
                    snapshot = Path("/etc/secrets/senna-preview.json")
                    if not snapshot.is_file():
                        snapshot = config.ROOT / "data" / "senna-preview.json"
                if snapshot is None or not snapshot.is_file():
                    raise ApiError(404, "This featured match history is not available yet.")
                matches = json.loads(snapshot.read_text(encoding="utf-8"))
                if url.path == "/api/featured/preview":
                    matches = matches[:100]
                self.send_json(200, {"matches": matches, "count": len(matches), "hasMore": False})
                return
            if url.path == "/api/auth-options":
                self.send_json(200, {"signUp": config.AUTH_ENABLED and config.SIGN_UP_ENABLED})
                return
            if config.AUTH_ENABLED and url.path in ("/", "/draft") and not auth.session_user(self.session_token()):
                self.send_response(303)
                self.send_header("Location", "/sign-in")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path.startswith("/api/"):
                owner, account_id = self.account_context(query.get("account", [None])[0])
            if url.path == "/" and {"draftAllies", "draftEnemies"} & parse_qs(
                url.query, keep_blank_values=True
            ).keys():
                self.send_response(302)
                self.send_header("Location", f"/draft?{url.query}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path == "/api/rank":
                if account_id is None:
                    raise ApiError(404, "Account not found.")
                account = setup.get_account(account_id)
                self.send_json(200, riot_client.get_solo_rank(account.puuid, account.platform))
                return
            if url.path == "/api/setup":
                self.send_json(200, setup.status(account_id, owner=owner))
                return
            if url.path == "/api/account-name":
                self.send_json(200, setup.lookup_name(account_id, owner=owner))
                return
            if url.path == "/api/matches":
                current = setup.status(account_id, owner=owner)
                if account_id is None:
                    self.send_json(200, {"matches": [], "count": 0, "hasMore": False, "setup": current})
                    return
                self.send_json(200, {**get_saved_matches({**query, "account": [account_id]}), "setup": current})
                return
            if url.path not in STATIC_FILES:
                raise ApiError(404, "Page not found.")
            file_name, content_type = STATIC_FILES[url.path]
            body = (FRONTEND / file_name).read_bytes()
            if url.path == "/sign-in" and config.AUTH_ENABLED and config.SIGN_UP_ENABLED:
                body = body.replace(b'data-email-options="off"', b'data-email-options="on"', 1)
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            if config.AUTH_ENABLED and content_type.startswith("text/html"):
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except StorageError:
            self.send_json(503, {"error": "The database is unavailable."})
        except Exception:
            import traceback
            traceback.print_exc()
            self.send_json(500, {"error": "Unexpected server error."})

    def do_POST(self) -> None:
        url = urlsplit(self.path)
        if url.path in ("/api/sign-in", "/api/sign-out", "/api/sign-up", "/api/reset",
                        "/api/sign-up-complete", "/api/reset-complete"):
            self.handle_sign_in(url.path)
            return
        if url.path == "/api/setup":
            self.start_setup()
            return
        if url.path == "/api/matches/backfill":
            try:
                if self.headers.get("X-Match-Atlas") != "backfill":
                    raise ApiError(403, "Use the Backfill season button to start an import.")
                owner, account_id = self.account_context(parse_qs(url.query).get("account", [None])[0])
                setup.start_backfill(account_id, owner=owner)
                self.send_json(202, setup.status(account_id, owner=owner))
            except ApiError as exc:
                self.send_json(exc.status, {"error": str(exc)})
            except StorageError:
                self.send_json(503, {"error": "The account database is unavailable."})
            return
        if url.path != "/api/matches/refresh":
            self.send_json(405, {"error": "This route does not support POST."})
            return
        if self.headers.get("X-Match-Atlas") != "refresh":
            self.send_json(403, {"error": "Use the Update button to start a refresh."})
            return
        try:
            _, account_id = self.account_context(parse_qs(url.query, keep_blank_values=True).get("account", [None])[0])
            if account_id is None:
                raise ApiError(404, "Account not found.")
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})
            return
        except StorageError:
            self.send_json(503, {"error": "The database is unavailable."})
            return
        if not setup.sync_lock.acquire(blocking=False):
            self.send_json(409, {"error": "A match update is already in progress."})
            return
        try:
            try:
                account = setup.get_account(account_id)
                counts = sync.sync_matches(account.platform, backfill=False, account=account)
            except ApiError as exc:
                self.send_json(exc.status, {"error": str(exc)})
                return
            except (OSError, ValueError, sqlite3.Error, StorageError):
                self.send_json(502, {"error": "Match update interrupted. Any matches already saved are still in the database."})
                return
            self.send_json(200, counts)
        finally:
            setup.sync_lock.release()

    def start_setup(self):
        try:
            if self.headers.get("X-Match-Atlas") != "setup":
                raise ApiError(403, "Use the dashboard to start the import.")
            body = self.read_json()
            owner, requested = self.account_context(body.get("account"))
            account_id = setup.start(body.get("riotId"), body.get("platform"),
                                     requested, add=body.get("add") is True, owner=owner)
            self.send_json(202, setup.status(account_id, owner=owner))
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except StorageError:
            self.send_json(503, {"error": "The account database is unavailable."})

    def handle_sign_in(self, path):
        try:
            if not config.AUTH_ENABLED:
                raise ApiError(404, "Page not found.")
            if self.headers.get("X-Match-Atlas") != "auth":
                raise ApiError(403, "Use the Senna Lab sign-in form.")
            token = self.session_token()
            if path == "/api/sign-in":
                body = self.read_json()
                token = auth.sign_in(body.get("username"), body.get("password"), token)
            elif path == "/api/sign-out":
                auth.sign_out(token)
                token = None
            else:
                if not config.SIGN_UP_ENABLED:
                    raise ApiError(404, "Email accounts are unavailable.")
                body = self.read_json()
                action = path.removeprefix("/api/")
                if action.endswith("-complete"):
                    email_auth.complete_link(body.get("token"), body.get("password"), action.removesuffix("-complete"))
                else:
                    email_auth.request_link(body.get("email"), action)
                self.send_json(200, {"ok": True})
                return
            self.send_json(200, {"ok": True}, cookie=auth.session_cookie(token))
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except StorageError:
            self.send_json(503, {"error": "The account database is unavailable."})

def run() -> None:
    if config.SIGN_UP_ENABLED:
        email_auth.validate_config()
    if config.AUTH_ENABLED:
        auth.initialize()
    with ThreadingHTTPServer((config.HOST, config.PORT), MatchAtlasHandler) as server:
        print(f"Senna Lab available at http://{config.HOST}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopping Senna Lab.")


if __name__ == "__main__":
    run()
