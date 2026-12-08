// Builds the report's HTML page from the data file (out/<league>-week-N.json) and a commentary file written by
// Claude. Every table, number and note comes from the data; the commentary holds only the prose. Pure, no I/O.
//
// Commentary file (JSON):
// {
//   "subhead": "one or two sentences",
//   "matchups": { "<matchup headline exactly as in the data>": "paragraph" },
//   "playoffNote": "who has clinched, and the bubble team's odds swing",
//   "awards": { "teamOfTheWeek": "why", "playerOfTheWeek": "why", "dudOfTheWeek": "why", "benchBlunder": "why",
//               "lineupError": "why" },                // lineupError only when the data has lineupErrors
//   "whatsAtStake": ["bullet", "..."],                // only when the data has nextWeek
//   "aroundTheLeague": ["item", "..."],
//   "waiverVerdicts": { "bestPickup": "verdict", ... },   // keys as in waivers.awards
//   "waiverNote": "optional italic line, e.g. about waivers.droppedElsewhere"
// }
// Prose may use <b> and <i>; everything else is escaped.

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Escaped text with <b>, <i>, <strong>, <em> allowed back in. */
export const inline = (s) => esc(s).replace(/&lt;(\/?)(b|i|strong|em)&gt;/g, "<$1$2>");
const f2 = (n) => (typeof n === "number" ? (n < 0 ? "−" : "") + Math.abs(n).toFixed(2) : "");

const WAIVER_LABELS = {
  bestPickup: "Best Pickup", bestBargain: "Best Bargain", bestFreebie: "Best Freebie",
  rightCallWrongLineup: "Right Call / Wrong Lineup", worstPickup: "Worst Pickup", overpayOfTheWeek: "Overpay of the Week",
};

export const STYLE = `
@page { size: Letter; margin: 0.55in 0.6in; }
body { font-family: "Helvetica", "Arial", "Liberation Sans", sans-serif; font-size: 11pt; line-height: 1.27; color: #1b1b1b; margin: 0; }
h1 { color: #14284b; font-size: 19pt; margin: 0 0 4px; }
.sub { font-style: italic; margin: 0 0 6px; color: #333; }
h2 { color: #14284b; font-size: 13pt; margin: 14px 0 5px; border-bottom: 1.5px solid #14284b; padding-bottom: 2px; }
h3 { font-size: 11.5pt; margin: 7px 0 1px; color: #14284b; }
p { margin: 0 0 4px; text-align: justify; }
.foot { font-size: 9pt; font-style: italic; color: #555; margin-top: 8px; }
table { border-collapse: collapse; width: 100%; font-size: 10pt; font-family: inherit; }
th { background: #14284b; color: #fff; padding: 3px 5px; white-space: nowrap; font-weight: 600; text-align: center; }
td { padding: 2px 5px; white-space: nowrap; text-align: center; border-bottom: 1px solid #d9dee7; }
td.l, th.l { text-align: left; }
td.w { white-space: normal; }
.mgr { color: #555; }
tr.division td { background: #e3f1e3; } tr.wildcard td { background: #fbf0cf; }
.note { font-size: 9.5pt; font-style: italic; margin: 4px 0 2px; color: #333; }
ul { margin: 4px 0 0 0; padding-left: 18px; } li { margin-bottom: 3px; }
.page2 { break-before: page; }
section { break-inside: avoid; }
table.fixed { table-layout: fixed; } table.fixed td { white-space: normal; }
`;

/** The Dud of the Week row: two of the top three misses on one team are combined into one row (report spec). */
export function dudRow(duds = []) {
  if (!duds.length) return null;
  const [first] = duds;
  const mate = duds.find((d, i) => i > 0 && d.team === first.team);
  if (mate && first.projected != null && mate.projected != null) {
    return {
      winner: `${first.name} & ${mate.name} (${first.team})`,
      fact: `${f2(first.points + mate.points)} combined on a ${f2(first.projected + mate.projected)} projection`,
    };
  }
  return { winner: `${first.name} (${first.team})`, fact: first.projected != null ? `${f2(first.points)} on a ${f2(first.projected)} projection` : f2(first.points) };
}

