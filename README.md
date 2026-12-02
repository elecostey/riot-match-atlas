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
app and run `python -m backend.commands.migrate_matches`.

For the portable Windows setup, check PostgreSQL from the project folder.

```powershell
.\data\pg-local\pgsql\bin\pg_isready.exe -h 127.0.0.1 -p 55432
```

If it reports **no response** and the startup task is installed, run:

```powershell
Start-ScheduledTask -TaskName "Match Atlas PostgreSQL"
```
