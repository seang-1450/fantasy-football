import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fixtureGet } from "../scripts/preview.js";
import { buildLeagueReport } from "../src/fetch.js";
import { parseScoreboard, parseStandings, parseTransactions } from "../src/parse.js";
import { weekHighlights, formatSummary } from "../src/summary.js";

const fx = (dir, name) => JSON.parse(readFileSync(new URL(`../fixtures/${dir}/${name}.json`, import.meta.url)));

test("parses scoreboard into matchups with scores", () => {
  const m = parseScoreboard(fx("league-a", "scoreboard"));
  assert.equal(m.length, 3);
  assert.equal(m[0].teams[0].name, "Gridiron Gang");
  assert.equal(m[0].teams[0].points, 142.3);
  assert.equal(m[0].winnerKey, "461.l.100001.t.1");
});

test("parses standings sorted by rank", () => {
  const s = parseStandings(fx("league-a", "standings"));
  assert.deepEqual(s.map((t) => t.rank), [1, 2, 3, 4, 5, 6]);
  assert.equal(s[0].wins, 9);
});

test("parses adds, drops and trades", () => {
  const tx = parseTransactions(fx("league-a", "transactions"));
  assert.equal(tx.length, 4);
  assert.equal(tx.find((t) => t.type === "trade").players[0].toTeam, "Touchdown Jesus");
  assert.equal(tx.find((t) => t.type === "add/drop").players.length, 2);
});

test("highlights find closest game, blowout, hard luck", () => {
  const h = weekHighlights(parseScoreboard(fx("league-a", "scoreboard")));
  assert.equal(h.high.name, "Gridiron Gang");
  assert.equal(h.low.name, "Punt Gods");
  assert.equal(h.closest.winner.name, "Blitz Krieg");
  assert.equal(h.blowout.winner.name, "Touchdown Jesus");
  assert.equal(h.hardLuck.name, "Hail Mary Hopefuls");
});

test("report defaults to last finished week and drops out-of-week transactions", async () => {
  const r = await buildLeagueReport(fixtureGet("league-a"), "461.l.100001");
  assert.equal(r.week, 12); // current_week 13 - 1
  assert.equal(r.transactions.length, 3); // the Nov 10 pickup is excluded
  const text = formatSummary(r);
  assert.match(text, /Week 12 recap/);
  assert.doesNotMatch(text, /Old Pickup/);
});

test("quiet week and near-tie are handled", async () => {
  const r = await buildLeagueReport(fixtureGet("league-b"), "461.l.100002");
  assert.match(formatSummary(r), /Quiet week/);
});

test("built Pipedream bundle is syntactically valid and self-contained", () => {
  execFileSync("node", ["scripts/build.js"]);
  const code = readFileSync(new URL("../workflows/weekly-summary.pd.js", import.meta.url), "utf8");
  assert.doesNotMatch(code, /from "\.\//);
  assert.match(code, /export default defineComponent/);
  execFileSync("node", ["--check", "workflows/weekly-summary.pd.js"]);
});
