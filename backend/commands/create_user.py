"""Create a pilot sign-in and optionally assign existing Riot accounts.

Prompts for the password without echoing it to the terminal or shell history.
"""

import argparse
from getpass import getpass

from backend.auth import sessions as auth
from backend.infrastructure.postgres import StorageError
from backend.errors import ApiError


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("username")
    parser.add_argument("--account", action="append", default=[], metavar="ACCOUNT_ID")
    args = parser.parse_args()
    password = getpass("Password: ")
    if password != getpass("Confirm password: "):
        parser.error("Passwords do not match.")
    try:
        auth.initialize()
        auth.create_user(args.username, password, args.account)
    except (ValueError, RuntimeError, StorageError, ApiError) as exc:
        parser.exit(1, f"Could not create user: {exc}\n")
    print(f"Created {args.username} with {len(args.account)} existing Riot accounts.")


if __name__ == "__main__":
    main()
