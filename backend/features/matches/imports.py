"""Look up Riot accounts and run or resume their initial match import.

The account registry saves account details and import completion. Each worker
keeps its selected account even if the dashboard switches to another account.
"""

import logging
import threading
import time
from urllib.parse import quote
from uuid import uuid4

from backend import config
from backend.infrastructure import riot_client

from . import account_registry, repository, sync
from .account_registry import DEFAULT_ID, get_account, list_accounts


sync_lock = threading.Lock()
_progress = {}


def active_imports(owner):
    """Return active and resumable imports for profiles this account follows."""
    jobs = []
    for profile in list_accounts(owner=owner):
        progress = _progress.get(profile["id"], {})
        if (progress.get("phase") in ("starting", "importing")
                and not progress.get("update")
                and progress.get("follow_owner", owner) == owner):
            jobs.append({
                **profile, "phase": "importing", "checked": progress.get("checked", 0),
                "saved": progress.get("saved", 0),
            })
        else:
            saved = account_registry.read_account(profile["id"])
            if saved.get("puuid") and not saved.get("complete"):
                jobs.append({**profile, "phase": "interrupted"})
    return jobs


def status(account_id=DEFAULT_ID, *, owner=None):
    if owner is not None and account_id is None:
        return {
            "phase": "idle", "accountId": DEFAULT_ID, "accounts": [], "authenticated": True,
            "ready": False, "configured": False, "keyConfigured": bool(config.API_KEY),
            "platform": config.PLAYER_PLATFORM, "platforms": list(riot_client.PLATFORM_TO_CLUSTER),
        }
    saved = account_registry.read_account(account_id)
    account = get_account(account_id, saved=saved)
    managed = saved.get("puuid") == account.puuid
    ready = bool(account.puuid and (not managed or saved.get("complete"))
                 and repository.database_exists(account))
    progress = dict(_progress.get(account_id, {"phase": "idle"}))
    follow_owner = progress.pop("follow_owner", None)
    if follow_owner is not None:
        if follow_owner != owner:
            progress = {"phase": "idle"}
        elif progress["phase"] in ("starting", "importing"):
            ready = False
            progress["checkingLatest"] = True
        elif progress["phase"] == "error" and ready:
            progress["update"] = True
    return {
        **progress,
        "accountId": account_id, "accounts": list_accounts(owner=owner),
        "authenticated": owner is not None,
        "nameLookupNeeded": ready and account_id == DEFAULT_ID and not (managed and saved.get("name")),
        "ready": ready, "configured": bool(account.puuid), "keyConfigured": bool(config.API_KEY),
        "lastUpdatedAt": saved.get("last_updated_at"),
        "platform": account.platform, "platforms": list(riot_client.PLATFORM_TO_CLUSTER),
    }


def lookup_name(account_id, *, owner=None):
    current = status(account_id, owner=owner)
    if not current["nameLookupNeeded"] or not config.API_KEY:
        return current
    if not sync_lock.acquire(blocking=False):
        return current
    try:
        account = get_account(account_id)
        path = f"/riot/account/v1/accounts/by-puuid/{quote(account.puuid, safe='')}"
        result = riot_client.riot_get(riot_client.get_account_region(account.platform), path)
        if isinstance(result, dict) and result.get("gameName") and result.get("tagLine"):
            account_registry.save_account(account_id, {
                **account_registry.read_account(account_id),
                "puuid": account.puuid, "platform": account.platform,
                "name": f'{result["gameName"]}#{result["tagLine"]}', "complete": True,
            }, aliases=account.aliases)
        return status(account_id, owner=owner)
    finally:
        sync_lock.release()


