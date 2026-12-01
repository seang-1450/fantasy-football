# fantasy-football

Weekly recap for my two Yahoo Fantasy Football leagues, built to run as a
[Pipedream](https://pipedream.com) workflow. Yahoo auth and scheduling are
handled by Pipedream; the logic lives here so it can be tested.

## Layout

| Path | Purpose |
|---|---|
| `src/parse.js` | Turns Yahoo's JSON into plain objects (matchups, standings, transactions) |
| `src/summary.js` | Weekly highlights and recap text |
| `src/fetch.js` | Fetches one league's data through an injected `get(path)` |
| `src/workflow.js` | The Pipedream step (props, auth, HTTP) |
| `scripts/build.js` | Bundles `src/` into `workflows/weekly-summary.pd.js` |
| `scripts/make-fixtures.js` | Generates the **synthetic** sample data in `fixtures/` |
| `test/` | `node --test` suite, runs against the fixtures |

No dependencies. Needs Node 20+.

```bash
npm test            # run tests
npm run preview     # print the recap for the sample leagues
npm run build       # regenerate workflows/weekly-summary.pd.js
```

## Setting up in Pipedream

1. Create a workflow with a **Schedule** trigger (e.g. Tuesday 9:00 am; fantasy weeks end Monday night).
2. Add a **Node.js code step**, paste in `workflows/weekly-summary.pd.js`.
3. In the step, connect your **Yahoo Fantasy Sports** account and fill in `leagueKeys`
   (one per league, like `461.l.100001`; the number before `.l.` is Yahoo's game key for the NFL season).
4. Add a final step to deliver `steps.<name>.$return_value.text` (Gmail/SendGrid for email, or Slack/Discord/GroupMe).
   Pipedream's built-in email action only emails your own account.

Find your league keys with a test call to
`https://fantasysports.yahooapis.com/fantasy/v2/users;use_login=1/games;game_keys=nfl/leagues?format=json`.

## Step 0: capture real responses

Paste `workflows/capture.pd.js` into a Pipedream Node.js code step, connect Yahoo, set
`leagueKeys` to `nfl.l.234519` and `nfl.l.244399`, and click Test. The step returns raw
responses (settings, teams, standings, scoreboards, transactions, every roster with player
points) with emails/GUIDs scrubbed. Save them under `fixtures/` and the parsers get fixed
against them.

## Not yet verified against real Yahoo data

The parsers and fixtures were written from knowledge of Yahoo's response shape, not from
captured responses. First real run: log one raw response per endpoint (`scoreboard`,
`standings`, `transactions`), save them over the files in `fixtures/` (strip any personal
details), and fix `src/parse.js` until `npm test` passes. Also unverified: the Pipedream
token property (`this.yahoo_fantasy_sports.$auth.oauth_access_token`) and the
`transactions;count=50` path.

## Ideas

Standings movement week over week, projected vs actual points ("overperformers"),
bench points left on the table (roster stats endpoint), playoff odds, and other data
sources such as nflverse and Sleeper for player context.
