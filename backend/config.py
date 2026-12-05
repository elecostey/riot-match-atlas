"""Load project settings from the environment and the root .env file."""

import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MATCH_DATABASE = ROOT / "data" / "matches.sqlite3"
REQUEST_DELAY_SECONDS = 1.3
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
_season_schedule = json.loads((ROOT / "backend" / "ranked-seasons.json").read_text(encoding="utf-8"))
_season_schedule.update(json.loads(os.environ.get("RIOT_RANKED_SEASON_STARTS") or "{}"))
RANKED_SEASON_STARTS = {
    int(year): int(datetime.strptime(start, "%Y-%m-%dT%H:%M:%SZ")
                   .replace(tzinfo=timezone.utc).timestamp())
    for year, start in _season_schedule.items()
}


def active_ranked_season(now=None):
    """Return the ranked year and UTC cutoff currently in effect."""
    timestamp = (now if now is not None else datetime.now(timezone.utc)).timestamp()
    return max(
        ((year, start) for year, start in RANKED_SEASON_STARTS.items() if start <= timestamp),
        key=lambda season: season[1],
    )


_featured_divine_path = os.environ.get("FEATURED_DIVINE_SNAPSHOT")
FEATURED_DIVINE_SNAPSHOT = Path(_featured_divine_path) if _featured_divine_path else None
MATCH_ATLAS_POSTGRES_DSN = os.environ.get("MATCH_ATLAS_POSTGRES_DSN", "").strip()
AUTH_ENABLED = os.environ.get("MATCH_ATLAS_AUTH", "") == "1"
AUTH_SECURE_COOKIE = os.environ.get("MATCH_ATLAS_AUTH_SECURE_COOKIE", "1") != "0"
SIGN_UP_ENABLED = os.environ.get("MATCH_ATLAS_SIGN_UP", "") == "1"
PUBLIC_URL = os.environ.get("MATCH_ATLAS_PUBLIC_URL", "").rstrip("/")
SMTP_HOST = os.environ.get("MATCH_ATLAS_SMTP_HOST", "")
SMTP_PORT = os.environ.get("MATCH_ATLAS_SMTP_PORT", "587")
SMTP_FROM = os.environ.get("MATCH_ATLAS_SMTP_FROM", "")
SMTP_USERNAME = os.environ.get("MATCH_ATLAS_SMTP_USERNAME", "")
SMTP_PASSWORD = os.environ.get("MATCH_ATLAS_SMTP_PASSWORD", "")
API_KEY = os.environ.get("RIOT_API_KEY", "").strip()
PLAYER_PUUID = os.environ.get("RIOT_PLAYER_PUUID", "").strip()
PLAYER_PUUID_ALIASES = tuple(filter(None, (
    PLAYER_PUUID, os.environ.get("RIOT_LEGACY_PLAYER_PUUID", "").strip(),
)))
HOST = os.environ.get("MATCH_ATLAS_HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "3000"))
PLAYER_PLATFORM = "EUW1"


@dataclass(frozen=True)
class MatchAccount:
    puuid: str
    aliases: tuple[str, ...]
    platform: str
    database: Path


def default_account():
    if MATCH_ATLAS_POSTGRES_DSN:
        from backend.features.matches import account_registry

        return account_registry.get_account(account_registry.DEFAULT_ID)
    return legacy_default_account()


def legacy_default_account():
    saved = read_setup_account()
    if saved.get("puuid"):
        if PLAYER_PUUID == saved["puuid"]:
            aliases = PLAYER_PUUID_ALIASES
        elif not PLAYER_PUUID:
            aliases = (os.environ.get("RIOT_LEGACY_PLAYER_PUUID", "").strip(),)
        else:
            aliases = ()
        return MatchAccount(saved["puuid"], tuple(dict.fromkeys(filter(None, (saved["puuid"], *aliases)))),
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


saved_account = {} if MATCH_ATLAS_POSTGRES_DSN else read_setup_account()
if saved_account.get("puuid") and (not PLAYER_PUUID or PLAYER_PUUID == saved_account["puuid"]):
    use_setup_account(saved_account)