def run_import(account_id, account, saved=None):
    def report(checked, count):
        _progress[account_id] = {**_progress[account_id], "phase": "importing", "checked": checked, "saved": count}

    try:
        report(0, 0)
        options = {"adaptive": True} if saved is None else {}
        counts = sync.sync_matches(account.platform, backfill=saved is not None, on_progress=report, account=account, **options)
        if saved is not None:
            account_registry.save_account(account_id, {**saved, "complete": True}, aliases=account.aliases)
        account_registry.record_match_update(account_id, int(time.time()))
        _progress[account_id] = {**_progress[account_id], "phase": "complete", **(counts or {})}
    except riot_client.ApiError as exc:
        _progress[account_id] = {**_progress[account_id], "phase": "error", "error": str(exc)}
    except Exception:
        logging.exception("Match sync failed")
        _progress[account_id] = {**_progress[account_id], "phase": "error",
                                 "error": "Import stopped. Try again to continue with your saved matches."}
    finally:
        sync_lock.release()


def start_update(account_id, *, owner=None):
    if not sync_lock.acquire(blocking=False):
        raise riot_client.ApiError(409, "A match import or update is already running.")
    try:
        if not config.API_KEY:
            raise riot_client.ApiError(503, "Riot API key is not configured.")
        if account_id is None or not status(account_id, owner=owner)["ready"]:
            raise riot_client.ApiError(409, "Import this Riot account before updating its matches.")
        account = get_account(account_id)
        _progress[account_id] = {"phase": "starting", "update": True, "checked": 0, "saved": 0}
        threading.Thread(target=run_import, args=(account_id, account), daemon=True).start()
    except Exception:
        sync_lock.release()
        raise


def resolve_riot_id(riot_id, platform):
    if not isinstance(riot_id, str) or len(riot_id) > 100 or riot_id.count("#") != 1:
        raise riot_client.ApiError(400, "Enter your Riot ID as GameName#TagLine.")
    game_name, tag = (part.strip() for part in riot_id.split("#"))
    if not game_name or not tag:
        raise riot_client.ApiError(400, "Enter your Riot ID as GameName#TagLine.")
    if not isinstance(platform, str):
        raise riot_client.ApiError(400, "Choose a server region.")
    cluster = riot_client.get_account_region(platform)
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


def start(riot_id, platform, account_id=DEFAULT_ID, *, add=False, owner=None):
    if not sync_lock.acquire(blocking=False):
        raise riot_client.ApiError(409, "A match import or update is already running.")
    try:
        if not config.API_KEY:
            raise riot_client.ApiError(503, "Set RIOT_API_KEY in .env and restart the server.")
        account = get_account(account_id) if account_id is not None else None
        if not add and account is not None and status(account_id, owner=owner)["ready"]:
            raise riot_client.ApiError(409, "This account already has an imported database.")
        new_account = add or account is None
        if new_account or not account.puuid:
            if not new_account and repository.database_exists(account):
                message = ("Migrate the existing Riot account registry before importing."
                           if config.MATCH_ATLAS_POSTGRES_DSN
                           else "An existing database needs its original RIOT_PLAYER_PUUID in .env.")
                raise riot_client.ApiError(409, message)
            saved = resolve_riot_id(riot_id, platform)
            for entry in list_accounts():
                existing = get_account(entry["id"])
                if saved["puuid"] in existing.aliases or saved["puuid"] == existing.puuid:
                    if owner is not None:
                        existing_id = entry["id"]
                        account_registry.follow_existing_account(owner, existing_id)
                        existing_saved = None if status(existing_id, owner=owner)["ready"] else (
                            account_registry.read_account(existing_id)
                        )
                        _progress[existing_id] = {"phase": "starting"}
                        if existing_saved is None:
                            _progress[existing_id]["follow_owner"] = owner
                        threading.Thread(target=run_import, args=(existing_id, existing, existing_saved),
                                         daemon=True).start()
                        return existing_id
                    raise riot_client.ApiError(409, "This Riot account is already listed.")
            if new_account:
                account_id = uuid4().hex
            account = account_registry.match_account(account_id, saved)
        else:
            saved = {"puuid": account.puuid, "platform": account.platform, **account_registry.read_account(account_id)}
        saved["complete"] = False
        account_registry.save_account(account_id, saved, aliases=account.aliases,
                                      owner=owner if new_account else None)
        _progress[account_id] = {"phase": "starting"}
        threading.Thread(target=run_import, args=(account_id, account, saved), daemon=True).start()
        return account_id
    except Exception:
        sync_lock.release()
        raise
