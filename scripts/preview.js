// Print the recap for the fixture leagues, using the same code path as the workflow.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildLeagueReport } from "../src/fetch.js";
import { formatDigest } from "../src/summary.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** A fake Yahoo client that serves fixtures/<dir>/*.json based on the request path. */
export function fixtureGet(dir) {
  return async (p) => {
    const file = p.includes("/scoreboard")
      ? "scoreboard"
      : p.includes("/standings")
        ? "standings"
        : p.includes("/transactions")
          ? "transactions"
          : "league";
    return JSON.parse(readFileSync(path.join(root, "fixtures", dir, `${file}.json`), "utf8"));
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const reports = [];
  for (const [dir, key] of [["league-a", "461.l.100001"], ["league-b", "461.l.100002"]]) {
    reports.push(await buildLeagueReport(fixtureGet(dir), key));
  }
  console.log(formatDigest(reports));
}
