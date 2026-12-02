// Consistency check for a player-points file before it is used in a report.
//   node scripts/verify-points.js <dir> --points player-points.json [--bench bench-totals.json]
// <dir> has matchups-<week>.json (with lineups). Checks the latest final week, or --week N (for backfilled weeks). Checks, per team: starters' points vs the
// official score; bench points vs the page's bench total (if given); players with no points;
// and points entries that match nobody.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dir = path.resolve(args[0]);
const flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
// --points may be a bare { id/name: points } map or the combined { players, benchTotals } output of the
// yahoo-fantasy-week-player-json skill (then its benchTotals are checked unless --bench says otherwise).
const rawPoints = JSON.parse(readFileSync(path.resolve(flag("points")), "utf8"));
const wrapped = rawPoints.players && typeof rawPoints.players === "object";
const points = wrapped ? rawPoints.players : rawPoints;
const bench = flag("bench")
  ? JSON.parse(readFileSync(path.resolve(flag("bench")), "utf8"))
  : wrapped ? (rawPoints.benchTotals ?? {}) : {};
const weekFlag = flag("week") ? Number(flag("week")) : undefined;
const week = weekFlag ?? Math.max(...readdirSync(dir).map((f) => f.match(/^matchups-(\d+)\.json$/)?.[1]).filter(Boolean).map(Number).filter((w) => {
  return JSON.parse(readFileSync(path.join(dir, `matchups-${w}.json`), "utf8")).matchups.some((m) => m.final);
}));
const m = JSON.parse(readFileSync(path.join(dir, `matchups-${week}.json`), "utf8"));

const r2 = (n) => Math.round(n * 100) / 100;
const used = new Set();
const get = (p) => {
  const k = [p.playerId, p.playerId.split(".p.")[1], p.name].find((key) => points[key] !== undefined);
  if (k !== undefined) used.add(k);
  const e = k === undefined ? undefined : points[k];
  return e === undefined ? null : typeof e === "object" ? e.points : e;
};
let bad = 0;
console.log(`Week ${week}`);
for (const game of m.matchups) {
  for (const t of [game.home, game.away]) {
    const ps = t.players ?? [];
    const missing = ps.filter((p) => get(p) === null).map((p) => p.name);
    const sum = (list) => r2(list.reduce((s, p) => s + (get(p) ?? 0), 0));
    const starters = sum(ps.filter((p) => p.starter));
    const benchSum = sum(ps.filter((p) => !p.starter));
    const okS = Math.abs(starters - t.points) < 0.005;
    const wantBench = bench[t.teamName];
    const okB = wantBench === undefined ? null : Math.abs(benchSum - wantBench) < 0.005;
    if (!okS || okB === false || missing.length) bad++;
    console.log(
      `${okS ? "OK " : "BAD"} starters ${String(starters).padEnd(7)} vs official ${String(t.points).padEnd(7)}| ` +
      `bench ${String(benchSum).padEnd(6)} ${okB === null ? "(no page total)" : okB ? "OK" : `BAD (page says ${wantBench})`} | ` +
      `${t.teamName}${missing.length ? ` | NO POINTS: ${missing.join(", ")}` : ""}`,
    );
  }
}
const unused = Object.keys(points).filter((k) => !used.has(k));
console.log(unused.length ? `\nEntries that match no player: ${unused.join(", ")}` : "\nEvery points entry matched a rostered player.");
console.log(bad ? `\n${bad} team(s) need attention.` : "\nAll checks passed.");
process.exit(bad ? 1 : 0);
