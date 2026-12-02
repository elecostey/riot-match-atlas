"""Match exported lobby ranks to saved games by time and KDA.

The match repository writes the matched ranks to the configured database.
"""

import argparse
from collections import defaultdict
from datetime import datetime
import json

from backend.features.matches import repository
from backend.features.matches.sync import RANK_TIERS


def import_ranks(database, export):
    candidates = defaultdict(list)
    for row, end in repository.rank_import_candidates(database):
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

    repository.save_imported_ranks(database, updates)
    return len(updates)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=argparse.FileType("r", encoding="utf-8-sig"))
    args = parser.parse_args()
    with args.export, repository.open_database() as database:
        print(f"Imported {import_ranks(database, json.load(args.export))} lobby ranks.")
