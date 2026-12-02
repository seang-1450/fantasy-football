// Matching a player in the connector's lineups to an entry in a player-points file.
// Keys may be a Yahoo player id (long "470.p.123" or plain "123"), the exact name, or, for team defenses,
// the city style Yahoo sometimes shows ("Chicago" for the Bears).

export const DEF_CITIES = {
  ARI: "Arizona", ATL: "Atlanta", BAL: "Baltimore", BUF: "Buffalo", CAR: "Carolina", CHI: "Chicago", CIN: "Cincinnati",
  CLE: "Cleveland", DAL: "Dallas", DEN: "Denver", DET: "Detroit", GB: "Green Bay", HOU: "Houston", IND: "Indianapolis",
  JAX: "Jacksonville", KC: "Kansas City", LV: "Las Vegas", LAC: "Los Angeles", LAR: "Los Angeles", MIA: "Miami",
  MIN: "Minnesota", NE: "New England", NO: "New Orleans", NYG: "New York", NYJ: "New York", PHI: "Philadelphia",
  PIT: "Pittsburgh", SF: "San Francisco", SEA: "Seattle", TB: "Tampa Bay", TEN: "Tennessee", WAS: "Washington",
};

/**
 * Which key of `points` belongs to player `p` ({playerId, name, position, proTeam}), or undefined.
 * `claimed` records city-style defense keys already used, because "Los Angeles" or "New York" can stand for
 * two teams and may only be used once.
 */
export function findPointsKey(points, p, claimed = new Set()) {
  const id = String(p.playerId ?? "");
  for (const k of [id, id.split(".p.")[1], p.name]) if (k && points[k] !== undefined) return k;
  if (p.position === "DEF") {
    const city = DEF_CITIES[p.proTeam];
    if (city && points[city] !== undefined && !claimed.has(city)) return city;
  }
  return undefined;
}

export const isCityKey = (key, p) => p.position === "DEF" && key === DEF_CITIES[p.proTeam] && key !== p.name;

/** Normalizes an entry (a number or { points, projected, stats }). `noReading` = present but empty (bye week etc). */
export function readEntry(raw) {
  const o = typeof raw === "object" && raw !== null ? raw : { points: raw };
  const noReading = o.points === null || o.points === undefined;
  return { points: noReading ? 0 : o.points, projected: o.projected ?? null, statLine: o.stats ?? null, noReading };
}
