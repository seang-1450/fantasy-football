---
name: fantasy-weekly-report
description: Build the weekly Commissioner's Report (a PDF of about 2 pages with matchup recaps, bench blunders, weekly awards, waiver wire report, playoff odds, all-play luck, power rankings and season records) for the user's Yahoo fantasy football leagues, Drawing Dead and Buzzards Bay Fantasy Football. Use whenever the user asks for a weekly report, league recap, commissioner's report, playoff odds, waiver wire report or awards for either league, or mentions Drawing Dead, Buzzards Bay or their fantasy football leagues, even if they don't name this skill. It pulls league data from the LeagueLoom connector, checks the numbers against Yahoo's own totals, computes perfect lineups and playoff odds with bundled scripts, then writes the report. Also use it to write the report from an already-built data file (the week-N .json or -prompt.md file from the out folder), or to build the data file only.
---

# Weekly fantasy football Commissioner's Report

The report mixes hard numbers (scores, perfect lineups, playoff odds, waiver costs) with witty
commentary. The numbers are computed by bundled scripts and verified against Yahoo's own totals,
because a model reasoning through a 20,000-run playoff simulation or the best possible lineup
will get it wrong. You write the commentary and the PDF only from that verified data file. Never
invent or "fix" a number.

## Modes

- **Full run (default):** steps 0 to 6 below.
- **Data only:** the user wants the numbers built but the writing done elsewhere (for example in a chat on a
  larger model). Do steps 0 to 5, then stop. Give the user `out/<league>-week-N.json` (and the `-prompt.md`
  beside it) and the updated `out/<league>-history.json` for each league, tell them the warnings, and say to upload either file to a new chat with this
  skill and ask for the report.
