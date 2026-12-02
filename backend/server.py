"""Match Atlas: dependency-free Python backend for Riot Match-V5.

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
from urllib.parse import parse_qs, urlsplit

from backend import config, riot_client
from backend.features.matches import repository, setup, sync
from backend.riot_client import ApiError

FRONTEND = config.ROOT / "frontend"

STATIC_FILES = {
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
    start_time = max(get_start_time(from_date), config.SEASON_START) if from_date else config.SEASON_START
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
        "platform": platform, "matches": matches, "count": len(matches),
        "nextStart": start + len(matches), "hasMore": page_size is not None and len(rows) > page_size,
    }


class MatchAtlasHandler(BaseHTTPRequestHandler):
    def send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        try:
            url = urlsplit(self.path)
            query = parse_qs(url.query, keep_blank_values=True)
            account_id = query.get("account", [setup.DEFAULT_ID])[0]
            if url.path == "/" and {"draftAllies", "draftEnemies"} & parse_qs(
                url.query, keep_blank_values=True
            ).keys():
                self.send_response(302)
                self.send_header("Location", f"/draft?{url.query}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path == "/api/rank":
                account = setup.get_account(account_id)
                self.send_json(200, riot_client.get_solo_rank(account.puuid, account.platform))
                return
            if url.path == "/api/setup":
                self.send_json(200, setup.status(account_id))
                return
            if url.path == "/api/account-name":
                self.send_json(200, setup.lookup_name(account_id))
                return
            if url.path == "/api/matches":
                current = setup.status(account_id)
                self.send_json(200, {**get_saved_matches(query), "setup": current})
                return
            if url.path not in STATIC_FILES:
                raise ApiError(404, "Page not found.")
            file_name, content_type = STATIC_FILES[url.path]
            body = (FRONTEND / file_name).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})
        except Exception:
            import traceback
            traceback.print_exc()
            self.send_json(500, {"error": "Unexpected server error."})

    def do_POST(self) -> None:
        url = urlsplit(self.path)
        if url.path == "/api/setup":
            self.start_setup()
            return
        if url.path != "/api/matches/refresh":
            self.send_json(405, {"error": "This route does not support POST."})
            return
        if self.headers.get("X-Match-Atlas") != "refresh":
            self.send_json(403, {"error": "Use the Update button to start a refresh."})
            return
        if not setup.sync_lock.acquire(blocking=False):
            self.send_json(409, {"error": "A match update is already in progress."})
            return
        try:
            try:
                account_id = parse_qs(url.query).get("account", [setup.DEFAULT_ID])[0]
                account = setup.get_account(account_id)
                counts = sync.sync_matches(account.platform, backfill=False, account=account)
            except ApiError as exc:
                self.send_json(exc.status, {"error": str(exc)})
                return
            except (OSError, ValueError, sqlite3.Error, StorageError):
                self.send_json(502, {"error": "Match update interrupted. Any matches already saved are still in SQLite."})
                return
            self.send_json(200, counts)
        finally:
            setup.sync_lock.release()

    def start_setup(self):
        try:
            if self.headers.get("X-Match-Atlas") != "setup":
                raise ApiError(403, "Use the dashboard to start the import.")
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 2048:
                    raise ValueError()
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError()
            except ValueError as exc:
                raise ApiError(400, "Invalid setup request.") from exc
            account_id = setup.start(body.get("riotId"), body.get("platform"),
                                     body.get("account", setup.DEFAULT_ID), add=body.get("add") is True)
            self.send_json(202, setup.status(account_id))
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc)})


def run() -> None:
    with ThreadingHTTPServer((config.HOST, config.PORT), MatchAtlasHandler) as server:
        print(f"Match Atlas available at http://{config.HOST}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopping Match Atlas.")


if __name__ == "__main__":
    run()
