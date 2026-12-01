"""Match Atlas: dependency-free Python backend for Riot Match-V5.

Start with: python server.py
Serves the existing HTML/CSS/JS frontend plus GET /api/matches.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import time
from contextlib import closing
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
MATCH_DATABASE = ROOT / "matches.sqlite3"
HOST = "127.0.0.1"  # Local use only: never publish a development key through this server.
REQUEST_DELAY_SECONDS = 1.3
SEASON_START = int(datetime(2026, 7, 29, 10, tzinfo=timezone.utc).timestamp())
SOLO_QUEUE = 420
TARGET_CHAMPION = "Senna"
SUPPORT_POSITION = "UTILITY"

PLATFORM_TO_CLUSTER = {
    "EUW1": "europe", "EUN1": "europe", "TR1": "europe", "RU": "europe", "ME1": "europe",
    "NA1": "americas", "BR1": "americas", "LA1": "americas", "LA2": "americas",
    "KR": "asia", "JP1": "asia",
    "OC1": "sea", "PH2": "sea", "SG2": "sea", "TH2": "sea", "TW2": "sea", "VN2": "sea",
}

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


def load_env_file(path: Path = ROOT / ".env") -> None:
    """Read simple KEY=VALUE lines without requiring python-dotenv."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:]
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        os.environ.setdefault(key, value)


load_env_file()
API_KEY = os.environ.get("RIOT_API_KEY", "").strip()
PLAYER_PUUID = os.environ.get("RIOT_PLAYER_PUUID", "").strip()
PLAYER_PUUID_ALIASES = tuple(filter(None, (
    PLAYER_PUUID, os.environ.get("RIOT_LEGACY_PLAYER_PUUID", "").strip(),
)))
PORT = int(os.environ.get("PORT", "3000"))

_pacing_lock = threading.Lock()
_next_request_at = 0.0


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def get_region(platform: str) -> str:
    try:
        return PLATFORM_TO_CLUSTER[platform]
    except KeyError as exc:
        raise ApiError(400, "Unsupported server region.") from exc


def get_start_time(value: str) -> int:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ApiError(400, "Choose a valid starting date.")
    try:
        day = date.fromisoformat(value)
    except ValueError as exc:
        raise ApiError(400, "Choose a valid starting date.") from exc
    return int(datetime(day.year, day.month, day.day, tzinfo=timezone.utc).timestamp())


def pace_request() -> None:
    """Globally space upstream requests, including concurrent browser requests."""
    global _next_request_at
    with _pacing_lock:
        wait = max(0.0, _next_request_at - time.monotonic())
        if wait:
            time.sleep(wait)
        _next_request_at = time.monotonic() + REQUEST_DELAY_SECONDS


def riot_get(cluster: str, endpoint: str, params: dict | None = None):
    url = f"https://{cluster}.api.riotgames.com{endpoint}"
    if params:
        filtered = {key: value for key, value in params.items() if value is not None and value != ""}
        if filtered:
            url += "?" + urlencode(filtered)

    for attempt in range(4):
        pace_request()
        request = Request(url, headers={
            "X-Riot-Token": API_KEY,
            "Accept": "application/json",
            "User-Agent": "MatchAtlas/1.0",
        })
        try:
            with urlopen(request, timeout=18) as response:
                try:
                    return json.load(response)
                except (ValueError, UnicodeDecodeError) as exc:
                    raise ApiError(502, "Riot returned invalid match data.") from exc
        except HTTPError as exc:
            status = exc.code
            if status == 429 and attempt < 3:
                retry_after = exc.headers.get("Retry-After", "")
                try:
                    delay = max(0.0, float(retry_after)) + 0.25
                except (ValueError, TypeError):
                    delay = 8.0 * (attempt + 1)
                time.sleep(min(120.0, delay))
                continue
            if status >= 500 and attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            if status in (401, 403):
                raise ApiError(502, "Riot rejected the API key. Renew it in the Riot Developer Portal and restart the server.") from exc
            if status == 404:
                raise ApiError(404, "Riot could not find the requested match data. Check the game server.") from exc
            if status == 429:
                raise ApiError(429, "Riot rate limit reached. Please try again later.") from exc
            raise ApiError(502, f"Riot API returned HTTP {status}.") from exc
        except (URLError, TimeoutError, OSError) as exc:
            if attempt < 2:
                time.sleep(1.8 * (attempt + 1))
                continue
            raise ApiError(502, "Cannot reach Riot right now. Check your connection and try again.") from exc
    raise ApiError(502, "Riot is temporarily unavailable.")


def save_match_payload(database, cluster: str, match_id: str, details: dict) -> None:
    database.execute(
        "INSERT OR IGNORE INTO matches VALUES (?, ?, ?)",
        (cluster, match_id, json.dumps(details, ensure_ascii=False)),
    )


