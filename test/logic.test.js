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
  assert.deepEqual(r.warnings.filter((w) => !/history/i.test(w)), []);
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
  assert.deepEqual(r.warnings.filter((w) => !/history/i.test(w)), []);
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

// ---------- LeagueLoom adapter ----------
import { readFileSync } from "node:fs";
import { adaptLeagueLoom, weekWindow } from "../src/leagueloom.js";

const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const llInput = (extra = {}) => ({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll("matchups-12.json"),
  future: { 13: ll("matchups-13.json"), 14: ll("matchups-14.json") }, transactions: ll("transactions.json"),
  config: { lastRegularWeek: 14, divisions: { 1: "1", 2: "1", 3: "1", 4: "2", 5: "2", 6: "2" }, playoff: { teams: 4, useDivisions: true, wildCardBy: "points" } },
  ...extra,
});

test("weekWindow matches Yahoo's Tuesday-Monday weeks (Week 12 = Nov 24-30, 2026)", () => {
  assert.deepEqual(weekWindow(12), { weekStart: "2026-11-24", weekEnd: "2026-11-30" });
});

test("adapter without player points: team-level report works and says what is missing", () => {
  const input = llInput();
  const r = buildReport(adaptLeagueLoom(input), input.config);
  assert.equal(r.matchups.length, 3);
  assert.equal(r.playoffPicture.rows.length, 6);
  assert.equal(r.awards.playerOfTheWeek, null);
  assert.equal(r.awards.benchBlunder, null);
  assert.equal(r.awards.teamOfTheWeek.team.length > 0, true);
  assert.ok(r.warnings.some((w) => /Player-level points are not available/.test(w)));
  assert.ok(r.matchups[0].winner.lineup.starters.length >= 9);
  assert.equal(r.matchups[0].winner.perfectLineupScore, null);
  // waiver costs still work: bid 3 -> $3, bid 0 -> $0, no bid (plain add) -> FA
  const costs = Object.fromEntries(r.waivers.allAdds.map((a) => [a.added, a.cost]));
  assert.ok(Object.values(costs).includes("$3") && Object.values(costs).includes("$0") && Object.values(costs).includes("FA"));
  assert.equal(r.statCorrectionsThrough, "Thursday, Dec 3");
});

test("adapter with player points (by id) reproduces the Yahoo-shaped report's lineup math", async () => {
  const pts = ll("player-points.json");
  const input = llInput({ playerPoints: pts });
  const withPts = buildReport(adaptLeagueLoom(input), input.config);
  const yahoo = buildReport(await load("league-a", "461.l.100001"), input.config);
  assert.deepEqual(withPts.warnings.filter((w) => /does not|scoreboard says|No points/.test(w)), []);
  assert.deepEqual(withPts.matchups.map((m) => m.headline), yahoo.matchups.map((m) => m.headline));
  assert.deepEqual(
    withPts.matchups.map((m) => [m.winner.perfectLineupScore, m.loser.perfectLineupScore]),
    yahoo.matchups.map((m) => [m.winner.perfectLineupScore, m.loser.perfectLineupScore]),
  );
  assert.equal(withPts.awards.benchBlunder.team, yahoo.awards.benchBlunder.team);
});

