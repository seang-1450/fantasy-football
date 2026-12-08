// Per-team and league-wide analysis of one finished week: bench decisions, perfect
// lineups, weekly awards and waiver-wire grades. Pure functions, no I/O.
import { canFill, isStarter, perfectLineup } from "./lineup.js";

const round2 = (n) => Math.round(n * 100) / 100;
const pickPlayer = (p) => p && {
  name: p.name, position: p.position, nflTeam: p.nflTeam, points: p.points,
  ...(p.projected != null ? { projected: p.projected } : {}),
  ...(p.statLine ? { statLine: p.statLine } : {}),
};

// Yahoo injury tags that mean the player could not play.
const OUT_TAGS = new Set(["O", "IR", "IR-R", "IR-NR", "NA", "SUSP", "PUP-R", "PUP-P", "NFI-R", "NFI-A", "COV"]);

/**
 * Starters who could not have scored: they finished at or below 0 with no stat line at all. The reason comes from
 * the Yahoo game cell and injury tag when the points file has them ("bye", "out" with the tag, or "inactive" when
 * his team played and he has no tag), else "no stats". `benchFix` is the best bench player who could have filled
 * the slot. A player who played and scored 0 still has a stat line, so he is not listed.
 */
export function lineupErrors(players) {
  const bench = players.filter((p) => p.selected === "BN");
  return players
    .filter((p) => isStarter(p) && typeof p.points === "number" && p.points <= 0 && !p.statLine)
    .map((p) => {
      const bye = /^bye$/i.test(p.game ?? "");
      const reason = bye ? "bye" : OUT_TAGS.has(p.injury) ? "out" : p.game ? "inactive" : "no stats";
      const fix = bench
        .filter((b) => canFill(b, p.selected) && b.points > p.points)
        .sort((a, b) => b.points - a.points)[0];
      return {
        slot: p.selected,
        player: { ...pickPlayer(p), injury: p.injury ?? null, game: p.game ?? null },
        reason,
        benchFix: fix ? { ...pickPlayer(fix), gain: round2(fix.points - p.points) } : null,
      };
    });
}

/** Bench vs starters for one team's roster. */
export function analyzeTeam(roster, rosterSlots) {
  const players = roster.players;
  const starters = players.filter(isStarter);
  const bench = players.filter((p) => p.selected === "BN");
  if (players.length === 0 || players.some((p) => typeof p.points !== "number")) {
    // Player-level points unavailable (e.g. the data source only gives team totals).
    const basic = (p) => ({ slot: p.selected, name: p.name, position: p.position, nflTeam: p.nflTeam });
    return {
      pointsAvailable: false, lineupErrors: [], startersPoints: null, benchPoints: null, perfectScore: null,
      pointsLeftOnBench: null, benchOutscoredStarters: null, blunders: [], topStarters: [],
      perfectLineup: [], starters: starters.map(basic), bench: bench.map(basic),
    };
  }
  const startersPoints = round2(starters.reduce((s, p) => s + p.points, 0));
  const benchPoints = round2(bench.reduce((s, p) => s + p.points, 0));
  const perfect = perfectLineup(players, rosterSlots);

  // Best single swaps: for each starter (worst first), the best unused bench player who could fill that slot.
  const used = new Set();
  const blunders = [];
  for (const starter of [...starters].sort((a, b) => a.points - b.points)) {
    const best = bench
      .filter((b) => !used.has(b.key) && canFill(b, starter.selected) && b.points > starter.points)
      .sort((a, b) => b.points - a.points)[0];
    if (!best) continue;
    used.add(best.key);
    blunders.push({
      slot: starter.selected,
      started: pickPlayer(starter),
      benched: pickPlayer(best),
      gain: round2(best.points - starter.points),
    });
  }
  blunders.sort((a, b) => b.gain - a.gain);

  return {
    pointsAvailable: true,
    lineupErrors: lineupErrors(players),
    startersPoints,
    benchPoints,
    perfectScore: round2(perfect.score),
    pointsLeftOnBench: round2(perfect.score - startersPoints),
    benchOutscoredStarters: benchPoints > startersPoints,
    blunders,
    topStarters: [...starters].sort((a, b) => b.points - a.points).slice(0, 3).map(pickPlayer),
    perfectLineup: perfect.lineup.map((l) => ({ slot: l.slot, ...pickPlayer(l.player) })),
    starters: starters.map((p) => ({ slot: p.selected, ...pickPlayer(p) })),
    bench: bench.map(pickPlayer),
  };
}

