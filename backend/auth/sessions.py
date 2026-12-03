"""Verify sign-in credentials and manage PostgreSQL-backed browser sessions.

The HTTP server uses the session username to scope accesses to Riot accounts.
The user command creates credentials and assigns existing accounts.
"""

import hashlib
import hmac
import re
import secrets
import threading
from collections import deque
from http.cookies import CookieError, SimpleCookie
from time import monotonic

from backend import config
from backend.features.matches import account_registry
from backend.infrastructure.postgres import open_postgres_schema
from backend.errors import ApiError


COOKIE_NAME = "match_atlas_session"
SESSION_SECONDS = 12 * 60 * 60
USERNAME_PATTERN = r"[A-Za-z0-9][A-Za-z0-9_.-]{2,63}"
TOKEN_PATTERN = r"[A-Za-z0-9_-]{43}"
_attempts = deque()
_attempt_lock = threading.Lock()


def open_registry(*, existing=True):
    return open_postgres_schema(account_registry.REGISTRY_SCHEMA, existing=existing)


def initialize():
    if not config.MATCH_ATLAS_POSTGRES_DSN:
        raise RuntimeError("Sign-in requires PostgreSQL.")
    with open_registry(existing=False) as database, database.transaction():
        account_registry.prepare_registry(database)
        database.execute("""
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY, salt BYTEA NOT NULL, password_hash BYTEA NOT NULL
            )
        """)
        database.execute("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS owner TEXT REFERENCES users(username)")
        database.execute("""
            CREATE TABLE IF NOT EXISTS followed_accounts (
                username TEXT NOT NULL REFERENCES users(username),
                account_id TEXT NOT NULL REFERENCES accounts(account_id),
                PRIMARY KEY (username, account_id)
            )
        """)
        # Clear the legacy links after copying them so startup cannot restore an unfollow.
        database.execute("""
            INSERT INTO followed_accounts (username, account_id)
            SELECT owner, account_id FROM accounts WHERE owner IS NOT NULL
            ON CONFLICT DO NOTHING
        """)
        database.execute("UPDATE accounts SET owner = NULL WHERE owner IS NOT NULL")
        database.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT")
        database.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)")
        database.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username),
                expires_at TIMESTAMPTZ NOT NULL
            )
        """)
        database.execute("""
            CREATE TABLE IF NOT EXISTS email_challenges (
                token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, purpose TEXT NOT NULL,
                expires_at TIMESTAMPTZ NOT NULL
            )
        """)
        database.execute("CREATE INDEX IF NOT EXISTS email_challenges_email ON email_challenges (email, purpose)")


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 600_000)


def create_user(username, password, account_ids=()):
    if not re.fullmatch(USERNAME_PATTERN, username):
        raise ValueError("Use 3 to 64 letters, digits, dots, underscores or hyphens. Start with a letter or digit.")
    username = username.lower()
    if not 12 <= len(password) <= 256:
        raise ValueError("Use a password of 12 to 256 characters.")
    for account_id in account_ids:
        account_registry.database_path(account_id)
    salt = secrets.token_bytes(16)
    digest = password_hash(password, salt)
    with open_registry() as database, database.transaction():
        created = database.execute("""
            INSERT INTO users (username, salt, password_hash) VALUES (?, ?, ?)
            ON CONFLICT DO NOTHING RETURNING username
        """, (username, salt, digest)).fetchone()
        if not created:
            raise ValueError("That username already exists.")
        for account_id in account_ids:
            assigned = database.execute("""
                INSERT INTO followed_accounts (username, account_id)
                SELECT ?, account_id FROM accounts WHERE account_id = ?
                ON CONFLICT DO NOTHING RETURNING account_id
            """, (username, account_id)).fetchone()
            if not assigned:
                raise ValueError(f"Account {account_id} is missing or already linked.")


def account_info(username):
    with open_registry() as database:
        email = database.execute("SELECT email FROM users WHERE username = ?", (username,)).fetchone()[0]
    return {"username": username, "email": email,
            "accounts": account_registry.list_accounts(owner=username)}


def change_password(username, current, replacement, token):
    if not isinstance(replacement, str) or not 12 <= len(replacement) <= 256:
        raise ApiError(400, "Use a password of 12 to 256 characters.")
    if not isinstance(current, str) or len(current) > 256:
        raise ApiError(400, "Enter your current password.")
    with open_registry() as database, database.transaction():
        salt, expected = database.execute("""
            SELECT salt, password_hash FROM users WHERE username = ? FOR UPDATE
        """, (username,)).fetchone()
        if not hmac.compare_digest(password_hash(current, salt), expected):
            raise ApiError(400, "The current password is incorrect.")
        new_salt = secrets.token_bytes(16)
        database.execute("UPDATE users SET salt = ?, password_hash = ? WHERE username = ?",
                         (new_salt, password_hash(replacement, new_salt), username))
        database.execute("DELETE FROM sessions WHERE username = ? AND token_hash <> ?",
                         (username, token_hash(token)))


def limit_sign_in_attempts():
    with _attempt_lock:
        now = monotonic()
        while _attempts and now - _attempts[0] >= 60:
            _attempts.popleft()
        if len(_attempts) >= 30:
            raise ApiError(429, "Too many sign-in attempts. Try again in a minute.")
        _attempts.append(now)


def sign_in(username, password, previous_token=None):
    limit_sign_in_attempts()
    if not isinstance(username, str) or not isinstance(password, str) or len(password) > 256:
        raise ApiError(401, "Incorrect username or password.")
    identifier = username.strip().lower()
    field = "email" if "@" in identifier else "username"
    with open_registry() as database, database.transaction():
        row = database.execute(f"SELECT username, salt, password_hash FROM users WHERE {field} = ? FOR UPDATE",
                               (identifier,)).fetchone()
        owner, salt, expected = row or (None, bytes(16), bytes(32))
        if not hmac.compare_digest(password_hash(password, salt), expected) or row is None:
            raise ApiError(401, "Incorrect username or password.")
        token = secrets.token_urlsafe(32)
        database.execute("DELETE FROM sessions WHERE expires_at <= now() OR token_hash = ?",
                         (token_hash(previous_token) if previous_token else None,))
        database.execute("""
            INSERT INTO sessions VALUES (?, ?, now() + ? * interval '1 second')
        """, (token_hash(token), owner, SESSION_SECONDS))
    return token


def token_hash(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def read_token(header):
    jar = SimpleCookie()
    try:
        jar.load(header or "")
    except CookieError:
        return None
    cookie = jar.get(COOKIE_NAME)
    return cookie.value if cookie and re.fullmatch(TOKEN_PATTERN, cookie.value) else None


def session_user(token):
    if token is None:
        return None
    with open_registry() as database:
        row = database.execute("""
            SELECT username FROM sessions WHERE token_hash = ? AND expires_at > now()
        """, (token_hash(token),)).fetchone()
    return row[0] if row else None


def sign_out(token):
    if token:
        with open_registry() as database:
            database.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))


def session_cookie(token, *, persistent=True):
    secure = "; Secure" if config.AUTH_SECURE_COOKIE else ""
    expiry = f"; Max-Age={SESSION_SECONDS}" if persistent else ""
    if not token:
        expiry = "; Max-Age=0"
    return f"{COOKIE_NAME}={token or ''}; Path=/{expiry}; HttpOnly; SameSite=Lax{secure}"


def select_account(owner, requested):
    accounts = account_registry.list_accounts(owner=owner)
    if requested is None:
        return accounts[0]["id"] if accounts else None
    if not any(account["id"] == requested for account in accounts):
        raise ApiError(404, "Account not found.")
    return requested