def get_match_details(cluster: str, match_id: str, *, archive: bool = True) -> dict:
    with closing(sqlite3.connect(MATCH_DATABASE)) as database:
        database.execute(
            "CREATE TABLE IF NOT EXISTS matches ("
            "cluster TEXT, match_id TEXT, payload TEXT NOT NULL, "
            "PRIMARY KEY (cluster, match_id))"
        )
        cached = database.execute(
            "SELECT payload FROM matches WHERE cluster = ? AND match_id = ?",
            (cluster, match_id),
        ).fetchone()
        if cached is not None:
            return json.loads(cached[0])

        details = riot_get(cluster, f"/lol/match/v5/matches/{quote(match_id, safe='')}")
        if not isinstance(details, dict) or not isinstance(details.get("info"), dict):
            raise ApiError(502, "Riot returned invalid match details.")
        if archive:
            with database:
                save_match_payload(database, cluster, match_id, details)
        return details


def adc_champions(participants, player):
    team_id = player.get("teamId")
    if team_id not in (100, 200):
        return {"allyAdc": None, "opponentAdc": None}

    def adc_on_team(team):
        teammates = [p for p in participants if p is not player and p.get("teamId") == team]
        candidates = [p for p in teammates if p.get("teamPosition") == "BOTTOM"]
        if not candidates:
            candidates = [p for p in teammates
                          if not p.get("teamPosition") and p.get("individualPosition") == "BOTTOM"]
        return candidates[0].get("championName") if len(candidates) == 1 else None

    return {"allyAdc": adc_on_team(team_id), "opponentAdc": adc_on_team(300 - team_id)}


def team_kills(participants, team_id):
    if team_id not in (100, 200):
        return None
    kills = [p.get("kills") for p in participants if p.get("teamId") == team_id]
    return sum(kills) if len(kills) == 5 and all(isinstance(k, int) for k in kills) else None


def teammate_sustain(player):
    return {
        "allyHealing": player.get("totalHealsOnTeammates"),
        "allyShielding": player.get("totalDamageShieldedOnTeammates"),
    }


def epic_monster_participation(player, teams):
    if len(teams) != 2:
        return None
    challenges = player.get("challenges") or {}
    objectives_and_fields = (
        ("dragon", "dragonTakedowns"),
        ("baron", "baronTakedowns"),
        ("riftHerald", "riftHeraldTakedowns"),
    )
    total = participating = 0
    for objective, field in objectives_and_fields:
        counts = [
            ((team.get("objectives") or {}).get(objective) or {}).get("kills")
            for team in teams
        ]
        if any(count is None for count in counts):
            return None
        kills = sum(counts)
        if kills:
            takedowns = challenges.get(field)
            if takedowns is None:
                return None
            total += kills
            participating += takedowns
    return 100 * participating / total if total else None


def support_contributions(player, teams):
    return {
        "allySaves": (player.get("challenges") or {}).get("saveAllyFromDeath"),
        "crowdControlSeconds": player.get("timeCCingOthers"),
        "timeDeadSeconds": player.get("totalTimeSpentDead"),
        "immobilizeAndKillWithAlly": (player.get("challenges") or {}).get("immobilizeAndKillWithAlly"),
        "turretDamage": player.get("damageDealtToTurrets"),
        "epicMonsterMatchParticipation": epic_monster_participation(player, teams),
        "experience": player.get("champExperience"),
        "damageMitigated": player.get("damageSelfMitigated"),
        "epicMonsterDamage": player.get("damageDealtToEpicMonsters"),
        "soloKills": (player.get("challenges") or {}).get("soloKills"),
    }


def opposing_support(participants, team_id):
    if team_id not in (100, 200):
        return None
    supports = [p for p in participants if p.get("teamId") == 300 - team_id
                and p.get("teamPosition") == SUPPORT_POSITION]
    return supports[0] if len(supports) == 1 else None


def matchup_summary(participants, player, teams):
    team_id = player.get("teamId")
    allies = []
    enemies = []
    enemies_by_role = {}
    for participant in participants:
        champion = participant.get("championName")
        if not champion or participant is player:
            continue
        if participant.get("teamId") == team_id:
            allies.append(champion)
        elif team_id in (100, 200) and participant.get("teamId") == 300 - team_id:
            enemies.append(champion)
            role = participant.get("teamPosition") or participant.get("individualPosition")
            if role:
                enemies_by_role.setdefault(role, []).append(champion)

    enemy = opposing_support(participants, team_id)
    enemy_stats = None
    if enemy:
        enemy_stats = {
            "champion": enemy.get("championName"),
            "kills": enemy.get("kills"),
            "deaths": enemy.get("deaths"),
            "assists": enemy.get("assists"),
            "vision": enemy.get("visionScore"),
            "damage": enemy.get("totalDamageDealtToChampions"),
            "gold": enemy.get("goldEarned"),
            "teamKills": team_kills(participants, enemy.get("teamId")),
            **teammate_sustain(enemy),
            **support_contributions(enemy, teams),
        }
    return {
        "allyChampions": allies,
        "enemyChampions": enemies,
        "enemyChampionsByRole": enemies_by_role,
        "enemySupportStats": enemy_stats,
    }


