// Matching a player in the connector's lineups to an entry in a player-points file.
// Keys may be a Yahoo player id (long "470.p.123" or plain "123"), the exact name, or, for team defenses,
// the city style Yahoo sometimes shows ("Chicago" for the Bears). The connector may name a defense by city or by
// nickname, and the Yahoo page may show either; the alias map below lets any of the three forms match.

export const DEF_CITIES = {
  ARI: "Arizona", ATL: "Atlanta", BAL: "Baltimore", BUF: "Buffalo", CAR: "Carolina", CHI: "Chicago", CIN: "Cincinnati",
  CLE: "Cleveland", DAL: "Dallas", DEN: "Denver", DET: "Detroit", GB: "Green Bay", HOU: "Houston", IND: "Indianapolis",
  JAX: "Jacksonville", KC: "Kansas City", LV: "Las Vegas", LAC: "Los Angeles", LAR: "Los Angeles", MIA: "Miami",
  MIN: "Minnesota", NE: "New England", NO: "New Orleans", NYG: "New York", NYJ: "New York", PHI: "Philadelphia",
  PIT: "Pittsburgh", SF: "San Francisco", SEA: "Seattle", TB: "Tampa Bay", TEN: "Tennessee", WAS: "Washington",
};

export const DEF_NICKNAMES = {
  ARI: "Cardinals", ATL: "Falcons", BAL: "Ravens", BUF: "Bills", CAR: "Panthers", CHI: "Bears", CIN: "Bengals",
  CLE: "Browns", DAL: "Cowboys", DEN: "Broncos", DET: "Lions", GB: "Packers", HOU: "Texans", IND: "Colts",
  JAX: "Jaguars", KC: "Chiefs", LV: "Raiders", LAC: "Chargers", LAR: "Rams", MIA: "Dolphins",
  MIN: "Vikings", NE: "Patriots", NO: "Saints", NYG: "Giants", NYJ: "Jets", PHI: "Eagles",
  PIT: "Steelers", SF: "49ers", SEA: "Seahawks", TB: "Buccaneers", TEN: "Titans", WAS: "Commanders",
};

// Alternate abbreviations Yahoo or the connector may use for the same team.
const ABBR_ALIASES = { JAC: "JAX", LA: "LAR", WSH: "WAS", OAK: "LV", SD: "LAC", STL: "LAR" };
const NICK_TO_ABBR = Object.fromEntries(Object.entries(DEF_NICKNAMES).map(([a, n]) => [n.toLowerCase(), a]));
const CITY_TO_ABBRS = Object.entries(DEF_CITIES).reduce((m, [a, c]) => ({ ...m, [c.toLowerCase()]: [...(m[c.toLowerCase()] ?? []), a] }), {});

/** The team abbreviation of a defense, from its proTeam or, failing that, its name (nickname, city or "City Nickname"). */
export function defenseTeam(p) {
  const pro = String(p.proTeam ?? "").toUpperCase();
  const abbr = ABBR_ALIASES[pro] ?? pro;
  if (DEF_CITIES[abbr]) return abbr;
  const name = String(p.name ?? "").trim().toLowerCase();
  if (NICK_TO_ABBR[name]) return NICK_TO_ABBR[name];
  const last = name.split(/\s+/).at(-1);
  if (NICK_TO_ABBR[last]) return NICK_TO_ABBR[last];
  const cities = CITY_TO_ABBRS[name];
  return cities?.length === 1 ? cities[0] : undefined;
}

/** Every label a defense may be keyed by: nickname ("Broncos"), city ("Denver") and full name ("Denver Broncos"). */
export function defenseAliases(abbr) {
  const city = DEF_CITIES[abbr], nick = DEF_NICKNAMES[abbr];
  return city ? { nickname: nick, city, full: `${city} ${nick}` } : null;
}

/**
 * Which key of `points` belongs to player `p` ({playerId, name, position, proTeam}), or undefined.
 * `claimed` records city-style defense keys already used, because "Los Angeles" or "New York" can stand for
 * two teams and may only be used once.
 */
export function findPointsKey(points, p, claimed = new Set()) {
  const id = String(p.playerId ?? "");
  for (const k of [id, id.split(".p.")[1], p.name]) if (k && points[k] !== undefined) return k;
  if (p.position === "DEF") {
    const a = defenseAliases(defenseTeam(p));
    if (a) {
      // Nickname and full name are unique; the city is shared by two teams in LA and New York, so a city key
      // may be claimed only once.
      for (const k of [a.nickname, a.full]) if (points[k] !== undefined) return k;
      if (points[a.city] !== undefined && !claimed.has(a.city)) return a.city;
    }
  }
  return undefined;
}

export const isCityKey = (key, p) => p.position === "DEF" && key === DEF_CITIES[defenseTeam(p)] && key !== p.name;

/**
 * Normalizes an entry (a number or { points, projected, stats, status, game }). `noReading` = present but empty
 * (bye week etc). `status` is Yahoo's injury tag ("O", "Q", "IR", ...) and `game` the game cell ("Bye",
 * "Final W 17-10 @ LAR"); both are optional and null when the points file predates them.
 */
export function readEntry(raw) {
  const o = typeof raw === "object" && raw !== null ? raw : { points: raw };
  const noReading = o.points === null || o.points === undefined;
  return { points: noReading ? 0 : o.points, projected: o.projected ?? null, statLine: o.stats ?? null,
    injury: o.status ?? null, game: o.game ?? null, noReading };
}
