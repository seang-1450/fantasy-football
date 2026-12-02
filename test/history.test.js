import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addWeek, newHistory, weekOfTimestamp, weeksIn } from "../src/history.js";
import { boomerangs, droppedThrived, findStories, flips, playerLines, trades } from "../src/stories.js";
import { adaptLeagueLoom } from "../src/leagueloom.js";
import { buildReport } from "../src/report.js";

const sec = (iso) => Date.parse(iso) / 1000;
const L = (id, name, position, starter, points) => ({ id, name, position, slot: starter ? position : "BN", starter, points, projected: null });
const team = (name, manager, lineup) => ({ name, manager, points: 0, lineup });
const tx = (key, iso, type, faab, players) => ({ key, type, status: "successful", timestamp: sec(iso), week: weekOfTimestamp(sec(iso)), faab, players });
const P = (id, name, action, extra = {}) => ({ id, name, position: "WR", action, fromTeamKey: null, toTeamKey: null, ...extra });

// A tiny three-week season with one of each story baked in.
const history = {
  version: 1, leagueKey: "L",
  weeks: {
    10: { teams: {
      T1: team("Power Fade", "Bob", [L("ship", "Will Shipley", "RB", true, 3.0)]),
      T3: team("Nacho Cheese", "Joshua", [L("coker", "Jalen Coker", "WR", true, 0.3), L("downs", "Josh Downs", "WR", false, 13.3)]),
      T6: team("17 OUTS", "Zal", [L("stev", "Rhamondre Stevenson", "RB", false, 1.0)]),
    } },
    11: { teams: {
      T2: team("Hammer Time", "Sean", [L("ship", "Will Shipley", "RB", false, 4.6), L("wats", "Deshaun Watson", "QB", false, 0)]),
      T4: team("LFG", "JAY B", [L("wats", "Deshaun Watson", "QB", true, 26.0)]),
      T6: team("17 OUTS", "Zal", [L("stev", "Rhamondre Stevenson", "RB", true, 12.0)]),
    } },
    12: { teams: {
      T1: team("Power Fade", "Bob", [L("ship", "Will Shipley", "RB", false, 4.6)]),
      T3: team("Nacho Cheese", "Joshua", [L("coker", "Jalen Coker", "WR", false, 27.2), L("downs", "Josh Downs", "WR", true, 1.8)]),
      T2: team("Hammer Time", "Sean", [L("wats", "Deshaun Watson", "QB", false, 19.4)]),
      T6: team("17 OUTS", "Zal", [L("stev", "Rhamondre Stevenson", "RB", true, 42.0)]),
    } },
  },
  transactions: [
    tx("drop-ship", "2026-11-12T10:00:00Z", "add/drop", 0, [P("colts", "Colts", "add", { toTeamKey: "T1" }), P("ship", "Will Shipley", "drop", { fromTeamKey: "T1" })]),
    tx("drop-wats", "2026-11-21T21:16:00Z", "add/drop", null, [P("godw", "Chris Godwin Jr.", "add", { toTeamKey: "T4" }), P("wats", "Deshaun Watson", "drop", { fromTeamKey: "T4" })]),
    tx("readd-ship", "2026-11-25T08:54:00Z", "add/drop", 3, [P("ship", "Will Shipley", "add", { toTeamKey: "T1" }), P("dob", "J.K. Dobbins", "drop", { fromTeamKey: "T1" })]),
  ],
};

test("week-of-timestamp matches Yahoo's Tue-Mon weeks", () => {
  assert.equal(weekOfTimestamp(sec("2026-11-25T08:54:00Z")), 12);
  assert.equal(weekOfTimestamp(sec("2026-11-12T10:00:00Z")), 10);
  assert.equal(weekOfTimestamp(sec("2026-11-30T23:00:00Z")), 12); // Monday night still week 12
  assert.equal(weekOfTimestamp(sec("2026-12-01T01:00:00Z")), 13);
});