def summarize_match(match: dict, puuid: str) -> dict | None:
    info = match.get("info") or {}
    participants = info.get("participants") or []
    player_ids = PLAYER_PUUID_ALIASES if puuid == PLAYER_PUUID else (puuid,)
    player = next((p for p in participants if p.get("puuid") in player_ids), None)
    if player is None:
        return None
    team_id = player.get("teamId")
    enemy_support = opposing_support(participants, team_id)
    return {
        **matchup_summary(participants, player, info.get("teams") or []),
        **adc_champions(participants, player),
        **teammate_sustain(player),
        **support_contributions(player, info.get("teams") or []),
        "teamKills": team_kills(participants, team_id),
        "perks": player.get("perks"),
        "gameVersion": info.get("gameVersion"),
        "individualPosition": player.get("individualPosition") or None,
        "teamPosition": player.get("teamPosition") or None,
        "position": player.get("teamPosition") or player.get("individualPosition") or None,
        "opposingSupport": enemy_support.get("championName") if enemy_support else None,
        "items": [player.get(f"item{slot}") or 0 for slot in range(7)],
        "matchId": (match.get("metadata") or {}).get("matchId") or str(info.get("gameId") or ""),
        "champion": player.get("championName") or "Unknown",
        "win": bool(player.get("win")),
        "kills": player.get("kills") or 0,
        "deaths": player.get("deaths") or 0,
        "assists": player.get("assists") or 0,
        "cs": (player.get("totalMinionsKilled") or 0) + (player.get("neutralMinionsKilled") or 0),
        "damage": player.get("totalDamageDealtToChampions") or 0,
        "vision": player.get("visionScore") or 0,
        "gold": player.get("goldEarned") or 0,
        "queueId": info.get("queueId") or 0,
        "mode": info.get("gameMode") or "Unknown",
        "duration": info.get("gameDuration") or 0,
        "timestamp": info.get("gameStartTimestamp") or info.get("gameCreation") or 0,
    }


def prepare_match_summaries(database):
    database.execute("""
        CREATE TABLE IF NOT EXISTS match_summaries (
            platform TEXT NOT NULL,
            match_id TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            queue INTEGER NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (platform, match_id)
        )
    """)
    database.execute("""
        CREATE INDEX IF NOT EXISTS match_summaries_by_date
        ON match_summaries (platform, timestamp DESC, match_id DESC)
    """)


def upgrade_match_summaries(database, platform, cluster):
    missing_fields = """
        json_type(summary.payload, '$.enemyChampionsByRole') IS NULL
        OR json_type(summary.payload, '$.teamPosition') IS NULL
        OR json_type(summary.payload, '$.allyHealing') IS NULL
        OR json_type(summary.payload, '$.allyShielding') IS NULL
    """
    candidates = f"""
        FROM match_summaries AS summary
        WHERE summary.platform = ? AND ({missing_fields})
          AND EXISTS (
            SELECT 1 FROM matches AS archive
            WHERE archive.cluster = ? AND archive.match_id = summary.match_id
          )
    """
    if database.execute(f"SELECT 1 {candidates} LIMIT 1", (platform, cluster)).fetchone() is None:
        return

    # Take the write lock before reading summaries so concurrent sync updates survive.
    with database:
        database.execute("BEGIN IMMEDIATE")
        rows = database.execute(
            f"""SELECT summary.match_id, summary.payload,
                (SELECT payload FROM matches WHERE cluster = ? AND match_id = summary.match_id)
                {candidates}""",
            (cluster, platform, cluster),
        ).fetchall()
        for match_id, saved, raw in rows:
            summary = summarize_match(json.loads(raw), PLAYER_PUUID)
            if summary is None:
                continue
            match = {**json.loads(saved), **summary, "matchId": match_id}
            database.execute(
                "UPDATE match_summaries SET payload = ? WHERE platform = ? AND match_id = ?",
                (json.dumps(match), platform, match_id),
            )


