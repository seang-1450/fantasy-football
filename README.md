# fantasy-football

Weekly report data for my two Yahoo Fantasy Football leagues. Yahoo sign-in goes through
[Pipedream Connect](https://pipedream.com/docs/connect) (Pipedream Workflows is shutting
down March 2027 and is closed to new accounts, so this uses Connect only). Scripts run on
my own computer; the weekly report text is written by pasting the data plus
`prompts/weekly-report.md` into Claude.

## Layout

| Path | Purpose |
|---|---|
| `scripts/pipedream.js` | Connect client; `yahooGet(path)` calls Yahoo through the Connect proxy |
| `scripts/connect-yahoo.js` | One-time: prints a link to sign in to Yahoo |
| `scripts/capture.js` | Saves raw Yahoo responses to `captures/` (gitignored, scrubbed) |
| `src/parse.js`, `src/summary.js`, `src/fetch.js` | Parsing and recap logic (tested on fixtures) |
| `fixtures/` | **Synthetic** sample data (`npm run fixtures`) |
| `prompts/weekly-report.md` | Prompt used with Claude to write the PDF |

Needs Node 20.6+. Run `npm install` once.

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
npm run capture -- nfl.l.234519 nfl.l.244399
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
