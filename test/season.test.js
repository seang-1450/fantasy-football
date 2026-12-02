import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { adaptLeagueLoom } from "../src/leagueloom.js";
import { buildReport } from "../src/report.js";
import { allPlayWeek, buildSeason, ordinal, recordBook } from "../src/season.js";
import { findPointsKey } from "../src/points.js";

// Fixture league A: 6 teams, weeks 1-11 are past-week files without players (weeks 1-2 have no projections),
// week 12 has lineups. Expected values below were hand-checked with an independent script.
const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const past = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, ll(`matchups-${i + 1}.json`)]));
const config = { lastRegularWeek: 14, divisions: { 1: "1", 2: "1", 3: "1", 4: "2", 5: "2", 6: "2" }, playoff: { teams: 4, useDivisions: true, wildCardBy: "points" } };
const input = (extra = {}) => ({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll("matchups-12.json"),
  future: { 13: ll("matchups-13.json"), 14: ll("matchups-14.json") }, past, transactions: ll("transactions.json"),
  playerPoints: ll("player-points.json"), config, ...extra,
});
const report = (extra) => buildReport(adaptLeagueLoom(input(extra)), config);
const G = (week, ...pairs) => pairs.map(([h, hp, a, ap, hpr = null, apr = null]) => ({
  week, home: { key: h, name: h, points: hp, projected: hpr }, away: { key: a, name: a, points: ap, projected: apr },
}));

