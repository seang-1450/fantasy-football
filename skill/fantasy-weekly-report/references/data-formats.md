# Input file formats

All files are JSON in `data/<league-folder>/`. These are the fields the scripts read; anything
else in the LeagueLoom output can be dropped to keep files small. Team numbers below are the
number at the end of a team id (`470.l.244399.t.11` -> `11`).

## From the LeagueLoom tools

`league-info.json`
```json
{"league":{"leagueId":"470.l.244399","name":"Drawing Dead","season":"2026",
 "teams":[{"teamId":"470.l.244399.t.11","name":"Hammer Time","owners":["Sean G"]}],
 "rules":{"startingSlots":{"QB":1,"RB":2,"WR":2,"TE":1,"W/R/T":2,"DEF":1},"benchSize":6,"irSize":0,
          "waiverType":"FAAB","playoffTeams":6},
 "extra":{"Current week":13}}}
```

`standings.json`
```json
{"standings":[{"rank":1,"teamId":"...t.11","teamName":"Hammer Time","wins":12,"losses":0,"ties":0,
 "pointsFor":1620.46,"pointsAgainst":1103.7}]}
```

`matchups-<week>.json` for the report week (with lineups), every earlier week 1 .. W-1 and later weeks
(those without `players`)
```json
{"week":12,"matchups":[{"week":12,
 "home":{"teamId":"...t.11","teamName":"Hammer Time","points":128.64,"projectedPoints":119.54,
   "players":[{"playerId":"470.p.32671","name":"Joe Burrow","position":"QB","proTeam":"CIN",
               "slot":"QB","starter":true}]},
 "away":{"teamId":"...t.12","teamName":"Let James Cook","points":112.82,"projectedPoints":104.82,"players":[]},
 "final":true,"winner":"HOME"}]}
```
Earlier weeks: same shape, `"final":true`, real `points`, no `players` needed (they feed the season
sections; `projectedPoints` is used where present). Future weeks: `"final":false`, points 0, no `players`.

`transactions.json`
```json
{"transactions":[{"id":"470.l.244399.tr.264","type":"WAIVER","status":"COMPLETE",
 "timestamp":1795596861000,
 "items":[{"action":"WAIVER","player":{"id":"470.p.41845","name":"RJ Harvey","position":"RB","proTeam":"DEN"},
           "toTeamId":"...t.11","toTeamName":"Hammer Time","bid":4},
          {"action":"DROP","player":{"id":"470.p.34047","name":"Rachaad White","position":"RB","proTeam":"WAS"},
           "fromTeamId":"...t.11","fromTeamName":"Hammer Time"}]}]}
```
`type` is `ADD` (free agent, no bid), `WAIVER` (FAAB claim; `bid` may be 0) or `TRADE`.
`timestamp` is milliseconds. Entries whose `items` were trimmed by the connector are skipped with a warning.

## From the Yahoo pages (user supplies)

