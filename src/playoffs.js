// Monte Carlo playoff odds. Each remaining game: score ~ Normal(w*teamAvg + (1-w)*leagueAvg, sd).
// Divisions (optional): division winners take the top seeds, then wild cards fill the field.

/** Small seeded RNG so a given input always gives the same odds. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const winPct = (t) => (t.w + 0.5 * t.t) / Math.max(t.w + t.l + t.t, 1);
const divPct = (t) => (t.dw + 0.5 * t.dt) / Math.max(t.dw + t.dl + t.dt, 1);

/** Division tiebreak: record, division record, points. */
const byDivisionOrder = (a, b) => winPct(b) - winPct(a) || divPct(b) - divPct(a) || b.pf - a.pf;
const byRecordThenPoints = (a, b) => winPct(b) - winPct(a) || b.pf - a.pf;
const byPoints = (a, b) => b.pf - a.pf || winPct(b) - winPct(a);

/**
 * Rank teams into seeds. Returns [{team, seed, via:"division"|"wildcard"|null}] for all teams.
 * rules: { playoffTeams, useDivisions, wildCardBy: "points" | "record" }
 */
export function seedTeams(teams, rules) {
  const divisions = rules.useDivisions ? [...new Set(teams.map((t) => t.divisionId))] : [];
  const winners = divisions
    .map((d) => teams.filter((t) => t.divisionId === d).sort(byDivisionOrder)[0])
    .filter(Boolean)
    .sort(byDivisionOrder);
  const winnerSet = new Set(winners);
  const rest = teams
    .filter((t) => !winnerSet.has(t))
    .sort(rules.wildCardBy === "record" ? byRecordThenPoints : byPoints);
  const ordered = [...winners, ...rest];
  return ordered.map((team, i) => ({
    team,
    seed: i + 1,
    via: winnerSet.has(team) ? "division" : i < rules.playoffTeams ? "wildcard" : null,
  }));
}

function normal(rng) {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function randomPairs(keys, rng) {
  const a = [...keys];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  const pairs = [];
  for (let i = 0; i + 1 < a.length; i += 2) pairs.push([a[i], a[i + 1]]);
  return pairs;
}

/**
 * @param standings [{key,name,wins,losses,ties,divWins,divLosses,divTies,pointsFor,divisionId}]
 * @param gamesPlayed number of games each team has played (for averages)
 * @param schedule { [week]: [[keyA,keyB],...] } known future matchups
 * @param remainingWeeks e.g. [13, 14]; weeks missing from `schedule` get random pairings
 * @param rules { playoffTeams, useDivisions, wildCardBy }
 * @param opts { sims=20000, sd=24, teamWeight=0.6, seed=1 }
 */
export function simulatePlayoffOdds({ standings, gamesPlayed, schedule = {}, remainingWeeks, rules, opts = {} }) {
  const { sims = 20000, sd = 24, teamWeight = 0.6, seed = 1 } = opts;
  const rng = mulberry32(seed);
  const base = standings.map((s) => ({
    key: s.key, name: s.name, divisionId: s.divisionId ?? "all",
    w: s.wins, l: s.losses, t: s.ties, dw: s.divWins ?? 0, dl: s.divLosses ?? 0, dt: s.divTies ?? 0, pf: s.pointsFor,
  }));
  const leagueAvg = base.reduce((s, t) => s + t.pf, 0) / Math.max(base.length * gamesPlayed, 1);
  const mean = new Map(base.map((t) => [t.key, teamWeight * (t.pf / Math.max(gamesPlayed, 1)) + (1 - teamWeight) * leagueAvg]));
  const keys = base.map((t) => t.key);
  const randomWeeks = remainingWeeks.filter((w) => !schedule[w]);

  const counts = new Map(base.map((t) => [t.key, { playoffs: 0, division: 0, wildcard: 0, win: 0, winMake: 0, loss: 0, lossMake: 0 }]));
  const firstWeek = remainingWeeks[0];
  const nextOpp = new Map(); // team -> next opponent (when that week's schedule is known)
  for (const [x, y] of schedule[firstWeek] ?? []) { nextOpp.set(x, y); nextOpp.set(y, x); }
  for (let n = 0; n < sims; n++) {
    const sim = new Map(base.map((t) => [t.key, { ...t }]));
    const wonNext = new Map();
    for (const week of remainingWeeks) {
      const pairs = schedule[week] ?? randomPairs(keys, rng);
      for (const [ka, kb] of pairs) {
        const a = sim.get(ka), b = sim.get(kb);
        if (!a || !b) continue;
        const sa = mean.get(ka) + sd * normal(rng);
        const sb = mean.get(kb) + sd * normal(rng);
        a.pf += sa; b.pf += sb;
        if (week === firstWeek && schedule[week]) { wonNext.set(ka, sa > sb); wonNext.set(kb, sb > sa); }
        const same = a.divisionId === b.divisionId;
        if (sa > sb) { a.w++; b.l++; if (same) { a.dw++; b.dl++; } }
        else if (sb > sa) { b.w++; a.l++; if (same) { b.dw++; a.dl++; } }
        else { a.t++; b.t++; if (same) { a.dt++; b.dt++; } }
      }
    }
    for (const { team, via } of seedTeams([...sim.values()], rules)) {
      const c = counts.get(team.key);
      if (via === "division") { c.division++; c.playoffs++; }
      else if (via === "wildcard") { c.wildcard++; c.playoffs++; }
      if (wonNext.has(team.key)) {
        const won = wonNext.get(team.key);
        if (won) { c.win++; if (via) c.winMake++; } else { c.loss++; if (via) c.lossMake++; }
      }
    }
  }

  const current = seedTeams(base, rules);
  const rows = current.map(({ team, seed, via }) => {
    const c = counts.get(team.key);
    return {
      seed,
      tier: via === "division" ? "division" : via === "wildcard" ? "wildcard" : "out",
      key: team.key,
      name: team.name,
      record: `${team.w}-${team.l}${team.t ? `-${team.t}` : ""}`,
      pointsFor: Math.round(team.pf * 100) / 100,
      makePlayoffs: c.playoffs / sims,
      winDivision: c.division / sims,
      wildCard: c.wildcard / sims,
      // "clinched"/"eliminated" here means in every simulated outcome, not a formal tiebreak proof
      status: c.playoffs === sims ? "clinched" : c.playoffs === 0 ? "eliminated" : "alive",
      nextOpponentKey: nextOpp.get(team.key) ?? null,
      ifWinNextGame: c.win ? c.winMake / c.win : null,
      ifLoseNextGame: c.loss ? c.lossMake / c.loss : null,
    };
  });
  return { sims, rows, randomWeeks };
}

/** "100%", "99.9%", "<0.1%", "0.0%" */
export function fmtPct(p) {
  if (p >= 1) return "100%";
  if (p === 0) return "0.0%";
  if (p < 0.001) return "<0.1%";
  const s = (p * 100).toFixed(1);
  return s === "100.0" ? ">99.9%" : `${s}%`;
}
