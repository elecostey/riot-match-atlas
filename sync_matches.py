"""Download match history into the local SQLite database."""

import argparse
import json
import sqlite3
from collections import defaultdict
from contextlib import closing
from functools import lru_cache
from statistics import median_low
from time import time
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import urlopen

import server

DATA_DRAGON = "https://ddragon.leagueoflegends.com"
BATCH_SIZE = 100
SUPPORT_UPGRADES = {3869, 3870, 3871, 3876, 3877}
BOUNTY_OF_WORLDS = 3867
WHISPERING_CIRCLET = 2526
DIADEM_OF_SONGS = 2530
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


def player_timeline_events(timeline):
    info = timeline.get("info") or {}
    participant = next(
        (p for p in info.get("participants", []) if p.get("puuid") in server.PLAYER_PUUID_ALIASES), None
    )
    if participant is None or not info.get("frames"):
        raise server.ApiError(502, "Riot returned a timeline without the player's match events.")

    return [
        event for frame in info["frames"] for event in frame.get("events", [])
        if event.get("participantId") == participant["participantId"]
    ]


def completed_purchases(events, catalog):
    def eligible(item_id):
        item = catalog.get(str(item_id), {})
        if not item.get("maps", {}).get("11") or item_id in range(3865, 3878):
            return False
        if {"Boots", "Consumable", "Trinket"}.intersection(item.get("tags", [])):
            return False
        if item_id in (WHISPERING_CIRCLET, DIADEM_OF_SONGS, 3040, 3042, 3121):
            return True
        if not item.get("gold", {}).get("purchasable") or not item.get("from"):
            return False
        return not any(
            catalog.get(next_id, {}).get("maps", {}).get("11")
            and catalog.get(next_id, {}).get("gold", {}).get("purchasable")
            for next_id in item.get("into", [])
        )

    purchases = []
    outstanding = defaultdict(list)
    for event in events:
        kind = event["type"]
        if kind == "ITEM_PURCHASED" and eligible(event.get("itemId")):
            item_id = event["itemId"]
            outstanding[item_id].append(len(purchases))
            purchases.append({
                "id": item_id, "name": catalog[str(item_id)]["name"],
                "timestamp": event["timestamp"],
            })
        elif kind == "ITEM_UNDO" and outstanding[event.get("beforeId")]:
            purchases[outstanding[event["beforeId"]].pop()] = None
    return [purchase for purchase in purchases if purchase is not None]


def item_completion_times(timeline, items):
    return completion_times_from_events(player_timeline_events(timeline), items)


def completion_times_from_events(events, items):
    # Keep acquisition times per copy so a sale, undo, or repurchase can change the final order.
    owned = defaultdict(list)
    removed = defaultdict(list)
    for event in events:
        kind = event["type"]
        item_id = event.get("itemId")
        timestamp = event["timestamp"]
        if kind == "ITEM_PURCHASED" and item_id:
            owned[item_id].append(timestamp)
        elif kind in ("ITEM_SOLD", "ITEM_DESTROYED") and item_id:
            acquired = owned[item_id].pop() if owned[item_id] else None
            removed[item_id].append((acquired, timestamp, kind))
        elif kind == "ITEM_UNDO":
            before = event.get("beforeId")
            after = event.get("afterId")
            if before and owned[before]:
                owned[before].pop()
            if after:
                restored = removed[after].pop()[0] if removed[after] else None
                owned[after].append(restored)

    circlet_purchase = next(
        (acquired for acquired, _, kind in reversed(removed[WHISPERING_CIRCLET])
         if acquired is not None and kind == "ITEM_DESTROYED"),
        None,
    )
    result = []
    for item_id in items:
        if item_id == DIADEM_OF_SONGS and circlet_purchase is not None:
            result.append(circlet_purchase)
        elif owned[item_id]:
            result.append(owned[item_id].pop(0))
        elif item_id in SUPPORT_UPGRADES and removed[BOUNTY_OF_WORLDS]:
            # Automatic support upgrades can consume Bounty without a purchase event.
            result.append(removed[BOUNTY_OF_WORLDS][-1][1])
        else:
            result.append(None)
    return result


def roaming_takedowns(timeline, player_id=None):
    info = timeline.get("info") or {}
    if player_id is None:
        player_id = next((p.get("participantId") for p in info.get("participants") or []
                          if p.get("puuid") in server.PLAYER_PUUID_ALIASES), None)
    frames = info.get("frames") or []
    if player_id is None or not frames:
        return None

    outside_bot = 0
    for frame in frames:
        for event in frame.get("events") or []:
            if event.get("type") != "CHAMPION_KILL" or not 0 <= event.get("timestamp", -1) < 900000:
                continue
            if player_id != event.get("killerId") and player_id not in (event.get("assistingParticipantIds") or []):
                continue
            position = event.get("position") or {}
            x, y = position.get("x"), position.get("y")
            if x is None or y is None:
                continue
            # Approximate lane corridors on Summoner's Rift, excluding the two bases.
            if (x < 3200 and y < 3200) or (x > 11600 and y > 11600):
                continue
            # Include the lower river and jungle entrances in the bot-side zone.
            bot_side = y <= 2400 or x >= 12600 or (x >= 10000 and y <= 4500)
            if not bot_side:
                outside_bot += 1
    return outside_bot



