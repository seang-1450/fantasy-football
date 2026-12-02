// Finds "stories" in a season history that a commissioner would enjoy: a team buying back a player it cut,
// a lineup call that was wrong twice, a dropped player who thrived elsewhere, trades and who is winning them.
// Pure and deterministic: it only reports what the history file shows, with the numbers attached.
import { weeksIn } from "./history.js";

const r2 = (n) => Math.round(n * 100) / 100;
const cost = (faab) => (faab === null || faab === undefined ? "free agent" : `$${faab}`);

/** Every appearance of a player in a weekly lineup, oldest first. */
function appearances(history) {
  const byId = new Map();
  for (const w of weeksIn(history)) {
    for (const [teamKey, t] of Object.entries(history.weeks[w].teams)) {
      for (const p of t.lineup) {
        if (!byId.has(p.id)) byId.set(p.id, []);
        byId.get(p.id).push({ week: w, teamKey, team: t.name, manager: t.manager, slot: p.slot, started: p.starter, points: p.points, projected: p.projected, name: p.name, position: p.position });
      }
    }
  }
  return byId;
}

const teamLabel = (history, key) => {
  for (const w of weeksIn(history).reverse()) {
    const t = history.weeks[w].teams[key];
    if (t) return { team: t.name, manager: t.manager };
  }
  return { team: key, manager: null };
};
const who = (l) => (l.manager ? `${l.manager} (${l.team})` : l.team);

/** A team drops a player, and later adds the same player back. */
export function boomerangs(history, week) {
  const app = appearances(history);
  const out = [];
  const txs = history.transactions.filter((t) => t.status === "successful");
  for (const add of txs) {
    for (const a of add.players.filter((p) => p.action === "add")) {
      const drop = txs.find((t) => t.timestamp < add.timestamp &&
        t.players.some((p) => p.action === "drop" && p.id === a.id && p.fromTeamKey === a.toTeamKey));
      if (!drop || add.week < week - 1) continue; // only recent re-adds
      const elsewhere = (app.get(a.id) ?? []).filter((x) => x.teamKey !== a.toTeamKey && x.week >= drop.week && x.week <= add.week);
      const scored = elsewhere.filter((x) => x.points !== null);
      const label = teamLabel(history, a.toTeamKey);
      const now = (app.get(a.id) ?? []).find((x) => x.week === week && x.teamKey === a.toTeamKey);
      const away = scored.length ? r2(scored.reduce((s, x) => s + x.points, 0)) : null;
      out.push({
        type: "boomerang",
        week: add.week,
        teams: [label.team],
        // Better stories: real FAAB money spent on the buy-back, a quick turnaround, happening this week, and
        // the player doing something (or having done something for others) in between.
        score: 10 + (add.faab > 0 ? 3 + add.faab / 2 : 0) + (add.week - drop.week <= 3 ? 1 : 0) + (add.week === week ? 2 : 0) +
          Math.min((away ?? 0) / 10, 5) + (now?.started && (now.points ?? 0) >= 15 ? 2 : 0),
        summary: `${who(label)} dropped ${a.name} in Week ${drop.week} and re-added him in Week ${add.week} (${cost(add.faab)})` +
          (away !== null ? `; he scored ${away} for other teams in between` : "") +
          (now ? `; this week he scored ${now.points ?? "?"} ${now.started ? "as a starter" : "on the bench"}` : ""),
        facts: { player: a.name, team: label.team, manager: label.manager, dropWeek: drop.week, addWeek: add.week, cost: cost(add.faab), pointsForOthersInBetween: away, thisWeek: now ? { points: now.points, started: now.started } : null },
      });
    }
  }
  return out;
}

/**
 * Two players on one team swap starter/bench status between an earlier week and the report week, and the
 * choice cost points both times.
 */
export function flips(history, week, minRegret = 5) {
  const current = history.weeks[String(week)];
  if (!current) return [];
  const out = [];
  for (const [teamKey, cur] of Object.entries(current.teams)) {
    for (const a of weeksIn(history).filter((w) => w < week)) {
      const prev = history.weeks[a].teams[teamKey];
      if (!prev) continue;
      const prevById = new Map(prev.lineup.map((p) => [p.id, p]));
      const curStart = cur.lineup.filter((p) => p.starter);
      for (const s of curStart) {
        for (const b of cur.lineup.filter((p) => !p.starter && p.position === s.position)) {
          const sPrev = prevById.get(s.id), bPrev = prevById.get(b.id);
          // now: s starts, b benched. then: b started, s benched.
          if (!sPrev || !bPrev || sPrev.starter || !bPrev.starter) continue;
          if ([s.points, b.points, sPrev.points, bPrev.points].some((v) => v === null || v === undefined)) continue;
          const regretNow = r2(b.points - s.points);       // benched b outscored started s now
          const regretThen = r2(sPrev.points - bPrev.points); // benched s outscored started b then
          if (regretNow < minRegret || regretThen < minRegret) continue;
          const label = { team: cur.name, manager: cur.manager };
          out.push({
            type: "flip",
            week,
            teams: [cur.name],
            score: 12 + regretNow + regretThen,
            summary: `${who(label)} reversed a lineup call and was wrong both times: Week ${a} he started ${b.name} (${bPrev.points}) and benched ${s.name} (${sPrev.points}); ` +
              `Week ${week} he started ${s.name} (${s.points}) and benched ${b.name} (${b.points})`,
            facts: { team: cur.name, manager: cur.manager, earlierWeek: a, startedThen: { name: b.name, points: bPrev.points }, benchedThen: { name: s.name, points: sPrev.points }, startedNow: { name: s.name, points: s.points }, benchedNow: { name: b.name, points: b.points }, regretThen, regretNow },
          });
        }
      }
    }
  }
  return out;
}

