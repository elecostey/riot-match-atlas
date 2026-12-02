"""
Validate startup settings and run the HTTP server.
Start it with python -m backend.server. Request handling lives in routes.
"""

from http.server import ThreadingHTTPServer

from backend import config
from backend.auth import email_challenges, sessions
from backend.routes.handler import MatchAtlasHandler


def run() -> None:
    if config.SIGN_UP_ENABLED:
        email_challenges.validate_config()
    if config.AUTH_ENABLED:
        sessions.initialize()
    with ThreadingHTTPServer((config.HOST, config.PORT), MatchAtlasHandler) as server:
        print(f"Senna Lab available at http://{config.HOST}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopping Senna Lab.")


if __name__ == "__main__":
    run()
