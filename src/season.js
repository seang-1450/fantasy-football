// Season-long analysis from every completed week's team scores: all-play records and luck, power rankings,
// the projection report card and the season record book. Pure functions, no I/O.
//
// Input `games` is { [week]: [{ week, home: {key, name, points, projected}, away: {...} }] } for final weeks only,
// as built by the LeagueLoom adapter (raw.season.games).

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const recordText = ([w, l, t]) => `${w}-${l}${t ? `-${t}` : ""}`;
const pct = ([w, l, t]) => (w + l + t ? round2((w + 0.5 * t) / (w + l + t)) : null);

export const DEFAULT_POWER_WEIGHTS = { pointsPerGame: 0.4, allPlayWinPct: 0.3, last3Avg: 0.3 };

export function ordinal(n) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
}

/** Weeks 1..upTo with final games, and the ones missing from that range. */
export function seasonCoverage(games, upTo) {
  const have = [], missing = [];
  for (let w = 1; w <= upTo; w++) (games[w]?.length ? have : missing).push(w);
  return { have, missing };
}

/** One week's team results: [{key, name, points, projected, oppKey, oppName, oppPoints, result: "W"|"L"|"T"}]. */
export function teamResults(weekGames) {
  return weekGames.flatMap((g) => [[g.home, g.away], [g.away, g.home]].map(([t, o]) => ({
    week: g.week, key: t.key, name: t.name, points: t.points, projected: t.projected ?? null,
    oppKey: o.key, oppName: o.name, oppPoints: o.points,
    result: t.points > o.points ? "W" : t.points < o.points ? "L" : "T",
  })));
}

/** All-play line for every team in one week: { key: [W, L, T] } against every other team's score. */
export function allPlayWeek(weekGames) {
  const rs = teamResults(weekGames);
  return Object.fromEntries(rs.map((r) => [r.key, [
    rs.filter((o) => o.key !== r.key && o.points < r.points).length,
    rs.filter((o) => o.key !== r.key && o.points > r.points).length,
    rs.filter((o) => o.key !== r.key && o.points === r.points).length,
  ]]));
}

/** Season totals per team through week `upTo` (weeks given). */
function totals(games, weeks) {
  const by = new Map();
  for (const w of weeks) {
    const ap = allPlayWeek(games[w]);
    for (const r of teamResults(games[w])) {
      const t = by.get(r.key) ?? { key: r.key, name: r.name, record: [0, 0, 0], allPlay: [0, 0, 0], scores: [] };
      t.name = r.name;
      t.record[{ W: 0, L: 1, T: 2 }[r.result]]++;
      ap[r.key].forEach((v, i) => { t.allPlay[i] += v; });
      t.scores.push({ week: w, points: r.points });
      by.set(r.key, t);
    }
  }
  return [...by.values()];
}

/** All-play season records and luck: actual wins (ties count half) minus all-play-expected wins. */
export function allPlayTable(games, weeks, thisWeek) {
  const apNow = thisWeek && games[thisWeek] ? allPlayWeek(games[thisWeek]) : {};
  return totals(games, weeks)
    .map((t) => {
      const n = t.record[0] + t.record[1] + t.record[2];
      const apPct = pct(t.allPlay);
      const expectedWins = round2(((t.allPlay[0] + 0.5 * t.allPlay[2]) / (t.allPlay[0] + t.allPlay[1] + t.allPlay[2])) * n);
      const actualWins = t.record[0] + 0.5 * t.record[2];
      const ew = Math.round(expectedWins);
      return {
        team: t.name,
        key: t.key,
        record: recordText(t.record),
        allPlayRecord: t.allPlay,
        allPlayRecordText: recordText(t.allPlay),
        allPlayWinPct: apPct,
        actualWinPct: pct(t.record),
        expectedWins,
        expectedRecord: `${ew}-${n - ew}`,
        luck: round2(actualWins - expectedWins),
        allPlayWeek: apNow[t.key] ?? null,
        allPlayWeekText: apNow[t.key] ? recordText(apNow[t.key]) : null,
      };
    })
    .sort((a, b) => b.allPlayWinPct - a.allPlayWinPct || b.luck - a.luck || a.team.localeCompare(b.team));
}

