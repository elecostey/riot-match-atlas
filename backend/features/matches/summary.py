"""Turn Riot match details into dashboard stats and identify the opposing support."""

from backend import config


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
                and p.get("teamPosition") == config.SUPPORT_POSITION]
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


def summarize_match(match: dict, puuid: str, *, aliases=None) -> dict | None:
    info = match.get("info") or {}
    participants = info.get("participants") or []
    player_ids = aliases if aliases is not None else (
        config.PLAYER_PUUID_ALIASES if puuid == config.PLAYER_PUUID else (puuid,)
    )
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
        "remake": bool(player.get("gameEndedInEarlySurrender") and not player.get("gameEndedInSurrender")),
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