/** A player dropped recently scored big for someone else. */
export function droppedThrived(history, week, { lookbackWeeks = 4, minBestWeek = 15 } = {}) {
  const app = appearances(history);
  const out = [];
  const seen = new Set();
  for (const t of history.transactions) {
    if (t.status !== "successful" || t.week < week - lookbackWeeks || t.week > week) continue;
    for (const d of t.players.filter((p) => p.action === "drop")) {
      const key = `${d.id}|${d.fromTeamKey}`;
      if (seen.has(key)) continue;
      const since = (app.get(d.id) ?? []).filter((x) => x.week >= t.week && x.teamKey !== d.fromTeamKey && x.points !== null);
      if (!since.length) continue;
      const best = since.reduce((b, x) => (x.points > b.points ? x : b));
      if (best.points < minBestWeek) continue;
      seen.add(key);
      const dropper = teamLabel(history, d.fromTeamKey);
      const total = r2(since.reduce((s, x) => s + x.points, 0));
      out.push({
        type: "droppedThrived",
        week: best.week,
        teams: [dropper.team, best.team],
        score: 8 + best.points / 5,
        summary: `${who(dropper)} dropped ${d.name} in Week ${t.week}; he has since scored ${total} for ${[...new Set(since.map((x) => x.team))].join(" and ")} (best week ${best.points} in Week ${best.week})`,
        facts: { player: d.name, droppedBy: dropper.team, dropWeek: t.week, now: best.team, totalSince: total, bestWeek: { week: best.week, points: best.points, started: best.started } },
      });
    }
  }
  return out;
}

/**
 * Trades, and who is winning them: points each side's received players have scored in the receiving team's
 * starting lineup since the trade. NOTE: assumes trade transactions list each player with fromTeamKey and
 * toTeamKey; not yet verified against a real Yahoo trade.
 */
export function trades(history, week) {
  const app = appearances(history);
  const out = [];
  for (const t of history.transactions.filter((x) => x.type === "trade" && x.status === "successful")) {
    const sides = new Map();
    for (const p of t.players) {
      const to = p.toTeamKey;
      if (!to) continue;
      if (!sides.has(to)) sides.set(to, []);
      sides.get(to).push(p);
    }
    if (sides.size < 2) continue;
    const results = [...sides.entries()].map(([teamKey, ps]) => {
      const label = teamLabel(history, teamKey);
      let total = 0, weeks = new Set(), missing = false;
      for (const p of ps) {
        for (const x of (app.get(p.id) ?? []).filter((x) => x.teamKey === teamKey && x.week >= t.week && x.started)) {
          if (x.points === null) { missing = true; continue; }
          total += x.points; weeks.add(x.week);
        }
      }
      return { ...label, received: ps.map((p) => p.name), pointsSince: missing ? null : r2(total), weeks: weeks.size };
    });
    if (results.some((r) => r.pointsSince === null || r.weeks === 0)) continue;
    results.sort((a, b) => b.pointsSince - a.pointsSince);
    const [win, lose] = results;
    out.push({
      type: "trade",
      week: t.week,
      teams: results.map((r) => r.team),
      score: 9 + (win.pointsSince - lose.pointsSince) / 10,
      summary: `Trade (Week ${t.week}): ${win.team} got ${win.received.join(", ")} and has ${win.pointsSince} points from them as starters; ${lose.team} got ${lose.received.join(", ")} for ${lose.pointsSince}`,
      facts: { week: t.week, sides: results },
    });
  }
  return out;
}

/** Last few weeks' lines for named players, for "scored 1.00 on the bench in Week 10" callbacks. */
export function playerLines(history, week, names, maxLines = 3) {
  const app = appearances(history);
  const wanted = new Set(names);
  const out = {};
  for (const lines of app.values()) {
    const name = lines[0].name;
    if (!wanted.has(name)) continue;
    const prior = lines.filter((x) => x.week < week).slice(-maxLines);
    if (prior.length) out[name] = prior.map((x) => ({ week: x.week, team: x.team, points: x.points, started: x.started }));
  }
  return out;
}

/** All stories, best first, capped per type so one kind can't crowd out the rest. */
export function findStories(history, week, { perType = 3 } = {}) {
  const all = [boomerangs, flips, droppedThrived, trades].flatMap((f) => {
    const found = f(history, week).sort((a, b) => b.score - a.score).slice(0, perType);
    return found;
  });
  return all.sort((a, b) => b.score - a.score);
}
