// Offline demo of the Yahoo-API-shaped path: builds the report data file and prompt from the synthetic
// fixtures in fixtures/league-a or league-b (raw Yahoo Fantasy API JSON, read by src/fetch.js).
//   node scripts/report.js --fixture league-a [--week=12]
// Writes out/<league>-week-<N>.json and out/<league>-week-<N>-prompt.md (gitignored).
// There is no live Yahoo API client; the weekly reports use scripts/report-leagueloom.js.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { fetchLeagueRaw } from "../src/fetch.js";
import { buildPrompt, buildReport } from "../src/report.js";
import { fixtureGet } from "../src/fixture-client.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (n) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const fixtureDir = args[args.indexOf("--fixture") + 1];
const weekArg = flag("week");
const template = readFileSync(path.join(root, "prompts", "weekly-report.md"), "utf8");
mkdirSync(path.join(root, "out"), { recursive: true });

if (!args.includes("--fixture") || !fixtureDir) {
  console.error("Usage: report.js --fixture league-a|league-b [--week=N]");
  process.exit(1);
}
const jobs = [{ get: fixtureGet(fixtureDir), key: `461.l.${fixtureDir === "league-a" ? "100001" : "100002"}`, config: {} }];

for (const job of jobs) {
  const raw = await fetchLeagueRaw(job.get, job.key, weekArg ? Number(weekArg) : undefined);
  const report = buildReport(raw, job.config);
  const slug = report.league.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const base = path.join(root, "out", `${slug}-week-${report.week}`);
  writeFileSync(`${base}.json`, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(`${base}-prompt.md`, buildPrompt(template, report));
  console.log(`${report.league.name}, week ${report.week}`);
  console.log(`  data:   ${path.relative(root, base)}.json`);
  console.log(`  prompt: ${path.relative(root, base)}-prompt.md  (paste into Claude)`);
  for (const w of report.warnings) console.log(`  warning: ${w}`);
}
