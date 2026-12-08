# Fantasy football weekly report

Builds the weekly "Commissioner's Report" (PDF, about 2 pages; a 3rd is fine) for two Yahoo leagues:
Drawing Dead (`470.l.244399`) and Buzzards Bay Fantasy Football (`470.l.234519`).
Node 20.6+, no runtime dependencies for this flow. `npm test` must pass.

## How it works
1. The LeagueLoom connector (MCP tools `mcp__LeagueLoom_FFL__fantasy_*`) supplies league info,
   standings, matchups with lineups, and transactions with FAAB bids. It has NO per-player
   points, projections, divisions, streaks or move counts.
2. The user supplies those from Yahoo pages (via Claude in Chrome or screenshots). Prompts are in
   `prompts/chrome-capture.md`.
3. `scripts/report-leagueloom.js` combines everything into `out/<league>-week-N.json` (every number
   in the report) and `out/<league>-week-N-prompt.md` (prompt + data).
4. Claude writes the commentary into `out/<league>-week-N-commentary.json` (prose only; format in
   `src/render.js` and the report spec) and `scripts/render-pdf.js` builds the PDF: tables and notes from the
   data file, sans-serif (Liberation Sans/Arial; Inter is avoided because Chromium embeds it as Type 3),
   printed with Playwright (Chromium is preinstalled in cloud sessions).

## Weekly run (run Tuesday or later; Yahoo weeks run Tue-Mon, stat corrections end Thursday)
Report week W = last finished week. For each league, with `<slug>` = `drawing-dead` or `buzzards-bay`:
1. Call these LeagueLoom tools with `response_format: "json"` and save each result exactly as
   returned into `captures/<slug>/` (a result too big to display, like `fantasy_get_transactions` with limit 100, is
   saved by the harness to a file whose path it prints: copy that file instead of retyping it) (git-ignored, so it is gone when a session ends):
   `fantasy_get_league_info` -> `league-info.json`; `fantasy_get_standings` -> `standings.json`;
   `fantasy_get_transactions` (`week: W`, limit 30; limit 100 drops `items` on older entries, and for Yahoo the
   connector ignores `week` and returns the newest moves) -> `transactions.json`;
   `fantasy_get_matchups` week W with `include_players: true` -> `matchups-W.json`;
   `fantasy_get_matchups` for every week 1 .. W-1 (no players) -> `matchups-<w>.json` (season sections);
   `fantasy_get_matchups` for weeks W+1 .. last regular week (see config) -> `matchups-<w>.json`.
2. Ask the user for the Chrome/screenshot data and save it in the same folder:
   `player-points.json` ({playerId or name: {points, projected, stats, status, game}}; `status` is the injury tag and
   `game` the game cell, e.g. "Bye", which explain lineup errors), `bench-totals.json`
   ({team name: bench total shown on the page}), `standings-extras.json`
   ({teamNumber: {streak, moves}}), `division-records.json` ({teamNumber: [W, L, T]}).
3. Verify first. Stop and fix on any BAD line:
   `node scripts/verify-points.js captures/<slug> --points captures/<slug>/player-points.json --bench captures/<slug>/bench-totals.json`
   (starters must equal each team's official score; bench must equal the page's bench total.)
