# fantasy-football

Weekly report data for my two Yahoo Fantasy Football leagues. Yahoo sign-in goes through
[Pipedream Connect](https://pipedream.com/docs/connect) (Pipedream Workflows is shutting
down March 2027 and is closed to new accounts, so this uses Connect only). Scripts run on
my own computer; the weekly report text is written by pasting the data plus
`prompts/weekly-report.md` into Claude.

## Layout

| Path | Purpose |
|---|---|
| `src/parse.js` | Yahoo JSON to plain objects (settings, teams, standings, scoreboard, rosters, transactions) |
| `src/lineup.js` | Which players fit which slots; the perfect lineup |
| `src/analysis.js` | Bench blunders, weekly awards, waiver-wire grades |
| `src/playoffs.js` | Seeding and Monte Carlo playoff odds (seeded, reproducible) |
| `src/report.js` | Builds `report-data.json` and the paste-ready prompt |
| `src/fetch.js` | Fetches everything for one league via an injected `get(path)` |
| `scripts/report.js` | CLI: writes `out/<league>-week-N.json` and `-prompt.md` |
| `scripts/pipedream.js`, `connect-yahoo.js`, `capture.js` | Yahoo sign-in and raw-data capture via Pipedream Connect |
| `config/leagues.json` | Per-league overrides (playoff rules, simulation settings) |
| `fixtures/` | **Synthetic** Yahoo-shaped sample data (`npm run fixtures`) |
| `prompts/weekly-report.md` | Prompt template for Claude |

Needs Node 20.6+. Run `npm install` once.

## Weekly flow with the LeagueLoom connector (current plan)

Yahoo's API approval is pending, so the data comes from the LeagueLoom connector (league
info, standings, matchups with lineups, transactions with FAAB bids). It has no per-player
points, so those come from the Yahoo matchup pages (screenshots, or Claude in Chrome /
Cowork reading them while you are logged in).

1. In a Claude session with LeagueLoom connected, fetch for the league: `league-info.json`,
   `standings.json`, `transactions.json`, `matchups-<week>.json` (include players) and the
   later regular-season weeks' `matchups-<w>.json` into a folder.
2. Make `player-points.json` as `{ "Player Name": points }` for the week.
3. `node scripts/report-leagueloom.js <folder> --league 470.l.244399 --points player-points.json`
4. Paste `out/<league>-week-N-prompt.md` into Claude for the PDF. Read the `warnings` first;
   a "scoreboard says X but starters sum to Y" warning means a points transcription error.

Without step 2 the report still works but skips bench/perfect-lineup/player awards.

## Weekly flow with the Yahoo API (once approved)

```bash
npm run report -- 470.l.234519          # live (needs Yahoo API access; see setup below)
npm run preview                          # offline demo from fixtures
```

Open `out/<league>-week-N-prompt.md`, paste it into Claude, and ask for the PDF (about 2 pages).
Check the `warnings` list in the data first. To render the PDF here, put Claude's prose in a commentary
file (example: `fixtures/leagueloom-a/commentary.json`) and run
`node scripts/render-pdf.js out/<league>-week-N.json --commentary <file>`.

## One-time setup (on your computer)

1. In the Pipedream console, open your Connect project > **Configuration > API**. Create an
   API client (or rotate the secret on the Default one) and copy the client ID and secret.
2. `cp .env.example .env` and fill in `PIPEDREAM_PROJECT_ID`, `PIPEDREAM_CLIENT_ID` and
   `PIPEDREAM_CLIENT_SECRET`. `.env` is gitignored. Never paste the secret into chat or commit it.
3. `npm run connect` prints a link. Open it and sign in to Yahoo.
4. In the console, **Accounts**: copy the new account's ID (`apn_...`) into `PIPEDREAM_ACCOUNT_ID`.

## Capture real data (step 0)

Quickest option, if your Pipedream account still shows Workflows (it runs until March 2027):
paste `workflows/capture.pd.js` into a Node.js code step, set the timeout to 120s, connect
Yahoo, set `leagueKeys`, and Test. Otherwise use the local script below.

```bash
npm run capture -- 470.l.234519 470.l.244399
```

Writes raw, scrubbed responses (settings, teams, standings, scoreboards, transactions, every
roster with player points) to `captures/`. Share those files so the parsers can be fixed
against the real shapes. Check for `*.error.txt` files, which mean an endpoint failed.

## Not yet verified against real Yahoo data

Parsers and fixtures follow my understanding of Yahoo's JSON, not real responses. Also
unverified: that the `nfl` game code works in league keys (else use the numeric game key),
and Connect's pricing/limits for the production environment on a free plan.

## Commands

```bash
npm test         # tests on fixtures
npm run preview  # print the sample recap
```
