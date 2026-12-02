"""Load project settings from the environment and the root .env file."""

import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MATCH_DATABASE = ROOT / "data" / "matches.sqlite3"
HOST = "127.0.0.1"  # Local use only: never publish a development key through this server.
REQUEST_DELAY_SECONDS = 1.3
SEASON_START = int(datetime(2026, 7, 29, 10, tzinfo=timezone.utc).timestamp())
SOLO_QUEUE = 420
TARGET_CHAMPION = "Senna"
SUPPORT_POSITION = "UTILITY"


def load_env_file(path: Path = ROOT / ".env") -> None:
    """Read simple KEY=VALUE lines without requiring python-dotenv."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:]
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        os.environ.setdefault(key, value)


load_env_file()
MATCH_ATLAS_POSTGRES_DSN = os.environ.get("MATCH_ATLAS_POSTGRES_DSN", "").strip()
API_KEY = os.environ.get("RIOT_API_KEY", "").strip()
PLAYER_PUUID = os.environ.get("RIOT_PLAYER_PUUID", "").strip()
PLAYER_PUUID_ALIASES = tuple(filter(None, (
    PLAYER_PUUID, os.environ.get("RIOT_LEGACY_PLAYER_PUUID", "").strip(),
)))
PORT = int(os.environ.get("PORT", "3000"))
PLAYER_PLATFORM = "EUW1"


@dataclass(frozen=True)
class MatchAccount:
    puuid: str
    aliases: tuple[str, ...]
    platform: str
    database: Path


def default_account():
    saved = read_setup_account()
    if saved:
        aliases = PLAYER_PUUID_ALIASES if PLAYER_PUUID == saved["puuid"] else ()
        return MatchAccount(saved["puuid"], tuple(dict.fromkeys((saved["puuid"], *aliases))),
                            saved["platform"], MATCH_DATABASE)
    return MatchAccount(PLAYER_PUUID, PLAYER_PUUID_ALIASES, PLAYER_PLATFORM, MATCH_DATABASE)


def read_setup_account():
    path = MATCH_DATABASE.with_name("match-atlas-account.json")
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def use_setup_account(account):
    global PLAYER_PUUID, PLAYER_PUUID_ALIASES, PLAYER_PLATFORM
    PLAYER_PUUID = account["puuid"]
    PLAYER_PUUID_ALIASES = tuple(filter(None, (
        PLAYER_PUUID, os.environ.get("RIOT_LEGACY_PLAYER_PUUID", "").strip(),
    )))
    PLAYER_PLATFORM = account["platform"]


saved_account = read_setup_account()
if saved_account and (not PLAYER_PUUID or PLAYER_PUUID == saved_account.get("puuid")):
    use_setup_account(saved_account)
