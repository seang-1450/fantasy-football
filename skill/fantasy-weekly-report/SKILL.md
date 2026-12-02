---
name: fantasy-weekly-report
description: Build the weekly Commissioner's Report (a 2-page PDF with matchup recaps, bench blunders, weekly awards, waiver wire report and playoff odds) for the user's Yahoo fantasy football leagues, Drawing Dead and Buzzards Bay Fantasy Football. Use whenever the user asks for a weekly report, league recap, commissioner's report, playoff odds, waiver wire report or awards for either league, or mentions Drawing Dead, Buzzards Bay or their fantasy football leagues, even if they don't name this skill. It pulls league data from the LeagueLoom connector, checks the numbers against Yahoo's own totals, computes perfect lineups and playoff odds with bundled scripts, then writes the report. Also use it to write the report from an already-built data file (the week-N .json or -prompt.md file from the out folder), or to build the data file only.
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
  beside it) for each league, tell them the warnings, and say to upload either file to a new chat with this
  skill and ask for the report.
- **Writing only:** the user uploads `out/<league>-week-N.json` or `-prompt.md`, or says the data is already
  built. Skip steps 1 to 5: no connector, no Yahoo pages, nothing to recompute. Copy `app/` as in step 0 and run
  `node scripts/check-report-data.js <file>` (without Node, read the JSON directly). It lists the matchups,
  whether player-level data is present, the null awards to skip, the waiver adds with their costs, and the
  warnings. Tell the user the warnings, check the file's week is the one they asked for, and compare the waiver
  costs with what they know (costs are the one part the score checks don't cover). Then go to step 6.

The code lives in `app/` next to this file. The skill folder may be read-only, so work in a copy.

## 0. Setup and self-test (do this first, it takes a minute)

```bash
cp -r <this skill folder>/app /tmp/ffl && cd /tmp/ffl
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
| `fantasy_get_transactions` (limit 100) | `transactions.json` |
| `fantasy_get_matchups`, week W, `include_players: true` | `matchups-W.json` |
| `fantasy_get_matchups`, each later regular-season week (up to the league's last regular week in the config) | `matchups-<w>.json` |

Write the JSON exactly as returned, with code (a heredoc into the file), never from memory.
Transactions are not grouped by week; the scripts keep only those inside the week's Tue-Mon
window, so there is no need to filter them yourself.

## 3. Get the Yahoo page data

The connector has no per-player points, projections, streaks, move counts or division records,
and the report needs them.

**Player points and bench totals.** If the user's `yahoo-fantasy-week-player-json` skill is
available (it needs Claude in Chrome on their logged-in Yahoo tab), run it for each league and
week. It returns one JSON object, `{ "players": {...}, "benchTotals": {...} }`, read straight from
the page's tables, so nothing is misread from an image. Save that object as
`data/<folder>/player-points.json`. The scripts accept it as is, including the bench totals used
in verification. If that skill isn't available, use the prompt in `references/chrome-capture.md`,
or transcribe screenshots, producing the same shape.

Ask the user to **upload** the JSON as a file rather than pasting a large block (an upload lands
in the sandbox, so nothing has to be retyped).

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
typo, most often a team defense. Resolve every one with the user before continuing. Showing the
user a clean verification is what makes the rest of the report trustworthy.

## 5. Build the data file

```bash
node scripts/report-leagueloom.js data/<folder> --league <leagueKey> \
  --points data/<folder>/player-points.json
```

This writes `out/<league>-week-N.json` (the only source of facts for the report) and a
`-prompt.md` next to it. Read the printed warnings and tell the user about them before writing
the PDF. If a league is missing from `config/leagues.json`, ask the user for its divisions,
number of playoff teams, wild-card rule and last regular-season week, and add them to the config
copy (see the existing entries for the shape).

## 6. Write the report

Follow `references/report-spec.md` for the layout, section list, field meanings and voice. The
essentials: page 1 has a title, a short italic subhead and one headline-plus-paragraph per
matchup; page 2 has the playoff picture table, weekly awards table and waiver wire table. Every
number comes from the data file, and null awards are skipped, not filled in. Produce a real
2-page PDF with whatever PDF tooling the environment has (reportlab, or HTML to PDF), check
both pages by looking at them, and give the user the file.

Finish with a short note: the warnings, anything you left out and why, and (if the user is
comparing with a past report) that perfect-lineup scores here are true maximums, so they can be
a little higher than numbers done by hand.

## Known limits

- Buzzards Bay's tiebreakers start with head-to-head record, which the odds simulation does not
  model, so very close ties can differ from Yahoo's. The script's warning says so.
- A player with Yahoo "IR" status on the bench can't start in a league without IR slots, but the
  perfect lineup does not exclude them yet. Mention it if one scored.
- Streaks and move counts are as of when the standings were captured.
