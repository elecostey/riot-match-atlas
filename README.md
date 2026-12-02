# Match Atlas

A League of Legends dashboard for reviewing ranked Senna support matches,
comparing builds and runes, and planning builds with the Draft Advisor.

## Run locally

1. Install Python 3.10 or later. Copy `.env.example` to `.env` and set `RIOT_API_KEY`.
2. Run `python -m backend.server` from the project folder.
3. Open [Match Atlas](http://127.0.0.1:3000), enter your Riot ID and server, and click **Import matches**.

## Optional PostgreSQL setup

SQLite is the default. To use PostgreSQL, create a database, install the driver
with `python -m pip install -r requirements-postgres.txt`, and set
`MATCH_ATLAS_POSTGRES_DSN` in `.env`. To copy existing SQLite matches, stop the
app and run `python -m backend.commands.migrate_matches`, then
`python -m backend.commands.migrate_accounts` to copy the account details.

## Private pilot sign-in

With PostgreSQL configured, run `python -m backend.commands.create_user USERNAME`.
Pass `--account ACCOUNT_ID` for each existing Riot account to assign
(`default` for the original account). Omit it for a new user with no imports.
Set `MATCH_ATLAS_AUTH=1` and restart. For local HTTP testing only, set
`MATCH_ATLAS_AUTH_SECURE_COOKIE=0`. Keep secure cookies enabled on HTTPS.

To enable email sign-up and password recovery, set `MATCH_ATLAS_SIGN_UP=1`,
the public URL, and the SMTP settings shown in `.env.example`. Use a mail
provider that supports STARTTLS. Existing username logins still work.

For the portable Windows setup, check PostgreSQL from the project folder.

```powershell
.\data\pg-local\pgsql\bin\pg_isready.exe -h 127.0.0.1 -p 55432
```

If it reports **no response** and the startup task is installed, run:

```powershell
Start-ScheduledTask -TaskName "Match Atlas PostgreSQL"
```
