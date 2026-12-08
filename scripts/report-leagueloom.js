// Build the weekly report from LeagueLoom connector output saved as JSON files in a folder.
//   node scripts/report-leagueloom.js <dir> --league 470.l.244399 [--points player-points.json]
// <dir> must contain: league-info.json, standings.json, transactions.json,
//   matchups-<week>.json (report week; include_players=true gives lineups) and matchups-<w>.json for later weeks.
//   Earlier weeks' matchups-<w>.json (1..week-1, players not needed) feed all-play, luck, power rankings, the
//   projection card and the record book; any missing week is named in a warning and those features are skipped.
// History (stories and past-week callbacks): --history <previous history file> reads last run's file; the updated file is
// written to out/<league>-history.json (or --history-out). Keep it and pass it next time. --week N reports on (or, with
// --history-only, just records) week N instead of the latest finished week, which is how past weeks are backfilled.
// Optional: standings-page.json (output of the yahoo-fantasy-standings-json skill), or the older division-records.json ({teamNumber:[W,L,T]}) and standings-extras.json ({teamNumber:{streak,moves}}) from
//   Yahoo's standings page. Optional: player-points.json = { "<playerId>": points } for the report week.
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { adaptLeagueLoom } from "../src/leagueloom.js";
import { addWeek, newHistory, weeksIn } from "../src/history.js";
import { buildPrompt, buildReport } from "../src/report.js";
import { checkStandingsPage, fromStandingsPage } from "../src/standings-page.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dir = path.resolve(args[0] ?? "");
const flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
const leagueKey = flag("league");
const read = (f) => JSON.parse(readFileSync(path.join(dir, f), "utf8"));
if (!args[0] || !leagueKey) {
  console.error("Usage: report-leagueloom.js <dir> --league <leagueKey> [--points file.json]");
  process.exit(1);
}

/** Accepts either a bare { id/name: points } map or the combined { players, benchTotals } output of the
 *  yahoo-fantasy-week-player-json skill. */
function loadPoints(file) {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const wrapped = j.players && typeof j.players === "object";
  return { players: wrapped ? j.players : j, benchTotals: wrapped ? (j.benchTotals ?? {}) : {} };
}

const config = JSON.parse(readFileSync(path.join(root, "config", "leagues.json"), "utf8"))[leagueKey] ?? {};
const weeks = readdirSync(dir).map((f) => f.match(/^matchups-(\d+)\.json$/)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
// The report week is the latest week whose games are final, unless --week says otherwise.
const weekFlag = flag("week") ? Number(flag("week")) : undefined;
const reportWeek = weekFlag ?? weeks.filter((w) => read(`matchups-${w}.json`).matchups?.some((m) => m.final)).at(-1);
if (weekFlag !== undefined && !weeks.includes(weekFlag)) throw new Error(`--week ${weekFlag}: no matchups-${weekFlag}.json in ${dir}`);
if (reportWeek === undefined) throw new Error("No matchups-<week>.json with final games found.");

// Optional standings page data (yahoo-fantasy-standings-json skill): streaks, moves, division records.
const has = (f) => existsSync(path.join(dir, f));
const page = has("standings-page.json") ? read("standings-page.json") : null;
const fromPage = page ? fromStandingsPage(page) : {};
const pageWarnings = page
  ? checkStandingsPage(page, { leagueInfo: read("league-info.json"), standings: read("standings.json"), configDivisions: config.divisions })
  : [];

const future = Object.fromEntries(weeks.filter((w) => w > reportWeek).map((w) => [w, read(`matchups-${w}.json`)]));
// Earlier weeks (matchups-<w>.json, with or without players) feed the season features; missing ones are warned about.
const past = Object.fromEntries(weeks.filter((w) => w < reportWeek).map((w) => [w, read(`matchups-${w}.json`)]));
const pointsFile = flag("points");
const raw = adaptLeagueLoom({
  leagueInfo: read("league-info.json"),
  standings: read("standings.json"),
  matchups: read(`matchups-${reportWeek}.json`),
  future,
  past,
  transactions: read("transactions.json"),
  divisionRecords: has("division-records.json") ? read("division-records.json") : (fromPage.divisionRecords ?? null),
  standingsExtras: has("standings-extras.json") ? read("standings-extras.json") : (fromPage.standingsExtras ?? null),
  playerPoints: pointsFile ? loadPoints(path.resolve(pointsFile)).players : null,
  config,
});

const slug = config.slug ?? (config.name ?? raw.meta.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
mkdirSync(path.join(root, "out"), { recursive: true });

// Add this week to the season history (starting a new file if none was given), and save it.
const historyIn = flag("history");
const previous = historyIn ? JSON.parse(readFileSync(path.resolve(historyIn), "utf8")) : newHistory(raw.leagueKey);
if (previous.leagueKey && previous.leagueKey !== raw.leagueKey) {
  throw new Error(`History file is for ${previous.leagueKey}, not ${raw.leagueKey}.`);
}
const history = addWeek(previous, raw, { week1Start: config.week1Start });
const historyOut = path.resolve(flag("history-out") ?? path.join(root, "out", `${slug}-history.json`));
writeFileSync(historyOut, JSON.stringify(history) + "\n");
const historyNote = `  history: ${path.relative(root, historyOut)}  (weeks ${weeksIn(history).join(", ")}; keep it and pass it with --history next time)`;

if (args.includes("--history-only")) {
  console.log(`${raw.meta.name}, week ${reportWeek} added to history\n${historyNote}`);
  process.exit(0);
}

const report = buildReport(raw, config, history);
report.warnings.push(...pageWarnings);
const base = path.join(root, "out", `${slug}-week-${report.week}`);
writeFileSync(`${base}.json`, JSON.stringify(report, null, 2) + "\n");
// The report spec is prompts/weekly-report.md in the repo; in the installed skill it is references/report-spec.md next to app/.
const specPath = [path.join(root, "prompts", "weekly-report.md"), path.join(root, "..", "references", "report-spec.md")].find(existsSync);
if (!specPath) throw new Error("report spec not found: prompts/weekly-report.md or ../references/report-spec.md");
writeFileSync(`${base}-prompt.md`, buildPrompt(readFileSync(specPath, "utf8"), report));
console.log(`${report.league.name}, week ${report.week}\n  data:   out/${slug}-week-${report.week}.json\n  prompt: out/${slug}-week-${report.week}-prompt.md\n${historyNote}`);
for (const w of report.warnings) console.log(`  warning: ${w}`);