test("boomerang: a team re-adds a player it dropped", () => {
  const [b] = boomerangs(history, 12);
  assert.equal(b.type, "boomerang");
  assert.equal(b.facts.player, "Will Shipley");
  assert.equal(b.facts.dropWeek, 10);
  assert.equal(b.facts.addWeek, 12);
  assert.equal(b.facts.cost, "$3");
  assert.equal(b.facts.pointsForOthersInBetween, 4.6);
  assert.match(b.summary, /Bob \(Power Fade\) dropped Will Shipley in Week 10 and re-added him in Week 12 \(\$3\)/);
});

test("flip: two players swapped starter/bench and the call was wrong both times", () => {
  const [f] = flips(history, 12);
  assert.equal(f.facts.team, "Nacho Cheese");
  assert.equal(f.facts.regretThen, 13); // benched Downs 13.3 vs started Coker 0.3
  assert.equal(f.facts.regretNow, 25.4); // benched Coker 27.2 vs started Downs 1.8
  assert.match(f.summary, /wrong both times/);
});

test("flip: not reported when only one of the two calls cost points", () => {
  const h = structuredClone(history);
  h.weeks[10].teams.T3.lineup[0].points = 30; // Coker was fine to start in week 10
  assert.deepEqual(flips(h, 12), []);
});

test("droppedThrived: a player cut earlier scored big for someone else", () => {
  const [d] = droppedThrived(history, 12);
  assert.equal(d.facts.player, "Deshaun Watson");
  assert.equal(d.facts.droppedBy, "LFG");
  // Only points for OTHER teams count: LFG's own 26.0 (before they cut him) is excluded, Hammer's 19.4 is the story.
  assert.equal(d.facts.bestWeek.points, 19.4);
  assert.equal(d.facts.bestWeek.week, 12);
  assert.equal(d.facts.now, "Hammer Time");
  assert.equal(d.facts.totalSince, 19.4);
});

test("player lines: last weeks' points for named players only", () => {
  const out = playerLines(history, 12, ["Rhamondre Stevenson", "Nobody"]);
  assert.deepEqual(out["Rhamondre Stevenson"], [
    { week: 10, team: "17 OUTS", points: 1, started: false },
    { week: 11, team: "17 OUTS", points: 12, started: true },
  ]);
  assert.equal(out.Nobody, undefined);
});

test("trades: who is winning, by points as starters since the trade", () => {
  const h = structuredClone(history);
  h.transactions.push(tx("trade1", "2026-11-13T12:00:00Z", "trade", null, [
    P("x", "Alpha", "trade", { fromTeamKey: "T1", toTeamKey: "T4", fromTeam: "Power Fade", toTeam: "LFG" }),
    P("y", "Beta", "trade", { fromTeamKey: "T4", toTeamKey: "T1", fromTeam: "LFG", toTeam: "Power Fade" }),
  ]));
  h.weeks[11].teams.T4.lineup.push(L("x", "Alpha", "WR", true, 20));
  h.weeks[12].teams.T4 = team("LFG", "JAY B", [L("x", "Alpha", "WR", true, 15)]);
  h.weeks[11].teams.T1 = team("Power Fade", "Bob", [L("y", "Beta", "WR", true, 5)]);
  h.weeks[12].teams.T1.lineup.push(L("y", "Beta", "WR", true, 6));
  const [t] = trades(h, 12);
  assert.equal(t.facts.sides[0].team, "LFG");
  assert.equal(t.facts.sides[0].pointsSince, 35);
  assert.equal(t.facts.sides[1].pointsSince, 11);
  assert.equal(trades(history, 12).length, 0); // no trades in the base history
});

test("findStories ranks across types and findings carry their facts", () => {
  const types = findStories(history, 12).map((s) => s.type);
  assert.ok(types.includes("boomerang") && types.includes("flip") && types.includes("droppedThrived"));
});

// ---------- history building and the report ----------
const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const rawFor = () => adaptLeagueLoom({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll("matchups-12.json"),
  future: { 13: ll("matchups-13.json") }, transactions: ll("transactions.json"), playerPoints: ll("player-points.json"),
  config: { lastRegularWeek: 14 },
});

