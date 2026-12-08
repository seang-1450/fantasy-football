import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findPointsKey, readEntry } from "../src/points.js";
import { adaptLeagueLoom } from "../src/leagueloom.js";

const DEF = (name, proTeam, id = "470.p.1") => ({ playerId: id, name, position: "DEF", proTeam });

test("defense lookup: nickname, city style, and a city key can only be used once", () => {
  assert.equal(findPointsKey({ Bears: 3 }, DEF("Bears", "CHI")), "Bears");
  assert.equal(findPointsKey({ Chicago: 18 }, DEF("Bears", "CHI")), "Chicago");
  assert.equal(findPointsKey({ "San Francisco": 17 }, DEF("49ers", "SF")), "San Francisco");
  // "New York" can mean the Giants or the Jets: the first to claim it gets it, the other gets nothing
  const claimed = new Set();
  const pts = { "New York": 5 };
  const first = findPointsKey(pts, DEF("Giants", "NYG", "a"), claimed);
  assert.equal(first, "New York");
  claimed.add(first);
  assert.equal(findPointsKey(pts, DEF("Jets", "NYJ", "b"), claimed), undefined);
  // ids and names still win over city style
  assert.equal(findPointsKey({ "100003": 1, Chicago: 9 }, DEF("Bears", "CHI", "470.p.100003")), "100003");
});

test("readEntry: a present entry with no points is a no-reading zero; numbers and objects both work", () => {
  assert.deepEqual(readEntry({ points: null, projected: 0, stats: null }), { points: 0, projected: 0, statLine: null, injury: null, game: null, noReading: true });
  assert.deepEqual(readEntry(12.5), { points: 12.5, projected: null, statLine: null, injury: null, game: null, noReading: false });
  assert.deepEqual(readEntry({ points: 0, stats: null, status: "O", game: "Bye" }), { points: 0, projected: null, statLine: null, injury: "O", game: "Bye", noReading: false });
  assert.equal(readEntry({ points: 0, projected: 3 }).noReading, false); // a real 0 is not a missing reading
  assert.equal(readEntry(null).noReading, true);
});

const ll = (f) => JSON.parse(readFileSync(new URL(`../fixtures/leagueloom-a/${f}`, import.meta.url), "utf8"));
const input = (playerPoints) => ({
  leagueInfo: ll("league-info.json"), standings: ll("standings.json"), matchups: ll("matchups-12.json"),
  future: {}, transactions: ll("transactions.json"), playerPoints, config: { lastRegularWeek: 14 },
});

test("adapter: an entry with null points counts as 0 and is reported; a missing entry stays unknown", () => {
  const pts = ll("player-points.json");
  const [idA, idB] = Object.keys(pts);
  const withNull = { ...pts, [idA]: { points: null, projected: 0, stats: null } };
  const raw = adaptLeagueLoom(input(withNull));
  const find = (id) => Object.values(raw.rosters).flatMap((r) => r.players).find((p) => p.key.endsWith(`.${id.split(".p.")[1] ?? id}`) || p.key === id);
  assert.equal(find(idA).points, 0);
  assert.ok(raw.warnings.some((w) => /1 players had no reading/.test(w)));

  const { [idB]: _drop, ...without } = pts;
  const raw2 = adaptLeagueLoom(input(without));
  assert.equal(find(idB).points === null || Object.values(raw2.rosters).flatMap((r) => r.players).some((p) => p.points === null), true);
  assert.ok(raw2.warnings.some((w) => /No points supplied for 1 players/.test(w)));
});

test("verify-points: no-reading zeros pass when totals agree, and fail when a null hides real points", () => {
  const cwd = new URL("..", import.meta.url).pathname;
  const dir = mkdtempSync(path.join(tmpdir(), "ffl-"));
  cpSync(new URL("../fixtures/leagueloom-a/", import.meta.url), dir, { recursive: true });
  const pts = JSON.parse(readFileSync(path.join(dir, "player-points.json"), "utf8"));
  const m = JSON.parse(readFileSync(path.join(dir, "matchups-12.json"), "utf8"));
  const benchTotals = {};
  for (const t of m.matchups.flatMap((g) => [g.home, g.away])) {
    benchTotals[t.teamName] = Math.round(t.players.filter((p) => !p.starter).reduce((s, p) => s + pts[p.playerId], 0) * 100) / 100;
  }
  const file = path.join(dir, "combined.json");
  const run = () => spawnSync("node", ["scripts/verify-points.js", dir, "--points", file], { cwd });

  // a bench player who really scored 0 and is reported as "no reading": still passes
  const zeroId = Object.keys(pts).find((id) => pts[id] === 0);
  const players = { ...pts };
  if (zeroId) players[zeroId] = { points: null, projected: 0, stats: null };
  writeFileSync(file, JSON.stringify({ players, benchTotals }));
  assert.equal(run().status, 0);

  // a bench player who really scored points but is reported null: bench no longer adds up, so it fails
  const scorerId = m.matchups[0].home.players.find((p) => !p.starter && pts[p.playerId] > 1).playerId;
  writeFileSync(file, JSON.stringify({ players: { ...pts, [scorerId]: { points: null, projected: 0, stats: null } }, benchTotals }));
  const bad = run();
  assert.equal(bad.status, 1);
  assert.match(bad.stdout.toString(), /BAD/);
});

test("Yahoo labels the same defense differently between fetches: both forms resolve to the connector's player", () => {
  // from a real rerun of Buzzards Bay week 10: city style on one fetch, nickname on another
  const pairs = [["Green Bay", "Packers", "GB"], ["Minnesota", "Vikings", "MIN"], ["San Francisco", "49ers", "SF"], ["Tampa Bay", "Buccaneers", "TB"]];
  for (const [city, nick, team] of pairs) {
    const player = DEF(nick, team);
    assert.equal(findPointsKey({ [city]: 5 }, player), city);
    assert.equal(findPointsKey({ [nick]: 5 }, player), nick);
  }
});