test("past-week files without players are accepted and the season agrees with the standings", () => {
  const r = report();
  assert.deepEqual(r.season.weeksCovered, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(r.season.missingWeeks, []);
  assert.equal(r.warnings.some((w) => /Season matchups/.test(w)), false);
});

test("all-play and luck: Gridiron Gang 7-5 with a 39-21 all-play, 7.8 expected wins, luck -0.8", () => {
  const r = report();
  const gg = r.season.allPlay.find((t) => t.team === "Gridiron Gang");
  assert.deepEqual(gg.allPlayRecord, [39, 21, 0]);
  assert.equal(gg.record, "7-5");
  assert.equal(gg.allPlayWinPct, 0.65);
  assert.equal(gg.actualWinPct, 0.58);
  assert.equal(gg.expectedWins, 7.8);
  assert.equal(gg.expectedRecord, "8-4");
  assert.equal(gg.luck, -0.8);
  assert.deepEqual(gg.allPlayWeek, [0, 5, 0]); // 81.35 was the week's lowest score
  // ties count half: Punt Gods 6-5-1, all-play 27-32-1 -> 5.5 expected, luck +1
  const pg = r.season.allPlay.find((t) => t.team === "Punt Gods");
  assert.deepEqual([pg.allPlayRecordText, pg.expectedWins, pg.luck], ["27-32-1", 5.5, 1]);
  assert.equal(r.season.allPlay[0].team, "Gridiron Gang"); // sorted by all-play win %
});

test("all-play week line counts ties; loserWouldHaveBeaten counts other teams the loser outscored", () => {
  assert.deepEqual(allPlayWeek(G(1, ["a", 100, "b", 100], ["c", 90, "d", 110])), { a: [1, 1, 1], b: [1, 1, 1], c: [0, 3, 0], d: [3, 0, 0] });
  const r = report();
  const byLoser = Object.fromEntries(r.matchups.map((m) => [m.loser.team, m.loser.loserWouldHaveBeaten]));
  // week 12: 122.4, 117.3, 102.27, 102.2, 94.01, 81.35
  assert.deepEqual(byLoser, { "Blitz Krieg": 4, "Punt Gods": 1, "Gridiron Gang": 0 });
  assert.equal(r.matchups.find((m) => m.loser.team === "Blitz Krieg").loser.allPlayWeek, "4-1");
  assert.equal(r.matchups[0].winner.loserWouldHaveBeaten, undefined);
});

test("power rankings: 40/30/30 composite, previous rank from weeks 1-11", () => {
  const r = report();
  const pr = r.season.powerRankings;
  assert.deepEqual(pr.map((p) => p.team), ["Gridiron Gang", "Hail Mary Hopefuls", "Blitz Krieg", "Touchdown Jesus", "Fourth & Long", "Punt Gods"]);
  assert.deepEqual(pr.map((p) => p.score), [79.3, 60.4, 56.8, 42.3, 42, 7]);
  const bk = pr.find((p) => p.team === "Blitz Krieg");
  assert.deepEqual([bk.rank, bk.prevRank, bk.change], [3, 5, 2]);
  const tj = pr.find((p) => p.team === "Touchdown Jesus");
  assert.deepEqual([tj.prevRank, tj.change], [2, -2]);
  assert.equal(pr[0].last3Avg, 95.7); // (107.72 + 81.35 + 98.04) / 3
  // tunable weights: all on points per game ranks by PPG
  const ppgOnly = buildReport(adaptLeagueLoom(input()), { ...config, powerWeights: { pointsPerGame: 1, allPlayWinPct: 0, last3Avg: 0 } });
  const sorted = [...ppgOnly.season.powerRankings].sort((a, b) => b.pointsPerGame - a.pointsPerGame);
  assert.deepEqual(ppgOnly.season.powerRankings.map((p) => p.team), sorted.map((p) => p.team));
  assert.equal(ppgOnly.season.powerRankings[0].score, 100);
  // the Playoff Picture rows carry all-play, luck and power
  const row = r.playoffPicture.rows.find((x) => x.name === "Blitz Krieg");
  assert.deepEqual([row.allPlayRecordText, row.luckText, row.powerText], ["31-29", "−0.20", "3 ▲2"]);
});

test("projection card: favorites 3-0 this week and 25-4-1 over weeks 3-12 (weeks 1-2 have no projections)", () => {
  const p = report().projections;
  assert.equal(p.favoritesRecordWeek, "3-0");
  assert.equal(p.favoritesRecordSeason, "25-4-1");
  assert.deepEqual(p.seasonWeeksWithProjections, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(p.biggestUpset, null); // no upset this week
  assert.deepEqual(p.biggestUpsetSeason, { week: 6, team: "Punt Gods", opponent: "Touchdown Jesus", projectedGap: 13.53,
    projected: 91.43, opponentProjected: 104.96, points: 101.93, opponentPoints: 95.85 });
  assert.equal(p.leagueAvgProjected, 100.16); // (78.91+99.2+113.78+118.73+91.19+99.13)/6
  assert.equal(p.leagueAvgActual, 103.26);
  assert.deepEqual(p.best, { team: "Hail Mary Hopefuls", projected: 118.73, actual: 122.4, diff: 3.67 });
  assert.equal(p.worst.team, "Gridiron Gang");
  assert.equal(p.teams.length, 6);
});

test("projection card: an upset this week is the largest gap the underdog overcame", () => {
  const games = { 1: G(1, ["a", 90, "b", 100, 110, 95], ["c", 80, "d", 85, 120, 90], ["e", 100, "f", 90, 100, 90]) };
  const { projections } = buildSeason(games, 1);
  assert.equal(projections.favoritesRecordWeek, "1-2");
  assert.deepEqual([projections.biggestUpset.team, projections.biggestUpset.projectedGap], ["d", 30]);
});

test("record book: season highs and lows, set-this-week flags and score ranks", () => {
  const rb = report().recordBook;
  assert.deepEqual(rb.highestScore, { team: "Gridiron Gang", opponent: "Blitz Krieg", week: 7, value: 140.5, setThisWeek: false, tiedWith: [] });
  assert.deepEqual([rb.lowestScore.team, rb.lowestScore.value, rb.lowestScore.setThisWeek], ["Gridiron Gang", 81.35, true]);
  assert.deepEqual([rb.biggestMargin.team, rb.biggestMargin.value], ["Gridiron Gang", 53.76]); // 140.50 - 86.74
  assert.deepEqual([rb.closestGame.week, rb.closestGame.value, rb.closestGame.tied], [5, 0, true]); // the week-5 tie
  assert.deepEqual([rb.highestLosingScore.team, rb.highestLosingScore.value, rb.highestLosingScore.setThisWeek], ["Blitz Krieg", 117.3, true]);
  assert.deepEqual([rb.lowestWinningScore.team, rb.lowestWinningScore.opponent, rb.lowestWinningScore.value], ["Fourth & Long", "Hail Mary Hopefuls", 89.53]);
  // Touchdown Jesus: L in weeks 1-7, W in weeks 8-12
  assert.deepEqual([rb.longestLosingStreak.team, rb.longestLosingStreak.value, rb.longestLosingStreak.startWeek, rb.longestLosingStreak.active], ["Touchdown Jesus", 7, 1, false]);
  assert.deepEqual([rb.longestWinStreak.team, rb.longestWinStreak.value, rb.longestWinStreak.active, rb.longestWinStreak.setThisWeek], ["Touchdown Jesus", 5, true, true]);
  const hm = rb.scoreRanks.find((s) => s.team === "Hail Mary Hopefuls");
  assert.deepEqual([hm.seasonRank, hm.of, hm.text], [2, 72, "2nd-highest of 72"]);
  assert.equal(rb.scoreRanks.find((s) => s.team === "Gridiron Gang").text, "lowest of 72");
});

test("record book: a record tied this week is held by this week's game, with the earlier one in tiedWith", () => {
  const games = { 1: G(1, ["a", 120, "b", 90]), 2: G(2, ["b", 120, "a", 100]) };
  const rb = recordBook(games, 2, [1, 2]);
  assert.deepEqual([rb.highestScore.team, rb.highestScore.week, rb.highestScore.setThisWeek], ["b", 2, true]);
  assert.deepEqual(rb.highestScore.tiedWith, [{ team: "a", opponent: "b", week: 1 }]);
  assert.equal(ordinal(11), "11th");
  assert.equal(ordinal(22), "22nd");
});

test("missing past weeks: season features skipped with a warning naming them; the week still works", () => {
  const { 4: _a, 7: _b, ...some } = past;
  const r = report({ past: some });
  assert.ok(r.warnings.some((w) => /missing for weeks 4, 7/.test(w)));
  assert.deepEqual(r.season.missingWeeks, [4, 7]);
  assert.equal(r.season.powerRankings, null);
  assert.equal(r.recordBook, null);
  assert.equal(r.season.allPlay.find((t) => t.team === "Gridiron Gang").allPlayWeekText, "0-5");
  assert.equal(r.season.allPlay[0].luck, null);
  assert.equal(r.projections.favoritesRecordWeek, "3-0");
  assert.equal(r.matchups.find((m) => m.loser.team === "Blitz Krieg").loser.loserWouldHaveBeaten, 4);
  assert.equal(r.playoffPicture.rows[0].powerText, null);
});

test("a non-final past week is reported and treated as missing; a standings mismatch is flagged", () => {
  const stale = structuredClone(past[3]);
  stale.matchups[0].final = false;
  const r = report({ past: { ...past, 3: stale } });
  assert.ok(r.warnings.some((w) => /week 3 has games that are not final/.test(w)));
  assert.deepEqual(r.season.missingWeeks, [3]);
  const st = ll("standings.json");
  st.standings[0].wins += 1;
  const r2 = report({ standings: st });
  assert.ok(r2.warnings.some((w) => /disagree on Gridiron Gang \(games say 7-5, standings 8-5\)/.test(w)));
});

test("defense aliases: city, nickname and full name match whichever the connector uses", () => {
  const D = (name, proTeam) => ({ playerId: "470.p.9", name, position: "DEF", proTeam });
  assert.equal(findPointsKey({ Denver: 7 }, D("Broncos", "DEN")), "Denver");
  assert.equal(findPointsKey({ Broncos: 7 }, D("Denver", "DEN")), "Broncos");
  assert.equal(findPointsKey({ Jaguars: 7 }, D("Jacksonville", "JAC")), "Jaguars");
  assert.equal(findPointsKey({ "Jacksonville Jaguars": 7 }, D("Jaguars", undefined)), "Jacksonville Jaguars");
  assert.equal(findPointsKey({ Jets: 7, Giants: 3 }, D("New York", "NYJ")), "Jets");
  assert.equal(findPointsKey({ Rams: 7 }, D("Los Angeles", "LA")), "Rams");
  assert.equal(findPointsKey({ Broncos: 7 }, D("Chiefs", "KC")), undefined);
});

test("CLI reads every matchups-<w>.json, past ones included, and warns when one is missing", () => {
  const cwd = new URL("..", import.meta.url).pathname;
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  const outDir = mkdtempSync(path.join(tmpdir(), "ffl-out-"));
  const args = ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", path.join(dir, "player-points.json"), "--history-out", path.join(outDir, "h.json")];
  assert.doesNotMatch(execFileSync("node", args, { cwd }).toString(), /Season matchups missing/);
  rmSync(path.join(dir, "matchups-9.json"));
  assert.match(execFileSync("node", args, { cwd }).toString(), /Season matchups missing for week 9 /);
});

test("transactions: entries without items are skipped and flagged; a list starting after the week began is flagged", () => {
  const tx = ll("transactions.json");
  const inWeek = tx.transactions.find((t) => t.timestamp >= Date.parse("2026-11-24T00:00:00Z"));
  const trimmed = { transactions: tx.transactions.map((t) => (t === inWeek ? { ...t, items: undefined } : t)) };
  const raw = adaptLeagueLoom(input({ transactions: trimmed }));
  assert.ok(raw.warnings.some((w) => /came back without items/.test(w)));
  assert.equal(raw.transactions.length, tx.transactions.length - 1);
  const late = { transactions: tx.transactions.filter((t) => t.timestamp >= Date.parse("2026-11-26T00:00:00Z")) };
  if (late.transactions.length) assert.ok(adaptLeagueLoom(input({ transactions: late })).warnings.some((w) => /after week 12 began/.test(w)));
  assert.equal(adaptLeagueLoom(input()).warnings.some((w) => /without items|after week 12 began/.test(w)), false);
});
