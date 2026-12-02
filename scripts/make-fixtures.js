// Generates SYNTHETIC fixtures mimicking Yahoo Fantasy API JSON (?format=json): settings,
// teams, standings, scoreboards, transactions and full weekly rosters with player points.
// Names, players and scores are made up (seeded random, so output is stable). Replace with
// real captured responses once available (see README).
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { mulberry32 } from "../src/playoffs.js";
import { perfectLineup } from "../src/lineup.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FLEX = { "W/R/T": ["WR", "RB", "TE"] };
const eligibleFor = (pos) => [pos, ...Object.entries(FLEX).filter(([, ps]) => ps.includes(pos)).map(([s]) => s), "BN"];

const leagues = [
  {
    dir: "league-a", leagueId: "100001", name: "Sunday Funday League", season: "2026",
    week: 12, weekStart: "2026-11-24", weekEnd: "2026-11-30", lastRegularWeek: 14, playoffTeams: 4, seed: 11,
    divisions: [{ id: "1", name: "East" }, { id: "2", name: "West" }],
    slots: [["QB", 1], ["RB", 2], ["WR", 2], ["TE", 1], ["W/R/T", 1], ["K", 1], ["DEF", 1], ["BN", 5], ["IR", 1]],
    teams: [
      { id: 1, name: "Gridiron Gang", manager: "Alex", div: "1", w: 9, l: 3, dw: 4, dl: 1 },
      { id: 2, name: "Fourth & Long", manager: "Blake", div: "1", w: 6, l: 6, dw: 2, dl: 3 },
      { id: 3, name: "Blitz Krieg", manager: "Casey", div: "1", w: 8, l: 4, dw: 3, dl: 2 },
      { id: 4, name: "Hail Mary Hopefuls", manager: "Drew", div: "2", w: 7, l: 5, dw: 3, dl: 2 },
      { id: 5, name: "Punt Gods", manager: "Eli", div: "2", w: 3, l: 9, dw: 1, dl: 4 },
      { id: 6, name: "Touchdown Jesus", manager: "Finn", div: "2", w: 5, l: 7, dw: 2, dl: 3 },
    ],
    pairs: { 12: [[1, 2], [3, 4], [5, 6]], 13: [[1, 4], [2, 5], [3, 6]], 14: [[1, 6], [2, 3], [4, 5]] },
  },
  {
    dir: "league-b", leagueId: "100002", name: "Office League", season: "2026",
    week: 12, weekStart: "2026-11-24", weekEnd: "2026-11-30", lastRegularWeek: 14, playoffTeams: 2, seed: 23,
    divisions: [],
    slots: [["QB", 1], ["RB", 2], ["WR", 2], ["TE", 1], ["W/R/T", 1], ["DEF", 1], ["BN", 4], ["IR", 1]],
    teams: [
      { id: 1, name: "Cubicle Warriors", manager: "Gray", w: 8, l: 4 },
      { id: 2, name: "Reply All", manager: "Harper", w: 7, l: 5 },
      { id: 3, name: "Synergy FC", manager: "Indy", w: 4, l: 8 },
      { id: 4, name: "Circle Back", manager: "Jules", w: 5, l: 7 },
    ],
    pairs: { 12: [[1, 2], [3, 4]], 13: [[1, 3], [2, 4]] }, // week 14 not published -> random pairings
  },
];