test("addWeek stores lineups with points, merges transactions once, and replaces a re-run week", () => {
  const raw = rawFor();
  const h1 = addWeek(newHistory(raw.leagueKey), raw);
  assert.deepEqual(weeksIn(h1), [12]);
  const teams = Object.values(h1.weeks[12].teams);
  assert.equal(teams.length, 6);
  assert.ok(teams.every((t) => t.lineup.length >= 15 && t.lineup.every((p) => typeof p.points === "number")));
  assert.ok(h1.transactions.length >= 4);
  const h2 = addWeek(h1, raw);
  assert.equal(h2.transactions.length, h1.transactions.length); // no duplicates
  assert.deepEqual(weeksIn(h2), [12]);
  assert.notEqual(h1, h2); // returns a copy, input untouched
});

test("report with a one-week history warns that stories need earlier weeks; without history it says so", () => {
  const raw = rawFor();
  const withOne = buildReport(raw, {}, addWeek(null, raw));
  assert.ok(withOne.warnings.some((w) => /History only has Week 12/.test(w)));
  assert.deepEqual(withOne.history.weeksAvailable, [12]);
  assert.ok(Array.isArray(withOne.stories) && typeof withOne.playerHistory === "object");
  const none = buildReport(raw, {});
  assert.ok(none.warnings.some((w) => /No history file/.test(w)));
});

test("report uses earlier weeks: player callbacks and a story appear once history has them", () => {
  const raw = rawFor();
  const h = addWeek(null, raw);
  // fabricate week 11: the first rostered player on team 1 scored 1.0 on the bench
  const team1 = Object.keys(h.weeks[12].teams)[0];
  const star = h.weeks[12].teams[team1].lineup[0];
  h.weeks[11] = { teams: { [team1]: { name: "x", manager: null, points: 0, lineup: [{ ...star, starter: false, slot: "BN", points: 1 }] } } };
  const r = buildReport(raw, {}, h);
  assert.deepEqual(r.history.weeksAvailable, [11, 12]);
  assert.equal(r.warnings.some((w) => /History only has/.test(w)), false);
  assert.ok(Object.values(r.playerHistory).some((lines) => lines.some((l) => l.week === 11)));
});

test("CLI: writes the history file, accepts it back, backfills a past week with --week --history-only", () => {
  const cwd = new URL("..", import.meta.url).pathname;
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  const hist = path.join(dir, "history.json");
  const base = ["scripts/report-leagueloom.js", dir, "--league", "470.l.100001", "--points", path.join(dir, "player-points.json")];

  const out1 = execFileSync("node", [...base, "--history-out", hist], { cwd }).toString();
  assert.match(out1, /history:.*weeks 12/);
  assert.deepEqual(weeksIn(JSON.parse(readFileSync(hist, "utf8"))), [12]);

  // Treat the same fixture as "week 11" for a backfill: rename the matchups file and record it.
  cpSync(path.join(dir, "matchups-12.json"), path.join(dir, "matchups-11.json"));
  const m11 = JSON.parse(readFileSync(path.join(dir, "matchups-11.json"), "utf8")); m11.week = 11; m11.matchups.forEach((m) => { m.week = 11; });
  writeFileSync(path.join(dir, "matchups-11.json"), JSON.stringify(m11));
  const out2 = execFileSync("node", [...base, "--week", "11", "--history-only", "--history", hist, "--history-out", hist], { cwd }).toString();
  assert.match(out2, /week 11 added to history/);
  assert.deepEqual(weeksIn(JSON.parse(readFileSync(hist, "utf8"))), [11, 12]);

  // Wrong league's history is refused.
  const bad = JSON.parse(readFileSync(hist, "utf8")); bad.leagueKey = "someone.else"; writeFileSync(hist, JSON.stringify(bad));
  assert.throws(() => execFileSync("node", [...base, "--history", hist], { cwd, stdio: "pipe" }));
});
