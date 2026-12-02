"""Register Riot accounts, keep their SQLite files separate, and import matches.

Dashboard requests select accounts by local ID. Import workers keep the account
they started with, even when the dashboard switches to another account.
"""

import json
import logging
import re
import threading
from urllib.parse import quote
from uuid import uuid4

from backend import config, riot_client

from . import repository, sync


DEFAULT_ID = "default"
sync_lock = threading.Lock()
_progress = {}


def database_path(account_id):
    if account_id == DEFAULT_ID:
        return config.MATCH_DATABASE
    if not isinstance(account_id, str) or not re.fullmatch(r"[a-f0-9]{32}", account_id):
        raise riot_client.ApiError(404, "Account not found.")
    return config.MATCH_DATABASE.parent / "accounts" / account_id / "matches.sqlite3"


def metadata_path(account_id):
    return database_path(account_id).with_name("match-atlas-account.json")


def read_account(account_id):
    path = metadata_path(account_id)
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def get_account(account_id=DEFAULT_ID):
    if account_id == DEFAULT_ID:
        return config.default_account()
    saved = read_account(account_id)
    if not saved:
        raise riot_client.ApiError(404, "Account not found.")
    return config.MatchAccount(saved["puuid"], (saved["puuid"],), saved["platform"], database_path(account_id))


def save_account(account_id, account):
    path = metadata_path(account_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(account), encoding="utf-8")
    temporary.replace(path)


def list_accounts():
    accounts = []
    default = get_account()
    if default.puuid:
        saved = read_account(DEFAULT_ID)
        name = saved.get("name") if saved.get("puuid") == default.puuid else None
        accounts.append({"id": DEFAULT_ID, "name": name or "Existing account", "platform": default.platform})
    root = config.MATCH_DATABASE.parent / "accounts"
    for path in sorted(root.glob("*/match-atlas-account.json")):
        account_id = path.parent.name
        if not re.fullmatch(r"[a-f0-9]{32}", account_id):
            continue
        saved = read_account(account_id)
        accounts.append({"id": account_id, "name": saved["name"], "platform": saved["platform"]})
    return accounts


def status(account_id=DEFAULT_ID):
    account = get_account(account_id)
    saved = read_account(account_id)
    managed = saved.get("puuid") == account.puuid
    ready = bool(account.puuid and (not managed or saved.get("complete"))
                 and repository.database_exists(account))
    return {
        **_progress.get(account_id, {"phase": "idle"}),
        "accountId": account_id, "accounts": list_accounts(),
        "nameLookupNeeded": ready and account_id == DEFAULT_ID and not (managed and saved.get("name")),
        "ready": ready, "configured": bool(account.puuid), "keyConfigured": bool(config.API_KEY),
        "platform": account.platform, "platforms": list(riot_client.PLATFORM_TO_CLUSTER),
    }


def lookup_name(account_id):
    current = status(account_id)
    if not current["nameLookupNeeded"] or not config.API_KEY:
        return current
    if not sync_lock.acquire(blocking=False):
        return current
    try:
        account = get_account(account_id)
        path = f"/riot/account/v1/accounts/by-puuid/{quote(account.puuid, safe='')}"
        result = riot_client.riot_get(riot_client.get_region(account.platform), path)
        if isinstance(result, dict) and result.get("gameName") and result.get("tagLine"):
            save_account(account_id, {"puuid": account.puuid, "platform": account.platform,
                                      "name": f'{result["gameName"]}#{result["tagLine"]}', "complete": True})
        return status(account_id)
    finally:
        sync_lock.release()


def run_import(account_id, account, saved):
    def report(checked, count):
        _progress[account_id] = {"phase": "importing", "checked": checked, "saved": count}

    try:
        report(0, 0)
        sync.sync_matches(account.platform, backfill=True, on_progress=report, account=account)
        save_account(account_id, {**saved, "complete": True})
        _progress[account_id] = {**_progress[account_id], "phase": "complete"}
    except riot_client.ApiError as exc:
        _progress[account_id] = {"phase": "error", "error": str(exc)}
    except Exception:
        logging.exception("Initial match import failed")
        _progress[account_id] = {"phase": "error", "error": "Import stopped. Try again to continue with your saved matches."}
    finally:
        sync_lock.release()


def resolve_riot_id(riot_id, platform):
    if not isinstance(riot_id, str) or len(riot_id) > 100 or riot_id.count("#") != 1:
        raise riot_client.ApiError(400, "Enter your Riot ID as GameName#TagLine.")
    game_name, tag = (part.strip() for part in riot_id.split("#"))
    if not game_name or not tag:
        raise riot_client.ApiError(400, "Enter your Riot ID as GameName#TagLine.")
    if not isinstance(platform, str):
        raise riot_client.ApiError(400, "Choose a server region.")
    cluster = riot_client.get_region(platform)
    path = f"/riot/account/v1/accounts/by-riot-id/{quote(game_name, safe='')}/{quote(tag, safe='')}"
    try:
        result = riot_client.riot_get(cluster, path)
    except riot_client.ApiError as exc:
        if exc.status == 404:
            raise riot_client.ApiError(404, "Riot could not find that account. Check your Riot ID and region.") from exc
        raise
    puuid = result.get("puuid") if isinstance(result, dict) else None
    if not isinstance(puuid, str) or not puuid:
        raise riot_client.ApiError(502, "Riot did not return a player ID.")
    return {"puuid": puuid, "platform": platform,
            "name": f'{result.get("gameName") or game_name}#{result.get("tagLine") or tag}'}


def start(riot_id, platform, account_id=DEFAULT_ID, *, add=False):
    if not sync_lock.acquire(blocking=False):
        raise riot_client.ApiError(409, "A match import or update is already running.")
    try:
        if not config.API_KEY:
            raise riot_client.ApiError(503, "Set RIOT_API_KEY in .env and restart the server.")
        account = get_account(account_id)
        if not add and status(account_id)["ready"]:
            raise riot_client.ApiError(409, "This account already has an imported database.")
        if add or not account.puuid:
            if not add and repository.database_exists(account):
                raise riot_client.ApiError(409, "An existing database needs its original RIOT_PLAYER_PUUID in .env.")
            saved = resolve_riot_id(riot_id, platform)
            for entry in list_accounts():
                existing = get_account(entry["id"])
                if saved["puuid"] in existing.aliases or saved["puuid"] == existing.puuid:
                    raise riot_client.ApiError(409, "This Riot account is already listed.")
            if add:
                account_id = uuid4().hex
            account = config.MatchAccount(saved["puuid"], (saved["puuid"],), platform, database_path(account_id))
        else:
            saved = {"puuid": account.puuid, "platform": account.platform, **read_account(account_id)}
        saved["complete"] = False
        save_account(account_id, saved)
        _progress[account_id] = {"phase": "starting"}
        threading.Thread(target=run_import, args=(account_id, account, saved), daemon=True).start()
        return account_id
    except Exception:
        sync_lock.release()
        raise