const NAMES = {
  QB: ["Pat Mahoney", "Josh Allard", "Lamar Jacksen", "Jalen Hurtz", "Cam Warden", "Brock Purdue"],
  RB: ["Saquon Barkley", "Derrick Henrik", "Jahmyr Gibbons", "Bijan Robson", "Breece Hallman", "Kyren Wilbur", "Josh Jacobi", "Alvin Kamarra", "Tony Pollard", "James Cookson", "Rachaad Whitman", "Zack Mooney"],
  WR: ["Ja'Marr Chase", "Justin Jeffers", "CeeDee Lambert", "Puka Nacua", "Amon-Ra Stone", "Jaylen Waddle", "Drake Londonn", "Garrett Wilsen", "Tyler Boyd", "Chris Olave", "Nico Collins", "DK Metcalf", "Zay Flowers", "Rome Odunze", "Jordan Addison", "Tank Dellinger"],
  TE: ["Travis Kelcey", "Sam LaPorta", "Brock Bowers", "Trey McBride", "Mark Andrews", "George Kittle", "Dalton Kincaid", "Jake Ferguson"],
  K: ["Justin Tucker", "Harrison Butkus", "Brandon Aubrey", "Cam Little", "Jake Moody", "Tyler Bass"],
  DEF: ["Steelers D", "Ravens D", "Eagles D", "Jets D", "Cowboys D", "Vikings D", "Bills D", "Bears D", "Lions D", "49ers D"],
};
const SPEC = { QB: [18, 7], RB: [11, 7], WR: [11, 7], TE: [7, 5], K: [8, 3], DEF: [8, 5] };

const out = (dir, name, obj) => {
  const d = path.join(root, "fixtures", dir);
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, name), JSON.stringify(obj, null, 2) + "\n");
};
const coll = (key, items) => ({
  ...Object.fromEntries(items.map((it, i) => [String(i), { [key]: it }])),
  count: items.length,
});
const r2 = (n) => Math.round(n * 100) / 100;

