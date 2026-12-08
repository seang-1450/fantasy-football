// Validate and summarize a built report data file, for the "writing only" mode.
//   node scripts/check-report-data.js <out/league-week-N.json | out/league-week-N-prompt.md>
// Accepts the data JSON, or the prompt file that embeds it. Exits 1 if the data is unusable.
import { readFileSync } from "node:fs";
import path from "node:path";

const file = process.argv[2];
if (!file) {
  console.error("Usage: check-report-data.js <report data .json or -prompt.md>");
  process.exit(1);
}
const text = readFileSync(path.resolve(file), "utf8");
let data;
try {
  if (file.endsWith(".md")) {
    const m = /```json\n([\s\S]*?)\n```\s*$/.exec(text.trimEnd() + "\n");
    if (!m) throw new Error("no fenced JSON block found at the end of the prompt file");
    data = JSON.parse(m[1]);
  } else {
    data = JSON.parse(text);
  }
} catch (e) {
  console.error(`Could not read report data: ${e.message}`);
  process.exit(1);
}

const required = ["league", "week", "matchups", "awards", "waivers", "warnings"];
const missing = required.filter((k) => data[k] === undefined);
if (missing.length) {
  console.error(`Not a report data file; missing: ${missing.join(", ")}`);
  process.exit(1);
}

const nulls = Object.entries(data.waivers?.awards ?? {}).filter(([, v]) => !v).map(([k]) => k);
const hasPlayerData = data.awards?.playerOfTheWeek != null;
console.log(`${data.league.name}, Week ${data.week}  (stat corrections through ${data.statCorrectionsThrough ?? "?"})`);
console.log(`Matchups (${data.matchups.length}):`);
for (const m of data.matchups) console.log(`  ${m.headline}`);
console.log(`Player-level data: ${hasPlayerData ? "yes" : "NO (bench stories, perfect lineups, Player/Dud of the Week and waiver points are null)"}`);
console.log(`Playoff picture: ${data.playoffPicture ? `${data.playoffPicture.rows.length} teams` : "none"}`);
if (nulls.length) console.log(`Waiver awards to skip (null): ${nulls.join(", ")}`);
console.log("\nWaiver adds, to spot-check costs against what you know (costs are not covered by the score checks):");
for (const a of data.waivers.allAdds ?? []) {
  console.log(`  ${a.team} | ${a.move} | ${a.cost}${a.weekPoints != null ? ` | ${a.weekPoints} pts (${a.status})` : ""}`);
}
// Season features (files built before they existed have none of these keys).
const season = data.season;
if (season === undefined) {
  console.log("\nSeason features: not in this file (built by an older version): skip All-Play/Luck/Power columns and Around the League.");
} else {
  const missingWeeks = season.missingWeeks ?? [];
  console.log(`\nSeason: weeks ${(season.weeksCovered ?? []).join(", ") || "none"}${missingWeeks.length ? `; MISSING ${missingWeeks.join(", ")} (all-play season, luck, power and record book are null)` : ""}`);
  if (season.powerRankings) console.log(`  Power top 3: ${season.powerRankings.slice(0, 3).map((p) => `${p.rank}. ${p.team} (${p.score})`).join(", ")}`);
  const p = data.projections;
  console.log(`  Projections: ${p ? `favorites ${p.favoritesRecordWeek} this week, ${p.favoritesRecordSeason} season` : "none"}`);
  const rb = data.recordBook;
  const set = rb ? Object.entries(rb).filter(([, v]) => v?.setThisWeek).map(([k, v]) => `${k} (${v.team}, ${v.value})`) : [];
  console.log(`  Records set or tied this week: ${set.join(", ") || "none"}`);
}
const errs = data.lineupErrors;
if (errs === undefined) console.log("\nLineup errors: not in this file (built by an older version).");
else {
  console.log(`\nLineup errors (${errs.length})${errs.length ? ": write awards.lineupError and mention each in its matchup paragraph" : ""}`);
  for (const e of errs) console.log(`  ${e.team}: ${e.player.name} (${e.slot}, ${e.reason}) ${e.result} by ${e.margin}; slot avg ${e.leagueAvgAtSlot}${e.avgStartFlipsResult ? " -> FLIPS RESULT" : ""}${e.benchFix ? `; bench fix ${e.benchFix.name} +${e.benchFix.gain}` : "; no bench fill-in"}`);
}
const nw = data.nextWeek;
console.log(nw ? `Next week: Week ${nw.week}${nw.isFinalRegularWeek ? " (final regular week)" : ""}, ${nw.alive.length} teams alive; write whatsAtStake bullets` : "Next week: none (no What's at Stake section)");
const stories = data.stories ?? [];
console.log(`\nHistory: weeks ${(data.history?.weeksAvailable ?? []).join(", ") || "none"}; ${stories.length} stor${stories.length === 1 ? "y" : "ies"}`);
for (const st of stories.slice(0, 6)) console.log(`  [${st.type}] ${st.summary}`);
console.log(`\nWarnings (${data.warnings.length}):`);
for (const w of data.warnings) console.log(`  - ${w}`);
