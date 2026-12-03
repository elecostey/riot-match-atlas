"""
Handle sign-in, sign-out, sign-up and password reset requests.
Session and email challenge modules perform the underlying account operations.
"""

from backend import config
from backend.auth import email_challenges, sessions
from backend.errors import ApiError
from backend.features.matches import account_registry
from backend.infrastructure.postgres import StorageError


def handle_post(request, path):
    try:
        if not config.AUTH_ENABLED:
            raise ApiError(404, "Page not found.")
        if request.headers.get("X-Match-Atlas") != "auth":
            raise ApiError(403, "Use the Senna Lab sign-in form.")
        token = request.session_token()
        persistent = True
        if path in ("/api/account/unfollow", "/api/account/password"):
            owner, _ = request.account_context(None)
            body = request.read_json()
            if path.endswith("/unfollow"):
                account_id = body.get("accountId")
                if not isinstance(account_id, str) or not account_id:
                    raise ApiError(400, "Choose a Riot profile to unfollow.")
                account_registry.unfollow_account(owner, account_id)
            else:
                sessions.change_password(owner, body.get("currentPassword"), body.get("newPassword"), token)
            request.send_json(200, {"ok": True})
            return
        if path == "/api/sign-in":
            body = request.read_json()
            persistent = body.get("keepSignedIn") is not False
            token = sessions.sign_in(body.get("username"), body.get("password"), token)
        elif path == "/api/sign-out":
            sessions.sign_out(token)
            token = None
        else:
            if not config.SIGN_UP_ENABLED:
                raise ApiError(404, "Email accounts are unavailable.")
            body = request.read_json()
            action = path.removeprefix("/api/")
            if action.endswith("-complete"):
                email_challenges.complete_link(body.get("token"), body.get("password"), action.removesuffix("-complete"))
            else:
                email_challenges.request_link(body.get("email"), action)
            request.send_json(200, {"ok": True})
            return
        request.send_json(200, {"ok": True}, cookie=sessions.session_cookie(token, persistent=persistent))
    except ApiError as exc:
        request.send_json(exc.status, {"error": str(exc)})
    except StorageError:
        request.send_json(503, {"error": "The account database is unavailable."})