test("points keyed by player name work; typos and missing players are flagged", () => {
  const byId = ll("player-points.json");
  const names = Object.fromEntries(
    ll("matchups-12.json").matchups.flatMap((m) => [m.home, m.away]).flatMap((t) => t.players.map((p) => [p.name, byId[p.playerId]])),
  );
  const ok = adaptLeagueLoom(llInput({ playerPoints: names }));
  assert.equal(ok.warnings.some((w) => /typo|No points/.test(w)), false);

  const bad = { ...names, "Nobody Real": 5 };
  const firstName = Object.keys(names)[0];
  delete bad[firstName];
  const w = adaptLeagueLoom(llInput({ playerPoints: bad })).warnings.join(" ");
  assert.match(w, /Nobody Real/);
  assert.match(w, new RegExp(firstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("a wrong transcribed score is caught by the team-total check", () => {
  const pts = { ...ll("player-points.json") };
  const k = Object.keys(pts)[0];
  const input = llInput({ playerPoints: { ...pts, [k]: pts[k] + 10 } });
  const r = buildReport(adaptLeagueLoom(input), input.config);
  // only fires if that player started; otherwise bench-only error cannot be detected by totals
  const started = ll("matchups-12.json").matchups.flatMap((m) => [m.home, m.away]).flatMap((t) => t.players).find((p) => p.playerId === k)?.starter;
  if (started) assert.ok(r.warnings.some((w) => /scoreboard says/.test(w)));
});

test("adapter applies division records and works when lineups are not loaded at all", () => {
  const noPlayers = ll("matchups-12.json");
  noPlayers.matchups = noPlayers.matchups.map((m) => ({
    ...m, home: { ...m.home, players: undefined }, away: { ...m.away, players: undefined },
  }));
  const input = llInput({ matchups: noPlayers, divisionRecords: { 1: [3, 1, 0], 2: [0, 4, 0] } });
  const raw = adaptLeagueLoom(input);
  const s1 = raw.standings.find((s) => s.key.endsWith(".t.1"));
  assert.deepEqual([s1.divWins, s1.divLosses], [3, 1]);
  const r = buildReport(raw, input.config);
  assert.equal(r.matchups.length, 3);
  assert.equal(r.matchups[0].winner.lineup.starters.length, 0); // no lineups available, but no crash
  assert.ok(r.playoffPicture.rows.length === 6);
});

test("player points can be keyed by plain numeric Yahoo player id", () => {
  const byId = ll("player-points.json");
  const numeric = Object.fromEntries(Object.entries(byId).map(([k, v]) => [k.split(".p.")[1], v]));
  const r = adaptLeagueLoom(llInput({ playerPoints: numeric }));
  assert.equal(r.warnings.some((w) => /typo|No points/.test(w)), false);
  assert.equal(Object.values(r.rosters).every((t) => t.players.every((p) => typeof p.points === "number")), true);
});

test("points entries can carry projection and stat line; overachievers and duds use them", () => {
  const byId = ll("player-points.json");
  const m12 = ll("matchups-12.json");
  const starters = m12.matchups.flatMap((m) => [m.home, m.away]).flatMap((t) => t.players).filter((p) => p.starter);
  const star = starters[0];
  const entries = Object.fromEntries(Object.entries(byId).map(([k, v]) => [k, { points: v, projected: v }]));
  entries[star.playerId] = { points: byId[star.playerId] + 30, projected: byId[star.playerId], stats: "2 Rec TD, 87 Rec Yds" };
  // keep team totals consistent so the reconciliation warning stays quiet for everyone else
  const input = llInput({ playerPoints: entries });
  const r = buildReport(adaptLeagueLoom(input), input.config);
  assert.equal(r.awards.overachievers[0].name, star.name);
  assert.equal(r.awards.overachievers[0].overBy, 30);
  assert.equal(r.awards.overachievers[0].statLine, "2 Rec TD, 87 Rec Yds");
  assert.ok(r.awards.dudsOfTheWeek.length > 0);
});

test("optimizer equals exhaustive search on the sample rosters", async () => {
  const { startingSlots } = await import("../src/lineup.js");
  for (const dir of ["league-a", "league-b"]) {
    const raw = await load(dir, dir === "league-a" ? "461.l.100001" : "461.l.100002");
    const slots = startingSlots(raw.settings.rosterSlots);
    for (const r of Object.values(raw.rosters)) {
      const ps = r.players.filter((p) => p.selected !== "IR");
      let best = -Infinity;
      const used = new Set();
      (function go(i, sum) {
        if (i === slots.length) { best = Math.max(best, sum); return; }
        for (let k = 0; k < ps.length; k++) {
          if (used.has(k) || !canFill(ps[k], slots[i])) continue;
          used.add(k); go(i + 1, sum + ps[k].points); used.delete(k);
        }
      })(0, 0);
      assert.ok(Math.abs(best - perfectLineup(r.players, raw.settings.rosterSlots).score) < 1e-9, `${dir} ${r.teamName}`);
    }
  }
});

test("streaks and move counts flow into matchups and season facts", () => {
  const extras = { 1: { streak: "L-5", moves: 44 }, 2: { streak: "W-12", moves: 7 }, 3: { streak: "W-2", moves: 18 } };
  const input = llInput({ standingsExtras: extras });
  const r = buildReport(adaptLeagueLoom(input), input.config);
  assert.deepEqual(r.seasonFacts.mostMoves, { team: "Gridiron Gang", moves: 44 });
  assert.equal(r.seasonFacts.longestWinStreak.streak, "W-12");
  assert.equal(r.seasonFacts.longestLosingStreak.streak, "L-5");
  const all = r.matchups.flatMap((m) => [m.winner, m.loser]);
  assert.equal(all.find((t) => t.team === "Gridiron Gang").streak, "L-5");
  assert.equal(all.find((t) => t.team === "Punt Gods").streak, null); // no entry supplied
});

test("league config: both real leagues have 3 divisions of 4 covering all 12 teams", () => {
  const cfg = JSON.parse(readFileSync(new URL("../config/leagues.json", import.meta.url), "utf8"));
  for (const key of ["470.l.244399", "470.l.234519"]) {
    const d = cfg[key].divisions;
    assert.equal(Object.keys(d).length, 12, key);
    const sizes = Object.values(Object.values(d).reduce((a, v) => ({ ...a, [v]: (a[v] ?? 0) + 1 }), {}));
    assert.deepEqual(sizes, [4, 4, 4], key);
    assert.deepEqual(Object.keys(d).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], key);
    assert.equal(cfg[key].lastRegularWeek, 14, key);
  }
  assert.equal(cfg["470.l.234519"].playoffWeeks, "15-17");
});

test("CLI scripts accept the combined { players, benchTotals } file from the Yahoo capture skill", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, cpSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  const bare = JSON.parse(readFileSync(path.join(dir, "player-points.json"), "utf8"));
  // true bench totals from the fixture lineups
  const m = JSON.parse(readFileSync(path.join(dir, "matchups-12.json"), "utf8"));
  const benchTotals = {};
  for (const t of m.matchups.flatMap((g) => [g.home, g.away])) {
    benchTotals[t.teamName] = Math.round(t.players.filter((p) => !p.starter).reduce((s, p) => s + bare[p.playerId], 0) * 100) / 100;
  }
  const combined = path.join(dir, "combined.json");
  writeFileSync(combined, JSON.stringify({ players: bare, benchTotals }));
  const out = execFileSync("node", ["scripts/verify-points.js", dir, "--points", combined], { cwd: new URL("..", import.meta.url).pathname }).toString();
  assert.match(out, /All checks passed/);
  assert.doesNotMatch(out, /no page total/); // bench totals were picked up from the combined file
  // a wrong bench total must fail
  benchTotals[Object.keys(benchTotals)[0]] += 5;
  writeFileSync(combined, JSON.stringify({ players: bare, benchTotals }));
  assert.throws(() => execFileSync("node", ["scripts/verify-points.js", dir, "--points", combined], { cwd: new URL("..", import.meta.url).pathname, stdio: "pipe" }));
  execFileSync("node", ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", combined], { cwd: new URL("..", import.meta.url).pathname });
});

// ---------- standings page (yahoo-fantasy-standings-json skill) ----------
import { checkStandingsPage, fromStandingsPage } from "../src/standings-page.js";

test("standings page JSON becomes streaks/moves and division records", () => {
  const page = ll("standings-page.json");
  const { standingsExtras, divisionRecords } = fromStandingsPage(page);
  assert.equal(Object.keys(standingsExtras).length, 6);
  assert.deepEqual(divisionRecords["1"], [4, 2, 0]);
  assert.match(standingsExtras["1"].streak, /^[WL]-\d+$/);
});

test("standings page check passes when consistent and flags misreads", () => {
  const ctx = { leagueInfo: ll("league-info.json"), standings: ll("standings.json"),
    configDivisions: { 1: "A", 2: "A", 3: "A", 4: "B", 5: "B", 6: "B" } };
  assert.deepEqual(checkStandingsPage(ll("standings-page.json"), ctx), []);

  const bad = ll("standings-page.json");
  bad.teams["2"].name = "Somebody Else";          // wrong team number
  bad.teams["3"].record = [0, 12, 0];             // record disagrees with connector
  bad.teams["4"].pointsFor += 10;                 // PF disagrees
  bad.teams["5"].division = "East";               // moves a team into the other division
  delete bad.teams["6"];                          // missing team
  const w = checkStandingsPage(bad, ctx).join(" | ");
  assert.match(w, /Somebody Else/);
  assert.match(w, /differs from the connector's/);
  assert.match(w, /PF/);
  assert.match(w, /missing team 6/);
  assert.match(w, /Division grouping/);
});

test("report CLI uses standings-page.json and surfaces its warnings", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, cpSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  const cwd = new URL("..", import.meta.url).pathname;
  const run = () => execFileSync("node", ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", path.join(dir, "player-points.json")], { cwd }).toString();
  assert.doesNotMatch(run(), /standings page/i);
  const rep = JSON.parse(readFileSync(path.join(cwd, "out", "sunday-funday-league-week-12.json"), "utf8"));
  assert.ok(rep.seasonFacts.mostMoves.moves > 0);
  assert.ok(rep.matchups[0].winner.streak);

  const page = JSON.parse(readFileSync(path.join(dir, "standings-page.json"), "utf8"));
  page.teams["1"].pointsFor += 99;
  writeFileSync(path.join(dir, "standings-page.json"), JSON.stringify(page));
  assert.match(run(), /warning: .*PF/);
});

test("conditional odds: winning the next game helps; clinched and eliminated teams are flagged", () => {
  const sim = simulatePlayoffOdds({
    standings: [S("a", 10, 0, 1500), S("b", 6, 4, 1250), S("c", 5, 5, 1240), S("d", 0, 10, 800)],
    gamesPlayed: 10, remainingWeeks: [11, 12], schedule: { 11: [["b", "c"], ["a", "d"]] },
    rules: { playoffTeams: 2, useDivisions: false, wildCardBy: "points" }, opts: { sims: 6000, seed: 3 },
  });
  const by = Object.fromEntries(sim.rows.map((r) => [r.key, r]));
  assert.equal(by.b.nextOpponentKey, "c");
  assert.ok(by.b.ifWinNextGame > by.b.ifLoseNextGame);
  assert.ok(by.c.ifWinNextGame > by.c.ifLoseNextGame);
  assert.equal(by.a.status, "clinched"); // 10-0 with no real threat is in under every simulated outcome
  assert.equal(by.d.status, "eliminated");
});

test("check-report-data accepts the data JSON and the prompt file, and rejects other files", async () => {
  const { execFileSync, spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, cpSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const cwd = new URL("..", import.meta.url).pathname;
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  execFileSync("node", ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", path.join(dir, "player-points.json")], { cwd });
  for (const f of ["sunday-funday-league-week-12.json", "sunday-funday-league-week-12-prompt.md"]) {
    const out = execFileSync("node", ["scripts/check-report-data.js", path.join(cwd, "out", f)], { cwd }).toString();
    assert.match(out, /Sunday Funday League, Week 12/);
    assert.match(out, /Player-level data: yes/);
    assert.match(out, /Waiver adds/);
  }
  const bad = path.join(dir, "bad.json");
  writeFileSync(bad, JSON.stringify({ hello: "world" }));
  const r = spawnSync("node", ["scripts/check-report-data.js", bad], { cwd });
  assert.equal(r.status, 1);
  assert.match(r.stderr.toString(), /missing/);
});
