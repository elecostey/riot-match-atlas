# Match Atlas

Match Atlas is a local dashboard for League of Legends Ranked Solo/Duo games
played as Senna support. Review match history, compare builds and runes by
matchup, and use the Draft Advisor to plan items and runes.

## Run locally

You’ll need Python 3.10 or later, a Riot API key, and the PUUID for the EU West
account you want to track. The app uses Python’s standard library.

1. Clone the repo and open a terminal in the project folder.
2. Copy `.env.example` to `.env` and set `RIOT_API_KEY` and `RIOT_PLAYER_PUUID`.
   Use the Riot Developer Portal’s Account-V1 lookup by Riot ID to find your
   PUUID. Keep `.env` local.
3. Import your match history and start the server.

   ```bash
   python sync_matches.py backfill
   python server.py
   ```

4. Open [Match Atlas on localhost](http://127.0.0.1:3000). Click **Update** to
   sync recent games.
