# fantasy-football

The weekly Commissioner's Report (a PDF of about 2 pages) for my two Yahoo Fantasy Football leagues,
Drawing Dead and Buzzards Bay Fantasy Football. League data comes from the LeagueLoom connector in
Claude; per-player points, projections, streaks and division records come from Yahoo's pages (read by
my Claude in Chrome skills). Scripts turn that into one data file holding every number in the report;
Claude writes the prose, and a script renders the PDF.

## Layout

| Path | Purpose |
|---|---|
| `scripts/report-leagueloom.js` | Builds `out/<league>-week-N.json` and `-prompt.md` from the saved connector + page data |
| `scripts/verify-points.js` | Checks a player-points file against each team's official score and bench total |
| `scripts/render-pdf.js` | Renders the PDF from the data file and a commentary file (Playwright) |
| `scripts/check-report-data.js` | Summarizes a built data file (for writing the report elsewhere) |
| `scripts/build-skill.js` | Bundles the claude.ai skills into `dist/` (`npm run build:skill`) |
| `src/leagueloom.js`, `src/points.js` | Connector JSON and player points to the report's raw shape |
| `src/lineup.js`, `src/analysis.js` | Perfect lineups, bench blunders, lineup errors, weekly awards, waiver-wire grades |
| `src/playoffs.js` | Seeding and Monte Carlo playoff odds (seeded, reproducible) |
| `src/season.js` | All-play records and luck, power rankings, projection card, season record book |
| `src/history.js`, `src/stories.js` | Season history file, stories and past-week callbacks |
| `src/report.js`, `src/render.js` | The report data file (incl. the next-week "What's at Stake" preview) and prompt; the report's HTML page |
| `src/fetch.js`, `src/parse.js` | Yahoo Fantasy API JSON parsing (for when API access is approved; no live client yet) |
| `config/leagues.json` | Per-league rules, divisions, playoff setup, power-ranking weights |
| `fixtures/` | **Synthetic** sample data for tests and demos |
| `prompts/weekly-report.md` | The report spec and prompt (shipped in the skill) |
| `skill/` | Sources of the claude.ai skills |

Needs Node 20.6+, no runtime dependencies. `npm test` runs the tests.

## Weekly flow

The full steps (which connector calls, which files, what to verify) are in `CLAUDE.md` and in
`skill/fantasy-weekly-report/SKILL.md`. In short, per league:

1. Save the LeagueLoom results (league info, standings, transactions, every week's matchups, the
   report week with players) into `captures/<league>/`.
2. Add the Yahoo page data: `player-points.json` (from the `yahoo-fantasy-week-player-json` skill) and
   `standings-page.json` (from `yahoo-fantasy-standings-json`).
3. `node scripts/verify-points.js captures/<league> --points captures/<league>/player-points.json`
4. `node scripts/report-leagueloom.js captures/<league> --league <leagueKey> --points ... --history <last history file>`
5. Claude writes the prose into a commentary file (example: `fixtures/leagueloom-a/commentary.json`), then
   `node scripts/render-pdf.js out/<league>-week-N.json --commentary <file>`.

Read the printed warnings before writing the report.

## Commands

```bash
npm test             # tests on the synthetic fixtures
npm run preview      # offline demo of the Yahoo-API-shaped path (fixtures/league-a)
npm run build:skill  # bundle the claude.ai skills into dist/
```
