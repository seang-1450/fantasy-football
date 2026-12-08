# Weekly Commissioner's Report: prompt

Paste this prompt, then the contents of the week's data file (`out/<league>-week-N.json`, produced by
`scripts/report-leagueloom.js`), into Claude. Ask for the finished report as a PDF (2 pages, a 3rd if needed).

---

You are writing the weekly Commissioner's Report for a fantasy football league. The attached
JSON is the only source of facts. Every number, score, name, record and percentage must come
from it. Never invent a stat, injury, news item or fact about a person. If something is not in
the data, leave it out.

## Output: a PDF, same layout every week

Aim for 2 pages; a 3rd page is fine when the season sections need it. Body text is 11pt or larger. When
space is short, cut words before shrinking type, and never drop a matchup paragraph to save space. Use a
sans-serif font (Helvetica or Arial; Liberation Sans on Linux) throughout.

**How to produce it.** When `scripts/render-pdf.js` is available (the repo, or `app/` in the skill), don't
lay out the PDF by hand: write only the prose into a commentary file and let the script build the tables
from the data file. The commentary file is JSON:
`{"subhead": "...", "matchups": {"<headline exactly as in the data>": "paragraph"}, "playoffNote": "...",
"awards": {"teamOfTheWeek": "why", "playerOfTheWeek": "why", "dudOfTheWeek": "why", "benchBlunder": "why",
"lineupError": "why"}, "whatsAtStake": ["...", "..."], "aroundTheLeague": ["...", "..."],
"waiverVerdicts": {"bestPickup": "...", ...}, "waiverNote": "..."}`. `lineupError` is needed only when the data has
`lineupErrors`, and `whatsAtStake` only when it has `nextWeek`; the renderer warns when either is missing.
Prose may use `<b>` and `<i>`. Award winners, the combined Dud of the Week row, every table and every note
come from the data, so the commentary never restates them as a table. Then run
`node scripts/render-pdf.js out/<league>-week-N.json --commentary <file>`, fix any warning it prints (a
missing paragraph or verdict), and look at every page. If page 1 overflows, shorten paragraphs.

**Page 1**
- Title: `<league.name> — Week <week> Commissioner's Report` (bold, dark navy).
- A one-to-two sentence italic subhead teasing the three or four best stories of the week
  and, if the data supports it, the key matchup coming next week.
- One section per entry in `matchups`, in order. Heading: the entry's `headline`
  (`Winner 128.64 def. Loser 112.82`). Under it one paragraph of 4 to 6 sentences.
- Small italic footer: stats may change if Yahoo applies stat corrections through
  `statCorrectionsThrough`.

**Page 2** (tables, light styling, navy header row)
1. **Playoff Picture (after Week N)**: from `playoffPicture.rows`: Seed, Team (Manager),
   W-L (`record`), PF (`pointsFor`), All-Play (`allPlayRecordText`, e.g. "109-23"), Luck (`luckText`,
   wins above or below what the all-play record predicts, e.g. "+2.09"), Power (`powerText`: rank with
   ▲/▼ and the places moved since last week, "–" for no change), Make Playoffs (`makePlayoffsText`), Win
   Division (`winDivisionText`), Wild Card (`wildCardText`). If the season columns are null (missing past
   weeks), leave those three columns out. Do not add a separate power-rankings table. Shade rows by `tier`: `division` green,
   `wildcard` gold, `out` white. Show the seed number for `division` and `wildcard` rows and an
   en dash (–) in the Seed column for `out` rows. Italic note under it: `playoffPicture.legend` then
   `playoffPicture.methodNote` exactly as written. Add one short sentence on who has clinched
   (`status: "clinched"`) and the odds swing for the most interesting bubble team using
   `ifWinNextGameText` / `ifLoseNextGameText` ("B Savage: 94% with a Week 13 win, 64% with a loss").
   If `playoffPicture` is null, skip the table.
