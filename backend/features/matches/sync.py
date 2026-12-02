"""Fetch Riot matches and timelines and save their dashboard data in SQLite.

The Update route and the sync commands call these workflows.
"""

import json
from functools import lru_cache
from statistics import median_low
from time import time
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import urlopen

from backend import config
from backend.infrastructure import riot_client

from . import repository
from . import summary as match_summary
from . import timeline as match_timeline

DATA_DRAGON = "https://ddragon.leagueoflegends.com"
BATCH_SIZE = 100
ITEM_TIMING_VERSION = 2
RANK_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000
RANK_TIERS = ("IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND",
              "MASTER", "GRANDMASTER", "CHALLENGER")
RANK_DIVISIONS = ("IV", "III", "II", "I")


def catalog_json(path):
    with urlopen(DATA_DRAGON + path, timeout=15) as response:
        return json.load(response)


@lru_cache(maxsize=1)
def catalog_versions():
    return catalog_json("/api/versions.json")


@lru_cache(maxsize=None)
def item_catalog(patch):
    versions = catalog_versions()
    version = next((v for v in versions if v.startswith(patch + ".")), None)
    if version is None:
        return {}
    return catalog_json(f"/cdn/{version}/data/en_US/item.json")["data"]


def enemy_support_roaming(database, cluster, match_id, timeline, account):
    details = repository.get_archived_match(database, cluster, match_id)
    if details is None:
        return None
    participants = details.get("info", {}).get("participants") or []
    player = next((p for p in participants if p.get("puuid") in account.aliases), {})
    enemy = match_summary.opposing_support(participants, player.get("teamId"))
    enemy_id = enemy.get("participantId") if enemy else None
    return match_timeline.roaming_takedowns(timeline, enemy_id) if enemy_id is not None else None


def save_item_order(database, cluster, row, account):
    platform = row["matchId"].split("_", 1)[0]
    endpoint = f"/lol/match/v5/matches/{quote(row['matchId'], safe='')}/timeline"
    outside_bot = enemy_outside_bot = None
    try:
        timeline = riot_client.riot_get(cluster, endpoint)
    except riot_client.ApiError as exc:
        if exc.status != 404:
            raise
        times = [None] * len(row["items"])
        purchases = []
    else:
        events = match_timeline.player_timeline_events(timeline, aliases=account.aliases)
        outside_bot = match_timeline.roaming_takedowns(timeline, aliases=account.aliases)
        enemy_outside_bot = enemy_support_roaming(database, cluster, row["matchId"], timeline, account)
        times = match_timeline.completion_times_from_events(events, row["items"])
        patch = ".".join((row["gameVersion"] or "").split(".")[:2])
        catalog = item_catalog(patch) if patch else {}
        purchases = match_timeline.completed_purchases(events, catalog)
    repository.save_timeline_stats(
        database, platform, row["matchId"], times, ITEM_TIMING_VERSION, purchases,
        outside_bot, enemy_outside_bot,
    )
    return any(time is not None for time in times)


def needs_timeline_data(row):
    return not row.get("remake") and (
        any(field not in row for field in ("itemCompletionMs", "completedItemPurchases", "outsideBotTakedownsBefore15", "enemySupportRoamingBefore15"))
        or (match_timeline.DIADEM_OF_SONGS in row["items"] and row.get("itemTimingVersion", 0) < ITEM_TIMING_VERSION)
    )


def backfill_item_order(platform):
    account = config.default_account()
    _, season_start = config.active_ranked_season()
    if not config.API_KEY:
        raise riot_client.ApiError(503, "Set RIOT_API_KEY in .env before syncing.")
    cluster = riot_client.get_region(platform)
    start = checked = ordered = 0
    page_size = repository.MATCH_PAGE_SIZE
    with repository.open_database(account=account) as database:
        while True:
            rows = repository.read_match_page(platform, cluster, season_start, start, page_size, account=account)
            for row in rows[:page_size]:
                if needs_timeline_data(row):
                    ordered += save_item_order(database, cluster, row, account)
                    checked += 1
                    if checked % 20 == 0:
                        print(f"Checked {checked} timelines. Found item times for {ordered}.", flush=True)
            if len(rows) <= page_size:
                break
            start += page_size
    print(f"Checked {checked} timelines. Found item times for {ordered}.", flush=True)


