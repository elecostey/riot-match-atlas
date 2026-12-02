"""Calculate item purchase order and roaming takedowns from Riot timeline events."""

from collections import defaultdict

from backend import config
from backend.infrastructure import riot_client

SUPPORT_UPGRADES = {3869, 3870, 3871, 3876, 3877}
BOUNTY_OF_WORLDS = 3867
WHISPERING_CIRCLET = 2526
DIADEM_OF_SONGS = 2530


def player_timeline_events(timeline, *, aliases=None):
    aliases = config.PLAYER_PUUID_ALIASES if aliases is None else aliases
    info = timeline.get("info") or {}
    participant = next(
        (p for p in info.get("participants", []) if p.get("puuid") in aliases), None
    )
    if participant is None or not info.get("frames"):
        raise riot_client.ApiError(502, "Riot returned a timeline without the player's match events.")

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


def roaming_takedowns(timeline, player_id=None, *, aliases=None):
    aliases = config.PLAYER_PUUID_ALIASES if aliases is None else aliases
    info = timeline.get("info") or {}
    if player_id is None:
        player_id = next((p.get("participantId") for p in info.get("participants") or []
                          if p.get("puuid") in aliases), None)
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