/** Awards across the league. `teams` = [{key,name,manager,points,analysis,roster}] */
export function weeklyAwards(teams) {
  const hasPlayerPoints = teams.every((t) => t.analysis.pointsAvailable);
  const byPoints = [...teams].sort((a, b) => b.points - a.points);
  const top = byPoints[0];
  const allStarters = teams.flatMap((t) =>
    t.roster.players.filter(isStarter).map((p) => ({ ...p, team: t.name })),
  );

  const topPlayer = hasPlayerPoints ? [...allStarters].sort((a, b) => b.points - a.points)[0] : null;

  // Dud: biggest shortfall vs projection when projections exist, else lowest-scoring skill starter.
  const hasProj = allStarters.some((p) => p.projected !== null);
  const duds = !hasPlayerPoints ? [] : (hasProj
    ? allStarters.filter((p) => p.projected !== null).map((p) => ({ p, shortfall: p.projected - p.points }))
    : allStarters.filter((p) => ["QB", "RB", "WR", "TE"].includes(p.position)).map((p) => ({ p, shortfall: -p.points }))
  )
    .sort((a, b) => b.shortfall - a.shortfall)
    .slice(0, 3)
    .map(({ p, shortfall }) => ({ ...pickPlayer(p), team: p.team, projected: p.projected ?? null, shortfall: round2(shortfall) }));

  // Biggest over-performers vs projection (started players), for color in the commentary.
  const overachievers = hasPlayerPoints
    ? allStarters
        .filter((p) => p.projected != null)
        .map((p) => ({ ...pickPlayer(p), team: p.team, overBy: round2(p.points - p.projected) }))
        .sort((a, b) => b.overBy - a.overBy)
        .slice(0, 3)
    : [];

  const blunderTeam = hasPlayerPoints
    ? [...teams].sort((a, b) => b.analysis.pointsLeftOnBench - a.analysis.pointsLeftOnBench)[0]
    : null;

  return {
    teamOfTheWeek: {
      team: top.name,
      manager: top.manager,
      points: top.points,
      marginOverSecond: round2(top.points - (byPoints[1]?.points ?? 0)),
      benchPoints: top.analysis.benchPoints,
    },
    playerOfTheWeek: topPlayer && { ...pickPlayer(topPlayer), team: topPlayer.team },
    dudsOfTheWeek: duds,
    overachievers,
    benchBlunder: !blunderTeam ? null : {
      team: blunderTeam.name,
      manager: blunderTeam.manager,
      points: blunderTeam.points,
      perfectScore: blunderTeam.analysis.perfectScore,
      pointsLeftOnBench: blunderTeam.analysis.pointsLeftOnBench,
      benchPoints: blunderTeam.analysis.benchPoints,
      topBlunders: blunderTeam.analysis.blunders.slice(0, 3),
    },
  };
}

/**
 * Grade the week's waiver adds using what each added player scored on the roster that claimed him.
 * @param transactions successful transactions already filtered to the week
 * @param teams [{key,name,roster,analysis}]
 */
export function waiverReport(transactions, teams) {
  const byKey = new Map(teams.map((t) => [t.key, t]));
  const adds = [];

  for (const tx of transactions) {
    if (tx.status !== "successful") continue;
    const drops = tx.players.filter((p) => p.action === "drop");
    for (const a of tx.players.filter((p) => p.action === "add")) {
      const team = byKey.get(a.toTeamKey);
      const entry = team?.roster.players.find((p) => p.key === a.key);
      const dropped = drops.find((d) => d.fromTeamKey === a.toTeamKey);
      const status = !entry ? "not on roster" : entry.selected === "IR" ? "IR" : isStarter(entry) ? "started" : "bench";
      adds.push({
        team: a.toTeam,
        teamKey: a.toTeamKey,
        move: `+${a.name}` + (dropped ? ` / −${dropped.name}` : ""),
        added: a.name,
        dropped: dropped?.name ?? null,
        cost: tx.faab === null ? "FA" : `$${tx.faab}`,
        costNum: tx.faab ?? 0,
        isFreeAgent: tx.faab === null,
        weekPoints: entry ? entry.points : null,
        status,
        blunderSwap: team?.analysis.blunders.find((b) => b.started.name === a.name) ?? null,
      });
    }
  }

  const hasPlayerPoints = teams.every((t) => t.analysis.pointsAvailable);
  const started = hasPlayerPoints ? adds.filter((a) => a.status === "started") : [];
  const taken = new Set();
  // Pick the best remaining candidate by score (higher wins); each add can win only one award.
  const award = (candidates, score) => {
    let best;
    for (const c of candidates) {
      if (taken.has(c)) continue;
      if (best === undefined || score(c) > score(best)) best = c;
    }
    if (best) taken.add(best);
    return best;
  };

  const bestPickup = award(started, (a) => a.weekPoints);
  // Freebie = a no-bid free-agent add (a $0 waiver claim is not a freebie).
  const bestFreebie = award(started.filter((a) => a.isFreeAgent), (a) => a.weekPoints);
  // Same cost per point: the add that scored more is the better bargain.
  const bestBargain = award(started.filter((a) => a.costNum > 0 && a.weekPoints > 0), (a) => -(a.costNum / a.weekPoints) + a.weekPoints * 1e-6);
  const rightCall = award(started.filter((a) => a.blunderSwap), (a) => a.blunderSwap.gain);
  const worstPickup = award((hasPlayerPoints ? adds : []).filter((a) => a.status !== "started" && a.costNum > 0), (a) => ((a.weekPoints ?? 0) <= 0 ? 1e6 : 0) + a.costNum * 1000 - (a.weekPoints ?? 0)); // paid and got nothing beats paid and got a little
  const overpay = award((hasPlayerPoints ? adds : []).filter((a) => a.costNum > 0 && a.weekPoints > 0), (a) => a.costNum / a.weekPoints);

  const slim = (a) => a && { ...a, costPerPoint: a.weekPoints > 0 ? round2(a.costNum / a.weekPoints) : null };

  // Dropped players who produced elsewhere.
  const droppedElsewhere = [];
  for (const tx of transactions) {
    for (const d of tx.players.filter((p) => p.action === "drop")) {
      for (const t of teams) {
        if (t.key === d.fromTeamKey) continue;
        const e = t.roster.players.find((p) => p.key === d.key);
        if (e && isStarter(e) && e.points > 0) {
          droppedElsewhere.push({ player: d.name, droppedBy: d.fromTeam, now: t.name, points: e.points });
        }
      }
    }
  }
  droppedElsewhere.sort((a, b) => b.points - a.points);

  return {
    adds: adds.map(slim),
    awards: {
      bestPickup: slim(bestPickup),
      bestBargain: slim(bestBargain),
      bestFreebie: slim(bestFreebie),
      rightCallWrongLineup: slim(rightCall),
      worstPickup: slim(worstPickup),
      overpayOfTheWeek: slim(overpay),
    },
    droppedElsewhere: droppedElsewhere.slice(0, 3),
  };
}