def enemy_support_roaming(database, cluster, match_id, timeline):
    archived = database.execute("SELECT payload FROM matches WHERE cluster = ? AND match_id = ?",
                                (cluster, match_id)).fetchone()
    if not archived:
        return None
    participants = json.loads(archived[0]).get("info", {}).get("participants") or []
    player = next((p for p in participants if p.get("puuid") in server.PLAYER_PUUID_ALIASES), {})
    enemy = server.opposing_support(participants, player.get("teamId"))
    enemy_id = enemy.get("participantId") if enemy else None
    return roaming_takedowns(timeline, enemy_id) if enemy_id is not None else None


def save_item_order(database, cluster, row):
    platform = row["matchId"].split("_", 1)[0]
    endpoint = f"/lol/match/v5/matches/{quote(row['matchId'], safe='')}/timeline"
    outside_bot = enemy_outside_bot = None
    try:
        timeline = server.riot_get(cluster, endpoint)
    except server.ApiError as exc:
        if exc.status != 404:
            raise
        times = [None] * len(row["items"])
        purchases = []
    else:
        events = player_timeline_events(timeline)
        outside_bot = roaming_takedowns(timeline)
        enemy_outside_bot = enemy_support_roaming(database, cluster, row["matchId"], timeline)
        times = completion_times_from_events(events, row["items"])
        patch = ".".join((row["gameVersion"] or "").split(".")[:2])
        catalog = item_catalog(patch) if patch else {}
        purchases = completed_purchases(events, catalog)
    with database:
        database.execute(
            "UPDATE match_summaries SET payload = json_set("
            "payload, '$.itemCompletionMs', json(?), '$.itemTimingVersion', ?, "
            "'$.completedItemPurchases', json(?), "
            "'$.outsideBotTakedownsBefore15', ?, '$.enemySupportRoamingBefore15', ?) WHERE platform = ? AND match_id = ?",
            (json.dumps(times), ITEM_TIMING_VERSION, json.dumps(purchases),
             outside_bot, enemy_outside_bot, platform, row["matchId"]),
        )
    return any(time is not None for time in times)


def needs_timeline_data(row):
    return (
        any(field not in row for field in ("itemCompletionMs", "completedItemPurchases", "outsideBotTakedownsBefore15", "enemySupportRoamingBefore15"))
        or (DIADEM_OF_SONGS in row["items"] and row.get("itemTimingVersion", 0) < ITEM_TIMING_VERSION)
    )


def backfill_item_order(platform):
    if not server.API_KEY:
        raise server.ApiError(503, "Set RIOT_API_KEY in .env before syncing.")
    cluster = server.get_region(platform)
    query = {"platform": [platform]}
    checked = ordered = 0
    with closing(sqlite3.connect(server.MATCH_DATABASE)) as database:
        while True:
            page = server.get_saved_matches(query)
            for row in page["matches"]:
                if needs_timeline_data(row):
                    ordered += save_item_order(database, cluster, row)
                    checked += 1
                    if checked % 20 == 0:
                        print(f"Checked {checked} timelines. Found item times for {ordered}.", flush=True)
            if not page["hasMore"]:
                break
            query["start"] = [str(page["nextStart"])]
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
                rank_cache[puuid] = server.get_solo_rank(puuid, platform)
        except server.ApiError as exc:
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


def store_lobby_rank(database, platform, match_id, snapshot):
    if snapshot:
        with database:
            database.execute(
                "UPDATE match_summaries SET payload = json_set(payload, '$.lobbyRank', json(?)) "
                "WHERE platform = ? AND match_id = ? AND json_extract(payload, '$.lobbyRank') IS NULL",
                (json.dumps(snapshot), platform, match_id),
            )


