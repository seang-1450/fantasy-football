// One-off Pipedream Node.js code step: captures RAW Yahoo Fantasy API responses
// for each league so the parsers/fixtures can be built against real data.
// Run it once (Test button), copy the step output, and send it to Claude / save
// it under fixtures/. Personal identifiers (emails, GUIDs, avatar URLs) are
// scrubbed before returning.
import { axios } from "@pipedream/platform";

const BASE = "https://fantasysports.yahooapis.com/fantasy/v2";
const SCRUB = new Set(["email", "guid", "image_url", "felo_tier", "manager_id"]);

function scrub(node) {
  if (Array.isArray(node)) return node.map(scrub);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k]) => !SCRUB.has(k))
        .map(([k, v]) => [k, scrub(v)]),
    );
  }
  return node;
}

export default defineComponent({
  props: {
    yahoo_fantasy_sports: { type: "app", app: "yahoo_fantasy_sports" },
    leagueKeys: {
      type: "string[]",
      label: "League keys",
      description: "e.g. nfl.l.234519. Leave empty to only list the leagues Yahoo says this account is in.",
      optional: true,
    },
    week: {
      type: "integer",
      label: "Week to capture",
      description: "Leave empty for the most recently finished week.",
      optional: true,
    },
  },
  async run({ $ }) {
    const token = this.yahoo_fantasy_sports.$auth.oauth_access_token;
    const get = async (path) => {
      try {
        return scrub(
          await axios($, {
            url: `${BASE}/${path}`,
            params: { format: "json" },
            headers: { Authorization: `Bearer ${token}` },
          }),
        );
      } catch (err) {
        return { error: String(err.message ?? err) };
      }
    };

    const out = {};

    // Step 1: ask Yahoo which leagues this login can see. This shows the correct league keys
    // and tells us whether the sign-in has fantasy permission at all.
    out._whoAmI = {
      nflLeagues: await get("users;use_login=1/games;game_keys=nfl/leagues"),
      allGames: await get("users;use_login=1/games"),
    };

    for (const key of (this.leagueKeys ?? []).map((k) => k.trim()).filter(Boolean)) {
      const league = await get(`league/${key}`);
      if (league?.error) {
        out[key] = { league, note: "league lookup failed; skipping the rest for this league" };
        continue;
      }
      const meta = [].concat(league?.fantasy_content?.league ?? []).reduce((a, n) => Object.assign(a, n), {});
      const week = this.week ?? Math.max(Number(meta.current_week ?? 2) - 1, 1);
      const numTeams = Number(meta.num_teams ?? 0);
      const leagueKey = meta.league_key ?? key; // resolves "nfl" to the numeric game key

      const rosters = {};
      for (let id = 1; id <= numTeams; id++) {
        rosters[id] = await get(`team/${leagueKey}.t.${id}/roster;week=${week}/players/stats`);
      }

      out[key] = {
        week,
        resolvedLeagueKey: leagueKey,
        league,
        settings: await get(`league/${key}/settings`),
        teams: await get(`league/${key}/teams`),
        standings: await get(`league/${key}/standings`),
        scoreboardThisWeek: await get(`league/${key}/scoreboard;week=${week}`),
        scoreboardNextWeek: await get(`league/${key}/scoreboard;week=${week + 1}`),
        transactions: await get(`league/${key}/transactions;count=50`),
        rosters,
      };
    }
    return out;
  },
});
