import {
  parseLeagueMeta,
  parseScoreboard,
  parseStandings,
  parseTransactions,
} from "./parse.js";
import { transactionsInWeek } from "./summary.js";

/**
 * Fetch and normalize everything needed for one league's recap.
 *
 * @param {(path: string) => Promise<object>} get  Returns Yahoo JSON for a path
 *   relative to https://fantasysports.yahooapis.com/fantasy/v2/ . Injected so
 *   the same code runs in Pipedream (real HTTP) and in tests (fixtures).
 * @param {string} leagueKey e.g. "461.l.100001"
 * @param {number} [weekOverride] defaults to the previous (just finished) week
 */
export async function buildLeagueReport(get, leagueKey, weekOverride) {
  const meta = parseLeagueMeta(await get(`league/${leagueKey}`));
  const week = weekOverride ?? Math.max(meta.currentWeek - 1, meta.startWeek || 1);

  const [scoreboard, standings, transactions] = await Promise.all([
    get(`league/${leagueKey}/scoreboard;week=${week}`),
    get(`league/${leagueKey}/standings`),
    get(`league/${leagueKey}/transactions;count=50`),
  ]);

  const matchups = parseScoreboard(scoreboard);
  const { weekStart, weekEnd } = matchups[0] ?? {};

  return {
    leagueKey,
    name: meta.name,
    week,
    matchups,
    standings: parseStandings(standings),
    transactions: transactionsInWeek(parseTransactions(transactions), weekStart, weekEnd),
  };
}
