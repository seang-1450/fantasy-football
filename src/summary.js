// Pure functions: normalized league data in, weekly recap text out.

const pts = (n) => n.toFixed(2);
const record = (t) => `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ""}`;

/** Fun facts about one week's matchups. Only completed games with two teams count. */
export function weekHighlights(matchups) {
  const games = matchups.filter((m) => m.teams.length === 2);
  if (games.length === 0) return null;

  const scores = games.flatMap((m) => m.teams.map((t) => ({ ...t, matchup: m })));
  const byPoints = [...scores].sort((a, b) => b.points - a.points);

  const margins = games
    .map((m) => {
      const [hi, lo] = [...m.teams].sort((a, b) => b.points - a.points);
      return { matchup: m, winner: hi, loser: lo, margin: hi.points - lo.points };
    })
    .sort((a, b) => a.margin - b.margin);

  // Highest score by a team that still lost.
  const losers = games
    .filter((m) => !m.isTied)
    .map((m) => [...m.teams].sort((a, b) => a.points - b.points)[0])
    .sort((a, b) => b.points - a.points);

  return {
    high: byPoints[0],
    low: byPoints[byPoints.length - 1],
    closest: margins[0],
    blowout: margins[margins.length - 1],
    hardLuck: losers[0],
    average: scores.reduce((s, t) => s + t.points, 0) / scores.length,
  };
}

/** Transactions that happened during the matchup week (week_start .. week_end, UTC, inclusive). */
export function transactionsInWeek(transactions, weekStart, weekEnd) {
  if (!weekStart || !weekEnd) return transactions;
  const from = Date.parse(`${weekStart}T00:00:00Z`) / 1000;
  const to = Date.parse(`${weekEnd}T00:00:00Z`) / 1000 + 24 * 3600;
  return transactions.filter(
    (t) => t.status === "successful" && t.timestamp >= from && t.timestamp < to,
  );
}

function describeTransaction(t) {
  if (t.type === "trade") {
    const teams = [...new Set(t.players.flatMap((p) => [p.fromTeam, p.toTeam]).filter(Boolean))];
    const moves = t.players.map((p) => `${p.name} to ${p.toTeam}`).join(", ");
    return `TRADE (${teams.join(" / ")}): ${moves}`;
  }
  const adds = t.players.filter((p) => p.action === "add");
  const drops = t.players.filter((p) => p.action === "drop");
  const team = adds[0]?.toTeam ?? drops[0]?.fromTeam ?? "Unknown team";
  const parts = [];
  if (adds.length) parts.push(`added ${adds.map((p) => `${p.name} (${p.position}, ${p.nflTeam})`).join(", ")}`);
  if (drops.length) parts.push(`dropped ${drops.map((p) => p.name).join(", ")}`);
  return `${team} ${parts.join(" and ")}`;
}

/**
 * @param {{name:string, week:number, matchups:Array, standings:Array, transactions:Array}} report
 * @returns {string} plain-text/markdown recap for one league
 */
export function formatSummary(report) {
  const { name, week, matchups, standings, transactions } = report;
  const lines = [`# ${name}: Week ${week} recap`, ""];

  lines.push("## Scoreboard");
  for (const m of matchups) {
    if (m.teams.length !== 2) continue;
    const [a, b] = m.teams;
    const winner = m.isTied ? null : m.winnerKey;
    const mark = (t) => (t.key === winner ? "**" : "");
    lines.push(
      `- ${mark(a)}${a.name} ${pts(a.points)}${mark(a)} vs ${mark(b)}${b.name} ${pts(b.points)}${mark(b)}${m.isTied ? " (tie)" : ""}`,
    );
  }

  const h = weekHighlights(matchups);
  if (h) {
    lines.push("", "## Highlights");
    lines.push(`- Top score: ${h.high.name} with ${pts(h.high.points)}`);
    lines.push(`- Lowest score: ${h.low.name} with ${pts(h.low.points)}`);
    lines.push(
      `- Closest game: ${h.closest.winner.name} edged ${h.closest.loser.name} by ${pts(h.closest.margin)}`,
    );
    lines.push(
      `- Biggest blowout: ${h.blowout.winner.name} beat ${h.blowout.loser.name} by ${pts(h.blowout.margin)}`,
    );
    lines.push(`- Hard luck: ${h.hardLuck.name} scored ${pts(h.hardLuck.points)} and still lost`);
    lines.push(`- League average: ${pts(h.average)}`);
  }

  if (standings.length) {
    lines.push("", "## Standings");
    for (const t of standings) {
      lines.push(`${t.rank}. ${t.name} (${record(t)}) PF ${pts(t.pointsFor)}`);
    }
  }

  const tx = [...transactions].sort((a, b) => a.timestamp - b.timestamp);
  lines.push("", "## Transactions");
  if (tx.length === 0) lines.push("- Quiet week on the wire.");
  for (const t of tx) lines.push(`- ${describeTransaction(t)}`);

  return lines.join("\n");
}

/** Combine several leagues into one message. */
export function formatDigest(reports) {
  return reports.map(formatSummary).join("\n\n---\n\n");
}