/** Composite power score (0-100) per team through the given weeks, ranked. */
export function powerScores(games, weeks, weights = DEFAULT_POWER_WEIGHTS) {
  const ts = totals(games, weeks).map((t) => {
    const pts = t.scores.map((s) => s.points);
    const last3 = pts.slice(-3);
    return {
      key: t.key, name: t.name,
      pointsPerGame: pts.reduce((a, b) => a + b, 0) / pts.length,
      allPlayWinPct: (t.allPlay[0] + 0.5 * t.allPlay[2]) / (t.allPlay[0] + t.allPlay[1] + t.allPlay[2]),
      last3Avg: last3.reduce((a, b) => a + b, 0) / last3.length,
    };
  });
  const w = { ...DEFAULT_POWER_WEIGHTS, ...weights };
  const inputs = Object.keys(DEFAULT_POWER_WEIGHTS);
  const totalW = inputs.reduce((s, k) => s + w[k], 0);
  const norm = {};
  for (const k of inputs) {
    const vals = ts.map((t) => t[k]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    norm[k] = (v) => (hi === lo ? 0.5 : (v - lo) / (hi - lo)); // everyone equal: neutral midpoint
  }
  return ts
    .map((t) => ({ ...t, raw: (100 * inputs.reduce((s, k) => s + w[k] * norm[k](t[k]), 0)) / totalW }))
    .sort((a, b) => b.raw - a.raw || b.pointsPerGame - a.pointsPerGame || a.name.localeCompare(b.name))
    .map((t, i) => ({ ...t, rank: i + 1 }));
}

export function powerRankings(games, week, weights) {
  const weeks = Array.from({ length: week }, (_, i) => i + 1);
  const now = powerScores(games, weeks, weights);
  const prev = week > 1 ? new Map(powerScores(games, weeks.slice(0, -1), weights).map((t) => [t.key, t.rank])) : new Map();
  return now.map((t) => {
    const prevRank = prev.get(t.key) ?? null;
    return {
      rank: t.rank, team: t.name, key: t.key, score: round1(t.raw), prevRank,
      change: prevRank == null ? null : prevRank - t.rank, // positive = moved up
      pointsPerGame: round2(t.pointsPerGame), allPlayWinPct: round2(t.allPlayWinPct), last3Avg: round2(t.last3Avg),
    };
  });
}

/** Favorite = higher projected score; games with no projection or equal projections have no favorite. */
function projectedGames(weekGames) {
  const has = (t) => typeof t.projected === "number" && t.projected > 0;
  return weekGames.filter((g) => has(g.home) && has(g.away) && g.home.projected !== g.away.projected).map((g) => {
    const [fav, dog] = g.home.projected > g.away.projected ? [g.home, g.away] : [g.away, g.home];
    return { week: g.week, fav, dog, gap: round2(fav.projected - dog.projected), result: fav.points > dog.points ? "W" : fav.points < dog.points ? "L" : "T" };
  });
}

const upsetOf = (g) => !g ? null : {
  week: g.week, team: g.dog.name, opponent: g.fav.name, projectedGap: g.gap,
  projected: g.dog.projected, opponentProjected: g.fav.projected, points: g.dog.points, opponentPoints: g.fav.points,
};

export function projectionCard(games, week, weeks) {
  const thisWeek = games[week] ?? [];
  const pg = projectedGames(thisWeek);
  if (!pg.length) return null;
  const rec = (list) => { const r = [0, 0, 0]; list.forEach((g) => r[{ W: 0, L: 1, T: 2 }[g.result]]++); return r; };
  const seasonGames = weeks.flatMap((w) => projectedGames(games[w] ?? []));
  const seasonWeeks = [...new Set(seasonGames.map((g) => g.week))].sort((a, b) => a - b);
  const biggest = (list) => list.filter((g) => g.result === "L").sort((a, b) => b.gap - a.gap || b.week - a.week)[0];
  const teams = teamResults(thisWeek).filter((r) => typeof r.projected === "number" && r.projected > 0)
    .map((r) => ({ team: r.name, projected: r.projected, actual: r.points, diff: round2(r.points - r.projected) }))
    .sort((a, b) => b.diff - a.diff);
  const avg = (k) => round2(teams.reduce((s, t) => s + t[k], 0) / teams.length);
  return {
    favoritesRecordWeek: recordText(rec(pg)),
    favoritesRecordSeason: recordText(rec(seasonGames)),
    seasonWeeksWithProjections: seasonWeeks,
    biggestUpset: upsetOf(biggest(pg)),
    biggestUpsetSeason: upsetOf(biggest(seasonGames)),
    leagueAvgProjected: avg("projected"),
    leagueAvgActual: avg("actual"),
    best: teams[0] ?? null,
    worst: teams.at(-1) ?? null,
    teams,
  };
}

/**
 * Season record book through `week`. For ties, the most recent entry is the holder and the others are in
 * `tiedWith`, so a record tied this week shows this week's game with setThisWeek: true.
 */
export function recordBook(games, week, weeks) {
  const rs = weeks.flatMap((w) => teamResults(games[w]));
  const decided = rs.filter((r) => r.result === "W"); // one row per game, from the winner's side
  const gamesOnce = rs.filter((r) => r.result !== "L" && !(r.result === "T" && r.key > r.oppKey));
  const entry = (r, value, extra = {}) => ({ team: r.name, opponent: r.oppName, week: r.week, value: round2(value), ...extra });
  const best = (list, val, higher, extra) => {
    if (!list.length) return null;
    const top = list.reduce((b, r) => (higher ? val(r) > val(b) : val(r) < val(b)) ? r : b);
    const ties = list.filter((r) => val(r) === val(top)).sort((a, b) => b.week - a.week);
    const [holder, ...rest] = ties;
    return {
      ...entry(holder, val(holder), extra?.(holder)),
      setThisWeek: holder.week === week,
      tiedWith: rest.map((r) => ({ team: r.name, opponent: r.oppName, week: r.week })),
    };
  };
  const margin = (r) => round2(Math.abs(r.points - r.oppPoints));

  // Streaks from the results, week by week; a tie ends both kinds of streak.
  const byTeam = new Map();
  for (const r of [...rs].sort((a, b) => a.week - b.week)) byTeam.set(r.key, [...(byTeam.get(r.key) ?? []), r]);
  const runs = [];
  for (const list of byTeam.values()) {
    let cur = null;
    for (const r of list) {
      if (cur && cur.type === r.result) { cur.length++; cur.endWeek = r.week; cur.last = r; }
      else { if (cur) runs.push(cur); cur = { type: r.result, length: 1, startWeek: r.week, endWeek: r.week, last: r }; }
    }
    if (cur) runs.push({ ...cur, active: true });
  }
  const streak = (type) => {
    const list = runs.filter((s) => s.type === type);
    if (!list.length) return null;
    const max = Math.max(...list.map((s) => s.length));
    const ties = list.filter((s) => s.length === max).sort((a, b) => b.endWeek - a.endWeek);
    const s = ties[0];
    return {
      team: s.last.name, opponent: s.last.oppName, week: s.endWeek, value: s.length, startWeek: s.startWeek,
      active: !!s.active, setThisWeek: s.endWeek === week,
      tiedWith: ties.slice(1).map((t) => ({ team: t.last.name, startWeek: t.startWeek, week: t.endWeek, active: !!t.active })),
    };
  };

  // Where each team's score this week ranks among every team-score this season.
  const all = rs.map((r) => r.points);
  const scoreRanks = rs.filter((r) => r.week === week).map((r) => {
    const higher = all.filter((p) => p > r.points).length;
    const lower = all.filter((p) => p < r.points).length;
    const tied = all.length - higher - lower - 1;
    const fromTop = higher + 1, fromBottom = lower + 1;
    const text = fromTop <= fromBottom
      ? `${fromTop === 1 ? "" : `${ordinal(fromTop)}-`}highest of ${all.length}`
      : `${fromBottom === 1 ? "" : `${ordinal(fromBottom)}-`}lowest of ${all.length}`;
    return { team: r.name, points: r.points, seasonRank: fromTop, of: all.length, tied: tied > 0, text: `${text}${tied ? " (tied)" : ""}` };
  }).sort((a, b) => a.seasonRank - b.seasonRank);

  return {
    weeks: [weeks[0], weeks.at(-1)],
    highestScore: best(rs, (r) => r.points, true),
    lowestScore: best(rs, (r) => r.points, false),
    biggestMargin: best(decided, margin, true),
    closestGame: best(gamesOnce, margin, false, (r) => ({ tied: r.result === "T" })),
    highestLosingScore: best(rs.filter((r) => r.result === "L"), (r) => r.points, true),
    lowestWinningScore: best(decided, (r) => r.points, false),
    longestWinStreak: streak("W"),
    longestLosingStreak: streak("L"),
    scoreRanks,
  };
}

/** Each team's season record from the games, to cross-check the connector's standings. */
export function recordsFromGames(games, weeks) {
  return new Map(totals(games, weeks).map((t) => [t.key, t.record]));
}

/**
 * Everything season-level for the report. Missing weeks (1..week-1 with no final games) disable the parts that
 * need a full season and are named in a warning; the week's own all-play line and the week's projections always work.
 */
export function buildSeason(games, week, { powerWeights, standings = [] } = {}) {
  const warnings = [];
  const { have, missing } = seasonCoverage(games, week);
  const complete = missing.length === 0;
  const weekOnly = games[week] ? allPlayWeek(games[week]) : {};
  const nameOf = new Map(Object.values(games).flat().flatMap((g) => [[g.home.key, g.home.name], [g.away.key, g.away.name]]));

  if (!complete) {
    warnings.push(`Season matchups missing for week${missing.length > 1 ? "s" : ""} ${missing.join(", ")} (pull fantasy_get_matchups for ${missing.length > 1 ? "them" : "it"}, no include_players needed): season all-play, luck, power rankings and the record book are skipped; the projection card's season record uses only weeks ${have.join(", ") || "none"}.`);
  } else {
    const fromGames = recordsFromGames(games, have);
    const off = standings.filter((s) => {
      const r = fromGames.get(s.key);
      return r && (r[0] !== s.wins || r[1] !== s.losses || r[2] !== (s.ties ?? 0));
    });
    if (off.length) warnings.push(`Season matchups and standings disagree on ${off.map((s) => `${s.name} (games say ${recordText(fromGames.get(s.key))}, standings ${recordText([s.wins, s.losses, s.ties ?? 0])})`).join(", ")}: a week file may be stale or not final.`);
  }

  return {
    warnings,
    season: {
      weeksCovered: have,
      missingWeeks: missing,
      allPlay: complete
        ? allPlayTable(games, have, week)
        : Object.entries(weekOnly).map(([key, ap]) => ({ team: nameOf.get(key), key, record: null, allPlayRecord: null, allPlayRecordText: null, allPlayWinPct: null, actualWinPct: null, expectedWins: null, expectedRecord: null, luck: null, allPlayWeek: ap, allPlayWeekText: recordText(ap) })),
      powerRankings: complete ? powerRankings(games, week, powerWeights) : null,
      powerWeights: { ...DEFAULT_POWER_WEIGHTS, ...powerWeights },
    },
    projections: projectionCard(games, week, have),
    recordBook: complete ? recordBook(games, week, have) : null,
  };
}
