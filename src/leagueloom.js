import { findPointsKey, isCityKey, readEntry } from "./points.js";
// Adapter: LeagueLoom connector output (JSON from its fantasy_* tools) -> the same "raw"
// league shape that src/fetch.js produces from Yahoo's API, so buildReport() works on either.
//
// What the connector gives for Yahoo: league info/rules, standings, matchups with each team's
// lineup (slot + starter flag), transactions with FAAB bids. What it does NOT give: per-player
// points, projections, divisions. Pass `playerPoints` ({ playerId: points }) once you have a
// source for those; otherwise the report skips the sections that need them and says so.

const DAY = 86400e3;
const teamNum = (teamId) => String(teamId).split(".t.")[1];

/** Yahoo fantasy weeks run Tuesday..Monday. week1Start is the Tuesday that starts Week 1. */
export function weekWindow(week, week1Start = "2026-09-08") {
  const start = Date.parse(`${week1Start}T00:00:00Z`) + (week - 1) * 7 * DAY;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  return { weekStart: iso(start), weekEnd: iso(start + 6 * DAY) };
}

function toRosterSlots(rules = {}) {
  const slots = Object.entries(rules.startingSlots ?? {}).map(([position, count]) => ({ position, count }));
  if (rules.benchSize) slots.push({ position: "BN", count: rules.benchSize });
  if (rules.irSize) slots.push({ position: "IR", count: rules.irSize });
  return slots;
}

/**
 * @param {object} input
 * @param {object} input.leagueInfo   fantasy_get_league_info (json)
 * @param {object} input.standings    fantasy_get_standings (json)
 * @param {object} input.matchups     fantasy_get_matchups for the report week, include_players=true (json)
 * @param {object} [input.future]     { [week]: fantasy_get_matchups json } for later regular-season weeks
 * @param {object} [input.past]       { [week]: fantasy_get_matchups json } for earlier weeks (no players needed), for
 *                                    the season features (all-play, power rankings, record book, projections)
 * @param {object} input.transactions fantasy_get_transactions (json)
 * @param {object} [input.playerPoints] { [playerId]: points } for the report week
 * @param {object} [input.divisionRecords] { [teamNumber]: [wins, losses, ties] } within-division records (from Yahoo's standings page)
 * @param {object} [input.standingsExtras] { [teamNumber]: { streak: "W-9", moves: 17 } } from Yahoo's standings page
 * @param {object} [input.config]     entry from config/leagues.json (lastRegularWeek, week1Start)
 */
