// Lineup errors (starters who could not score) and the next-week "What's at Stake" preview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adaptLeagueLoom } from "../src/leagueloom.js";
import { buildReport } from "../src/report.js";
import { lineupErrors } from "../src/analysis.js";

const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const past = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, ll(`matchups-${i + 1}.json`)]));
const config = { lastRegularWeek: 14, divisions: { 1: "1", 2: "1", 3: "1", 4: "2", 5: "2", 6: "2" }, playoff: { teams: 4, useDivisions: true, wildCardBy: "points" } };
const build = ({ week = 12, future = { 13: ll("matchups-13.json"), 14: ll("matchups-14.json") } } = {}) => buildReport(adaptLeagueLoom({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll(`matchups-${week}.json`),
  future, past, transactions: ll("transactions.json"), playerPoints: ll("player-points.json"), config,
}), config);

const P = (name, selected, position, points, extra = {}) => ({ name, selected, position, eligible: [position], points, ...extra });

test("lineupErrors: a starter at 0 with no stat line is listed with its reason and the best bench fill-in", () => {
  const roster = [
    P("Bye Guy", "WR", "WR", 0, { game: "Bye" }),
    P("Out Guy", "RB", "RB", 0, { injury: "O", game: "Final W 20-10 vs NE" }),
    P("Scratch", "TE", "TE", 0, { game: "Final L 7-24 @ BUF" }),
    P("Old File", "K", "K", 0),
    P("Played Zero", "QB", "QB", 0, { statLine: "1 Int" }), // played, scored 0: not an error
    P("Fine", "W/R/T", "WR", 12, { statLine: "5 Rec" }),
    P("Bench WR", "BN", "WR", 7.5, { statLine: "3 Rec" }),
    P("Bench WR2", "BN", "WR", 4, { statLine: "2 Rec" }),
  ];
  const errs = lineupErrors(roster);
  assert.deepEqual(errs.map((e) => [e.player.name, e.reason]), [["Bye Guy", "bye"], ["Out Guy", "out"], ["Scratch", "inactive"], ["Old File", "no stats"]]);
  assert.equal(errs[0].benchFix.name, "Bench WR"); // best eligible bench player
  assert.equal(errs[0].benchFix.gain, 7.5);
  assert.equal(errs[1].benchFix, null); // no RB on the bench
  assert.equal(errs[1].player.injury, "O");
});

test("report: lineup error flags (hand-checked on the fixture: Punt Gods lost 102.20 to 94.01)", () => {
  const r = build();
  assert.equal(r.lineupErrors.length, 1);
  const e = r.lineupErrors[0];
  assert.equal(e.team, "Punt Gods");
  assert.equal(e.player.name, "Drake Londonn");
  assert.equal(e.result, "lost");
  assert.equal(e.margin, 8.19); // 102.20 - 94.01
  assert.equal(e.benchFix.gain, 5.89); // 3.89 - (-2): short of the margin
  assert.equal(e.benchFixFlipsResult, false);
  assert.equal(e.avgStartFlipsResult, true); // 14.27 - (-2) = 16.27 > 8.19
  // the error is also on the matchup's loser
  const m = r.matchups.find((x) => x.loser.team === "Punt Gods");
  assert.equal(m.loser.lineupErrors[0].player.name, "Drake Londonn");
});

test("report: nextWeek lists the coming games by stakes and the wild-card gaps", () => {
  const r = build();
  const n = r.nextWeek;
  assert.equal(n.week, 13);
  assert.equal(n.isFinalRegularWeek, false);
  assert.equal(n.weeksLeft, 2);
  assert.equal(n.games.length, 3);
  for (let i = 1; i < n.games.length; i++) assert.ok(n.games[i - 1].stakes >= n.games[i].stakes);
  const top = n.games[0];
  // stakes = the bigger side's win/lose odds swing, in percentage points
  assert.equal(top.stakes, Math.max(top.home.swing, top.away.swing));
  assert.equal(top.projectedGap, Math.round(Math.abs(top.home.projected - top.away.projected) * 100) / 100);
  // points rule: the chaser must outscore the leader by the gap plus a hundredth
  const wc = n.wildCardRace[0];
  assert.equal(wc.chaserMustOutscoreBy, Math.round((wc.pointsGap + 0.01) * 100) / 100);
  const pf = Object.fromEntries(r.playoffPicture.rows.map((x) => [x.name, x.pointsFor]));
  assert.equal(wc.pointsGap, Math.round((pf[wc.leader] - pf[wc.chaser]) * 100) / 100);
  assert.equal(n.lastSeed.seed, 4);
});

test("report: no nextWeek once no regular-season week remains", () => {
  assert.equal(build({ future: {} }).nextWeek, null);
});