`player-points.json`: either the combined output of the `yahoo-fantasy-week-player-json` skill,
`{ "players": {...}, "benchTotals": {...} }`, or just the players map. Keys are a numeric Yahoo
player id, or the exact name for defenses.
```json
{"40901":{"points":23.70,"projected":9.77,"stats":"2 Rec TD, 87 Rec Yds, 6 Rec","status":null,"game":"Final W 27-9 vs Jax"},
 "30346":{"points":0,"projected":3.77,"stats":null,"status":null,"game":"Final W 17-10 @ LAR"},
 "Patriots":{"points":12,"projected":7.88,"stats":"2 Fum Rec, Pts Allow 7-13, 2 Sack","status":null,"game":"Final L 24-26 vs Buf"}}
```
`status` (Yahoo's injury tag: "O", "Q", "IR", ...) and `game` (the game cell: "Bye" or "Final W 17-10 @ LAR") are
optional; when present they give each lineup error its reason (bye, out, inactive), and without them the reason is
"no stats". A bare number also works (`"40901": 23.7`). An entry with `points: null` is a player with no reading
(bye week, inactive) and counts as 0; the verification totals confirm it. Defense keys may be the nickname
(`"Bears"`), the city Yahoo sometimes shows (`"Chicago"`), or the full name (`"Chicago Bears"`), whichever
form the connector uses: all 32 teams are mapped (`src/points.js`). For New York and Los Angeles a city key
can belong to only one of the two teams, so prefer nicknames there. Use ids as in `470.p.<id>`, or the plain number.

`bench-totals.json` (only if not inside the combined file): `{"Hammer Time":42.40,"Let James Cook":59.02}`

`history` (one file per league, written by the build and passed back next time): a season ledger.
```json
{"version":1,"leagueKey":"470.l.244399",
 "weeks":{"12":{"teams":{"470.l.244399.t.9":{"name":"...","manager":"Joshua","points":85.26,
   "lineup":[{"id":"470.p.41293","name":"Jalen Coker","position":"WR","slot":"BN","starter":false,
              "points":27.2,"projected":9.32}]}}}},
 "transactions":[{"key":"...tr.265","type":"add/drop","status":"successful","timestamp":1795596861,"week":12,
   "faab":3,"players":[{"id":"...","name":"Will Shipley","position":"RB","action":"add",
                        "fromTeamKey":null,"toTeamKey":"...t.4"}]}]}
```
Past weeks are backfilled with `--week N --history-only` (see SKILL.md); each needs `matchups-N.json` and a
points file for that week.

`standings-page.json`: output of the `yahoo-fantasy-standings-json` skill
```json
{"leagueId":"244399","lastUpdate":"Tue Dec 01 03:00am EST",
 "teams":{"11":{"name":"Hammer Time","division":"Flush","rank":1,"record":[12,0,0],
                "divisionRecord":[4,0,0],"pointsFor":1620.46,"pointsAgainst":1103.7,
                "streak":"W-12","moves":17,"waiverBudget":35,"waiverPriority":4}}}
```
(The older `standings-extras.json` `{"11":{"streak":"W-12","moves":17}}` and
`division-records.json` `{"11":[4,0,0]}` still work and take priority if present.)

# Output: season fields in `out/<league>-week-N.json`

Computed by `src/season.js` from every final week's team scores (`matchups-1..N.json`). If a week from 1 to
N-1 is missing, `season.missingWeeks` names it, a warning says so, and the fields marked * are null (the
`allPlay` entries keep only this week's line).

`season`
- `weeksCovered`, `missingWeeks`: week numbers.
- `allPlay[]`* per team, sorted by all-play win %: `team`, `key`, `record` ("7-5" from the games),
  `allPlayRecord` [W,L,T] (each week against every other team's score) and `allPlayRecordText`,
  `allPlayWinPct` ((W + T/2) / games, 2 dp), `actualWinPct`, `expectedWins` (all-play win % x games, 2 dp),
  `expectedRecord` (expected wins rounded, as "W-L"), `luck` (actual wins, ties as half, minus expectedWins,
  2 dp), and always `allPlayWeek` [W,L,T] / `allPlayWeekText` for this week.
- `powerRankings[]`*: `rank`, `team`, `key`, `score` (0-100, 1 dp), `prevRank` (same calculation through
  week N-1), `change` (prevRank - rank; positive = up), and the inputs `pointsPerGame`, `allPlayWinPct`,
  `last3Avg`. Each input is min-max normalized across the league (all equal = 0.5), then weighted.
- `powerWeights`: the weights used, from `powerWeights` in `config/leagues.json`
  (default `{"pointsPerGame":0.4,"allPlayWinPct":0.3,"last3Avg":0.3}`).

`projections` (null if this week has no projections). A favorite is the team with the higher
`projectedPoints`; equal or missing projections mean no favorite.
- `favoritesRecordWeek`, `favoritesRecordSeason` ("W-L" or "W-L-T"), `seasonWeeksWithProjections`.
- `biggestUpset` (this week, null if every favorite won) and `biggestUpsetSeason`: `{week, team (the
  underdog), opponent, projectedGap, projected, opponentProjected, points, opponentPoints}`.
- `leagueAvgProjected`, `leagueAvgActual` (this week), `teams[]` `{team, projected, actual, diff}` sorted by
  `diff`, and `best` / `worst` (first and last of `teams`).

`recordBook`* (weeks 1..N): `highestScore`, `lowestScore`, `biggestMargin` (team = winner),
`closestGame` (`tied: true` for a tie), `highestLosingScore` (team = loser), `lowestWinningScore`
(team = winner), `longestWinStreak`, `longestLosingStreak` (value = games, plus `startWeek` and `active`;
`opponent` is the last game's). Each is `{team, opponent, week, value, setThisWeek, tiedWith[]}`; on a tie the
latest game holds the record and the earlier ones are in `tiedWith`, so a record tied this week shows
`setThisWeek: true`. `scoreRanks[]`: each team's score this week among all team scores this season,
`{team, points, seasonRank (1 = highest), of, tied, text}` ("2nd-highest of 144", "lowest of 144").

Also added elsewhere:
- each matchup `winner` / `loser`: `allPlayWeek`, `allPlayRecord`, `expectedRecord`, `luck`, `powerRank`,
  `powerChange`; the loser also has `loserWouldHaveBeaten` (how many other teams its score beat this week).
- each `playoffPicture.rows[]` entry: `allPlayRecordText`, `luck`, `luckText` ("+2.09", "−1.00"),
  `powerRank`, `powerChange`, `powerText` ("3 ▲1", "4 ▼1", "1 –").