4. `node scripts/report-leagueloom.js captures/<slug> --league <leagueKey> --points captures/<slug>/player-points.json`
   Read the printed `warnings` and tell the user about them before writing the PDF.
   Add `--history <last run's out/<slug>-history.json>` so earlier weeks feed `stories` and `playerHistory`; the
   run writes the updated history file to `out/<slug>-history.json` (keep it, hand it to the user). Backfill past
   weeks with `--week N --history-only` (needs `matchups-N.json` and that week's player points); verify them with
   `verify-points.js --week N`. The connector only returns the newest 100 transactions, so history accumulates.
5. Follow `prompts/weekly-report.md` using `out/<league>-week-N.json` to write the commentary file, then
   `node scripts/render-pdf.js out/<slug>-week-N.json --commentary out/<slug>-week-N-commentary.json`; fix its
   warnings and look at every page.

## Facts and conventions
- League rules, divisions, playoff settings live in `config/leagues.json`. Use numeric league keys
  (game key 470 = 2026 NFL), not the `nfl` shorthand.
- Waiver awards, perfect-lineup scores and odds rules are in `src/analysis.js`, `src/lineup.js`,
  `src/playoffs.js`. All-play/luck, power rankings (weights: `powerWeights` in the config), the projection card
  and the season record book are in `src/season.js`; lineup errors (a starter at 0 with no stat line) are in
  `src/analysis.js` and the next-week "What's at Stake" preview (`nextWeek`) in `src/report.js`. Season sections need every week 1..W and switch off with a warning
  naming any missing week. The perfect lineup is the true maximum (checked against exhaustive search);
  the reference PDF's few lower numbers were approximations.
- Buzzards Bay tiebreakers start with head-to-head, which the odds simulation does not model.
- Known gap: players with Yahoo "IR" status on the bench can't start in leagues with no IR slots;
  that is not yet excluded from the perfect lineup.
- Player-points files: an entry with `points: null` is a no-reading zero (bye, inactive), proven by the totals;
  defenses may be keyed by nickname, city or full name for all 32 teams (`src/points.js`, used by both the
  adapter and `verify-points.js`). Each league has a `slug` in `config/leagues.json` used
  for output file names.
- Never put credentials in the repo. `.env`, `captures/` and `out/` are git-ignored.
- Yahoo API access was applied for. `src/fetch.js` + `src/parse.js` already read Yahoo Fantasy API JSON
  through an injected `get(path)` (tested on the synthetic `fixtures/league-a`/`league-b`; `npm run preview`),
  but there is no live client: once access is approved, write one that does Yahoo OAuth directly.

## claude.ai skills
The weekly-report skill has three modes (full run, data only, writing only) so the data can be built on a cheaper
model and the commentary written on a larger one: `out/<league>-week-N.json` / `-prompt.md` is the handoff file,
checked by `scripts/check-report-data.js`.
`skill/yahoo-fantasy-standings-json/SKILL.md` is the user's Chrome skill for the standings page. It is verified against the live
page and reads the league home page `#standingstable`; sync it from the user's account if they change it.

`skill/fantasy-weekly-report/` (SKILL.md + references) is the source of a claude.ai skill that lets a
regular chat (with code execution and the LeagueLoom connector) run this same flow. `npm run build:skill`
bundles it with a copy of the code from `src/`, `scripts/`, `config/` and `prompts/` into
`dist/fantasy-weekly-report.skill` (git-ignored). After changing any of those files, rebuild and re-upload
the skill. The report spec shipped in the skill is `prompts/weekly-report.md`.

## Reminders to give the user (standing instruction)
The user wants these said out loud at the end of any session where they apply, not just written down:
- **Skill rebuild.** If you changed anything under `src/`, `scripts/`, `config/`, `prompts/` or `skill/`, say so
  plainly: "the claude.ai skills need a rebuild and re-upload: run `npm run build:skill`, then upload
  `dist/fantasy-weekly-report.skill` (and `dist/yahoo-fantasy-standings-json.skill` if that skill changed)."
  Run the build yourself and send the `.skill` file(s) when a file-delivery tool is available. The installed
  skills are separate copies, so merging code to `main` does not update them.
- **Skills the user may edit in claude.ai.** `skill/yahoo-fantasy-standings-json/` and
  `skill/yahoo-fantasy-week-player-json/` are the repo copies of the user's two Chrome skills; if they say they edited
  one in claude.ai, sync it back into its `SKILL.md` (installed copies are under `/root/.claude/skills/synced/` in
  cloud sessions).
- **Unpushed or unmerged work.** Say which branch the work is on and whether it is merged to `main`; new
  sessions start from `main`.

## To do
- **Voice samples for the commentary** (user asked to keep this on the list; not started). Add 2-3 of the
  user's original Drawing Dead Week 12 paragraphs to `prompts/weekly-report.md` as "this is the voice" examples
  (models imitate examples better than adjectives like "dry"). Choose ones that show different moves: a bench
  blunder story, a blowout, a close game with a swap. Ask the user which paragraphs they like best and keep the
  rule that every number still comes from the data file. Then rebuild and re-upload the skill (see reminders).
- **Prior-week callbacks: built and backfilled** (history file, `src/history.js`, `src/stories.js`). Weeks 10 and 11 of
  both leagues were backfilled on 2026-12-02 and Drawing Dead's week 12 is in its history; Buzzards Bay has no week 12
  yet. Files are `out/<slug>-history.json` (about 30 KB per league-week); the user keeps them. Still to do: verify the
  trade finder against a real Yahoo trade (none yet; the deadline passed Nov 28).
- **Player skill revised on 2026-12-02 and confirmed live** (`skill/yahoo-fantasy-week-player-json/`): the user reran it on
  Buzzards Bay week 10 and got the same 180 players, scores, projections, stat lines and 12 bench totals as the verified
  file; only four defense labels differed (city vs nickname: Green Bay/Packers, Minnesota/Vikings, San Francisco/49ers,
  Tampa Bay/Buccaneers), which `src/points.js` resolves either way.
  A chat session had found its original method failed: the league `/matchup` page has no "View Matchup" links
  (the only `mid1`/`mid2` links are prev/next for the user's own game) and `/scoreboard?week=10` returns "document not
  found". The revision takes the pairings from the connector's `fantasy_get_matchups` (the team number at the end of
  each teamId is the `mid` value; the user confirmed `.../f1/244399/matchup?week=10&mid1=1&mid2=5` shows a past
  week), fetches each matchup page with an in-page `fetch` + `DOMParser` (the bench table is already in the HTML, no
  click), and checks every team's starters against the connector's official score. All 24 pairings used in the
  2026-12-02 backfill were verified that way. Original failure for reference: the `/matchup` page has no "View Matchup"
  links and `/scoreboard?week=10` returns "document not found".