export function adaptLeagueLoom({ leagueInfo, standings, matchups, future = {}, past = {}, transactions, playerPoints = null, divisionRecords = null, standingsExtras = null, config = {} }) {
  const warnings = [];
  const info = leagueInfo.league;
  const week = matchups.week ?? matchups.matchups?.[0]?.week;
  const { weekStart, weekEnd } = weekWindow(week, config.week1Start);

  const teams = info.teams.map((t) => ({
    key: t.teamId, id: teamNum(t.teamId), name: t.name, manager: t.owners?.[0] ?? null, divisionId: null,
  }));

  const sbMatchups = matchups.matchups.map((m) => ({
    week: m.week, weekStart, weekEnd,
    status: m.final ? "postevent" : "preevent",
    isPlayoffs: false,
    isTied: m.final && m.home.points === m.away.points,
    winnerKey: m.winner === "HOME" ? m.home.teamId : m.winner === "AWAY" ? m.away.teamId : undefined,
    teams: [m.home, m.away].map((t) => ({ key: t.teamId, name: t.teamName, points: t.points, projected: t.projectedPoints ?? 0 })),
  }));

  // Player points can be keyed by playerId or by exact player name (e.g. transcribed from screenshots).
  const used = new Set();
  const claimed = new Set(); // city-style defense keys already taken (e.g. "Los Angeles" can only be one team)
  const noReading = [];
  // A points entry is a number, or { points, projected?, stats? } (stats = e.g. "2 Rec TD, 87 Rec Yds, 6 Rec").
  // An entry that is present but has no points (a bye week, an inactive player) counts as 0; the team-total
  // checks (verify-points) are what prove that right. A player with no entry at all stays unknown (null).
  const entryFor = (p) => {
    const key = playerPoints ? findPointsKey(playerPoints, p, claimed) : undefined;
    if (key === undefined) return { points: null, projected: null, statLine: null, injury: null, game: null };
    used.add(key);
    if (isCityKey(key, p)) claimed.add(key);
    const e = readEntry(playerPoints[key]);
    if (e.noReading) noReading.push(p.name);
    return { points: e.points, projected: e.projected, statLine: e.statLine, injury: e.injury, game: e.game };
  };
  const rosters = {};
  for (const m of matchups.matchups) {
    for (const side of [m.home, m.away]) {
      if (!side.players) continue;
      rosters[side.teamId] = {
        teamKey: side.teamId, teamName: side.teamName, week,
        players: side.players.map((p) => ({
          key: p.playerId, name: p.name, position: p.position, nflTeam: p.proTeam,
          eligible: [], // not provided; slot eligibility falls back to position rules
          selected: p.slot,
          ...entryFor(p),
        })),
      };
    }
  }

  if (playerPoints) {
    const missing = Object.values(rosters).flatMap((r) => r.players.filter((p) => p.points === null).map((p) => `${p.name} (${r.teamName})`));
    if (missing.length) warnings.push(`No points supplied for ${missing.length} players, so those teams' bench/lineup analysis is skipped: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? ", ..." : ""}.`);
    if (noReading.length) warnings.push(`${noReading.length} players had no reading in the points file (counted as 0; usually a bye week or an inactive player, which the starters/bench total checks confirm).`);
    const unknown = Object.keys(playerPoints).filter((k) => !used.has(k));
    if (unknown.length) warnings.push(`Points supplied for names/ids that match no player in this week's matchups (typo?): ${unknown.slice(0, 12).join(", ")}.`);
  }

  // Season games: every final week from the past files plus this week, team scores and projections only.
  const gamesOf = (json) => (json.matchups ?? []).filter((m) => m.final).map((m) => ({
    week: m.week ?? json.week,
    home: { key: m.home.teamId, name: m.home.teamName, points: m.home.points, projected: m.home.projectedPoints ?? null },
    away: { key: m.away.teamId, name: m.away.teamName, points: m.away.points, projected: m.away.projectedPoints ?? null },
  }));
  const seasonGames = {};
  const notFinal = [];
  for (const [w, json] of Object.entries(past)) {
    if (Number(w) >= week) continue;
    const g = gamesOf(json);
    if (g.length && g.length === json.matchups.length) seasonGames[w] = g;
    else notFinal.push(Number(w));
  }
  if (notFinal.length) warnings.push(`matchups file for week ${notFinal.join(", ")} has games that are not final; re-pull it.`);
  seasonGames[week] = gamesOf(matchups);

  const schedule = {};
  const futureProjections = {}; // { [week]: { [teamKey]: projectedPoints } }, used by the next-week preview
  for (const [w, json] of Object.entries(future)) {
    schedule[w] = json.matchups.map((m) => [m.home.teamId, m.away.teamId]);
    futureProjections[w] = Object.fromEntries(json.matchups.flatMap((m) => [m.home, m.away]
      .filter((t) => typeof t.projectedPoints === "number" && t.projectedPoints > 0)
      .map((t) => [t.teamId, t.projectedPoints])));
  }

  // fantasy_get_transactions with a large limit drops `items` on older entries ("omittedFrom: transactions[].items"),
  // and for Yahoo it ignores `week` (it always returns the newest moves). Skip item-less entries and say so, and warn
  // when the list does not reach back to the start of the report week (some of the week's moves may be missing).
  const allTx = transactions.transactions ?? [];
  const noItems = allTx.filter((t) => !Array.isArray(t.items));
  const weekStartMs = Date.parse(`${weekStart}T00:00:00Z`);
  const weekEndMs = Date.parse(`${weekEnd}T00:00:00Z`) + DAY;
  const noItemsInWeek = noItems.filter((t) => t.timestamp >= weekStartMs && t.timestamp < weekEndMs);
  if (noItemsInWeek.length) warnings.push(`${noItemsInWeek.length} week-${week} transaction(s) came back without items (the connector trims them on large requests), so their players and costs are missing: re-pull fantasy_get_transactions with limit 30.`);
  const oldest = Math.min(...allTx.map((t) => t.timestamp));
  if (allTx.length && oldest >= weekStartMs) warnings.push(`The transactions file starts at ${new Date(oldest).toISOString().slice(0, 10)}, after week ${week} began (${weekStart}), so earlier moves that week may be missing: pull more (raise the limit, up to 100, and check no week-${week} entry lacks items).`);
  const tx = allTx.filter((t) => Array.isArray(t.items)).map((t) => {
    const isWaiver = t.type === "WAIVER";
    const adds = t.items.filter((i) => i.action === "ADD" || i.action === "WAIVER");
    const drops = t.items.filter((i) => i.action === "DROP");
    const bid = t.items.find((i) => i.bid !== undefined)?.bid;
    const type = t.type === "TRADE" ? "trade" : adds.length && drops.length ? "add/drop" : adds.length ? "add" : "drop";
    return {
      key: t.id,
      type,
      status: t.status === "COMPLETE" ? "successful" : String(t.status).toLowerCase(),
      timestamp: Math.round(t.timestamp / 1000),
      faab: isWaiver ? (bid ?? 0) : null, // WAIVER = FAAB claim (bid may be 0); ADD = free agent
      players: t.items.map((i) => ({
        key: i.player.id, name: i.player.name, position: i.player.position, nflTeam: i.player.proTeam,
        action: i.action === "DROP" ? "drop" : t.type === "TRADE" ? "trade" : "add",
        fromTeam: i.fromTeamName, fromTeamKey: i.fromTeamId, toTeam: i.toTeamName, toTeamKey: i.toTeamId,
      })),
    };
  });

  const lastRegularWeek = config.lastRegularWeek ?? 14;
  if (!config.lastRegularWeek) warnings.push("Last regular-season week not configured; assumed Week 14. Set lastRegularWeek in config/leagues.json.");
  if (!playerPoints) warnings.push("No player points supplied.");

  return {
    leagueKey: info.leagueId,
    week,
    lastRegularWeek,
    meta: {
      key: info.leagueId, name: info.name, season: info.season,
      currentWeek: Number(info.extra?.["Current week"] ?? week + 1), startWeek: 1, endWeek: 16, numTeams: info.teams.length,
    },
    settings: {
      rosterSlots: toRosterSlots(info.rules),
      playoffStartWeek: lastRegularWeek + 1,
      numPlayoffTeams: info.rules?.playoffTeams ?? 0,
      usesFaab: info.rules?.waiverType === "FAAB",
      divisions: [],
    },
    teams,
    matchups: sbMatchups,
    rosters,
    schedule,
    futureProjections,
    season: { games: seasonGames },
    standings: standings.standings
      .map((s) => ({
        key: s.teamId, name: s.teamName, rank: s.rank, wins: s.wins, losses: s.losses, ties: s.ties,
        divWins: divisionRecords?.[teamNum(s.teamId)]?.[0] ?? 0, divLosses: divisionRecords?.[teamNum(s.teamId)]?.[1] ?? 0, divTies: divisionRecords?.[teamNum(s.teamId)]?.[2] ?? 0, pointsFor: s.pointsFor, pointsAgainst: s.pointsAgainst, divisionId: null,
        streak: standingsExtras?.[teamNum(s.teamId)]?.streak ?? null,
        moves: standingsExtras?.[teamNum(s.teamId)]?.moves ?? null,
      }))
      .sort((a, b) => a.rank - b.rank),
    transactions: tx,
    warnings: warnings.filter((w) => w !== "No player points supplied."), // report.js explains missing points itself
  };
}
