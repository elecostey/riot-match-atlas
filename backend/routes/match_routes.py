"""
Read saved match pages, account status and Solo/Duo rank for the dashboard.
Start imports and updates through the matches feature.
"""

import re
import time
from datetime import date, datetime, timezone
from functools import lru_cache
from urllib.parse import parse_qs

from backend import config
from backend.errors import ApiError
from backend.features.matches import account_registry, imports, repository
from backend.infrastructure import riot_client
from backend.infrastructure.postgres import StorageError


def get_start_time(value: str) -> int:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ApiError(400, "Choose a valid starting date.")
    try:
        day = date.fromisoformat(value)
    except ValueError as exc:
        raise ApiError(400, "Choose a valid starting date.") from exc
    return int(datetime(day.year, day.month, day.day, tzinfo=timezone.utc).timestamp())


def get_saved_matches(query: dict[str, list[str]]) -> dict:
    account = imports.get_account(query.get("account", [imports.DEFAULT_ID])[0])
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


def get_featured_sindre_account():
    """Resolve the featured profile without accepting a guest-supplied ID."""
    for entry in account_registry.list_accounts():
        if entry["platform"] == "EUW1" and entry["name"].casefold() == "sindrelolpro2345#euw":
            return account_registry.get_account(entry["id"])
    raise ApiError(404, "This featured match history is not available yet.")


def get_featured_sindre_matches():
    account = get_featured_sindre_account()
    start_time = config.active_ranked_season()[1]
    rows = repository.read_match_page("EUW1", "europe", start_time, 0, None, account=account)
    matches = [row for row in rows if not row.get("remake")]
    if not matches:
        raise ApiError(404, "This featured match history is not available yet.")
    return {"matches": matches, "count": len(matches), "hasMore": False}


@lru_cache(maxsize=4)
def featured_sindre_rank(puuid, platform, _hour):
    return riot_client.get_solo_rank(puuid, platform)


def get_featured_sindre_rank():
    account = get_featured_sindre_account()
    return featured_sindre_rank(account.puuid, account.platform, int(time.monotonic() // 3600))


def handle_get(request, path, query, owner, account_id):
    if path == "/api/profile-icon":
        if account_id is None:
            raise ApiError(404, "Account not found.")
        account = imports.get_account(account_id)
        request.send_json(200, {
            "profileIconId": riot_client.get_profile_icon(account.puuid, account.platform),
        })
        return
    if path == "/api/rank":
        if account_id is None:
            raise ApiError(404, "Account not found.")
        account = imports.get_account(account_id)
        request.send_json(200, riot_client.get_solo_rank(account.puuid, account.platform))
        return
    if path == "/api/setup":
        request.send_json(200, imports.status(account_id, owner=owner))
        return
    if path == "/api/account-name":
        request.send_json(200, imports.lookup_name(account_id, owner=owner))
        return
    if path == "/api/matches":
        current = imports.status(account_id, owner=owner)
        if account_id is None:
            request.send_json(200, {"matches": [], "count": 0, "hasMore": False, "setup": current})
            return
        request.send_json(200, {**get_saved_matches({**query, "account": [account_id]}), "setup": current})
        return


def handle_post(request, url):
    if url.path == "/api/setup":
        start_import(request)
        return
    if url.path != "/api/matches/refresh":
        request.send_json(405, {"error": "This route does not support POST."})
        return
    try:
        if request.headers.get("X-Match-Atlas") != "refresh":
            raise ApiError(403, "Use the Update button to start an update.")
        owner, account_id = request.account_context(parse_qs(url.query).get("account", [None])[0])
        imports.start_update(account_id, owner=owner)
        request.send_json(202, imports.status(account_id, owner=owner))
    except ApiError as exc:
        request.send_json(exc.status, {"error": str(exc)})
    except StorageError:
        request.send_json(503, {"error": "The account database is unavailable."})


def start_import(request):
    try:
        if request.headers.get("X-Match-Atlas") != "setup":
            raise ApiError(403, "Use the dashboard to start the import.")
        body = request.read_json()
        owner, requested = request.account_context(body.get("account"))
        account_id = imports.start(body.get("riotId"), body.get("platform"),
                                 requested, add=body.get("add") is True, owner=owner)
        request.send_json(202, imports.status(account_id, owner=owner))
    except ApiError as exc:
        request.send_json(exc.status, {"error": str(exc)})
    except StorageError:
        request.send_json(503, {"error": "The account database is unavailable."})