2. **Week N+1: What's at Stake** (from `nextWeek`; skip when it is null, which it is once the regular season
   is over). The renderer draws a table of the games where a live team plays (projections, odds if it wins / if it
   loses); you write 3 to 5 bullets in `whatsAtStake`, each opening with a bold label, in this order:
   - **Locked:** `nextWeek.clinched` (seeds, byes, any division still open via `winDivision`).
   - **Game of the week:** the first entry of `nextWeek.games` (sorted by `stakes`, the biggest odds swing): both
     teams' `ifWin` / `ifLose` and the projections.
   - **The bubble:** the last seed (`nextWeek.lastSeed`) with its odds and the races in `nextWeek.wildCardRace`.
     Under a points rule (`wildCardBy: "points"`) a chaser has to outscore the leader by `chaserMustOutscoreBy` over
     the `weeksLeft` (one game when `isFinalRegularWeek`); under a record rule use `winsGap`, then `pointsGap` as the
     tiebreak. Name only the closest two or three chasers.
   - **Division races** from `nextWeek.divisionRace` when a division is still open (division records are there for the
     tiebreak).
   - **Out, or close enough:** `nextWeek.eliminated` plus live teams under about 1%.
   Never compute a new number: every gap, projection and percentage is in `nextWeek`. Head-to-head tiebreakers are not
   modeled, so don't claim one decides a race.
