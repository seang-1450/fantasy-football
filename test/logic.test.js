import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtureGet } from "../src/fixture-client.js";
import { fetchLeagueRaw } from "../src/fetch.js";
import { buildReport, transactionsInWeek } from "../src/report.js";
import { perfectLineup, canFill } from "../src/lineup.js";
import { analyzeTeam, waiverReport } from "../src/analysis.js";
import { fmtPct, seedTeams, simulatePlayoffOdds } from "../src/playoffs.js";

const SLOTS = [
  { position: "QB", count: 1 }, { position: "RB", count: 1 }, { position: "WR", count: 1 },
  { position: "W/R/T", count: 1 }, { position: "BN", count: 4 }, { position: "IR", count: 1 },
];
const P = (name, position, points, selected = "BN") => ({
  key: name, name, position, points, selected,
  eligible: [position, ...(["RB", "WR", "TE"].includes(position) ? ["W/R/T"] : []), "BN"],
});

// ---------- lineup ----------
test("perfect lineup fills flex with the best leftover player", () => {
  const r = perfectLineup(
    [P("q", "QB", 20), P("rb1", "RB", 15), P("rb2", "RB", 14), P("wr1", "WR", 30), P("wr2", "WR", 9)],
    SLOTS,
  );
  // QB 20 + WR 30 + RB 15 + flex = best remaining eligible (RB 14), not WR 9
  assert.equal(r.score, 79);
  assert.deepEqual(r.lineup.map((l) => l.player.name).sort(), ["q", "rb1", "rb2", "wr1"]);
});

test("perfect lineup never starts an IR player and fills slots even with negative scores", () => {
  const r = perfectLineup(
    [P("q", "QB", 5), P("rb", "RB", -1), P("wr", "WR", -2), P("t", "TE", -0.5), P("ir", "WR", 50, "IR")],
    SLOTS,
  );
  assert.equal(r.lineup.every((l) => l.player), true);
  assert.equal(r.lineup.some((l) => l.player.name === "ir"), false);
});

test("canFill falls back to position rules when eligibility is missing", () => {
  assert.equal(canFill({ position: "TE" }, "W/R/T"), true);
  assert.equal(canFill({ position: "QB" }, "W/R/T"), false);
});

test("bench analysis finds a swap that would have helped", () => {
  const roster = { players: [
    P("q", "QB", 10, "QB"), P("rb", "RB", 2, "RB"), P("wr", "WR", 8, "WR"), P("x", "WR", 7, "W/R/T"),
    P("star", "RB", 25, "BN"), P("meh", "WR", 1, "BN"),
  ] };
  const a = analyzeTeam(roster, SLOTS);
  assert.equal(a.blunders[0].benched.name, "star");
  assert.equal(a.blunders[0].started.name, "rb");
  assert.equal(a.blunders[0].gain, 23);
  assert.equal(a.startersPoints, 27);
  assert.ok(a.perfectScore > a.startersPoints);
});

// ---------- playoffs ----------
const S = (key, w, l, pf, divisionId) => ({ key, name: key, wins: w, losses: l, ties: 0, pointsFor: pf, divisionId });

test("a team far ahead with no weeks left is 100%, one far behind is 0%", () => {
  const sim = simulatePlayoffOdds({
    standings: [S("a", 10, 0, 1500), S("b", 5, 5, 1200), S("c", 1, 9, 900), S("d", 0, 10, 800)],
    gamesPlayed: 10, remainingWeeks: [], rules: { playoffTeams: 2, useDivisions: false, wildCardBy: "points" },
    opts: { sims: 500 },
  });
  const by = Object.fromEntries(sim.rows.map((r) => [r.key, r]));
  assert.equal(by.a.makePlayoffs, 1);
  assert.equal(by.d.makePlayoffs, 0);
});

test("playoff odds are reproducible and sum to the number of playoff spots", () => {
  const args = {
    standings: [S("a", 7, 5, 1400), S("b", 7, 5, 1390), S("c", 6, 6, 1380), S("d", 5, 7, 1300), S("e", 4, 8, 1250), S("f", 3, 9, 1200)],
    gamesPlayed: 12, remainingWeeks: [13, 14], schedule: { 13: [["a", "b"], ["c", "d"], ["e", "f"]] },
    rules: { playoffTeams: 4, useDivisions: false, wildCardBy: "points" }, opts: { sims: 4000, seed: 7 },
  };
  const one = simulatePlayoffOdds(args), two = simulatePlayoffOdds(args);
  assert.deepEqual(one.rows, two.rows);
  const total = one.rows.reduce((s, r) => s + r.makePlayoffs, 0);
  assert.ok(Math.abs(total - 4) < 1e-9);
  assert.deepEqual(one.randomWeeks, [14]);
});