for (const L of leagues) {
  const rng = mulberry32(L.seed);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) * Math.cos(2 * Math.PI * rng());
  const lk = `461.l.${L.leagueId}`;
  const tk = (id) => `${lk}.t.${id}`;
  const rosterSlots = L.slots.map(([position, count]) => ({ position, count }));
  const hasK = L.slots.some(([p]) => p === "K");
  const used = Object.fromEntries(Object.keys(NAMES).map((k) => [k, 0]));
  let pid = 1000;

  // Build rosters: each team gets a spread of players; "hidden skill" (mean) plus weekly noise.
  const makePlayer = (pos) => {
    const [mu, sd] = SPEC[pos];
    const name = NAMES[pos][used[pos]++ % NAMES[pos].length];
    const mean = Math.max(2, mu + gauss() * 2.5);
    return { key: `461.p.${pid}`, id: pid++, name, position: pos, nfl: ["PHI", "KC", "BUF", "DET", "SF", "MIA", "DAL", "NYJ"][Math.floor(rng() * 8)], mean, points: r2(Math.max(-2, mean + gauss() * sd)) };
  };
  const shape = { QB: 2, RB: 5, WR: 5, TE: 2, K: hasK ? 1 : 0, DEF: 2 };
  const rosters = new Map();
  for (const t of L.teams) {
    const players = Object.entries(shape).flatMap(([pos, n]) => Array.from({ length: n }, () => makePlayer(pos)));
    for (const p of players) p.eligible = eligibleFor(p.position);
    // Manager's pre-game lineup choice = best lineup by noisy expectations.
    const guess = players.map((p) => ({ ...p, points: p.mean + gauss() * 4, selected: "BN" }));
    const chosen = new Set(perfectLineup(guess, rosterSlots).lineup.map((l) => l.player?.key));
    const slotsLeft = rosterSlots.flatMap((s) => Array(s.count).fill(s.position));
    // Assign actual slot labels using the same matching on guessed points.
    const lineup = perfectLineup(guess, rosterSlots).lineup;
    for (const l of lineup) if (l.player) players.find((p) => p.key === l.player.key).selected = l.slot;
    // One bench-warmer per team parked on IR (scores 0).
    const benchers = players.filter((p) => !chosen.has(p.key));
    const irCount = L.slots.find(([p]) => p === "IR")?.[1] ?? 0;
    for (const p of benchers) p.selected = "BN";
    if (irCount && benchers.length) { benchers[benchers.length - 1].selected = "IR"; benchers[benchers.length - 1].points = 0; }
    void slotsLeft;
    rosters.set(t.id, players);
  }

  const starterTotal = (id) => r2(rosters.get(id).filter((p) => !["BN", "IR"].includes(p.selected)).reduce((s, p) => s + p.points, 0));
  const teamPts = Object.fromEntries(L.teams.map((t) => [t.id, starterTotal(t.id)]));
  const ptsFor = Object.fromEntries(L.teams.map((t) => [t.id, r2((t.w + t.l - 1) * 118 + teamPts[t.id] + gauss() * 40)]));
  const team = (id) => L.teams.find((t) => t.id === id);

  const teamMeta = (t) => [
    { team_key: tk(t.id) }, { team_id: String(t.id) }, { name: t.name }, [],
    { url: `https://football.fantasysports.yahoo.com/f1/${L.leagueId}/${t.id}` },
    ...(t.div ? [{ division_id: t.div }] : []),
    { managers: [{ manager: { nickname: t.manager } }] },
  ];
  const leagueMeta = {
    league_key: lk, league_id: L.leagueId, name: L.name, season: L.season,
    num_teams: L.teams.length, current_week: String(L.week + 1), start_week: "1", end_week: "16",
  };
  const wrap = (extra) => ({ fantasy_content: { league: [leagueMeta, extra] } });

  out(L.dir, "league.json", { fantasy_content: { league: [leagueMeta] } });

  out(L.dir, "settings.json", wrap({
    settings: [{
      roster_positions: L.slots.map(([position, count]) => ({ roster_position: { position, count } })),
      playoff_start_week: String(L.lastRegularWeek + 1),
      num_playoff_teams: String(L.playoffTeams),
      uses_faab: "1",
      ...(L.divisions.length ? { divisions: L.divisions.map((d) => ({ division: { division_id: d.id, name: d.name } })) } : {}),
    }],
  }));

  out(L.dir, "teams.json", wrap({ teams: coll("team", L.teams.map(teamMeta)) }));

  // Scoreboards: played week has points, future weeks are schedule only.
  for (const [wk, pairs] of Object.entries(L.pairs)) {
    const played = Number(wk) === L.week;
    const matchups = pairs.map(([a, b]) => {
      const A = team(a), B = team(b);
      const winner = teamPts[a] >= teamPts[b] ? A : B;
      return {
        week: wk, week_start: L.weekStart, week_end: L.weekEnd,
        status: played ? "postevent" : "preevent", is_playoffs: "0", is_tied: 0,
        ...(played ? { winner_team_key: tk(winner.id) } : {}),
        teams: coll("team", [A, B].map((t) => [
          teamMeta(t),
          { team_points: { coverage_type: "week", week: wk, total: played ? teamPts[t.id].toFixed(2) : "0.00" },
            team_projected_points: { coverage_type: "week", week: wk, total: r2(teamPts[t.id] * 0.97).toFixed(2) } },
        ])),
      };
    });
    out(L.dir, `scoreboard-${wk}.json`, wrap({ scoreboard: { week: wk, "0": { matchups: coll("matchup", matchups) } } }));
  }

  // Standings
  const ranked = [...L.teams].sort((a, b) => b.w - a.w || ptsFor[b.id] - ptsFor[a.id]);
  out(L.dir, "standings.json", wrap({
    standings: [{ teams: coll("team", ranked.map((t, i) => [
      teamMeta(t),
      { team_standings: {
          rank: String(i + 1),
          outcome_totals: { wins: String(t.w), losses: String(t.l), ties: "0", percentage: (t.w / (t.w + t.l)).toFixed(3) },
          ...(t.div ? { divisional_outcome_totals: { wins: String(t.dw), losses: String(t.dl), ties: "0" } } : {}),
          points_for: ptsFor[t.id].toFixed(2), points_against: r2(ptsFor[t.id] - 40 + gauss() * 30).toFixed(2) } },
    ])) }],
  }));

  // Rosters with stats
  for (const t of L.teams) {
    const players = rosters.get(t.id).map((p) => [
      [{ player_key: p.key }, { player_id: String(p.id) }, { name: { full: p.name } }, { editorial_team_abbr: p.nfl },
       { display_position: p.position }, { eligible_positions: p.eligible.map((position) => ({ position })) }],
      { selected_position: [{ coverage_type: "week", week: String(L.week) }, { position: p.selected }] },
      { player_points: { coverage_type: "week", week: String(L.week), total: p.points.toFixed(2) } },
      { player_projected_points: { coverage_type: "week", week: String(L.week), total: r2(p.mean).toFixed(2) } },
    ]);
    out(L.dir, `roster-${t.id}.json`, {
      fantasy_content: { team: [teamMeta(t), { roster: { coverage_type: "week", week: String(L.week), "0": { players: coll("player", players) } } }] },
    });
  }

  // Transactions (inside the week, plus one outside it that must be ignored)
  const pick = (id, filter) => rosters.get(id).find(filter);
  const [t1, t2, t3] = L.teams;
  const txs = [];
  const addDrop = (id, ts, team, add, drop, faab) => txs.push({ id, type: drop ? "add/drop" : "add", ts, faab, players: [
    { p: add, action: "add", team },
    ...(drop ? [{ p: drop, action: "drop", team: drop.owner ?? team }] : []),
  ] });
  const addable = (id) => pick(id, (p) => p.selected !== "BN" && p.selected !== "IR" && p.position === "DEF") ?? pick(id, (p) => p.selected !== "IR");
  addDrop(301, "2026-11-25T14:02:00Z", t1.id, addable(t1.id), { ...rosters.get(t3.id).find((p) => !["BN", "IR"].includes(p.selected) && p.position === "RB"), owner: t1.id }, 3);
  addDrop(302, "2026-11-26T09:10:00Z", t2.id, pick(t2.id, (p) => p.selected === "BN"), null, 0);
  addDrop(303, "2026-11-29T03:15:00Z", t3.id, pick(t3.id, (p) => p.selected === "IR") ?? pick(t3.id, (p) => p.selected === "BN"), null, 6);
  addDrop(290, "2026-11-10T12:00:00Z", t3.id, pick(t3.id, (p) => p.selected === "BN"), null, null); // outside week
  addDrop(304, "2026-11-27T11:00:00Z", t1.id, pick(t1.id, (p) => p.position === "TE"), null, null); // free-agent add, no bid

  const tdata = (a) => a.action === "add"
    ? { type: "add", source_type: "freeagents", destination_type: "team", destination_team_key: tk(a.team), destination_team_name: team(a.team).name }
    : { type: "drop", source_type: "team", source_team_key: tk(a.team), source_team_name: team(a.team).name, destination_type: "waivers" };
  out(L.dir, "transactions.json", wrap({
    transactions: coll("transaction", txs.map((tx) => [
      { transaction_key: `461.l.${L.leagueId}.tr.${tx.id}`, transaction_id: String(tx.id), type: tx.type, status: "successful", timestamp: String(Date.parse(tx.ts) / 1000), ...(tx.faab !== null ? { faab_bid: String(tx.faab) } : {}) },
      { players: coll("player", tx.players.map((a) => [
        [{ player_key: a.p.key }, { player_id: String(a.p.id) }, { name: { full: a.p.name } }, { editorial_team_abbr: a.p.nfl }, { display_position: a.p.position }],
        { transaction_data: [tdata(a)] },
      ])) },
    ])),
  }));

  // ---- LeagueLoom connector-shaped output (no per-player points, as for Yahoo) ----
  const llDir = `leagueloom-${L.dir.replace("league-", "")}`;
  const llId = (t) => `470.l.${L.leagueId}.t.${t}`;
  const llPlayer = (p) => ({ playerId: p.key, name: p.name, position: p.position, proTeam: p.nfl });
  const side = (t, withPlayers) => ({
    teamId: llId(t.id), teamName: t.name, mine: false,
    points: withPlayers ? teamPts[t.id] : 0, projectedPoints: r2(teamPts[t.id] * 0.97),
    ...(withPlayers ? { players: rosters.get(t.id).map((p) => ({ ...llPlayer(p), slot: p.selected, starter: !["BN", "IR"].includes(p.selected) })) } : {}),
  });
  out(llDir, "league-info.json", { league: {
    provider: "yahoo", leagueId: `470.l.${L.leagueId}`, name: L.name, sport: "NFL", season: L.season,
    teams: L.teams.map((t) => ({ teamId: llId(t.id), name: t.name, owners: [t.manager], mine: false })),
    rules: {
      startingSlots: Object.fromEntries(L.slots.filter(([p]) => !["BN", "IR"].includes(p)).map(([p, c]) => [p, c])),
      benchSize: L.slots.find(([p]) => p === "BN")[1], irSize: L.slots.find(([p]) => p === "IR")?.[1] ?? 0,
      waiverType: "FAAB", playoffTeams: L.playoffTeams,
    },
    extra: { Teams: L.teams.length, "Current week": L.week + 1 },
  } });
  out(llDir, "standings.json", { standings: ranked.map((t, i) => ({
    rank: i + 1, teamId: llId(t.id), teamName: t.name, mine: false, wins: t.w, losses: t.l, ties: 0,
    winPct: r2(t.w / (t.w + t.l)), pointsFor: ptsFor[t.id], pointsAgainst: r2(ptsFor[t.id] - 40), faabRemaining: 50,
  })) });
  for (const [wk, pairs] of Object.entries(L.pairs)) {
    const played = Number(wk) === L.week;
    out(llDir, `matchups-${wk}.json`, { week: Number(wk), matchups: pairs.map(([a, b]) => ({
      week: Number(wk), home: side(team(a), played), away: side(team(b), played),
      final: played, ...(played ? { winner: teamPts[a] >= teamPts[b] ? "HOME" : "AWAY" } : {}),
    })) });
  }
  out(llDir, "transactions.json", { transactions: txs.map((tx) => {
    const isWaiver = tx.faab !== null;
    return {
      provider: "yahoo", id: `470.l.${L.leagueId}.tr.${tx.id}`, type: isWaiver ? "WAIVER" : "ADD", status: "COMPLETE",
      teamId: llId(tx.players[0].team), teamName: team(tx.players[0].team).name,
      items: tx.players.map((a) => ({
        action: a.action === "add" ? (isWaiver ? "WAIVER" : "ADD") : "DROP",
        player: { id: a.p.key, name: a.p.name, position: a.p.position, proTeam: a.p.nfl },
        ...(a.action === "add"
          ? { toTeamId: llId(a.team), toTeamName: team(a.team).name, ...(isWaiver ? { bid: tx.faab } : {}) }
          : { fromTeamId: llId(a.team), fromTeamName: team(a.team).name }),
      })),
      timestamp: Date.parse(tx.ts), date: tx.ts,
    };
  }), count: txs.length });
  out(llDir, "standings-page.json", { leagueId: L.leagueId, teams: Object.fromEntries(L.teams.map((t, i) => [String(t.id), {
    name: t.name, ...(t.div ? { division: L.divisions.find((d) => d.id === t.div).name, divisionRecord: [t.dw, t.dl, 0] } : {}),
    streak: i % 2 ? "L-2" : "W-3", moves: 5 + i * 3, rank: ranked.findIndex((r) => r.id === t.id) + 1,
    record: [t.w, t.l, 0], pointsFor: ptsFor[t.id], pointsAgainst: r2(ptsFor[t.id] - 40),
  }])) });
  out(llDir, "player-points.json", Object.fromEntries(L.teams.flatMap((t) => rosters.get(t.id).map((p) => [p.key, p.points]))));

}
console.log("Wrote fixtures/ for", leagues.map((l) => l.dir).join(", "));
