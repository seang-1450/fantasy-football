// Generates SYNTHETIC fixtures that mimic the shape of Yahoo Fantasy API JSON
// (?format=json). Team names, players and scores are made up. Replace/extend
// these with real captured responses once you have them (see README).
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const leagues = [
  {
    dir: "league-a",
    gameKey: "461",
    leagueId: "100001",
    name: "Sunday Funday League",
    season: "2026",
    currentWeek: 13,
    week: 12,
    weekStart: "2026-11-24",
    weekEnd: "2026-11-30",
    teams: [
      { id: 1, name: "Gridiron Gang", pts: 142.3, w: 9, l: 3, pf: 1502.4, pa: 1301.2 },
      { id: 2, name: "Fourth & Long", pts: 98.7, w: 6, l: 6, pf: 1288.9, pa: 1310.5 },
      { id: 3, name: "Blitz Krieg", pts: 121.05, w: 8, l: 4, pf: 1420.1, pa: 1255.0 },
      { id: 4, name: "Hail Mary Hopefuls", pts: 120.9, w: 7, l: 5, pf: 1377.7, pa: 1290.3 },
      { id: 5, name: "Punt Gods", pts: 77.45, w: 3, l: 9, pf: 1102.6, pa: 1409.8 },
      { id: 6, name: "Touchdown Jesus", pts: 131.6, w: 5, l: 7, pf: 1260.0, pa: 1330.4 },
    ],
    matchups: [[1, 2], [3, 4], [5, 6]],
    transactions: [
      { id: 301, type: "add/drop", ts: "2026-11-25T14:02:00Z", players: [
        { name: "Jaylen Waddle", pos: "WR", nfl: "MIA", action: "add", team: 2 },
        { name: "Tyler Boyd", pos: "WR", nfl: "TEN", action: "drop", team: 2 } ] },
      { id: 302, type: "trade", ts: "2026-11-27T19:30:00Z", players: [
        { name: "Saquon Barkley", pos: "RB", nfl: "PHI", action: "trade", from: 1, to: 6 },
        { name: "Puka Nacua", pos: "WR", nfl: "LAR", action: "trade", from: 6, to: 1 } ] },
      { id: 303, type: "add", ts: "2026-11-29T03:15:00Z", players: [
        { name: "Dallas Cowboys", pos: "DEF", nfl: "DAL", action: "add", team: 5 } ] },
      // Outside the matchup week; should be filtered out of the recap.
      { id: 290, type: "add", ts: "2026-11-10T12:00:00Z", players: [
        { name: "Old Pickup", pos: "TE", nfl: "NYJ", action: "add", team: 3 } ] },
    ],
  },
  {
    dir: "league-b",
    gameKey: "461",
    leagueId: "100002",
    name: "Office League",
    season: "2026",
    currentWeek: 13,
    week: 12,
    weekStart: "2026-11-24",
    weekEnd: "2026-11-30",
    teams: [
      { id: 1, name: "Cubicle Warriors", pts: 105.5, w: 8, l: 4, pf: 1350.0, pa: 1200.0 },
      { id: 2, name: "Reply All", pts: 105.45, w: 7, l: 5, pf: 1310.2, pa: 1250.8 },
      { id: 3, name: "Synergy FC", pts: 88.0, w: 4, l: 8, pf: 1190.4, pa: 1340.1 },
      { id: 4, name: "Circle Back", pts: 112.2, w: 5, l: 7, pf: 1255.5, pa: 1301.9 },
    ],
    matchups: [[1, 2], [3, 4]],
    transactions: [],
  },
];

const out = (dir, name, obj) => {
  const d = path.join(root, "fixtures", dir);
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, name), JSON.stringify(obj, null, 2) + "\n");
};

// Yahoo wraps lists as {"0": {...}, "1": {...}, count: n}
const coll = (key, items) => ({
  ...Object.fromEntries(items.map((it, i) => [String(i), { [key]: it }])),
  count: items.length,
});