test("division winners take the top seeds ahead of better wild-card records", () => {
  const teams = [
    { key: "a", divisionId: "1", w: 9, l: 3, t: 0, dw: 3, dl: 1, dt: 0, pf: 1500 },
    { key: "b", divisionId: "1", w: 8, l: 4, t: 0, dw: 2, dl: 2, dt: 0, pf: 1450 },
    { key: "c", divisionId: "2", w: 5, l: 7, t: 0, dw: 3, dl: 1, dt: 0, pf: 1100 },
    { key: "d", divisionId: "2", w: 4, l: 8, t: 0, dw: 1, dl: 3, dt: 0, pf: 1000 },
  ];
  const s = seedTeams(teams, { playoffTeams: 3, useDivisions: true, wildCardBy: "points" });
  assert.deepEqual(s.map((x) => x.team.key), ["a", "c", "b", "d"]); // c (5-7) is seed 2 as a division winner
  assert.deepEqual(s.map((x) => x.via), ["division", "division", "wildcard", null]);
});

test("percent formatting", () => {
  assert.equal(fmtPct(1), "100%");
  assert.equal(fmtPct(0), "0.0%");
  assert.equal(fmtPct(0.0004), "<0.1%");
  assert.equal(fmtPct(0.9996), ">99.9%");
  assert.equal(fmtPct(0.941), "94.1%");
});

// ---------- end to end on fixtures ----------
const load = async (dir, key) => fetchLeagueRaw(fixtureGet(dir), key);

test("league A: parses real-shaped data and builds a complete report", async () => {
  const raw = await load("league-a", "461.l.100001");
  assert.equal(raw.week, 12);
  assert.equal(raw.teams.length, 6);
  assert.equal(raw.settings.rosterSlots.find((s) => s.position === "RB").count, 2);
  assert.equal(raw.settings.divisions.length, 2);
  assert.deepEqual(Object.keys(raw.schedule).map(Number), [13, 14]);
  assert.ok(raw.rosters["461.l.100001.t.1"].players.length >= 15);

  const r = buildReport(raw);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.matchups.length, 3);
  assert.equal(r.statCorrectionsThrough, "Thursday, Dec 3");
  assert.equal(r.playoffPicture.rows.length, 6);
  assert.match(r.playoffPicture.methodNote, /Weeks 13-14/);
  for (const m of r.matchups) {
    assert.ok(m.winner.points >= m.loser.points);
    assert.ok(m.winner.perfectLineupScore >= m.winner.startersPoints - 0.01);
    assert.ok(m.loser.perfectLineupScore >= m.loser.startersPoints - 0.01);
  }
});

test("league B: no divisions, 2 playoff spots, unpublished week 14 is simulated randomly", async () => {
  const r = buildReport(await load("league-b", "461.l.100002"));
  assert.deepEqual(r.warnings, []);
  assert.match(r.playoffPicture.methodNote, /random Week 14 pairings/);
  assert.doesNotMatch(r.playoffPicture.methodNote, /Division tiebreak/);
  assert.ok(r.playoffPicture.rows.every((x) => x.tier !== "division"));
});

test("transactions outside the matchup week are excluded; waiver awards are distinct", async () => {
  const raw = await load("league-a", "461.l.100001");
  assert.ok(raw.transactions.some((t) => t.key.endsWith(".tr.290")));
  const inWeek = transactionsInWeek(raw.transactions, "2026-11-24", "2026-11-30");
  assert.equal(inWeek.some((t) => t.key.endsWith(".tr.290")), false);

  const r = buildReport(raw);
  const winners = Object.values(r.waivers.awards).filter(Boolean).map((a) => `${a.teamKey}|${a.added}`);
  assert.equal(new Set(winners).size, winners.length);
  assert.equal(r.waivers.awards.bestPickup.cost, "$3");
  assert.equal(r.waivers.awards.bestFreebie.isFreeAgent, true); // no bid recorded = free-agent add
});

test("waiver costs: a $0 bid is not the same as a free-agent add", () => {
  const team = { key: "t", name: "T", analysis: { blunders: [] }, roster: { players: [
    { key: "zero", name: "zero", points: 5, selected: "WR", position: "WR", eligible: ["WR"] },
    { key: "fa", name: "fa", points: 4, selected: "WR", position: "WR", eligible: ["WR"] },
  ] } };
  const tx = (faab, key) => ({ status: "successful", faab, players: [{ action: "add", key, name: key, position: "WR", toTeam: "T", toTeamKey: "t" }] });
  const w = waiverReport([tx(0, "zero"), tx(null, "fa")], [team]);
  assert.equal(w.adds.find((a) => a.added === "zero").cost, "$0");
  assert.equal(w.adds.find((a) => a.added === "fa").cost, "FA");
});