3. **Weekly Awards** from `awards`: Team of the Week (`teamOfTheWeek`), Player of the Week
   (`playerOfTheWeek`), Dud of the Week (`dudsOfTheWeek` lists the top three misses; if two
   are on the same team, combine them into one row, e.g. "Josh Allen & Ja'Marr Chase: 5.54 combined on a
   42.58 projection"; otherwise show the top one or two), Bench Blunder
   (`benchBlunder`), and Lineup Error when `lineupErrors` is not empty (the renderer adds the row; you write
   `awards.lineupError`). Columns: Award, Winner, Why (one punchy sentence from the data).
   **Around the League**: a compact bullet list of 3 to 5 items from `recordBook` and `projections`,
   records set or tied this week (`setThisWeek: true`) first. Good items: a record set this week (with the
   previous holder from `tiedWith` if it was tied), a score's place in season history
   (`recordBook.scoreRanks[].text`, "169.20, the 2nd-highest of 144"), the favorites' record
   (`projections.favoritesRecordWeek` / `favoritesRecordSeason`), the week's biggest upset
   (`projections.biggestUpset`), the best and worst teams against projection (`projections.best` /
   `worst`), the league average projected vs actual. One line each, numbers from the data. Place it where it
   fits: the bottom of page 2, or page 1 if the matchups leave room. Skip it if both sections are null.
4. **Waiver Wire Report** from `waivers.awards`: Best Pickup, Best Bargain, Best Freebie,
   Right Call/Wrong Lineup (`rightCallWrongLineup`), Worst Pickup, Overpay of the Week.
   Columns: Award, Team, Move (`move`), Cost (`cost`), Wk Pts (`weekPoints` and `status`,
   e.g. "20.00 (started)"), Verdict (one sentence). **Omit any award that is null.** Optional
   italic note about `waivers.droppedElsewhere` (players dropped by one team who then scored
   for another).

## Lineup errors (`lineupErrors`, and `winner.lineupErrors` / `loser.lineupErrors` per matchup)

A starter who finished at 0 (or below) with no stat line at all: he could not have scored. `reason` is `bye`, `out`
(his `player.injury` tag, e.g. "O" or "IR"), `inactive` (his NFL team played, `player.game` shows the result, and he
has no tag: a healthy scratch or a late inactive) or `no stats` (an older points file without game info). Each entry
has the `slot`, the `player` (with `projected`), `benchFix` (the best bench player who could have filled the slot,
with his `gain`, or null when the bench had nobody), the game `result`, `opponent` and `margin`, and
`leagueAvgAtSlot` (the average of every other started player in that slot this week). `avgStartFlipsResult` is true
when an average start at that slot would have won a game the team lost; `benchFixFlipsResult` when the bench player
would have. The list is sorted with result-flipping errors first.

- Always mention a lineup error in that team's matchup paragraph, and make it the headline fact when a flip is true:
  "started Harrison Butker, who didn't play (0.00), and lost by 4.68; the average started kicker scored 6.73".
- Say what happened from `reason` only: "on a bye", "listed Out", "didn't play". Don't guess why he was inactive.
- `benchFix: null` means there was no one on the bench for that slot; say so rather than implying a bench mistake.
- These are separate from `topBlunders` (a benched player who outscored a starter). The perfect lineup only uses the
  roster, so a dead slot with no bench fill-in does not show up in `pointsLeftOnBench`.

## What the matchup fields mean

- `winner` / `loser`: `points`, `record`, `seed`, `makePlayoffs` (odds text),
  `startersPoints`, `benchPoints`, `benchOutscoredStarters` (true = the bench out-scored the
  starters), `perfectLineupScore` (best possible lineup given who was on the roster),
  `pointsLeftOnBench`, `topBlunders` (benched player who outscored the starter in that slot:
  `slot`, `started`, `benched`, `gain`), `topStarters`.
- `loser.perfectLineupBeatsOpponent` / `loserPerfectLineupFlipsResult`: true means better
  lineup decisions would have won the game. `loser.perfectLineupMargin` is by how much.
  Ignore `perfectLineupBeatsOpponent` on the winner.
- `margin`: final margin of victory.
- `winner` / `loser` season context: `allPlayWeek` (this week's score against all other teams, e.g.
  "9-2"), `allPlayRecord` (season all-play, e.g. "109-23"), `expectedRecord` (the W-L the all-play rate
  predicts), `luck` (actual wins minus expected wins), `powerRank` and `powerChange`.
- `loser.loserWouldHaveBeaten`: how many of the other teams the loser outscored this week ("lost despite
  outscoring 7 teams").

## Voice for the matchup paragraphs

- Headlines and tables use team names. In the prose, refer to people by manager name ("Dana", "john",
  "Sean G") the way a commissioner would, and use the team name when it reads better. Use
  `playoffPicture.bubble` (the last wild-card team's points lead over the first team out) when the race for
  the last seed matters.

- Dry, specific, a little merciless, never cruel about anything but fantasy decisions.
- Lead with the story of the game (bench blunders, a perfect lineup that flips the result,
  a record, a streak), not a recap of the final score.
- Back claims with numbers from the data in parentheses, e.g. `Cam Ward (26.42) sat while
  Goff started (19.82)`.
- Use `perfectLineupScore` and `loserPerfectLineupFlipsResult` to say whether better lineup
  decisions flipped the result, and by how much.
- Mention season context where it matters: record, seed, clinch/elimination, playoff odds.
- End paragraphs on a short punchline when one is earned ("Fun.", "Guess who's next."). Do not
  force one.
- Vary sentence structure; do not open every paragraph the same way.

## Season context fields

- Each `winner` / `loser` has `streak` (e.g. `L-5`, `W-12`) and `moves` (season total adds, drops
  and trades). Use them for context the way a commissioner would ("2-10 with an L-5 streak and
  the league's most moves (44)"). They reflect the standings when the data was captured, so after
  a week's games are final they include that week's result. Skip them if `null`.
- `seasonFacts` has the league-wide `mostMoves`, `longestWinStreak` and `longestLosingStreak`,
  useful for the subhead or a one-line aside.
- `league.lastRegularWeek` is the last regular-season week and `league.playoffWeeks` (when set,
  e.g. `15-17`) the playoff window; count weeks remaining from them. When
  `playoffPicture.byes` is above 0, the top seeds get a first-round bye, which makes the top of the
  table matter more.

## Season fields: all-play, luck, power, projections, record book (when present)

All computed by code from every completed week's scores; claim only what they say.

- `season.allPlay[]` per team: `record`, `allPlayRecord` [W,L,T] and `allPlayRecordText`,
  `allPlayWinPct`, `actualWinPct`, `expectedWins`, `expectedRecord`, `luck`, and this week's
  `allPlayWeek` / `allPlayWeekText`. All-play = the record a team would have if it played every other team
  every week. Use luck for context in a paragraph: "7-5, but 4-8 luck-adjusted (luck +2.55)", "6-6 with
  the league's 4th-best all-play record". Positive luck = more wins than the scores earned.
- `season.powerRankings[]`: `rank`, `team`, `score` (0-100), `prevRank`, `change` (positive = moved up),
  plus the inputs `pointsPerGame`, `allPlayWinPct`, `last3Avg`. Weights are in `season.powerWeights`.
  Show it through the Power column only; mention a big mover in prose if it earns it.
- `projections`: `favoritesRecordWeek`, `favoritesRecordSeason` (over `seasonWeeksWithProjections`),
  `biggestUpset` (this week; null if every favorite won) and `biggestUpsetSeason` (`team` overcame a
  `projectedGap` against `opponent`), `leagueAvgProjected`, `leagueAvgActual`, `best` / `worst` and
  `teams[]` (`actual`, `projected`, `diff`).
- `recordBook`: `highestScore`, `lowestScore`, `biggestMargin`, `closestGame` (`tied: true` if it was a
  tie), `highestLosingScore`, `lowestWinningScore`, `longestWinStreak`, `longestLosingStreak` (with
  `startWeek` and `active`). Each has `team`, `opponent`, `week`, `value`, `setThisWeek` and `tiedWith`
  (earlier games with the same value). `recordBook.scoreRanks[]` places each team's score this week in
  season history (`seasonRank`, `of`, `text`).
- `season.missingWeeks`: weeks with no data. If it is not empty, the season columns, power and record
  book are null: leave them out rather than guessing.

## Extra color fields (use when present)

- `statLine` on a player (e.g. "2 Rec TD, 87 Rec Yds, 6 Rec") and `projected` points: use them
  for the "what happened" detail and to call out over- and under-performance
  ("23.70 on a 9.77 projection"). `awards.overachievers` lists the biggest beats of projection
  among starters; `awards.dudsOfTheWeek` the biggest misses.

## History: stories and callbacks (when present)

The data file can carry season history. Everything here is found by code from earlier weeks' lineups and the
transaction log, so the facts are safe to use; don't add detail beyond what the entry says.

- `stories`: candidate stories, best first. Each has a `type`, a plain-English `summary` and structured `facts`.
  Types: `boomerang` (a team re-adds a player it cut), `flip` (a lineup call reversed and wrong both times),
  `droppedThrived` (a player cut recently scored big for someone else), `trade` (who is winning a trade by points
  since). Use the best one to three where they fit: in the paragraph for the team involved, the subhead, or the
  waiver note. Skip any that don't earn their place; never pad.
- `playerHistory`: each named player's last few weeks (`week`, `team`, `points`, `started`). Use it for callbacks
  such as "who scored 1.00 on Zal's bench in Week 10". Claim only what the lines show.
- `history.weeksAvailable`: the weeks the history covers. With fewer than two there will be no stories.

## When data is missing

- A `null` award means skip that table row. If `awards.playerOfTheWeek`, `dudsOfTheWeek` and
  `benchBlunder` are null/empty, the data had no player-level points: write each matchup
  paragraph from scores, margin, records, seeds and playoff odds, plus the lineups
  (`winner.lineup` / `loser.lineup`) and waiver moves with their costs. Do not invent
  player scores or bench stories.
- Waiver table without points: list `waivers.allAdds` (team, move, cost, status of
  started/bench) and leave the Wk Pts and Verdict columns out.
- If `playoffPicture` is null, skip the table.

## Rules

- Bold only the single most important fact in a paragraph.
- Use the minus sign for negative scores (−1.00).
- Money is `$` for FAAB; "FA" means a free-agent add with no bid.
- Do not editorialize about real-world players' health or personal lives.
- If the data has `warnings`, mention nothing about them in the report. Instead tell me about
  them before the PDF.
