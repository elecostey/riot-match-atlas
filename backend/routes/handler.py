"""
Serve frontend files and route browser requests to auth and match handlers.
Read request bodies, check sessions, and send JSON responses.
"""

import json
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from backend import config
from backend.auth import sessions
from backend.errors import ApiError
from backend.features.matches import imports
from backend.features.matches.account_registry import DEFAULT_ID
from backend.infrastructure.postgres import StorageError
from backend.routes import auth_routes, match_routes


FRONTEND = config.ROOT / "frontend"

STATIC_FILES = {
    "/account": ("index.html", "text/html; charset=utf-8"),
    "/features/account/account.js": ("features/account/account.js", "text/javascript; charset=utf-8"),
    "/features/account/account.css": ("features/account/account.css", "text/css; charset=utf-8"),
    "/favicon.svg": ("favicon.svg", "image/svg+xml"),
    "/hero-diamond.svg": ("hero-diamond.svg", "image/svg+xml"),
    "/hero-diamond-static.svg": ("hero-diamond-static.svg", "image/svg+xml"),
    "/hero-relic-cannon.png": ("hero-relic-cannon.png", "image/png"),
    "/featured/divine": ("index.html", "text/html; charset=utf-8"),
    "/featured/sindrelolpro2345": ("index.html", "text/html; charset=utf-8"),
    "/sign-in": ("features/auth/sign-in.html", "text/html; charset=utf-8"),
    "/sign-up": ("features/auth/sign-in.html", "text/html; charset=utf-8"),
    "/features/auth/sign-in.css": ("features/auth/sign-in.css", "text/css; charset=utf-8"),
    "/features/auth/senna-portrait.png": ("features/auth/senna-portrait.png", "image/png"),
    "/features/auth/signup-mist.png": ("features/auth/signup-mist.png", "image/png"),
    "/features/auth/sign-in.js": ("features/auth/sign-in.js", "text/javascript; charset=utf-8"),
    "/draft": ("index.html", "text/html; charset=utf-8"),
    "/draft.js": ("draft.js", "text/javascript; charset=utf-8"),
    "/": ("index.html", "text/html; charset=utf-8"),
    "/features/support-impact/scoring.js": ("features/support-impact/scoring.js", "text/javascript; charset=utf-8"),
    "/features/support-impact/breakdown.js": ("features/support-impact/breakdown.js", "text/javascript; charset=utf-8"),
    "/features/support-impact/support-impact.css": ("features/support-impact/support-impact.css", "text/css; charset=utf-8"),
    "/features/match-filters/match-filters.js": ("features/match-filters/match-filters.js", "text/javascript; charset=utf-8"),
    "/features/match-filters/team-composition.js": ("features/match-filters/team-composition.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance.js": ("features/performance/performance.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance-view.js": ("features/performance/performance-view.js", "text/javascript; charset=utf-8"),
    "/features/performance/performance.css": ("features/performance/performance.css", "text/css; charset=utf-8"),
    "/features/performance/icon-best-build-medal.png": ("features/performance/icon-best-build-medal.png", "image/png"),
    "/features/performance/ad-mist.png": ("features/performance/ad-mist.png", "image/png"),
    "/features/performance/defensive-ad-mist.png": ("features/performance/defensive-ad-mist.png", "image/png"),
    "/features/performance/defensive-healer-mist.png": ("features/performance/defensive-healer-mist.png", "image/png"),
    "/features/performance/healer-mist.png": ("features/performance/healer-mist.png", "image/png"),
    "/features/performance/hybrid-healer-mist.png": ("features/performance/hybrid-healer-mist.png", "image/png"),
    "/features/performance/hybrid-mist.png": ("features/performance/hybrid-mist.png", "image/png"),
    "/features/performance/lethality-mist.png": ("features/performance/lethality-mist.png", "image/png"),
    "/features/match-history/match-history.js": ("features/match-history/match-history.js", "text/javascript; charset=utf-8"),
    "/features/match-history/match-history.css": ("features/match-history/match-history.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/router.js": ("router.js", "text/javascript; charset=utf-8"),
    "/shared/league-ui.js": ("shared/league-ui.js", "text/javascript; charset=utf-8"),
    "/shared/league-items.js": ("shared/league-items.js", "text/javascript; charset=utf-8"),
    "/shared/league-ui.css": ("shared/league-ui.css", "text/css; charset=utf-8"),
    "/shared/site-header.js": ("shared/site-header.js", "text/javascript; charset=utf-8"),
    "/shared/site-header.css": ("shared/site-header.css", "text/css; charset=utf-8"),
    "/features/dashboard/dashboard.js": ("features/dashboard/dashboard.js", "text/javascript; charset=utf-8"),
    "/features/dashboard/dashboard.css": ("features/dashboard/dashboard.css", "text/css; charset=utf-8"),
    "/features/dashboard/update-icon-48.png": ("features/dashboard/update-icon-48.png", "image/png"),
    "/features/dashboard/rank-divider.png": ("features/dashboard/rank-divider.png", "image/png"),
    "/features/dashboard/rank-footer.png": ("features/dashboard/rank-footer.png", "image/png"),
    "/features/dashboard/rank-orbit.png": ("features/dashboard/rank-orbit.png", "image/png"),
    "/features/dashboard/insight-flourish.png": ("features/dashboard/insight-flourish.png", "image/png"),
    "/features/dashboard/insight-heading.png": ("features/dashboard/insight-heading.png", "image/png"),
    "/features/dashboard/insight-landscape.png": ("features/dashboard/insight-landscape.png", "image/png"),
    "/features/dashboard/insight-filter.png": ("features/dashboard/insight-filter.png", "image/png"),
    "/features/dashboard/insight-composition.png": ("features/dashboard/insight-composition.png", "image/png"),
    "/features/dashboard/insight-ally-composition.png": ("features/dashboard/insight-ally-composition.png", "image/png"),
    "/features/dashboard/insight-rank.png": ("features/dashboard/insight-rank.png", "image/png"),
    "/features/dashboard/insight-support.png": ("features/dashboard/insight-support.png", "image/png"),
    "/features/dashboard/insight-champion.png": ("features/dashboard/insight-champion.png", "image/png"),
    "/features/dashboard/insight-adc.png": ("features/dashboard/insight-adc.png", "image/png"),
    "/features/dashboard/insight-matches.png": ("features/dashboard/insight-matches.png", "image/png"),
    "/features/dashboard/insight-win-rate.png": ("features/dashboard/insight-win-rate.png", "image/png"),
    "/features/dashboard/insight-kda.png": ("features/dashboard/insight-kda.png", "image/png"),
    "/features/dashboard/insight-support-impact.png": ("features/dashboard/insight-support-impact.png", "image/png"),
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
        return sessions.read_token(self.headers.get("Cookie"))

    def account_context(self, requested):
        if not config.AUTH_ENABLED:
            return None, DEFAULT_ID if requested is None else requested
        owner = sessions.session_user(self.session_token())
        if owner is None:
            raise ApiError(401, "Sign in to Senna Lab.")
        return owner, sessions.select_account(owner, requested)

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
            if url.path == "/api/featured/sindrelolpro2345":
                self.send_json(200, match_routes.get_featured_sindre_matches())
                return
            if url.path == "/api/featured/sindrelolpro2345/rank":
                self.send_json(200, match_routes.get_featured_sindre_rank())
                return
            if url.path == "/api/featured/divine":
                snapshot = config.FEATURED_DIVINE_SNAPSHOT
                if snapshot is None or not snapshot.is_file():
                    raise ApiError(404, "This featured match history is not available yet.")
                matches = json.loads(snapshot.read_text(encoding="utf-8"))
                self.send_json(200, {"matches": matches, "count": len(matches), "hasMore": False})
                return
            if url.path == "/api/auth-options":
                self.send_json(200, {"signUp": config.AUTH_ENABLED and config.SIGN_UP_ENABLED})
                return
            if url.path == "/account" and not config.AUTH_ENABLED:
                raise ApiError(404, "Page not found.")
            protected_page = config.AUTH_ENABLED and url.path in ("/", "/draft", "/account")
            guest = protected_page and not sessions.session_user(self.session_token())
            draft_link = {"draftAllies", "draftEnemies"} & query.keys()
            guest_home = guest and url.path == "/" and not draft_link
            if guest and not guest_home:
                self.send_response(303)
                self.send_header("Location", "/sign-in")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path.startswith("/api/"):
                owner, account_id = self.account_context(query.get("account", [None])[0])
            if url.path in ("/api/account", "/api/account/imports"):
                if owner is None:
                    raise ApiError(404, "Page not found.")
                if url.path == "/api/account/imports":
                    self.send_json(200, {"imports": imports.active_imports(owner)})
                    return
                self.send_json(200, sessions.account_info(owner))
                return
            if url.path == "/" and draft_link:
                self.send_response(302)
                self.send_header("Location", f"/draft?{url.query}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path in ("/api/rank", "/api/setup", "/api/account-name", "/api/profile-icon", "/api/matches"):
                match_routes.handle_get(self, url.path, query, owner, account_id)
                return
            if url.path not in STATIC_FILES:
                raise ApiError(404, "Page not found.")
            page_path = "/sign-in" if guest_home else url.path
            file_name, content_type = STATIC_FILES[page_path]
            body = (FRONTEND / file_name).read_bytes()
            if page_path in ("/", "/draft", "/account"):
                pages = (FRONTEND / "draft.html").read_bytes()
                if config.AUTH_ENABLED:
                    pages += (FRONTEND / "features/account/account.html").read_bytes()
                body = body.replace(b"<!-- routed-pages -->", pages, 1)
            if page_path in ("/sign-in", "/sign-up") and config.AUTH_ENABLED and config.SIGN_UP_ENABLED:
                body = body.replace(b'data-email-options="off"', b'data-email-options="on"', 1)
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            if config.AUTH_ENABLED and content_type.startswith("text/html"):
                self.send_header("Cache-Control", "no-store")
            elif url.path in ("/hero-diamond.svg", "/hero-diamond-static.svg", "/hero-relic-cannon.png",
                              "/features/auth/senna-portrait.png", "/features/auth/signup-mist.png"):
                self.send_header("Cache-Control", "public, max-age=3600")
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
                        "/api/sign-up-complete", "/api/reset-complete", "/api/account/unfollow",
                        "/api/account/password"):
            auth_routes.handle_post(self, url.path)
            return
        match_routes.handle_post(self, url)
