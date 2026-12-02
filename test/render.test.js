import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { adaptLeagueLoom } from "../src/leagueloom.js";
import { buildReport } from "../src/report.js";
import { buildHtml, dudRow, inline } from "../src/render.js";

const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const past = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, ll(`matchups-${i + 1}.json`)]));
const config = { lastRegularWeek: 14, divisions: { 1: "1", 2: "1", 3: "1", 4: "2", 5: "2", 6: "2" }, playoff: { teams: 4, useDivisions: true, wildCardBy: "points" } };
const report = (extra = {}) => buildReport(adaptLeagueLoom({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll("matchups-12.json"),
  future: { 13: ll("matchups-13.json"), 14: ll("matchups-14.json") }, past, transactions: ll("transactions.json"),
  playerPoints: ll("player-points.json"), config, ...extra,
}), config);

test("render: tables come from the data, prose from the commentary, with no warnings for a complete commentary", () => {
  const r = report();
  const { html, warnings } = buildHtml(r, ll("commentary.json"));
  assert.deepEqual(warnings, []);
  for (const m of r.matchups) assert.ok(html.includes(m.headline.replace(/&/g, "&amp;")));
  for (const row of r.playoffPicture.rows) assert.ok(html.includes(`<td>${row.powerText}</td>`) && html.includes(`<td>${row.luckText}</td>`));
  assert.match(html, /All-Play<\/th><th>Luck<\/th><th>Power<\/th>/);
  assert.match(html, /Power = 40% points per game, 30% all-play, 30% last three weeks/);
  assert.match(html, /Around the League/);
  assert.match(html, /<b>one bolded fact<\/b>/);
  assert.match(html, /sans-serif/);
  assert.doesNotMatch(html, /serif;[^]*Georgia/);
});

test("render: missing or mismatched commentary is reported, and prose is escaped except simple tags", () => {
  const r = report();
  const c = structuredClone(ll("commentary.json"));
  delete c.awards.benchBlunder;
  c.matchups["Nobody 1.00 def. Nobody 0.00"] = "stray";
  delete c.matchups[r.matchups[0].headline];
  const { warnings } = buildHtml(r, c);
  assert.ok(warnings.some((w) => /awards.benchBlunder/.test(w)));
  assert.ok(warnings.some((w) => /matches no matchup headline/.test(w)));
  assert.ok(warnings.some((w) => w.includes(r.matchups[0].headline)));
  assert.equal(inline("<b>ok</b> <script>x</script> & more"), "<b>ok</b> &lt;script&gt;x&lt;/script&gt; &amp; more");
});

test("render: without season data the three columns are left out; without player points the waiver table lists adds", () => {
  const noSeason = report({ past: {} });
  const { html } = buildHtml(noSeason, ll("commentary.json"));
  assert.doesNotMatch(html, /<th>All-Play<\/th>/);
  const noPoints = report({ playerPoints: null });
  const out = buildHtml(noPoints, {}).html;
  assert.match(out, /<th class="l">Team<\/th><th class="l">Move<\/th><th>Cost<\/th><\/tr>/);
});

test("dud row: two of the top three misses on one team are combined", () => {
  const d = (name, team, points, projected) => ({ name, team, points, projected });
  assert.deepEqual(dudRow([d("A", "X", 2, 21.41), d("B", "Y", 7.1, 24.81), d("C", "X", 3.54, 21.17)]),
    { winner: "A & C (X)", fact: "5.54 combined on a 42.58 projection" });
  assert.equal(dudRow([d("A", "X", 2, 20), d("B", "Y", 1, 9)]).winner, "A (X)");
  assert.equal(dudRow([]), null);
});

test("CLI: --html-only writes the HTML next to the requested PDF path", () => {
  const cwd = new URL("..", import.meta.url).pathname;
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-render-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  execFileSync("node", ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", path.join(dir, "player-points.json"), "--history-out", path.join(dir, "h.json")], { cwd });
  const out = execFileSync("node", ["scripts/render-pdf.js", "out/sunday-funday-league-week-12.json", "--commentary", path.join(dir, "commentary.json"), "--out", path.join(dir, "r.pdf"), "--html-only"], { cwd }).toString();
  assert.doesNotMatch(out, /warning/);
  assert.ok(existsSync(path.join(dir, "r.html")));
});
