import {
  parseLeagueMeta, parseRoster, parseScoreboard, parseSettings,
  parseStandings, parseTeams, parseTransactions,
} from "./parse.js";

/**
 * Fetch and normalize everything needed for one league's weekly report.
 *
 * @param {(path: string) => Promise<object>} get  Returns Yahoo JSON for a path relative to
 *   https://fantasysports.yahooapis.com/fantasy/v2/ (injected: tests and the offline
 *   preview pass a fixture reader; a live Yahoo API client would pass its own).
 * @param {string} leagueKey e.g. "nfl.l.234519"
 * @param {number} [weekOverride] defaults to the last finished week
 */
export async function fetchLeagueRaw(get, leagueKey, weekOverride) {
  const meta = parseLeagueMeta(await get(`league/${leagueKey}`));
  const week = weekOverride ?? Math.max(meta.currentWeek - 1, meta.startWeek || 1);

  const [settingsJson, teamsJson, standingsJson, scoreboardJson, transactionsJson] = await Promise.all([
    get(`league/${leagueKey}/settings`),
    get(`league/${leagueKey}/teams`),
    get(`league/${leagueKey}/standings`),
    get(`league/${leagueKey}/scoreboard;week=${week}`),
    get(`league/${leagueKey}/transactions;count=50`),
  ]);
  const settings = parseSettings(settingsJson);
  const teams = parseTeams(teamsJson);
  const matchups = parseScoreboard(scoreboardJson);

  // Rosters (with player points) for every team, for the week being reported.
  const rosters = {};
  for (const t of teams) {
    rosters[t.key] = parseRoster(await get(`team/${t.key}/roster;week=${week}/players/stats`));
  }

  // Known future matchups, from the week after this one through the end of the regular season.
  const lastRegularWeek = settings.playoffStartWeek ? settings.playoffStartWeek - 1 : meta.endWeek;
  const schedule = {};
  for (let w = week + 1; w <= lastRegularWeek; w++) {
    try {
      const future = parseScoreboard(await get(`league/${leagueKey}/scoreboard;week=${w}`));
      if (future.length) schedule[w] = future.map((m) => m.teams.map((t) => t.key));
    } catch {
      /* not published yet; the simulation falls back to random pairings */
    }
  }

  return {
    leagueKey, week, lastRegularWeek, meta, settings, teams, matchups, rosters, schedule,
    standings: parseStandings(standingsJson),
    transactions: parseTransactions(transactionsJson),
  };
}
