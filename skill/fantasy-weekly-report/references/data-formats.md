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

`matchups-<week>.json` for the report week (with lineups) and later weeks (without `players`)
```json
{"week":12,"matchups":[{"week":12,
 "home":{"teamId":"...t.11","teamName":"Hammer Time","points":128.64,"projectedPoints":119.54,
   "players":[{"playerId":"470.p.32671","name":"Joe Burrow","position":"QB","proTeam":"CIN",
               "slot":"QB","starter":true}]},
 "away":{"teamId":"...t.12","teamName":"Let James Cook","points":112.82,"projectedPoints":104.82,"players":[]},
 "final":true,"winner":"HOME"}]}
```
Future weeks: `"final":false`, points 0, no `players`.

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
`timestamp` is milliseconds.

## From the Yahoo pages (user supplies)

`player-points.json`: either the combined output of the `yahoo-fantasy-week-player-json` skill,
`{ "players": {...}, "benchTotals": {...} }`, or just the players map. Keys are a numeric Yahoo
player id, or the exact name for defenses.
```json
{"40901":{"points":23.70,"projected":9.77,"stats":"2 Rec TD, 87 Rec Yds, 6 Rec"},
 "Patriots":{"points":12,"projected":7.88,"stats":"2 Fum Rec, Pts Allow 7-13, 2 Sack"}}
```
A bare number also works (`"40901": 23.7`). An entry with `points: null` is a player with no reading
(bye week, inactive) and counts as 0; the verification totals confirm it. Defense keys may be the nickname
(`"Bears"`) or the city Yahoo sometimes shows (`"Chicago"`). Use ids as in `470.p.<id>`, or the plain number.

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
