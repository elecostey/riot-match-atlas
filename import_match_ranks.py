"""Import exported match-time lobby ranks into Match Atlas."""

import argparse
from collections import defaultdict
from contextlib import closing
from datetime import datetime
import json
import sqlite3

import server
from sync_matches import RANK_TIERS


def import_ranks(database, export):
    candidates = defaultdict(list)
    for raw, end in database.execute(
        "SELECT s.payload, json_extract(m.payload, '$.info.gameEndTimestamp') "
        "FROM match_summaries s LEFT JOIN matches m "
        "ON m.match_id = s.match_id AND m.cluster = 'europe' "
        "WHERE s.platform = 'EUW1' AND s.queue = ?", (server.SOLO_QUEUE,)
    ):
        row = json.loads(raw)
        end = end or row["timestamp"] + row["duration"] * 1000
        candidates[row["kills"], row["deaths"], row["assists"]].append((row["matchId"], end))

    updates = {}
    for record in export:
        date = datetime.fromisoformat(record["date"])
        wall_time = (date - datetime(1970, 1, 1)).total_seconds()
        kda = tuple(record[key] for key in ("kills", "deaths", "assists"))
        # The export uses Central European wall time and minute precision.
        matches = [match_id for match_id, end in candidates[kda]
                   if min(abs(wall_time - end / 1000 - offset) for offset in (3600, 7200)) <= 300]
        if len(matches) != 1 or matches[0] in updates:
            raise ValueError(f"Cannot uniquely match {record['date']} with KDA {kda}")
        rank = record["averageRank"].strip()
        if rank.split()[0].upper() not in RANK_TIERS:
            raise ValueError(f"Unknown lobby rank: {rank}")
        updates[matches[0]] = rank

    with database:
        database.executemany(
            "UPDATE match_summaries SET payload = json_set(payload, '$.importedLobbyRank', ?) "
            "WHERE platform = 'EUW1' AND match_id = ?",
            ((rank, match_id) for match_id, rank in updates.items()),
        )
    return len(updates)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=argparse.FileType("r", encoding="utf-8-sig"))
    args = parser.parse_args()
    with args.export, closing(sqlite3.connect(server.MATCH_DATABASE)) as database:
        print(f"Imported {import_ranks(database, json.load(args.export))} lobby ranks.")
