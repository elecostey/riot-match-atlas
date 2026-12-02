"""Run match refresh, backfill, and timeline updates from the command line.

The matches feature fetches Riot data and coordinates database updates.
"""

import argparse
import sqlite3
from urllib.error import URLError

from backend import config
from backend.infrastructure import riot_client
from backend.infrastructure.postgres import StorageError
from backend.features.matches import account_registry, sync


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("backfill", "refresh", "timelines"))
    parser.add_argument("--platform", type=str.upper)
    parser.add_argument("--account", help="Saved Riot account ID for backfill or refresh.")
    args = parser.parse_args()
    try:
        account = account_registry.get_account(args.account) if args.account else config.default_account()
        platform = args.platform or account.platform
        if args.mode == "timelines":
            if args.account:
                parser.error("--account is available for backfill and refresh.")
            sync.backfill_item_order(platform)
        else:
            sync.sync_matches(platform, args.mode == "backfill", account=account)
    except (riot_client.ApiError, sqlite3.Error, StorageError, URLError, OSError, ValueError) as exc:
        parser.exit(1, f"Sync stopped: {exc}\n")
    except KeyboardInterrupt:
        parser.exit(130, "\nSync stopped. Saved matches remain in the database.\n")


if __name__ == "__main__":
    main()