- **Writing only:** the user uploads `out/<league>-week-N.json` or `-prompt.md`, or says the data is already
  built. Skip steps 1 to 5: no connector, no Yahoo pages, nothing to recompute. Copy the skill folder as in step 0 and run
  `node scripts/check-report-data.js <file>` (without Node, read the JSON directly). It lists the matchups,
  whether player-level data is present, the null awards to skip, the waiver adds with their costs, and the
  warnings. Tell the user the warnings, check the file's week is the one they asked for, and compare the waiver
  costs with what they know (costs are the one part the score checks don't cover). Then go to step 6.

The code lives in `app/` next to this file. The skill folder may be read-only, so work in a copy of the whole folder:
the build reads `references/report-spec.md` (next to `app/`) to write the `-prompt.md` file.

## 0. Setup and self-test (do this first, it takes a minute)

```bash
rm -rf /tmp/ffl-skill && cp -r <this skill folder> /tmp/ffl-skill && cd /tmp/ffl-skill/app
node --version        # needs v20.6 or newer
node scripts/report-leagueloom.js examples/leagueloom-a --league 470.l.100001 \
  --points examples/leagueloom-a/player-points.json
```

The self-test should print `Sunday Funday League, week 12` and write `out/...json`. If `node` is
missing or too old, say so plainly and stop: tell the user this chat cannot run the scripts and
suggest a Claude Code session on the repo instead. Do not substitute estimated numbers.

## 1. Pick the league and week

Leagues (config is in `config/leagues.json`: rules, divisions, playoff setup):
- Drawing Dead: `470.l.244399`, folder name `drawing-dead`
- Buzzards Bay Fantasy Football: `470.l.234519`, folder name `buzzards-bay`

The report week is the last finished week. Yahoo weeks run Tuesday to Monday and stat corrections
run through Thursday, so ask which week if the user didn't say. Do both leagues unless told
otherwise. Make a folder per league: `mkdir -p data/<folder>`.

## 2. Pull league data with the LeagueLoom tools

Use the LeagueLoom connector's `fantasy_*` tools with `response_format: "json"` and
`league_query` set to the league name. Save each result as a file in `data/<folder>/`. Exact
shapes and which fields can be trimmed to keep the files small are in
`references/data-formats.md`; the scripts only read the fields listed there.

| Tool | Save as |
|---|---|
| `fantasy_get_league_info` | `league-info.json` |
| `fantasy_get_standings` | `standings.json` |
| `fantasy_get_transactions`, `week: W`, `limit: 30` | `transactions.json` |
| `fantasy_get_matchups`, week W, `include_players: true` | `matchups-W.json` |
| `fantasy_get_matchups`, every earlier week 1 .. W-1 (no `include_players`) | `matchups-<w>.json` |
| `fantasy_get_matchups`, each later regular-season week (up to the league's last regular week in the config) | `matchups-<w>.json` |

The earlier weeks are small (team scores and projections, `final: true`) and feed the season sections:
all-play records and luck, power rankings, the projection report card and the record book. Pull all of
them every run; the build skips those sections and names the missing weeks if any are absent.

Transactions: with limit 100 the connector drops `items` on older entries (`omittedFrom:
transactions[].items`), so use limit 30, which returns full items. For Yahoo the connector ignores `week`
and returns the newest moves ("not grouped by week"), so 30 covers the report week only when the run is
soon after the week ends. The build warns if the list starts after the week began or if a week-W entry
has no items; then pull again with a larger limit and check that week's entries still have items.

Write the JSON exactly as returned, with code (a heredoc into the file), never from memory.
Older moves are lost unless the season history file keeps them (see History). The scripts keep only the week's Tue-Mon
window for the report, so there is no need to filter them yourself.

## 3. Get the Yahoo page data

The connector has no per-player points, projections, streaks, move counts or division records,
and the report needs them. The player skill also records each player's injury tag (`status`) and game cell
(`game`, e.g. "Bye"), which the report uses to explain lineup errors (a starter who couldn't score).

**Player points and bench totals.** If the user's `yahoo-fantasy-week-player-json` skill is
available (it needs Claude in Chrome on their logged-in Yahoo tab), run it for each league and
week. It returns one JSON object, `{ "players": {...}, "benchTotals": {...} }`, read straight from
the page's tables, so nothing is misread from an image. Save that object as
`data/<folder>/player-points.json`. The scripts accept it as is, including the bench totals used
in verification. If that skill isn't available, use the prompt in `references/chrome-capture.md`,
or transcribe screenshots, producing the same shape.

Ask the user to **upload** the JSON as a file rather than pasting a large block (an upload lands
in the sandbox, so nothing has to be retyped).

Tip for the player skill: it needs each week's matchup pairings. Yahoo's matchup page may not list them and
`/scoreboard` can 404, so take the pairings from `fantasy_get_matchups`; the team number at the end of each
teamId (`...t.9` -> `9`) is the `mid1` / `mid2` value. These pairings have been checked against official scores
for every matchup in two leagues and two weeks.

**Standings page.** If the user's `yahoo-fantasy-standings-json` skill is available, run it for
each league. It returns streaks, move counts, division records and division names for every team;
save its JSON as `data/<folder>/standings-page.json`. The build step cross-checks it against the
connector's standings (team names, record, points for, division grouping) and adds a warning for
anything that doesn't line up. If that skill isn't available, use the second prompt in
`references/chrome-capture.md`, which returns the same shape.

Without `player-points.json` the report still works but skips bench stories, perfect lineups,
Player/Dud of the Week and waiver point totals; say so. Without the standings page it skips
streaks, move counts and the division-record tiebreak inputs.

## 4. Verify before building anything

```bash
node scripts/verify-points.js data/<folder> --points data/<folder>/player-points.json
```

Each team's starters must equal its official score and its bench must equal the page's bench
total (the `benchTotals` in the points file; pass `--bench file.json` only if they come separately). A `BAD` line means a misread number (the line names the team) or a player that sits in a
different slot than the page shows. "NO POINTS" or an unmatched entry usually means a name or id
typo, most often a team defense. A player with a **present entry but no points** (`points: null`: a bye week or inactive player) is counted as 0
and listed as a "no reading"; the totals above prove it right when they say OK, and fail if a null was hiding
real points. Defenses may be keyed by nickname ("Bears"), city ("Chicago") or full name, whichever the connector uses; all 32 teams are mapped. Resolve every one with the user before continuing. Showing the
user a clean verification is what makes the rest of the report trustworthy.

## 5. Build the data file

```bash
node scripts/report-leagueloom.js data/<folder> --league <leagueKey> \
  --points data/<folder>/player-points.json --history <last run's history file, if the user has one>
```

This writes `out/<league>-week-N.json` (the only source of facts for the report), a `-prompt.md` next to
it, and the updated season history `out/<league>-history.json`. Give the user that history file with the
report and tell them to keep it and upload it next time (see History). Read the printed warnings and tell the user about them before writing
the PDF. Warnings to expect from the season and transaction checks, and what to do:
- `Season matchups missing for weeks ...`: pull `fantasy_get_matchups` for those weeks and rebuild; until
  then All-Play, Luck, Power and the record book are null.
- `matchups file for week N has games that are not final`: re-pull that week.
- `Season matchups and standings disagree on ...`: a week file is stale or wrong; re-pull it.
- `... transaction(s) came back without items` or `The transactions file starts at ...`: re-pull
  transactions as described in step 2. If a league is missing from `config/leagues.json`, ask the user for its divisions,
number of playoff teams, wild-card rule and last regular-season week, and add them to the config
copy (see the existing entries for the shape).

## History: stories and callbacks

Your best commissioner lines need earlier weeks: a team buying back a player it cut, a lineup call reversed and
wrong both times, a dropped player who thrived elsewhere, and (in future seasons) who is winning a trade. The
season history file records each finished week's lineups and points plus every transaction seen, and the
build step turns it into `stories` and `playerHistory` in the data file. Chats don't remember anything, so
the file travels with the user (about 30 KB per league-week, so a full season is roughly 0.4 MB per league): pass last run's file with `--history`, and hand back the updated
`out/<league>-history.json` each time. Without one, the report still works and says stories are unavailable.

**Backfill.** To make stories work from the first run, ask the user for the last two or three finished weeks
(the callbacks usually reach back 2 to 4 weeks). For each past week N, per league:
1. `fantasy_get_matchups` week N with `include_players: true` -> `data/<folder>/matchups-N.json`.
2. The user runs `yahoo-fantasy-week-player-json` for week N -> `player-points-N.json`.
3. Verify, then record the week (fix any BAD line first, as in step 4; the first time omit `--history`, and the
   transactions file is the same one for every week):

```bash
node scripts/verify-points.js data/<folder> --week N --points data/<folder>/player-points-N.json
node scripts/report-leagueloom.js data/<folder> --league <leagueKey> --week N \
  --points data/<folder>/player-points-N.json --history-only --history <file> --history-out <file>
```

Do the weeks oldest first or in any order; each is stored by week number and a repeat replaces it. Then run
the normal build in step 5 with `--history <file>`. Trades appear once the league has one; the finder assumes
the connector lists each traded player with the team they left and joined, which is unverified until a real
trade shows up.

## 6. Write the report

Follow `references/report-spec.md` for the layout, section list, field meanings and voice. Two sections depend on
the data: a **Lineup Error** award row and a mention in the team's paragraph whenever `lineupErrors` is not empty
(a starter who scored 0 with no stats: bye, out or inactive), and **Week N+1: What's at Stake** whenever `nextWeek`
is set (every regular-season week but the last); write `awards.lineupError` and the `whatsAtStake` bullets for them. Write the prose
into a commentary file (format in the spec, example in `examples/leagueloom-a/commentary.json`) and render:

```bash
node scripts/render-pdf.js out/<league>-week-N.json --commentary out/<league>-week-N-commentary.json
```

It builds every table and note from the data file, in a sans-serif font, and prints a warning for any
missing paragraph, award reason or verdict. It uses Playwright's Chromium if the environment has it;
otherwise it writes the `.html` (also written with `--html-only`) for another HTML-to-PDF tool. The
essentials: page 1 has a title, a short italic subhead and one headline-plus-paragraph per
matchup; page 2 has the playoff picture table (with All-Play, Luck and Power columns), the What's at Stake
table and bullets, the weekly awards table, a short "Around the League" list from the record book and projection card, and the waiver wire
table. Aim for 2 pages; a 3rd is fine if needed. Keep body text at 11pt or more and cut words before shrinking type. Every
number comes from the data file, and null awards are skipped, not filled in. Produce a real
PDF with whatever PDF tooling the environment has (reportlab, or HTML to PDF), check
both pages by looking at them, and give the user the file.

Finish with a short note: the warnings, anything you left out and why, and (if the user is
comparing with a past report) that perfect-lineup scores here are true maximums, so they can be
a little higher than numbers done by hand.

## Known limits

- Buzzards Bay's tiebreakers start with head-to-head record, which the odds simulation does not
  model, so very close ties can differ from Yahoo's. The script's warning says so.
- Lineup errors are found from points and stat lines: a starter at 0 with no stat line. A kicker who played but
  missed every kick would also show a blank line and be listed as "inactive"; check the game before saying he
  didn't play.
- A player with Yahoo "IR" status on the bench can't start in a league without IR slots, but the
  perfect lineup does not exclude them yet. Mention it if one scored.
- Streaks and move counts are as of when the standings were captured.
- The connector returns only the newest 100 transactions, so a move more than about five weeks old can't be
  recovered; it is only in the history if an earlier run saw it.
- Stories need at least two weeks in the history, and weeks without per-player points are skipped.
- All-play, luck, power rankings and the record book need every week from 1 to W; one missing week turns
  them off (the warning names it). The projection card uses whichever weeks have projections.
- Luck counts a tie as half a win, and power-ranking weights (`powerWeights` in `config/leagues.json`) are
  a judgment call: 40% points per game, 30% all-play win %, 30% last-three-week average by default.
- The record book covers this season only (weeks 1 to W of the regular season), not league history.
- The connector ignores `week` for Yahoo transactions (it always returns the newest moves), so a run long
  after the week, or a week with more than 30 moves, needs a larger limit; the build warns when that happens.
