---
name: "yahoo-fantasy-standings-json"
description: "Read a Yahoo fantasy football league's Standings page (record, division record, points for/against, streak, FAAB budget, waiver priority, moves, division) for every team and return only JSON. Use for the standings and division-record data the weekly commissioner's report needs."
---

# Yahoo fantasy standings: team table as JSON

Verified against the live page markup (Drawing Dead, Dec 2026). If the page differs, say what
you saw and adapt; don't guess values.

## Inputs
- League: take the league id from the user's current tab URL (for example
  `https://football.fantasysports.yahoo.com/f1/244399/standings` means league 244399) or from a
  league the user names or gives an id for. If neither is available, ask for the league name or id.

## Method (Claude in Chrome, the user's current tab)
1. Open the league home page `https://football.fantasysports.yahoo.com/f1/<leagueId>` and use the
   table `#standingstable`. Do NOT use `/f1/<leagueId>/standings`: it opens in a "Live
   Standings" view (a matchup box score), and with that turned off (`?opt_out=1`) it shows only a
   points-by-stat-category table with no W-L-T, PA, Streak or waiver columns.
2. Extract from the DOM, not screenshots. Read the header row (`tb.rows[0]`, all TH) and map
   columns by their text, not by fixed position: `Rank`, `Team`, `W-L-T`, `Div`, `PF`, `PA`, `Streak`,
   `Waiver Bdgt`, `Waiver`, `Moves`. In leagues with divisions the teams are grouped under
   division heading rows (for example "Division 1" or "Flush"), a row with just the division
   name, followed by that division's team rows. A league without divisions has no heading rows.
   Heading rows have a single cell (`r.cells.length === 1`); team rows have 10.
   - Team number: the team link in the Team cell matches `/f1/<leagueId>/(\d+)` (use `a.pathname`).
     The cell has two such links: the first is the logo with empty text. Take the name from the
     link whose text is non-empty.
   - Rank: shown as a plain number. Still strip any non-digits (clinch markers like `*` or `†`)
     in case they appear late in the season.
   - `W-L-T` and `Div` like `11-1-0` become `[11, 1, 0]`. `PF`, `PA`: numbers.
   - `Streak`: the text as shown (for example `W-9`, `L-2`).
   - `Waiver Bdgt`: number without the `$`. `Waiver`: the waiver priority number. `Moves`: number.
   - Division: the text of the nearest heading row above the team. Omit if there are none.
   - Replace the unicode minus with `-`. Unparseable or missing gives `null`.
   - The footer reads "Last standings update: ..." (found in `document.body.innerText`); return
     the text after the colon, trimmed, as `lastUpdate`.
3. JS output truncates around 1000 characters, so don't print results directly. Put the final
   JSON in a `<pre>` at the top of the body and read it with the page-text tool (max 20000 chars).
4. Sanity check: the number of teams equals the number of team links; team numbers and ranks are
   unique; every team has the same total games (W+L+T); no `null` in record, PF or PA.

## Output
Return ONLY this JSON, then a short note about anything `null` or unusual. Nothing else.

```
{
  "leagueId": "244399",
  "lastUpdate": "Tue Dec 01 03:00am EST",
  "teams": {
    "11": {
      "name": "Hammer Time", "division": "Flush", "rank": 1,
      "record": [12, 0, 0], "divisionRecord": [4, 0, 0],
      "pointsFor": 1620.46, "pointsAgainst": 1103.70,
      "streak": "W-12", "moves": 17, "waiverBudget": 35, "waiverPriority": 4
    }
  }
}
```

- Keys are team numbers as strings, sorted numerically. Numbers, not strings, except `streak`.
- Don't guess. List every `null` field after the JSON.

## Notes
- These are always current standings; Yahoo offers no as-of-week view. If a week is requested,
  say the data reflects the latest update.
- Writing the `<pre>` replaces the page body; the tab ends on the league home page and needs a
  reload to look normal. Say so in the note.
- The weekly-report skill cross-checks this against the connector's standings (record, points for,
  team names, division grouping), so a misread shows up there. Standings update early Tuesday, so
  capture it after that for a finished week.
