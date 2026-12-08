// Turns raw normalized league data into the weekly report data file (JSON) and the
// paste-ready prompt. Every number in the final report comes from this file.
import { analyzeTeam, waiverReport, weeklyAwards } from "./analysis.js";
import { isStarter } from "./lineup.js";
import { fmtPct, simulatePlayoffOdds } from "./playoffs.js";
import { weeksIn } from "./history.js";
import { findStories, playerLines } from "./stories.js";
import { buildSeason } from "./season.js";

const round2 = (n) => Math.round(n * 100) / 100;

const DEFAULTS = { sims: 20000, sd: 24, teamWeight: 0.6, seed: 1, wildCardBy: "points" };

/** "Thursday, Dec 3": Yahoo applies stat corrections through the Thursday after the week ends. */
export function statCorrectionsDate(weekEnd) {
  if (!weekEnd) return null;
  const d = new Date(`${weekEnd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

/** Successful transactions during the matchup week (week_start .. week_end, UTC, inclusive). */
export function transactionsInWeek(transactions, weekStart, weekEnd) {
  const ok = transactions.filter((t) => t.status === "successful");
  if (!weekStart || !weekEnd) return ok;
  const from = Date.parse(`${weekStart}T00:00:00Z`) / 1000;
  const to = Date.parse(`${weekEnd}T00:00:00Z`) / 1000 + 24 * 3600;
  return ok.filter((t) => t.timestamp >= from && t.timestamp < to);
}

/** [13,14] -> "Weeks 13-14", [13] -> "Week 13", [13,15] -> "Weeks 13 and 15" */
function weeksText(ws) {
  if (!ws.length) return "none";
  if (ws.length === 1) return `Week ${ws[0]}`;
  const consecutive = ws.every((w, i) => i === 0 || w === ws[i - 1] + 1);
  return consecutive ? `Weeks ${ws[0]}-${ws.at(-1)}` : `Weeks ${ws.slice(0, -1).join(", ")} and ${ws.at(-1)}`;
}

export function buildReport(raw, config = {}, history = null) {
  const warnings = [...(raw.warnings ?? []), ...(config.notes ?? [])];
  const cfg = { ...DEFAULTS, ...config, playoff: { ...config.playoff } };
  const { week, meta, settings, matchups, standings, rosters, schedule } = raw;
  const transactions = transactionsInWeek(raw.transactions, matchups[0]?.weekStart, matchups[0]?.weekEnd);

  // Teams, with config overrides for manager names / divisions.
  const teams = raw.teams.map((t) => ({
    ...t,
    manager: cfg.managers?.[t.id] ?? t.manager,
    divisionId: cfg.divisions?.[t.id] ?? t.divisionId ?? standings.find((s) => s.key === t.key)?.divisionId ?? null,
  }));
  const teamByKey = new Map(teams.map((t) => [t.key, t]));

  // Per-team results.
  const points = new Map(matchups.flatMap((m) => m.teams.map((t) => [t.key, t.points])));
  const results = teams
    .filter((t) => points.has(t.key) || rosters[t.key])
    .map((t) => {
      const roster = rosters[t.key] ?? { players: [] };
      const analysis = analyzeTeam(roster, settings.rosterSlots);
      const pts = points.get(t.key) ?? analysis.startersPoints;
      if (analysis.pointsAvailable && Math.abs(pts - analysis.startersPoints) > 0.05) {
        warnings.push(`${t.name}: scoreboard says ${pts} but starters sum to ${analysis.startersPoints} (stat corrections or a slot I don't recognise).`);
      }
      return { key: t.key, name: t.name, manager: t.manager, points: pts, roster, analysis };
    });
  const resultByKey = new Map(results.map((r) => [r.key, r]));

  if (!settings.rosterSlots.length) warnings.push("No roster slots found in league settings; perfect-lineup numbers are unreliable.");
  const allPlayerPoints = results.every((r) => r.analysis.pointsAvailable);
  if (!allPlayerPoints) {
    warnings.push("Player-level points are not available from this data source: bench analysis, perfect lineups, Player/Dud of the Week and waiver point totals are omitted (those fields are null). Team scores, standings, lineups, waiver costs and playoff odds are unaffected.");
  } else if (!results.some((r) => r.roster.players.some((p) => p.projected !== null))) {
    warnings.push("No player projections in the data; 'Dud of the Week' uses lowest-scoring skill starters instead of projection misses.");
  }

  // Playoff odds.
  const useDivisions =
    (cfg.playoff.useDivisions ?? settings.divisions.length > 1) && teams.every((t) => t.divisionId);
  if ((cfg.playoff.useDivisions ?? settings.divisions.length > 1) && !useDivisions) {
    warnings.push("Divisions are on but some teams have no division id; treating the league as one division.");
  }
  const playoffTeams = cfg.playoff.teams ?? settings.numPlayoffTeams;
  if (!playoffTeams) warnings.push("Number of playoff teams unknown (not in settings or config); playoff picture skipped.");

  const gamesPlayed = standings[0] ? standings[0].wins + standings[0].losses + standings[0].ties : week;
  const lastWeek = raw.lastRegularWeek ?? week;
  const remainingWeeks = [];
  for (let w = week + 1; w <= lastWeek; w++) remainingWeeks.push(w);

  let playoffPicture = null;
  if (playoffTeams) {
    const sim = simulatePlayoffOdds({
      standings: standings.map((s) => ({ ...s, divisionId: teamByKey.get(s.key)?.divisionId ?? "all" })),
      gamesPlayed,
      schedule,
      remainingWeeks,
      rules: { playoffTeams, useDivisions, wildCardBy: cfg.playoff.wildCardBy ?? cfg.wildCardBy },
      opts: cfg,
    });
    const known = remainingWeeks.filter((w) => schedule[w]);
    const nameByKey = new Map(standings.map((x) => [x.key, x.name]));
    const sentences = [
      `Odds from ${sim.sims.toLocaleString("en-US")} simulations of ${weeksText(remainingWeeks)}: each weekly score is drawn from Normal(${cfg.teamWeight} x team avg + ${round2(1 - cfg.teamWeight)} x league avg, SD ${cfg.sd}).`,
      known.length && sim.randomWeeks.length
        ? `Uses real ${weeksText(known)} matchups and random ${weeksText(sim.randomWeeks)} pairings.`
        : known.length ? `Uses real ${weeksText(known)} matchups.` : sim.randomWeeks.length ? `Uses random ${weeksText(sim.randomWeeks)} pairings.` : null,
      useDivisions ? "Division tiebreak: record, division record, points." : null,
    ].filter(Boolean);
    // Wild-card bubble: how far the last team in is ahead of the first team out (by points).
    const wc = sim.rows.filter((r) => r.tier === "wildcard");
    const lastIn = wc.at(-1);
    const firstOut = sim.rows.find((r) => r.tier === "out");
    const bubble = lastIn && firstOut
      ? { lastIn: { team: lastIn.name, pointsFor: lastIn.pointsFor }, firstOut: { team: firstOut.name, pointsFor: firstOut.pointsFor }, gap: round2(lastIn.pointsFor - firstOut.pointsFor) }
      : null;
    playoffPicture = {
      methodNote: sentences.join(" "),
      bubble,
      legend: (useDivisions
        ? `Green = division leader (seeds 1-${sim.rows.filter((r) => r.tier === "division").length}). Gold = wild card (top ${cfg.playoff.wildCardBy ?? cfg.wildCardBy} among non-division winners).`
        : `Top ${playoffTeams} teams make the playoffs.`) + (cfg.playoff.byes ? ` Top ${cfg.playoff.byes} seeds get a first-round bye.` : ""),
      byes: cfg.playoff.byes ?? 0,
      rows: sim.rows.map((r) => ({
        ...r,
        manager: teamByKey.get(r.key)?.manager ?? null,
        pointsFor: r.pointsFor,
        makePlayoffsText: fmtPct(r.makePlayoffs),
        winDivisionText: fmtPct(r.winDivision),
        wildCardText: fmtPct(r.wildCard),
        nextOpponent: r.nextOpponentKey ? nameByKey.get(r.nextOpponentKey) ?? null : null,
        ifWinNextGameText: r.ifWinNextGame == null ? null : fmtPct(r.ifWinNextGame),
        ifLoseNextGameText: r.ifLoseNextGame == null ? null : fmtPct(r.ifLoseNextGame),
      })),
    };
  }
  // Season features: all-play, luck, power rankings, projection card, record book. The LeagueLoom adapter supplies every
  // final week's scores; other sources fall back to this week only (and the missing weeks are warned about).
  const games = raw.season?.games ?? {
    [week]: matchups.filter((m) => m.teams.length === 2 && m.status === "postevent").map((m) => {
      const [h, a] = m.teams.map((t) => ({ key: t.key, name: t.name, points: t.points, projected: t.projected || null }));
      return { week, home: h, away: a };
    }),
  };
  const seasonOut = buildSeason(games, week, { powerWeights: cfg.powerWeights, standings });
  // The Yahoo API path (scripts/report.js) has no past-week files yet, so only the LeagueLoom flow warns about them.
  if (raw.season) warnings.push(...seasonOut.warnings);
  const allPlayOf = new Map(seasonOut.season.allPlay.map((a) => [a.key, a]));
  const powerOf = new Map((seasonOut.season.powerRankings ?? []).map((p) => [p.key, p]));
  if (playoffPicture) {
    for (const r of playoffPicture.rows) {
      const ap = allPlayOf.get(r.key), pw = powerOf.get(r.key);
      Object.assign(r, {
        allPlayRecordText: ap?.allPlayRecordText ?? null,
        luck: ap?.luck ?? null,
        luckText: ap?.luck == null ? null : `${ap.luck > 0 ? "+" : ap.luck < 0 ? "−" : "±"}${Math.abs(ap.luck).toFixed(2)}`,
        powerRank: pw?.rank ?? null,
        powerChange: pw?.change ?? null,
        powerText: pw ? `${pw.rank}${pw.change > 0 ? ` ▲${pw.change}` : pw.change < 0 ? ` ▼${-pw.change}` : pw.change === 0 ? " –" : ""}` : null,
      });
    }
  }

  const seedOf = new Map((playoffPicture?.rows ?? []).map((r) => [r.key, r]));
  const standingOf = new Map(standings.map((s) => [s.key, s]));

  // Matchups.
  const slim = (r, opp) => {
    const a = r.analysis;
    const s = standingOf.get(r.key);
    return {
      team: r.name,
      manager: r.manager,
      points: r.points,
      record: s ? `${s.wins}-${s.losses}${s.ties ? `-${s.ties}` : ""}` : null,
      streak: s?.streak ?? null, // e.g. "L-5", as of when the standings were captured
      moves: s?.moves ?? null, // season total adds/drops/trades
      seed: seedOf.get(r.key)?.seed ?? null,
      allPlayWeek: allPlayOf.get(r.key)?.allPlayWeekText ?? null, // this week's score vs every other team, e.g. "9-2"
      allPlayRecord: allPlayOf.get(r.key)?.allPlayRecordText ?? null, // season to date
      expectedRecord: allPlayOf.get(r.key)?.expectedRecord ?? null,
      luck: allPlayOf.get(r.key)?.luck ?? null,
      powerRank: powerOf.get(r.key)?.rank ?? null,
      powerChange: powerOf.get(r.key)?.change ?? null,
      makePlayoffs: seedOf.get(r.key)?.makePlayoffsText ?? null,
      startersPoints: a.startersPoints,
      benchPoints: a.benchPoints,
      benchOutscoredStarters: a.benchOutscoredStarters,
      perfectLineupScore: a.perfectScore,
      pointsLeftOnBench: a.pointsLeftOnBench,
      perfectLineupBeatsOpponent: a.pointsAvailable ? a.perfectScore > opp.points : null,
      perfectLineupMargin: a.pointsAvailable ? round2(a.perfectScore - opp.points) : null,
      lineup: a.pointsAvailable ? undefined : { starters: a.starters, bench: a.bench },
      topBlunders: a.blunders.slice(0, 3),
      topStarters: a.topStarters,
      lineupErrors: a.lineupErrors,
    };
  };
  const matchupFacts = matchups
    .filter((m) => m.teams.length === 2)
    .map((m) => {
      const [x, y] = m.teams.map((t) => resultByKey.get(t.key));
      const winner = m.isTied ? null : x.points >= y.points ? x : y;
      const loser = winner ? (winner === x ? y : x) : null;
      const [a, b] = winner ? [winner, loser] : [x, y];
      return {
        headline: m.isTied ? `${a.name} ${a.points.toFixed(2)} tied ${b.name} ${b.points.toFixed(2)}` : `${a.name} ${a.points.toFixed(2)} def. ${b.name} ${b.points.toFixed(2)}`,
        tied: m.isTied,
        margin: round2(Math.abs(x.points - y.points)),
        // true when the loser's perfect lineup would have beaten the winner's actual score
        loserPerfectLineupFlipsResult: winner && loser.analysis.pointsAvailable ? loser.analysis.perfectScore > winner.points : null,
        winner: slim(a, b),
        loser: winner
          ? { ...slim(b, a), loserWouldHaveBeaten: results.filter((o) => o.key !== b.key && o.key !== a.key && o.points < b.points).length }
          : slim(b, a),
      };
    });

  // Season-long facts from the standings page extras (streaks, move counts).
  const parseStreak = (v) => { const m = /^([WLT])-(\d+)$/.exec(v ?? ""); return m ? { type: m[1], length: Number(m[2]) } : null; };
  const nameOf = (key) => teamByKey.get(key)?.name;
  const withStreak = standings.map((x) => ({ x, st: parseStreak(x.streak) })).filter((e) => e.st);
  const top = (arr, f) => arr.reduce((b, e) => (b === undefined || f(e) > f(b) ? e : b), undefined);
  const mostMoves = top(standings.filter((x) => x.moves != null), (x) => x.moves);
  const win = top(withStreak.filter((e) => e.st.type === "W"), (e) => e.st.length);
  const loss = top(withStreak.filter((e) => e.st.type === "L"), (e) => e.st.length);
  const seasonFacts = {
    mostMoves: mostMoves ? { team: nameOf(mostMoves.key), moves: mostMoves.moves } : null,
    longestWinStreak: win ? { team: nameOf(win.x.key), streak: win.x.streak } : null,
    longestLosingStreak: loss ? { team: nameOf(loss.x.key), streak: loss.x.streak } : null,
  };

  // Lineup errors: starters who could not score (bye, out, inactive), with what an average start at that slot
  // (other teams' starters in the same slot this week, errors excluded) or the best bench fill-in would have changed.
  const slotPoints = {};
  for (const r of results) {
    if (!r.analysis.pointsAvailable) continue;
    const dead = new Set(r.analysis.lineupErrors.map((e) => e.player.name));
    for (const p of r.roster.players) {
      if (!isStarter(p) || dead.has(p.name)) continue;
      (slotPoints[p.selected] ??= []).push(p.points);
    }
  }
  const avg = (xs) => (xs?.length ? round2(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
  const resultOf = new Map();
  for (const m of matchupFacts) {
    if (m.tied) continue;
    resultOf.set(m.winner.team, { result: "won", opponent: m.loser.team, margin: m.margin });
    resultOf.set(m.loser.team, { result: "lost", opponent: m.winner.team, margin: m.margin });
  }
  const lineupErrorList = results.flatMap((r) => r.analysis.lineupErrors.map((e) => {
    const res = resultOf.get(r.name) ?? { result: "tied", opponent: null, margin: 0 };
    const leagueAvgAtSlot = avg(slotPoints[e.slot]);
    const lost = res.result !== "won";
    return {
      team: r.name, manager: r.manager, ...e, ...res, leagueAvgAtSlot,
      // true when an average start at that slot (or the bench fill-in) would have won the game this team lost
      avgStartFlipsResult: lost && leagueAvgAtSlot != null ? leagueAvgAtSlot - e.player.points > res.margin : false,
      benchFixFlipsResult: lost && e.benchFix ? e.benchFix.gain > res.margin : false,
    };
  })).sort((a, b) => (b.avgStartFlipsResult || b.benchFixFlipsResult) - (a.avgStartFlipsResult || a.benchFixFlipsResult)
    || (b.result === "lost") - (a.result === "lost") || (b.player.projected ?? 0) - (a.player.projected ?? 0));

  // Next week preview ("what's at stake"): the coming games with projections and each side's playoff odds if it wins
  // or loses, who is locked and out, and the gaps the bubble teams must close. Only while regular-season weeks remain.
  let nextWeek = null;
  const nw = week + 1;
  if (playoffPicture && schedule[nw] && nw <= lastWeek) {
    const rowOf = new Map(playoffPicture.rows.map((x) => [x.key, x]));
    const proj = raw.futureProjections?.[nw] ?? {};
    const pctPts = (x) => (x == null ? null : x);
    const side = (k) => {
      const x = rowOf.get(k);
      if (!x) return null;
      return {
        team: x.name, manager: x.manager, record: x.record, pointsFor: x.pointsFor,
        seed: x.tier === "out" ? null : x.seed, tier: x.tier, status: x.status,
        projected: proj[k] ?? null, makePlayoffs: x.makePlayoffsText, winDivision: x.winDivisionText,
        ifWin: x.ifWinNextGameText, ifLose: x.ifLoseNextGameText,
        swing: x.ifWinNextGame == null || x.ifLoseNextGame == null ? null : round2((pctPts(x.ifWinNextGame) - pctPts(x.ifLoseNextGame)) * 100),
      };
    };
    const games = schedule[nw].map(([h, a]) => {
      const home = side(h), away = side(a);
      const projectedFavorite = home?.projected != null && away?.projected != null && home.projected !== away.projected
        ? (home.projected > away.projected ? home.team : away.team) : null;
      return { home, away, projectedFavorite, projectedGap: home?.projected != null && away?.projected != null ? round2(Math.abs(home.projected - away.projected)) : null,
        stakes: Math.max(home?.swing ?? 0, away?.swing ?? 0) };
    }).sort((x, y) => y.stakes - x.stakes);

    const rows = playoffPicture.rows;
    const winsOf = (x) => { const [w, l, t = 0] = x.record.split("-").map(Number); return w + t / 2; };
    const byRule = (cfg.playoff.wildCardBy ?? cfg.wildCardBy) === "record" ? "record" : "points";
    const lastSeed = rows.filter((x) => x.tier !== "out").at(-1);
    const weeksLeft = lastWeek - week;
    // Wild-card line: every wild-card holder not yet clinched against every live team below the line.
    const wildCardRace = [];
    for (const lead of rows.filter((x) => x.tier === "wildcard" && x.status !== "clinched")) {
      for (const chase of rows.filter((x) => x.tier === "out" && x.status === "alive")) {
        const pointsGap = round2(lead.pointsFor - chase.pointsFor);
        wildCardRace.push({
          leader: lead.name, leaderSeed: lead.seed, chaser: chase.name,
          winsGap: winsOf(lead) - winsOf(chase), pointsGap,
          // points rule: the chaser has to outscore the leader by more than the gap over the weeks left
          chaserMustOutscoreBy: byRule === "points" && pointsGap >= 0 ? round2(pointsGap + 0.01) : null,
        });
      }
    }
    // Division races still open: the leader against every team that can still win the division.
    const divisionRace = [];
    for (const lead of rows.filter((x) => x.tier === "division" && x.winDivision < 1)) {
      const div = teamByKey.get(lead.key)?.divisionId;
      for (const chase of rows.filter((x) => x.key !== lead.key && x.winDivision > 0 && teamByKey.get(x.key)?.divisionId === div)) {
        const sL = standingOf.get(lead.key), sC = standingOf.get(chase.key);
        divisionRace.push({
          leader: lead.name, chaser: chase.name, winsGap: winsOf(lead) - winsOf(chase),
          pointsGap: round2(lead.pointsFor - chase.pointsFor),
          leaderDivisionRecord: sL ? `${sL.divWins}-${sL.divLosses}${sL.divTies ? `-${sL.divTies}` : ""}` : null,
          chaserDivisionRecord: sC ? `${sC.divWins}-${sC.divLosses}${sC.divTies ? `-${sC.divTies}` : ""}` : null,
          chaserWinDivision: chase.winDivisionText,
        });
      }
    }
    nextWeek = {
      week: nw,
      isFinalRegularWeek: nw === lastWeek,
      weeksLeft,
      wildCardBy: byRule,
      games,
      clinched: rows.filter((x) => x.status === "clinched").map((x) => ({ team: x.name, seed: x.seed, tier: x.tier, winDivision: x.winDivisionText })),
      eliminated: rows.filter((x) => x.status === "eliminated").map((x) => x.name),
      alive: rows.filter((x) => x.status === "alive").map((x) => ({ team: x.name, seed: x.tier === "out" ? null : x.seed, makePlayoffs: x.makePlayoffsText, ifWin: x.ifWinNextGameText, ifLose: x.ifLoseNextGameText })),
      lastSeed: lastSeed ? { team: lastSeed.name, seed: lastSeed.seed } : null,
      wildCardRace: wildCardRace.sort((x, y) => Math.abs(x.pointsGap) - Math.abs(y.pointsGap)),
      divisionRace,
    };
  }

  const awards = weeklyAwards(results);
  const waivers = waiverReport(transactions, results);

  // Season history: stories (boomerangs, wrong-both-times flips, dropped players who thrived, trades) and recent
  // lines for the players this report mentions.
  const weeksAvailable = history ? weeksIn(history) : [];
  const stories = history ? findStories(history, week) : [];
  const focus = new Set();
  for (const m of matchupFacts) {
    for (const t of [m.winner, m.loser]) {
      t.topStarters.forEach((p) => focus.add(p.name));
      t.topBlunders.forEach((b) => { focus.add(b.started.name); focus.add(b.benched.name); });
    }
  }
  for (const p of [awards.playerOfTheWeek, ...awards.dudsOfTheWeek, ...awards.overachievers]) if (p) focus.add(p.name);
  for (const a of waivers.adds) focus.add(a.added);
  for (const st of stories) if (st.facts.player) focus.add(st.facts.player);
  const playerHistory = history ? playerLines(history, week, [...focus]) : {};
  if (!history) warnings.push("No history file: stories and past-week callbacks are unavailable.");
  else if (weeksAvailable.length < 2) warnings.push(`History only has Week ${weeksAvailable[0]}: stories and past-week callbacks need earlier weeks (backfill with --week N --history-only).`);

  return {
    league: {
      key: meta.key ?? raw.leagueKey, name: cfg.name ?? meta.name, season: meta.season,
      lastRegularWeek: raw.lastRegularWeek ?? null,
      playoffWeeks: cfg.playoffWeeks ?? null, // e.g. "15-17"
    },
    seasonFacts,
    season: seasonOut.season,
    projections: seasonOut.projections,
    recordBook: seasonOut.recordBook,
    history: { weeksAvailable },
    stories,
    playerHistory,
    week,
    statCorrectionsThrough: statCorrectionsDate(matchups[0]?.weekEnd),
    matchups: matchupFacts,
    playoffPicture,
    nextWeek,
    lineupErrors: lineupErrorList,
    awards,
    waivers: { awards: waivers.awards, droppedElsewhere: waivers.droppedElsewhere, allAdds: waivers.adds },
    warnings,
  };
}

/** Prompt + data, ready to paste into Claude. */
export function buildPrompt(promptTemplate, report) {
  const body = promptTemplate.split("\n---\n").slice(1).join("\n---\n").trim() || promptTemplate;
  return `${body}\n\n## Data (report-data.json)\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`;
}
