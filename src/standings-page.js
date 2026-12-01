// Turns the JSON from the yahoo-fantasy-standings-json skill (read from Yahoo's standings page) into
// the two small inputs the report uses, and cross-checks it against the connector's own standings.

/** @returns {{ standingsExtras: object, divisionRecords: object }} keyed by team number */
export function fromStandingsPage(page) {
  const standingsExtras = {};
  const divisionRecords = {};
  for (const [num, t] of Object.entries(page?.teams ?? {})) {
    if (t.streak != null || t.moves != null) standingsExtras[num] = { streak: t.streak ?? null, moves: t.moves ?? null };
    if (Array.isArray(t.divisionRecord)) divisionRecords[num] = t.divisionRecord;
  }
  return { standingsExtras, divisionRecords };
}

const num = (teamId) => String(teamId).split(".t.")[1];
const norm = (s) => String(s ?? "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/**
 * @param page            the standings-page JSON
 * @param leagueInfo      connector league info (teams)
 * @param standings       connector standings
 * @param configDivisions { teamNumber: divisionLabel } from config, if any
 * @returns {string[]} warnings (empty when everything lines up)
 */
export function checkStandingsPage(page, { leagueInfo, standings, configDivisions } = {}) {
  const warnings = [];
  const teams = page?.teams ?? {};
  const info = leagueInfo?.league?.teams ?? [];
  const official = new Map((standings?.standings ?? []).map((s) => [num(s.teamId), s]));

  if (info.length && Object.keys(teams).length !== info.length) {
    warnings.push(`Standings page has ${Object.keys(teams).length} teams but the league has ${info.length}.`);
  }
  for (const t of info) {
    const n = num(t.teamId);
    const p = teams[n];
    if (!p) { warnings.push(`Standings page is missing team ${n} (${t.name}).`); continue; }
    if (p.name && norm(p.name) !== norm(t.name)) {
      warnings.push(`Standings page team ${n} is "${p.name}" but the league says "${t.name}"; wrong team number?`);
    }
    const o = official.get(n);
    if (o && Array.isArray(p.record) && (p.record[0] !== o.wins || p.record[1] !== o.losses)) {
      warnings.push(`${t.name}: standings page record ${p.record.join("-")} differs from the connector's ${o.wins}-${o.losses}-${o.ties} (captured at different times?).`);
    }
    if (o && p.pointsFor != null && Math.abs(p.pointsFor - o.pointsFor) > 0.005) {
      warnings.push(`${t.name}: standings page PF ${p.pointsFor} differs from the connector's ${o.pointsFor}.`);
    }
  }

  // Division grouping on the page must match the configured grouping (same partition of teams).
  if (configDivisions) {
    const group = (get) => {
      const g = {};
      for (const n of Object.keys(teams)) (g[get(n)] ??= []).push(n);
      return Object.values(g).map((a) => a.sort((x, y) => x - y).join(",")).sort().join("|");
    };
    if (Object.values(teams).every((t) => t.division) && Object.keys(configDivisions).length) {
      if (group((n) => teams[n].division) !== group((n) => configDivisions[n])) {
        warnings.push("Division grouping on the standings page does not match config/leagues.json; check team divisions.");
      }
    }
  }
  return warnings;
}