def lobby_rank_snapshot(details, platform, rank_cache):
    info = details["info"]
    captured_at = int(time() * 1000)
    ended_at = info.get("gameEndTimestamp")
    if not ended_at or not 0 <= captured_at - ended_at <= RANK_SNAPSHOT_MAX_AGE_MS:
        return None
    puuids = {p["puuid"] for p in info["participants"] if p.get("puuid")}
    ranked = []
    for puuid in sorted(puuids):
        try:
            if puuid not in rank_cache:
                rank_cache[puuid] = riot_client.get_solo_rank(puuid, platform)
        except riot_client.ApiError as exc:
            if exc.status == 404:
                rank_cache[puuid] = {"ranked": False}
            else:
                return None
        except (URLError, OSError):
            # Rank is optional. Keep saving matches if the rank endpoint fails.
            return None
        rank = rank_cache[puuid]
        if not rank["ranked"] or rank["tier"] not in RANK_TIERS:
            continue
        tier = RANK_TIERS.index(rank["tier"])
        if tier >= RANK_TIERS.index("MASTER"):
            ranked.append((tier, 0))
        elif rank["division"] in RANK_DIVISIONS:
            ranked.append((tier, RANK_DIVISIONS.index(rank["division"])))
    if not ranked:
        return None
    tier, division = median_low(ranked)
    return {"tier": RANK_TIERS[tier], "division": RANK_DIVISIONS[division],
            "rankedPlayers": len(ranked), "players": len(puuids), "capturedAt": captured_at,
            "captureDelayMs": captured_at - ended_at}


def get_match_details(cluster: str, match_id: str, *, archive: bool = True, account=None) -> dict:
    with repository.open_database(account=account) as database:
        repository.prepare_match_archive(database)
        cached = repository.get_archived_match(database, cluster, match_id)
        if cached is not None:
            return cached

        details = riot_client.riot_get(cluster, f"/lol/match/v5/matches/{quote(match_id, safe='')}")
        if not isinstance(details, dict) or not isinstance(details.get("info"), dict):
            raise riot_client.ApiError(502, "Riot returned invalid match details.")
        if archive:
            with repository.transaction(database):
                repository.save_match_payload(database, cluster, match_id, details)
        return details


def save_match(database, cluster, match_id, season_start, rank_cache, account):
    platform = match_id.split("_", 1)[0]
    row = repository.get_match_summary(database, platform, match_id)
    if row is not None:
        if row.get("remake"):
            return "existing"
        needs_rank = (rank_cache is not None and not row.get("lobbyRank")
                      and row["timestamp"] + row["duration"] * 1000 >= time() * 1000 - RANK_SNAPSHOT_MAX_AGE_MS)
        needs_timeline = needs_timeline_data(row)
        if (needs_timeline or needs_rank) and row["champion"] == config.TARGET_CHAMPION:
            details = repository.get_archived_match(database, cluster, match_id)
            if details is not None:
                summary = match_summary.summarize_match(details, account.puuid, aliases=account.aliases)
                if summary and not summary["remake"] and summary["position"] == config.SUPPORT_POSITION:
                    if needs_rank:
                        snapshot = lobby_rank_snapshot(details, platform, rank_cache)
                        repository.store_lobby_rank(database, platform, match_id, snapshot)
                    if needs_timeline:
                        save_item_order(database, cluster, row, account)
        return "existing"

    if repository.is_role_excluded(database, cluster, match_id):
        return "filtered"
    try:
        details = get_match_details(cluster, match_id, archive=False, account=account)
    except riot_client.ApiError as exc:
        if exc.status != 404:
            raise
        return "unavailable"

    row = match_summary.summarize_match(details, account.puuid, aliases=account.aliases)
    if row is None:
        return "unavailable"
    if row["champion"] != config.TARGET_CHAMPION or row["position"] != config.SUPPORT_POSITION:
        repository.save_role_exclusion(database, cluster, match_id)
        return "filtered"
    if row["queueId"] != config.SOLO_QUEUE or row["timestamp"] < season_start * 1000:
        return "filtered"
    row["matchId"] = match_id
    if row["remake"]:
        saved = repository.save_match_and_summary(database, cluster, platform, match_id, details, row)
        return "saved" if saved else "existing"
    patch = ".".join((row["gameVersion"] or "").split(".")[:2])
    catalog = item_catalog(patch) if patch and any(row["items"]) else {}
    row["itemNames"] = [
        (catalog.get(str(item_id), {}).get("name") or f"Item #{item_id}") if item_id else ""
        for item_id in row["items"]
    ]
    if rank_cache is not None:
        snapshot = lobby_rank_snapshot(details, platform, rank_cache)
        if snapshot:
            row["lobbyRank"] = snapshot
    if repository.save_match_and_summary(database, cluster, platform, match_id, details, row):
        save_item_order(database, cluster, row, account)
        return "saved"
    return "existing"


