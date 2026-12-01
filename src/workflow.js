// Pipedream code step. `npm run build` bundles this with the modules it imports
// into workflows/weekly-summary.pd.js, which you paste into a Node.js code step.
import { axios } from "@pipedream/platform";
import { buildLeagueReport } from "./fetch.js";
import { formatDigest } from "./summary.js";

const BASE = "https://fantasysports.yahooapis.com/fantasy/v2";

export default defineComponent({
  props: {
    yahoo_fantasy_sports: {
      type: "app",
      app: "yahoo_fantasy_sports",
    },
    leagueKeys: {
      type: "string[]",
      label: "League keys",
      description: "e.g. 461.l.100001 (game key . l . league id). One entry per league.",
    },
    week: {
      type: "integer",
      label: "Week",
      description: "Leave empty to recap the most recently finished week.",
      optional: true,
    },
  },
  async run({ $ }) {
    const token = this.yahoo_fantasy_sports.$auth.oauth_access_token;
    const get = (path) =>
      axios($, {
        url: `${BASE}/${path}`,
        params: { format: "json" },
        headers: { Authorization: `Bearer ${token}` },
      });

    const reports = [];
    for (const key of this.leagueKeys) {
      reports.push(await buildLeagueReport(get, key, this.week));
    }

    const text = formatDigest(reports);
    $.export("summary", text);
    return { text, reports };
  },
});