def save_match(database, cluster, match_id, season_start, rank_cache=None):
    platform = match_id.split("_", 1)[0]
    existing = database.execute(
        "SELECT payload FROM match_summaries WHERE platform = ? AND match_id = ?",
        (platform, match_id),
    ).fetchone()
    if existing:
        row = json.loads(existing[0])
        needs_rank = (rank_cache is not None and not row.get("lobbyRank")
                      and row["timestamp"] + row["duration"] * 1000 >= time() * 1000 - RANK_SNAPSHOT_MAX_AGE_MS)
        needs_timeline = needs_timeline_data(row)
        if (needs_timeline or needs_rank) and row["champion"] == server.TARGET_CHAMPION:
            archived = database.execute(
                "SELECT payload FROM matches WHERE cluster = ? AND match_id = ?",
                (cluster, match_id),
            ).fetchone()
            if archived:
                details = json.loads(archived[0])
                summary = server.summarize_match(details, server.PLAYER_PUUID)
                if summary and summary["position"] == server.SUPPORT_POSITION:
                    if needs_rank:
                        store_lobby_rank(database, platform, match_id, lobby_rank_snapshot(details, platform, rank_cache))
                    if needs_timeline:
                        save_item_order(database, cluster, row)
        return "existing"

    if database.execute(
        "SELECT 1 FROM team_role_excluded_matches WHERE cluster = ? AND match_id = ?",
        (cluster, match_id),
    ).fetchone():
        return "filtered"

    try:
        details = server.get_match_details(cluster, match_id, archive=False)
    except server.ApiError as exc:
        if exc.status != 404:
            raise
        return "unavailable"

    row = server.summarize_match(details, server.PLAYER_PUUID)
    if row is None:
        return "unavailable"
    if row["champion"] != server.TARGET_CHAMPION or row["position"] != server.SUPPORT_POSITION:
        with database:
            database.execute(
                "INSERT OR IGNORE INTO team_role_excluded_matches VALUES (?, ?)", (cluster, match_id)
            )
        return "filtered"
    if row["queueId"] != server.SOLO_QUEUE or row["timestamp"] < season_start * 1000:
        return "filtered"
    patch = ".".join((row["gameVersion"] or "").split(".")[:2])
    catalog = item_catalog(patch) if patch and any(row["items"]) else {}
    row["itemNames"] = [
        (catalog.get(str(item_id), {}).get("name") or f"Item #{item_id}") if item_id else ""
        for item_id in row["items"]
    ]
    row["matchId"] = match_id
    if rank_cache is not None:
        snapshot = lobby_rank_snapshot(details, platform, rank_cache)
        if snapshot:
            row["lobbyRank"] = snapshot
    with database:
        server.save_match_payload(database, cluster, match_id, details)
        cursor = database.execute(
            "INSERT OR IGNORE INTO match_summaries VALUES (?, ?, ?, ?, ?)",
            (platform, match_id, row["timestamp"], row["queueId"], json.dumps(row)),
        )
    if cursor.rowcount:
        save_item_order(database, cluster, row)
        return "saved"
    return "existing"


def sync_matches(platform, backfill):
    if not server.API_KEY:
        raise server.ApiError(503, "Set RIOT_API_KEY in .env before syncing.")
    if not server.PLAYER_PUUID:
        raise server.ApiError(503, "Set RIOT_PLAYER_PUUID in .env before syncing.")
    cluster = server.get_region(platform)
    endpoint = f"/lol/match/v5/matches/by-puuid/{quote(server.PLAYER_PUUID, safe='')}/ids"
    start = 0
    season_start = server.SEASON_START
    counts = {"saved": 0, "existing": 0, "filtered": 0, "unavailable": 0}
    rank_cache = None if backfill else {}
    with closing(sqlite3.connect(server.MATCH_DATABASE)) as database:
        server.prepare_match_summaries(database)
        database.execute(
            "CREATE TABLE IF NOT EXISTS team_role_excluded_matches ("
            "cluster TEXT NOT NULL, match_id TEXT NOT NULL, PRIMARY KEY (cluster, match_id))"
        )
        while True:
            ids = server.riot_get(cluster, endpoint, {
                "start": start, "count": BATCH_SIZE, "queue": server.SOLO_QUEUE, "startTime": season_start,
            })
            if not isinstance(ids, list):
                raise server.ApiError(502, "Riot returned an invalid match list.")
            for match_id in ids:
                outcome = save_match(database, cluster, match_id, season_start, rank_cache)
                counts[outcome] += 1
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
            if not backfill or len(ids) < BATCH_SIZE:
                return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("backfill", "refresh", "timelines"))
    parser.add_argument("--platform", default="EUW1", type=str.upper)
    args = parser.parse_args()
    try:
        if args.mode == "timelines":
            backfill_item_order(args.platform)
        else:
            sync_matches(args.platform, args.mode == "backfill")
    except (server.ApiError, sqlite3.Error, URLError, OSError, ValueError) as exc:
        parser.exit(1, f"Sync stopped: {exc}\n")
    except KeyboardInterrupt:
        parser.exit(130, "\nSync stopped. Saved matches remain in SQLite.\n")


if __name__ == "__main__":
    main()