for (const L of leagues) {
  const lk = `${L.gameKey}.l.${L.leagueId}`;
  const tk = (id) => `${lk}.t.${id}`;
  const team = (id) => L.teams.find((t) => t.id === id);
  const teamMeta = (t) => [
    { team_key: tk(t.id) },
    { team_id: String(t.id) },
    { name: t.name },
    [],
    { url: `https://football.fantasysports.yahoo.com/f1/${L.leagueId}/${t.id}` },
  ];
  const leagueMeta = {
    league_key: lk,
    league_id: L.leagueId,
    name: L.name,
    season: L.season,
    num_teams: L.teams.length,
    current_week: String(L.currentWeek),
    start_week: "1",
    end_week: "17",
  };
  const wrap = (extra) => ({ fantasy_content: { xmlns: "http://fantasysports.yahooapis.com/fantasy/v2/base.rng", league: [leagueMeta, extra] } });

  // league meta
  out(L.dir, "league.json", { fantasy_content: { league: [leagueMeta] } });

  // scoreboard
  const matchups = L.matchups.map(([a, b]) => {
    const A = team(a), B = team(b);
    const tied = A.pts === B.pts;
    const winner = A.pts >= B.pts ? A : B;
    return {
      week: String(L.week),
      week_start: L.weekStart,
      week_end: L.weekEnd,
      status: "postevent",
      is_playoffs: "0",
      is_tied: tied ? 1 : 0,
      winner_team_key: tk(winner.id),
      teams: coll("team", [A, B].map((t) => [
        teamMeta(t),
        { team_points: { coverage_type: "week", week: String(L.week), total: t.pts.toFixed(2) },
          team_projected_points: { coverage_type: "week", week: String(L.week), total: (t.pts * 0.97).toFixed(2) } },
      ])),
    };
  });
  out(L.dir, "scoreboard.json", wrap({ scoreboard: { week: String(L.week), "0": { matchups: coll("matchup", matchups) } } }));

  // standings (rank by wins, then points for)
  const ranked = [...L.teams].sort((a, b) => b.w - a.w || b.pf - a.pf);
  out(L.dir, "standings.json", wrap({
    standings: [{ teams: coll("team", ranked.map((t, i) => [
      teamMeta(t),
      { team_standings: {
          rank: String(i + 1),
          outcome_totals: { wins: String(t.w), losses: String(t.l), ties: "0", percentage: (t.w / (t.w + t.l)).toFixed(3) },
          points_for: t.pf.toFixed(2),
          points_against: t.pa.toFixed(2) } },
    ])) }],
  }));

  // transactions
  out(L.dir, "transactions.json", wrap({
    transactions: coll("transaction", L.transactions.map((tx) => [
      { transaction_key: `${L.gameKey}.l.${L.leagueId}.tr.${tx.id}`, transaction_id: String(tx.id), type: tx.type, status: "successful", timestamp: String(Date.parse(tx.ts) / 1000) },
      { players: coll("player", tx.players.map((p, i) => [
        [{ player_key: `${L.gameKey}.p.${tx.id}${i}` }, { player_id: `${tx.id}${i}` }, { name: { full: p.name } }, { editorial_team_abbr: p.nfl }, { display_position: p.pos }],
        { transaction_data: [ p.action === "add"
            ? { type: "add", source_type: "freeagents", destination_type: "team", destination_team_key: tk(p.team), destination_team_name: team(p.team).name }
            : p.action === "drop"
            ? { type: "drop", source_type: "team", source_team_key: tk(p.team), source_team_name: team(p.team).name, destination_type: "waivers" }
            : { type: "trade", source_type: "team", source_team_name: team(p.from).name, destination_type: "team", destination_team_name: team(p.to).name } ] },
      ])) },
    ])),
  }));
}
console.log("Wrote fixtures/ for", leagues.map((l) => l.dir).join(", "));
