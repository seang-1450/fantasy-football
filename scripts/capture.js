// Saves RAW Yahoo responses for each league into captures/<league>/*.json
// (gitignored) so parsers and fixtures can be built from real data.
// Usage: node --env-file=.env scripts/capture.js nfl.l.234519 [nfl.l.244399 ...] [--week=12]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { yahooGet } from "./pipedream.js";
import { parseLeagueMeta } from "../src/parse.js";

const args = process.argv.slice(2);
const weekArg = args.find((a) => a.startsWith("--week="));
const leagues = args.filter((a) => !a.startsWith("--"));
if (!leagues.length) {
  console.error("Usage: capture.js <leagueKey> [...leagueKey] [--week=N]   e.g. nfl.l.234519");
  process.exit(1);
}

// Remove personal identifiers before anything is written to disk.
const SCRUB = new Set(["email", "guid", "image_url", "felo_tier", "manager_id"]);
const scrub = (n) =>
  Array.isArray(n)
    ? n.map(scrub)
    : n && typeof n === "object"
      ? Object.fromEntries(Object.entries(n).filter(([k]) => !SCRUB.has(k)).map(([k, v]) => [k, scrub(v)]))
      : n;

const get = yahooGet();
const save = async (dir, name, p) => {
  try {
    const data = scrub(await get(p));
    writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(data, null, 2) + "\n");
    console.log("  ok  ", name);
    return data;
  } catch (err) {
    writeFileSync(path.join(dir, `${name}.error.txt`), String(err?.message ?? err) + "\n");
    console.log("  FAIL", name, "-", String(err?.message ?? err).slice(0, 120));
  }
};

for (const key of leagues) {
  const dir = path.join("captures", key);
  mkdirSync(dir, { recursive: true });
  console.log(key);
  const league = await save(dir, "league", `league/${key}`);
  const meta = league ? parseLeagueMeta(league) : {};
  const week = weekArg ? Number(weekArg.split("=")[1]) : Math.max((meta.currentWeek || 2) - 1, 1);
  const lk = meta.key || key;
  console.log(` week ${week}, resolved key ${lk}`);
  await save(dir, "settings", `league/${key}/settings`);
  await save(dir, "teams", `league/${key}/teams`);
  await save(dir, "standings", `league/${key}/standings`);
  await save(dir, "scoreboard-this-week", `league/${key}/scoreboard;week=${week}`);
  await save(dir, "scoreboard-next-week", `league/${key}/scoreboard;week=${week + 1}`);
  await save(dir, "transactions", `league/${key}/transactions;count=50`);
  for (let id = 1; id <= (meta.numTeams || 0); id++) {
    await save(dir, `roster-team-${id}`, `team/${lk}.t.${id}/roster;week=${week}/players/stats`);
  }
}
console.log("\nDone. Files are in ./captures (not committed).");