def sync_matches(platform, backfill, *, on_progress=None, account=None, adaptive=False):
    account = account or config.default_account()
    if not config.API_KEY:
        raise riot_client.ApiError(503, "Set RIOT_API_KEY in .env before syncing.")
    if not account.puuid:
        raise riot_client.ApiError(503, "Set RIOT_PLAYER_PUUID in .env before syncing.")
    cluster = riot_client.get_region(platform)
    endpoint = f"/lol/match/v5/matches/by-puuid/{quote(account.puuid, safe='')}/ids"
    start = 0
    _, season_start = config.active_ranked_season()
    counts = {"saved": 0, "existing": 0, "filtered": 0, "unavailable": 0}
    checked = 0
    rank_cache = None if backfill else {}
    with repository.open_database(account=account) as database:
        repository.prepare_sync_tables(database)
        checkpoint = repository.season_sync_checkpoint(database, platform, season_start) if adaptive else None
        checkpoint_reached = False
        newest_match = None
        while True:
            ids = riot_client.riot_get(cluster, endpoint, {
                "start": start, "count": BATCH_SIZE, "queue": config.SOLO_QUEUE, "startTime": season_start,
            })
            if not isinstance(ids, list):
                raise riot_client.ApiError(502, "Riot returned an invalid match list.")
            if ids and newest_match is None:
                newest_match = ids[0]
            boundary_known = False
            if adaptive and checkpoint and len(ids) == BATCH_SIZE:
                boundary = ids[-1]
                boundary_known = repository.is_role_excluded(database, cluster, boundary) or (
                    repository.get_match_summary(database, boundary.split("_", 1)[0], boundary) is not None
                )
                checkpoint_reached = checkpoint_reached or checkpoint in ids
            for match_id in ids:
                checked += 1
                outcome = save_match(database, cluster, match_id, season_start, rank_cache, account)
                counts[outcome] += 1
                if on_progress:
                    on_progress(checked, counts["saved"])
                if outcome == "unavailable":
                    print(f"Match unavailable: {match_id}", flush=True)
                if outcome == "saved" and counts["saved"] % 20 == 0:
                    print(f"Saved {counts['saved']} matches so far.", flush=True)
            start += len(ids)
            print(
                f"Checked {start} IDs. Saved {counts['saved']}, already present {counts['existing']}, "
                f"filtered {counts['filtered']}, unavailable {counts['unavailable']}.",
                flush=True,
            )
            # Only a completed scan can establish that older pages were covered.
            if len(ids) < BATCH_SIZE or (adaptive and boundary_known and checkpoint_reached) or (
                not backfill and not adaptive
            ):
                break
        if (adaptive or backfill) and newest_match and not counts["unavailable"]:
            repository.save_season_sync_checkpoint(database, platform, season_start, newest_match)
    return counts
