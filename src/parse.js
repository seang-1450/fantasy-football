// Parsers that turn Yahoo Fantasy Sports API JSON (?format=json) into plain,
// easy-to-use objects. Yahoo's JSON is awkward: lists are objects keyed "0",
// "1", ... plus a "count" key, and records are arrays of single-key objects.
// NOTE: written from memory of the API shape and checked only against the
// synthetic fixtures in /fixtures. Verify against a real response (see README).

/** Merge an array (or nested arrays) of single-key objects into one object. */
export function flatten(node) {
  if (Array.isArray(node)) {
    return node.reduce((acc, n) => Object.assign(acc, flatten(n)), {});
  }
  return node && typeof node === "object" ? { ...node } : {};
}

/** Read a Yahoo "collection" ({"0": {key: ...}, "1": {...}, count: 2}) into an array. */
export function collection(obj, key) {
  if (!obj || typeof obj !== "object") return [];
  return Object.keys(obj)
    .filter((k) => k !== "count")
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => obj[k]?.[key])
    .filter(Boolean);
}

const num = (v) => (v === undefined || v === null || v === "" ? 0 : Number(v));

function leagueNode(json) {
  return flatten(json?.fantasy_content?.league);
}

export function parseLeagueMeta(json) {
  const l = leagueNode(json);
  return {
    key: l.league_key,
    name: l.name,
    season: l.season,
    currentWeek: num(l.current_week),
    startWeek: num(l.start_week),
    endWeek: num(l.end_week),
    numTeams: num(l.num_teams),
  };
}

function parseTeamRef(team) {
  const t = flatten(team);
  return { key: t.team_key, name: t.name };
}

export function parseScoreboard(json) {
  const l = leagueNode(json);
  const sb = flatten(l.scoreboard);
  const matchupsObj = sb["0"]?.matchups ?? sb.matchups;
  return collection(matchupsObj, "matchup").map((raw) => {
    const m = flatten(raw);
    const teamsObj = m.teams ?? raw["0"]?.teams;
    const teams = collection(teamsObj, "team").map((team) => {
      const t = flatten(team);
      return {
        key: t.team_key,
        name: t.name,
        points: num(t.team_points?.total),
        projected: num(t.team_projected_points?.total),
      };
    });
    return {
      week: num(m.week),
      weekStart: m.week_start,
      weekEnd: m.week_end,
      status: m.status,
      isPlayoffs: m.is_playoffs === "1",
      isTied: m.is_tied === "1" || m.is_tied === 1,
      winnerKey: m.winner_team_key,
      teams,
    };
  });
}

export function parseStandings(json) {
  const l = leagueNode(json);
  const standings = flatten(l.standings);
  return collection(standings.teams, "team")
    .map((team) => {
      const t = flatten(team);
      const o = t.team_standings?.outcome_totals ?? {};
      return {
        key: t.team_key,
        name: t.name,
        rank: num(t.team_standings?.rank),
        wins: num(o.wins),
        losses: num(o.losses),
        ties: num(o.ties),
        pointsFor: num(t.team_standings?.points_for),
        pointsAgainst: num(t.team_standings?.points_against),
      };
    })
    .sort((a, b) => a.rank - b.rank);
}

export function parseTransactions(json) {
  const l = leagueNode(json);
  return collection(l.transactions, "transaction").map((raw) => {
    const t = flatten(raw);
    const players = collection(t.players, "player").map((p) => {
      const pl = flatten(p);
      const td = flatten(pl.transaction_data);
      return {
        name: pl.name?.full,
        position: pl.display_position,
        nflTeam: pl.editorial_team_abbr,
        action: td.type, // "add" | "drop" | "trade"
        fromTeam: td.source_team_name,
        toTeam: td.destination_team_name,
      };
    });
    return {
      key: t.transaction_key,
      type: t.type, // "add" | "drop" | "add/drop" | "trade"
      status: t.status,
      timestamp: num(t.timestamp), // unix seconds
      players,
    };
  });
}

export { parseTeamRef };
