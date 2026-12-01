# Claude in Chrome: weekly capture prompts

Use while logged in to Yahoo. Replace WEEK and the league. Leagues: Drawing Dead = 244399,
Buzzards Bay Fantasy Football = 234519.

## 1. Player points (one per league)

If you have the `yahoo-fantasy-week-player-json` skill, use that instead: it reads the page tables directly
and returns `{ "players": {...}, "benchTotals": {...} }`, which the scripts accept as is. The prompt below is the
fallback.

```text
Open my Yahoo Fantasy Football league (league LEAGUE_ID) and go to each matchup for Week WEEK.
For every team in every matchup, read every player on the roster for that week, starters and bench.

Return ONLY a JSON object mapping each player's numeric Yahoo player id to an object:
{ "40901": { "points": 23.70, "projected": 9.77, "stats": "2 Rec TD, 87 Rec Yds, 6 Rec" } }

"points" is the actual fantasy points, "projected" the projected points shown for that week, "stats"
the stat line text exactly as shown. Get the id from the player's link (the number at the end of the
URL). If a player has no link (e.g. a team defense), use the exact name shown as the key. Use
numbers, not strings, and the minus sign for negatives. Use null for anything unreadable and tell me
which player. Do not guess.

Then, separately, return a second JSON object of each team's BENCH TOTAL as shown at the bottom of its
bench table, keyed by team name:
{ "Hammer Time": 42.40 }
```

## 2. Standings extras (one per league)

```text
Open the Standings page of my Yahoo Fantasy Football league (league LEAGUE_ID). For every team return
the team number (the number at the end of its team URL), its Streak (e.g. "W-9") and its Moves count,
and its Div record (W-L-T within division). Return ONLY two JSON objects:
{ "11": { "streak": "W-12", "moves": 17 } }
{ "11": [4, 0, 0] }
Do not guess; use null for anything unreadable.
```