def get_saved_matches(query: dict[str, list[str]]) -> dict:
    platform = query.get("platform", ["EUW1"])[0].strip().upper()
    cluster = get_region(platform)
    from_date = query.get("from", [""])[0].strip()
    start_time = max(get_start_time(from_date), SEASON_START) if from_date else SEASON_START
    start_value = query.get("start", ["0"])[0]
    if not re.fullmatch(r"[0-9]{1,9}", start_value):
        raise ApiError(400, "Invalid pagination offset.")
    start = int(start_value)
    queue = query.get("queue", [""])[0]
    if queue and queue not in ("420", "440", "400", "450"):
        raise ApiError(400, "Unsupported queue filter.")

    rows = []
    page_size = None if query.get("all") == ["1"] else 100
    if MATCH_DATABASE.is_file() and (not queue or int(queue) == SOLO_QUEUE):
        with closing(sqlite3.connect(MATCH_DATABASE.as_uri() + "?mode=rw", uri=True)) as database:
            tables = {name for (name,) in database.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )}
            if "match_summaries" in tables:
                if "matches" in tables:
                    upgrade_match_summaries(database, platform, cluster)
                rows = database.execute(
                    """
                    SELECT payload FROM match_summaries
                    WHERE platform = ? AND timestamp >= ? AND queue = ?
                      AND json_extract(payload, '$.champion') = ?
                      AND COALESCE(NULLIF(json_extract(payload, '$.teamPosition'), ''),
                                   NULLIF(json_extract(payload, '$.individualPosition'), ''),
                                   json_extract(payload, '$.position')) = ?
                    ORDER BY timestamp DESC, match_id DESC LIMIT ? OFFSET ?
                    """,
                    (platform, start_time * 1000, SOLO_QUEUE, TARGET_CHAMPION,
                     SUPPORT_POSITION, -1 if page_size is None else page_size + 1, start),
                ).fetchall()
    matches = [json.loads(payload) for (payload,) in rows[:page_size]]
    return {
        "platform": platform, "matches": matches, "count": len(matches),
        "nextStart": start + len(matches), "hasMore": page_size is not None and len(rows) > page_size,
    }


def get_solo_rank(puuid: str | None = None, platform: str = "EUW1") -> dict:
    if not API_KEY:
        raise ApiError(503, "Riot API key is not configured.")
    if puuid is None:
        puuid = PLAYER_PUUID
    if not puuid:
        raise ApiError(503, "Set RIOT_PLAYER_PUUID in .env to load your rank.")
    entries = riot_get(platform.lower(), f"/lol/league/v4/entries/by-puuid/{quote(puuid, safe='')}")
    if not isinstance(entries, list):
        raise ApiError(502, "Riot returned invalid rank data.")
    entry = next((entry for entry in entries if isinstance(entry, dict)
                  and entry.get("queueType") == "RANKED_SOLO_5x5"), None)
    if entry is None:
        return {"ranked": False}
    tier, division, lp = entry.get("tier"), entry.get("rank"), entry.get("leaguePoints")
    if not isinstance(tier, str) or not isinstance(division, str) or type(lp) is not int:
        raise ApiError(502, "Riot returned incomplete rank data.")
    return {"ranked": True, "tier": tier, "division": division, "lp": lp}


_refresh_lock = threading.Lock()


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
            if url.path == "/" and {"draftAllies", "draftEnemies"} & parse_qs(
                url.query, keep_blank_values=True
            ).keys():
                self.send_response(302)
                self.send_header("Location", f"/draft?{url.query}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if url.path == "/api/rank":
                self.send_json(200, get_solo_rank())
                return
            if url.path == "/api/matches":
                query = parse_qs(url.query, keep_blank_values=True)
                self.send_json(200, get_saved_matches(query))
                return
            if url.path not in STATIC_FILES:
                raise ApiError(404, "Page not found.")
            file_name, content_type = STATIC_FILES[url.path]
            body = (PUBLIC / file_name).read_bytes()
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
        if self.path != "/api/matches/refresh":
            self.send_json(405, {"error": "This route does not support POST."})
            return
        if self.headers.get("X-Match-Atlas") != "refresh":
            self.send_json(403, {"error": "Use the Update button to start a refresh."})
            return
        if not _refresh_lock.acquire(blocking=False):
            self.send_json(409, {"error": "A match update is already in progress."})
            return
        try:
            import sync_matches

            try:
                counts = sync_matches.sync_matches("EUW1", backfill=False)
            except sync_matches.server.ApiError as exc:
                self.send_json(exc.status, {"error": str(exc)})
                return
            except (OSError, ValueError, sqlite3.Error):
                self.send_json(502, {"error": "Match update interrupted. Any matches already saved are still in SQLite."})
                return
            self.send_json(200, counts)
        finally:
            _refresh_lock.release()


def run() -> None:
    with ThreadingHTTPServer((HOST, PORT), MatchAtlasHandler) as server:
        print(f"Match Atlas available at http://{HOST}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopping Match Atlas.")


if __name__ == "__main__":
    run()