/** @returns {{ html: string, warnings: string[] }} */
export function buildHtml(report, commentary = {}) {
  const r = report, c = commentary;
  const warnings = [];
  const say = (key, text) => {
    if (text == null || text === "") { warnings.push(`commentary has no ${key}`); return ""; }
    return inline(text);
  };

  // Page 1: matchups.
  const paragraphs = c.matchups ?? {};
  const known = new Set(r.matchups.map((m) => m.headline));
  for (const k of Object.keys(paragraphs)) if (!known.has(k)) warnings.push(`commentary paragraph for "${k}" matches no matchup headline in the data`);
  const matchups = r.matchups.map((m) => `<h3>${esc(m.headline)}</h3><p>${say(`paragraph for "${m.headline}"`, paragraphs[m.headline])}</p>`).join("\n");

  // Page 2: playoff picture. Season columns only when the data has them (all past weeks present).
  const pp = r.playoffPicture;
  let playoff = "";
  if (pp) {
    const season = pp.rows.some((x) => x.allPlayRecordText != null);
    const head = ["Seed", `<th class="l">Team (Manager)</th>`, "W-L", "PF", ...(season ? ["All-Play", "Luck", "Power"] : []), "Playoffs", "Win Div", "Wild Card"]
      .map((h) => (h.startsWith("<th") ? h : `<th>${h}</th>`)).join("");
    const rows = pp.rows.map((x) => `<tr class="${x.tier}"><td>${x.tier === "out" ? "–" : x.seed}</td><td class="l">${esc(x.name)}${x.manager ? ` <span class="mgr">(${esc(x.manager)})</span>` : ""}</td><td>${esc(x.record)}</td><td>${x.pointsFor.toFixed(2)}</td>${season ? `<td>${esc(x.allPlayRecordText)}</td><td>${esc(x.luckText)}</td><td>${esc(x.powerText)}</td>` : ""}<td>${esc(x.makePlayoffsText)}</td><td>${esc(x.winDivisionText)}</td><td>${esc(x.wildCardText)}</td></tr>`).join("");
    const w = r.season?.powerWeights;
    const pct = (v) => `${Math.round(v * 100)}%`;
    const key = season && w
      ? ` All-Play = record against every team every week; Luck = actual wins minus the wins that record predicts; Power = ${pct(w.pointsPerGame)} points per game, ${pct(w.allPlayWinPct)} all-play, ${pct(w.last3Avg)} last three weeks (▲/▼ = change from last week).`
      : "";
    playoff = `<section><h2>Playoff Picture (after Week ${r.week})</h2><table><tr>${head}</tr>${rows}</table>
<p class="note">${esc(pp.legend)} ${esc(pp.methodNote)}${key}</p>${c.playoffNote ? `<p class="note">${inline(c.playoffNote)}</p>` : ""}</section>`;
    if (!c.playoffNote) warnings.push("commentary has no playoffNote (clinched teams and the bubble)");
  }

  // Next week: the games that matter (data) and what is at stake (commentary bullets).
  const nw = r.nextWeek;
  let stake = "";
  if (nw) {
    const bullets = c.whatsAtStake ?? [];
    if (!bullets.length) warnings.push(`commentary has no whatsAtStake bullets for Week ${nw.week}`);
    const live = nw.games.filter((g) => [g.home, g.away].some((s) => s?.status === "alive"));
    const cell = (s) => s ? `<td class="l">${esc(s.team)}${s.seed ? ` <span class="mgr">(${s.seed})</span>` : ""}</td><td>${s.projected == null ? "" : s.projected.toFixed(2)}</td><td>${s.status === "alive" ? `${esc(s.ifWin)} / ${esc(s.ifLose)}` : esc(s.status)}</td>` : "<td></td><td></td><td></td>";
    const table = live.length
      ? `<table><tr><th class="l">Team</th><th>Proj</th><th>Odds if W / L</th><th class="l">Opponent</th><th>Proj</th><th>Odds if W / L</th></tr>${live.map((g) => `<tr>${cell(g.home)}${cell(g.away)}</tr>`).join("")}</table>`
      : "";
    stake = `<section><h2>Week ${nw.week}: What's at Stake${nw.isFinalRegularWeek ? " (final regular-season week)" : ""}</h2>${table}${bullets.length ? `<ul>${bullets.map((s) => `<li>${inline(s)}</li>`).join("")}</ul>` : ""}</section>`;
  }

  // Weekly awards: winners from the data, "why" from the commentary; null awards are skipped.
  const aw = r.awards ?? {}, why = c.awards ?? {};
  const dud = dudRow(aw.dudsOfTheWeek);
  const awardRows = [
    aw.teamOfTheWeek && ["Team of the Week", `${aw.teamOfTheWeek.team}${aw.teamOfTheWeek.manager ? ` (${aw.teamOfTheWeek.manager})` : ""}`, "teamOfTheWeek"],
    aw.playerOfTheWeek && ["Player of the Week", `${aw.playerOfTheWeek.name} (${aw.playerOfTheWeek.team})`, "playerOfTheWeek"],
    dud && ["Dud of the Week", dud.winner, "dudOfTheWeek"],
    aw.benchBlunder && ["Bench Blunder", `${aw.benchBlunder.team}${aw.benchBlunder.manager ? ` (${aw.benchBlunder.manager})` : ""}`, "benchBlunder"],
    r.lineupErrors?.length && ["Lineup Error", r.lineupErrors.length === 1
      ? `${r.lineupErrors[0].player.name} (${r.lineupErrors[0].team})`
      : r.lineupErrors.slice(0, 3).map((e) => `${e.player.name} (${e.team})`).join(", "), "lineupError"],
  ].filter(Boolean).map(([label, winner, k]) => `<tr><td class="l">${label}</td><td class="l">${esc(winner)}</td><td class="l w">${say(`awards.${k}`, why[k])}</td></tr>`).join("");
  const awards = awardRows ? `<section><h2>Weekly Awards</h2><table class="fixed"><colgroup><col style="width:19%"><col style="width:33%"><col style="width:48%"></colgroup><tr><th class="l">Award</th><th class="l">Winner</th><th class="l">Why</th></tr>${awardRows}</table></section>` : "";

  // Around the League (only when the season sections exist).
  const items = c.aroundTheLeague ?? [];
  if ((r.recordBook || r.projections) && !items.length) warnings.push("commentary has no aroundTheLeague items");
  if (items.length && (items.length < 3 || items.length > 5)) warnings.push(`aroundTheLeague has ${items.length} items; the spec asks for 3 to 5`);
  const around = items.length ? `<section><h2>Around the League</h2><ul>${items.map((s) => `<li>${inline(s)}</li>`).join("")}</ul></section>` : "";

  // Waiver wire: the six awards with points and verdicts; without player points, every add with its cost.
  const wa = Object.entries(r.waivers?.awards ?? {}).filter(([, v]) => v);
  const verdicts = c.waiverVerdicts ?? {};
  let waivers = "";
  if (wa.length) {
    const rows = wa.map(([k, v]) => `<tr><td class="l">${WAIVER_LABELS[k] ?? esc(k)}</td><td class="l">${esc(v.team)}</td><td class="l">${esc(v.move)}</td><td>${esc(v.cost)}</td><td>${v.weekPoints == null ? "" : `${f2(v.weekPoints)} (${esc(v.status)})`}</td><td class="l">${say(`waiverVerdicts.${k}`, verdicts[k])}</td></tr>`).join("");
    waivers = `<table class="fixed"><colgroup><col style="width:17%"><col style="width:16%"><col style="width:22%"><col style="width:6%"><col style="width:12%"><col style="width:27%"></colgroup><tr><th class="l">Award</th><th class="l">Team</th><th class="l">Move</th><th>Cost</th><th>Wk Pts</th><th class="l">Verdict</th></tr>${rows}</table>`;
  } else if (r.waivers?.allAdds?.length) {
    waivers = `<table><tr><th class="l">Team</th><th class="l">Move</th><th>Cost</th></tr>${r.waivers.allAdds.map((a) => `<tr><td class="l">${esc(a.team)}</td><td class="l">${esc(a.move)}</td><td>${esc(a.cost)}</td></tr>`).join("")}</table>`;
  }
  const waiverSection = waivers ? `<section><h2>Waiver Wire Report</h2>${waivers}${c.waiverNote ? `<p class="note">${inline(c.waiverNote)}</p>` : ""}</section>` : "";

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.league.name)} Week ${r.week}</title><style>${STYLE}</style></head><body>
<h1>${esc(r.league.name)} — Week ${r.week} Commissioner's Report</h1>
<p class="sub">${say("subhead", c.subhead)}</p>
${matchups}
${r.statCorrectionsThrough ? `<p class="foot">Stats may change if Yahoo applies stat corrections through ${esc(r.statCorrectionsThrough)}.</p>` : ""}
<div class="page2">
${playoff}
${stake}
${awards}
${around}
${waiverSection}
</div>
</body></html>`;
  return { html, warnings };
}
