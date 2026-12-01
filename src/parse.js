// Parsers that turn Yahoo Fantasy Sports API JSON (?format=json) into plain objects.
// Yahoo's JSON is awkward: lists are objects keyed "0","1",... plus "count", and
// records are arrays of single-key objects. NOTE: written from knowledge of the API
// shape and checked only against the synthetic fixtures in /fixtures. Verify against
// real captured responses (see README) before trusting.

/** Merge an array (or nested arrays) of single-key objects into one object. */
export function flatten(node) {
  if (Array.isArray(node)) return node.reduce((acc, n) => Object.assign(acc, flatten(n)), {});
  return node && typeof node === "object" ? { ...node } : {};
}

/** Read a Yahoo collection ({"0": {key: ...}, "1": {...}, count: 2}) into an array. */
export function collection(obj, key) {
  if (!obj || typeof obj !== "object") return [];
  return Object.keys(obj)
    .filter((k) => k !== "count")
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => obj[k]?.[key])
    .filter(Boolean);
}

const num = (v) => (v === undefined || v === null || v === "" ? 0 : Number(v));
const numOrNull = (v) => (v === undefined || v === null || v === "" ? null : Number(v));
const leagueNode = (json) => flatten(json?.fantasy_content?.league);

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

export function parseSettings(json) {
  const s = flatten(leagueNode(json).settings);
  return {
    rosterSlots: (s.roster_positions ?? [])
      .map((r) => r.roster_position)
      .filter(Boolean)
      .map((r) => ({ position: r.position, count: num(r.count) })),
    playoffStartWeek: num(s.playoff_start_week),
    numPlayoffTeams: num(s.num_playoff_teams),
    usesFaab: s.uses_faab === "1" || s.uses_faab === 1,
    divisions: (s.divisions ?? [])
      .map((d) => d.division)
      .filter(Boolean)
      .map((d) => ({ id: String(d.division_id), name: d.name })),
  };
}

export function parseTeams(json) {
  return collection(leagueNode(json).teams, "team").map((raw) => {
    const t = flatten(raw);
    return {
      key: t.team_key,
      id: String(t.team_id),
      name: t.name,
      manager: t.managers?.[0]?.manager?.nickname ?? null,
      divisionId: t.division_id !== undefined ? String(t.division_id) : null,
    };
  });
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
  const standings = flatten(leagueNode(json).standings);
  return collection(standings.teams, "team")
    .map((team) => {
      const t = flatten(team);
      const ts = t.team_standings ?? {};
      const o = ts.outcome_totals ?? {};
      const d = ts.divisional_outcome_totals ?? {};
      return {
        key: t.team_key,
        name: t.name,
        rank: num(ts.rank),
        wins: num(o.wins),
        losses: num(o.losses),
        ties: num(o.ties),
        divWins: num(d.wins),
        divLosses: num(d.losses),
        divTies: num(d.ties),
        pointsFor: num(ts.points_for),
        pointsAgainst: num(ts.points_against),
        divisionId: t.division_id !== undefined ? String(t.division_id) : null,
      };
    })
    .sort((a, b) => a.rank - b.rank);
}

export function parseTransactions(json) {
  return collection(leagueNode(json).transactions, "transaction").map((raw) => {
    const t = flatten(raw);
    const players = collection(t.players, "player").map((p) => {
      const pl = flatten(p);
      const td = flatten(pl.transaction_data);
      return {
        key: pl.player_key,
        name: pl.name?.full,
        position: pl.display_position,
        nflTeam: pl.editorial_team_abbr,
        action: td.type, // "add" | "drop" | "trade"
        fromTeam: td.source_team_name,
        fromTeamKey: td.source_team_key,
        toTeam: td.destination_team_name,
        toTeamKey: td.destination_team_key,
      };
    });
    return {
      key: t.transaction_key,
      type: t.type, // "add" | "drop" | "add/drop" | "trade"
      status: t.status,
      timestamp: num(t.timestamp), // unix seconds
      faab: numOrNull(t.faab_bid), // null = free-agent add (no bid)
      players,
    };
  });
}

/** A team's roster for one week, with each player's points and the slot they were in. */
export function parseRoster(json) {
  const team = flatten(json?.fantasy_content?.team);
  const roster = flatten(team.roster);
  const players = collection(roster["0"]?.players ?? roster.players, "player").map((p) => {
    const pl = flatten(p);
    return {
      key: pl.player_key,
      name: pl.name?.full,
      position: pl.display_position,
      nflTeam: pl.editorial_team_abbr,
      eligible: (pl.eligible_positions ?? []).map((e) => e.position).filter(Boolean),
      selected: flatten(pl.selected_position).position, // "QB", "W/R/T", "BN", "IR", ...
      points: num(pl.player_points?.total),
      projected: numOrNull(pl.player_projected_points?.total),
    };
  });
  return { teamKey: team.team_key, teamName: team.name, week: num(roster.week), players };
}
