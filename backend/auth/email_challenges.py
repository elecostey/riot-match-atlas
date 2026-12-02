"""Send one-time sign-up and password reset links through configured SMTP.

Verification creates the login only after the recipient sets a password.
Password resets replace the saved hash and revoke the user's sessions.
Both emails include an HTML button and a plain-text link.
"""

import logging
import re
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from urllib.parse import urlsplit
from uuid import uuid4

from backend import config
from backend.auth import sessions as auth
from backend.errors import ApiError


EMAIL_PATTERN = r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+"
LINK_LIFETIME = {"sign-up": 3600, "reset": 1800}


def validate_config():
    url = urlsplit(config.PUBLIC_URL)
    local_http = (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1")
                  and not config.AUTH_SECURE_COOKIE)
    if (not config.AUTH_ENABLED or not url.hostname or url.username or url.password
            or url.path or url.query or url.fragment
            or (not local_http and (url.scheme != "https" or not config.AUTH_SECURE_COOKIE))):
        raise RuntimeError("Email sign-up requires sign-in and a valid public URL with secure cookies on HTTPS.")
    if not config.SMTP_HOST or not config.SMTP_FROM or bool(config.SMTP_USERNAME) != bool(config.SMTP_PASSWORD):
        raise RuntimeError("Configure SMTP before enabling email sign-up.")
    if not config.SMTP_PORT.isdecimal() or not 1 <= int(config.SMTP_PORT) <= 65535:
        raise RuntimeError("Choose a valid SMTP port.")


def send_link(email, purpose, token):
    message = EmailMessage()
    message["From"] = config.SMTP_FROM
    message["To"] = email
    signing_up = purpose == "sign-up"
    heading = "Verify your email" if signing_up else "Reset your password"
    action = "Verify email" if signing_up else "Reset password"
    introduction = (
        "Confirm your email address to finish setting up your Senna Lab account."
        if signing_up else "Use the button below to choose a new password for your Senna Lab account."
    )
    message["Subject"] = f"{heading} | Senna Lab"
    link = f"{config.PUBLIC_URL}/sign-in?mode={purpose}-complete#{token}"
    expiry = f"This one-time link expires in {LINK_LIFETIME[purpose] // 60} minutes."
    ignore = "If you didn’t request this email, you can ignore it."
    destination = f"Opens {urlsplit(config.PUBLIC_URL).netloc}"
    message.set_content(f"{introduction}\n\n{link}\n\n{expiry}\n{ignore}")
    message.add_alternative(f"""<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f3f4f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
         style="max-width:520px;margin:auto;background:#ffffff;border:1px solid #dfe3e8;">
    <tr><td style="padding:28px;font:16px/1.5 Arial,sans-serif;color:#171c26;">
      <p style="margin:0;font-weight:bold;color:#6b4c18;">Senna Lab</p>
      <h1 style="margin:12px 0;font-size:26px;line-height:1.2;">{heading}</h1>
      <p style="margin:0 0 20px;">{introduction}</p>
      <table role="presentation" cellspacing="0" cellpadding="0">
        <tr><td style="background:#e8c78b;border-radius:6px;">
          <a href="{escape(link, quote=True)}"
             style="display:inline-block;padding:12px 18px;color:#171c26;font-weight:bold;">
            {action}
          </a>
        </td></tr>
      </table>
      <p style="margin:8px 0 20px;font-size:13px;color:#505967;">{escape(destination)}</p>
      <p style="margin:0;font-size:14px;color:#505967;">{expiry}<br>{ignore}</p>
    </td></tr>
  </table>
</body>
</html>""", subtype="html")
    with smtplib.SMTP(config.SMTP_HOST, int(config.SMTP_PORT), timeout=10) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        if config.SMTP_USERNAME:
            smtp.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
        smtp.send_message(message)


def request_link(email, purpose):
    auth.limit_sign_in_attempts()
    if not isinstance(email, str):
        raise ApiError(400, "Enter a valid email address.")
    email = email.strip().lower()
    if len(email) > 254 or not re.fullmatch(EMAIL_PATTERN, email):
        raise ApiError(400, "Enter a valid email address.")
    token = secrets.token_urlsafe(32)
    with auth.open_registry() as database, database.transaction():
        database.execute("SELECT pg_advisory_xact_lock(hashtext(?))", (email,))
        database.execute("DELETE FROM email_challenges WHERE expires_at <= now()")
        registered = database.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if bool(registered) != (purpose == "reset"):
            return
        recent = database.execute("""
            SELECT 1 FROM email_challenges
            WHERE email = ? AND purpose = ? AND expires_at > now() + ? * interval '1 second'
        """, (email, purpose, LINK_LIFETIME[purpose] - 60)).fetchone()
        if recent:
            return
        database.execute("""
            INSERT INTO email_challenges VALUES (?, ?, ?, now() + ? * interval '1 second')
        """, (auth.token_hash(token), email, purpose, LINK_LIFETIME[purpose]))
    try:
        send_link(email, purpose, token)
    except (OSError, ValueError, smtplib.SMTPException):
        # A generic response protects account existence when delivery fails.
        logging.error("Senna Lab could not send an account email. Check SMTP configuration.")
        with auth.open_registry() as database:
            database.execute("DELETE FROM email_challenges WHERE token_hash = ?", (auth.token_hash(token),))


def complete_link(token, password, purpose):
    auth.limit_sign_in_attempts()
    invalid_link = ApiError(400, "This link is invalid or expired. Request a new one.")
    if not isinstance(token, str) or not re.fullmatch(auth.TOKEN_PATTERN, token):
        raise invalid_link
    if not isinstance(password, str) or not 12 <= len(password) <= 256:
        raise ApiError(400, "Use a password of 12 to 256 characters.")
    hashed_token = auth.token_hash(token)
    with auth.open_registry() as database, database.transaction():
        row = database.execute("""
            SELECT email FROM email_challenges
            WHERE token_hash = ? AND purpose = ? AND expires_at > now()
        """, (hashed_token, purpose)).fetchone()
        if row is None:
            raise invalid_link
        email = row[0]
        database.execute("SELECT pg_advisory_xact_lock(hashtext(?))", (email,))
        if not database.execute("""
            DELETE FROM email_challenges WHERE token_hash = ? AND expires_at > now()
            RETURNING email
        """, (hashed_token,)).fetchone():
            raise invalid_link
        salt = secrets.token_bytes(16)
        digest = auth.password_hash(password, salt)
        if purpose == "sign-up":
            changed = database.execute("""
                INSERT INTO users (username, email, salt, password_hash) VALUES (?, ?, ?, ?)
                ON CONFLICT DO NOTHING RETURNING username
            """, (f"email-{uuid4().hex}", email, salt, digest)).fetchone()
        else:
            changed = database.execute("""
                UPDATE users SET salt = ?, password_hash = ? WHERE email = ? RETURNING username
            """, (salt, digest, email)).fetchone()
            if changed:
                database.execute("DELETE FROM sessions WHERE username = ?", (changed[0],))
        if not changed:
            raise invalid_link
        database.execute("DELETE FROM email_challenges WHERE email = ? AND purpose = ?", (email, purpose))
