"""Set up a local Riot account and import its ranked match history.

The dashboard polls import progress. The saved account lets it retry an
interrupted import and reuse the same player and region for future updates.
"""

import json
import logging
import threading
from urllib.parse import quote

from backend import config, riot_client

from . import sync


sync_lock = threading.Lock()
_progress = {"phase": "idle"}


def status():
    account = config.read_setup_account()
    managed_account = account.get("puuid") == config.PLAYER_PUUID
    ready = bool(config.PLAYER_PUUID and config.MATCH_DATABASE.is_file()
                 and (not managed_account or account.get("complete")))
    return {
        **_progress, "ready": ready, "configured": bool(config.PLAYER_PUUID),
        "keyConfigured": bool(config.API_KEY), "platform": config.PLAYER_PLATFORM,
        "platforms": list(riot_client.PLATFORM_TO_CLUSTER),
    }


def save_account(account):
    path = config.MATCH_DATABASE.with_name("match-atlas-account.json")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(account), encoding="utf-8")
    temporary.replace(path)


def run_import(riot_id, platform):
    global _progress
    try:
        if not config.PLAYER_PUUID:
            game_name, tag = (part.strip() for part in riot_id.split("#"))
            cluster = riot_client.get_region(platform)
            path = f"/riot/account/v1/accounts/by-riot-id/{quote(game_name, safe='')}/{quote(tag, safe='')}"
            result = riot_client.riot_get(cluster, path)
            puuid = result.get("puuid") if isinstance(result, dict) else None
            if not isinstance(puuid, str) or not puuid:
                raise riot_client.ApiError(502, "Riot did not return a player ID.")
        else:
            puuid = config.PLAYER_PUUID
        account = {"puuid": puuid, "platform": platform, "complete": False}
        save_account(account)
        config.use_setup_account(account)

        def report(checked, saved):
            global _progress
            _progress = {"phase": "importing", "checked": checked, "saved": saved}

        report(0, 0)
        sync.sync_matches(platform, backfill=True, on_progress=report)
        save_account({**account, "complete": True})
        _progress = {"phase": "complete"}
    except riot_client.ApiError as exc:
        message = "Riot could not find that account or match data. Check your Riot ID and region." if exc.status == 404 else str(exc)
        _progress = {"phase": "error", "error": message}
    except Exception:
        logging.exception("Initial match import failed")
        _progress = {"phase": "error", "error": "Import stopped. Try again to continue with your saved matches."}
    finally:
        sync_lock.release()


def start(riot_id, platform):
    global _progress
    if not sync_lock.acquire(blocking=False):
        raise riot_client.ApiError(409, "A match import or update is already running.")
    try:
        current = status()
        if current["ready"]:
            raise riot_client.ApiError(409, "This dashboard already has a configured database.")
        if not config.API_KEY:
            raise riot_client.ApiError(503, "Set RIOT_API_KEY in .env and restart the server.")
        if config.PLAYER_PUUID:
            platform = config.PLAYER_PLATFORM
        else:
            if config.MATCH_DATABASE.is_file():
                raise riot_client.ApiError(409, "An existing database needs its original RIOT_PLAYER_PUUID in .env.")
            if not isinstance(riot_id, str) or len(riot_id) > 100 or riot_id.count("#") != 1 or not all(
                part.strip() for part in riot_id.split("#")
            ):
                raise riot_client.ApiError(400, "Enter your Riot ID as GameName#TagLine.")
            if not isinstance(platform, str):
                raise riot_client.ApiError(400, "Choose a server region.")
            riot_client.get_region(platform)
        _progress = {"phase": "starting"}
        threading.Thread(target=run_import, args=(riot_id, platform), daemon=True).start()
    except Exception:
        sync_lock.release()
        raise
