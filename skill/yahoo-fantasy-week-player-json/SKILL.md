---
name: "yahoo-fantasy-week-player-json"
description: "Read every player's points, projection and stat line for every matchup in a Yahoo fantasy football league week, plus each team's bench total, and return only JSON. Gets the week's pairings from the LeagueLoom connector, reads the player tables from Yahoo's matchup pages in the user's signed-in Chrome, and checks each team against its official score. Use for the player-points data the weekly commissioner's report needs, for the current or any past week."
---

# Yahoo fantasy week: player scores as JSON

## Inputs
- League: take the league id from the user's current tab URL (for example `https://football.fantasysports.yahoo.com/f1/234519/matchup` means league 234519) or from a league the user names or gives an id for. If neither is available, ask for the league name or id.
- Week: use the number the user gives. If none, ask, or use the week shown on the matchup page.

## Method (Claude in Chrome, the user's signed-in tab, plus the LeagueLoom connector)

### 1. Get the pairings from the connector, not from Yahoo's pages
Yahoo's `/matchup` page has no list of the week's matchups (only prev/next links for the user's own game) and
`/scoreboard` can return "document not found". Call the LeagueLoom connector's `fantasy_get_matchups` for the league
and week with `response_format: "json"` (the league by name or id; no `include_players` needed). Each matchup has a
home and away `teamId` like `470.l.244399.t.9`. The number after `.t.` is that team's `mid` value, so the matchup's
page is:

`https://football.fantasysports.yahoo.com/f1/<leagueId>/matchup?week=<W>&mid1=<home number>&mid2=<away number>`

(Example: Drawing Dead week 10, B Savage `t.1` vs Go Kick Your Own Ass `t.5` is `.../f1/244399/matchup?week=10&mid1=1&mid2=5`.)
Keep each team's official score (`points`) from the connector for the check in step 4. If the connector isn't
available, ask the user for the week's pairings (the Schedule tab shows them); don't guess them.

### 2. Fetch each matchup page from inside the signed-in tab
Work from any `football.fantasysports.yahoo.com` tab. For every pair run a same-origin `fetch(url, {credentials:
"include"})`, then `new DOMParser().parseFromString(html, "text/html")`. The bench table is already in the page's HTML
even though it looks collapsed on screen, so no "Show Bench Players" click or navigation is needed. All matchups can
be fetched in one script.

### 3. Extract from the parsed tables, not screenshots
Tables `#statTable1` (starters) and `#statTable2` (bench). Use rows with at least 11 cells whose first cell is a TD.
In a parsed document use `textContent` (collapse whitespace), not `innerText`.
- Left team cells: 0 stats, 1 player, 2 projected, 3 points. Right team cells: 10 stats, 9 player, 8 projected, 7 points.
- Player id: first link in the player cell matching `/players/(\d+)`. If there is no such link (team defenses), use
  the exact name shown (first link text; Yahoo shows either the nickname like "Jets" or a city like "Chicago") as the key.
- Numbers parsed as numbers; replace the unicode minus with `-`. A cell with no number (a dash for a bye week or an
  inactive player) or an unreadable value gives `null`.
- Stat line: cell text with whitespace collapsed, exactly as shown. A blank stat line gives `null`.
- Injury tag (`status`): the first `span` in the player cell whose text is exactly one of O, Q, D, IR, IR-R, IR-NR, NA,
  SUSP, PUP-R, PUP-P, NFI-R, NFI-A, DTD, COV. Otherwise `null`. Don't use the `Pstart-sm` class alone: Yahoo also puts
  "Player Note" text in it.
- Game (`game`): the text of the player cell's `a.F-reset` link plus its next sibling (the opponent), whitespace
  collapsed, e.g. "Final W 17-10 @ LAR". If there is no such link and the cell says "Bye", use "Bye". Otherwise `null`.
  The weekly report uses `status` and `game` to explain a starter who scored 0 with no stats (bye, out or inactive).
- Bench total: the last row of `#statTable2`; left team points in cell 3, right team points in cell 7.
- Team names: the two bold team names in the matchup header (left team first). They must match the connector's names
  for that `mid1` / `mid2`; if they don't, the pairing is wrong, so stop and say which.

### 4. Check before returning
- For each team, the starters' points must add up to the connector's official score for that team, and the bench
  total you read must equal the sum of that team's bench players. Report how many teams matched, and name any that
  didn't. A `null` counts as 0 in these sums (the weekly report does the same and proves it with these totals).
- Every matchup has the same player count (starters + bench for both teams, usually 30), and no duplicate keys.
- Spot check a couple of players against the screen if anything looks off.

### 5. Reading the result back
JS output truncates around 1000 characters, so don't print results directly. Build the whole result in the page, put
it in a `<pre>` at the top of the body as compact JSON, and read it with the page-text tool (max 20000 characters).
A full league week is roughly 15 to 19 KB; if it is longer than the read limit, read it in slices and join them.

## Output
Return ONLY this JSON, then a short note. Nothing else.

```
{
  "players": { "40901": { "points": 23.70, "projected": 9.77, "stats": "2 Rec TD, 87 Rec Yds, 6 Rec",
                           "status": null, "game": "Final W 27-9 vs Jax" } },
  "benchTotals": { "<Team name>": 41.74 }
}
```

- Numbers, not strings; minus sign for negative scores; keys sorted with numeric ids first, then defense names.
- Don't guess. A `null` means the cell had no number or was unreadable.
- The note says: how many of the teams matched their official scores (step 4) and which didn't; how many players
  had `points: null` (expected for bye-week and inactive players); players with `stats: null`; any **starter** with
  0 points and `stats: null` whose `game` is not "Bye" (an inactive or out starter: name him and his team); and
  anything else odd.

## Notes
- This replaces reading "View Matchup" links on the matchup page, which isn't there.
- The same player id can't appear on two teams in a league, so the merged map has no collisions.
- The result feeds the weekly report: it accepts this JSON as is, counts a `null` as 0, and re-checks every team's
  starters and bench against the official score and this bench total.
