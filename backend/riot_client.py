"""Route Riot requests, enforce pacing, and read Solo/Duo rank."""

import json
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from . import config


PLATFORM_TO_CLUSTER = {
    "EUW1": "europe", "EUN1": "europe", "TR1": "europe", "RU": "europe", "ME1": "europe",
    "NA1": "americas", "BR1": "americas", "LA1": "americas", "LA2": "americas",
    "KR": "asia", "JP1": "asia",
    "OC1": "sea", "PH2": "sea", "SG2": "sea", "TH2": "sea", "TW2": "sea", "VN2": "sea",
}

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


def pace_request() -> None:
    """Globally space upstream requests, including concurrent browser requests."""
    global _next_request_at
    with _pacing_lock:
        wait = max(0.0, _next_request_at - time.monotonic())
        if wait:
            time.sleep(wait)
        _next_request_at = time.monotonic() + config.REQUEST_DELAY_SECONDS


def riot_get(cluster: str, endpoint: str, params: dict | None = None):
    url = f"https://{cluster}.api.riotgames.com{endpoint}"
    if params:
        filtered = {key: value for key, value in params.items() if value is not None and value != ""}
        if filtered:
            url += "?" + urlencode(filtered)

    for attempt in range(4):
        pace_request()
        request = Request(url, headers={
            "X-Riot-Token": config.API_KEY,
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


def get_solo_rank(puuid: str | None = None, platform: str = "EUW1") -> dict:
    if not config.API_KEY:
        raise ApiError(503, "Riot API key is not configured.")
    if puuid is None:
        puuid = config.PLAYER_PUUID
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
