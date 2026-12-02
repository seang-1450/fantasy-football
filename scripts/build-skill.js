// Build the claude.ai skill folder: skill/<name>/ (SKILL.md + references) plus a bundled copy of
// the report code under app/, then zip it. Usage: npm run build:skill
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const name = "fantasy-weekly-report";
const out = path.join(root, "dist", name);
rmSync(path.join(root, "dist"), { recursive: true, force: true });
mkdirSync(path.join(out, "references"), { recursive: true });

const cp = (from, to) => cpSync(path.join(root, from), path.join(out, to), { recursive: true });
cp(`skill/${name}/SKILL.md`, "SKILL.md");
cp(`skill/${name}/references/data-formats.md`, "references/data-formats.md");
cp("prompts/weekly-report.md", "references/report-spec.md"); // single source of truth
cp("prompts/chrome-capture.md", "references/chrome-capture.md");

for (const f of ["analysis", "lineup", "playoffs", "report", "leagueloom", "standings-page", "history", "stories", "points"]) cp(`src/${f}.js`, `app/src/${f}.js`);
for (const f of ["report-leagueloom", "verify-points", "check-report-data"]) cp(`scripts/${f}.js`, `app/scripts/${f}.js`);
cp("config/leagues.json", "app/config/leagues.json");
cp("prompts/weekly-report.md", "app/prompts/weekly-report.md");
cp("fixtures/leagueloom-a", "app/examples/leagueloom-a");
writeFileSync(path.join(out, "app", "package.json"), '{ "type": "module", "private": true }\n');


// Fail the build if any bundled file imports a module that was not copied (a missing file only shows up when the
// skill is run, in somebody's chat).
import { readFileSync as readF, statSync } from "node:fs";
import { dirname } from "node:path";
function* jsFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* jsFiles(p);
    else if (p.endsWith(".js")) yield p;
  }
}
for (const file of jsFiles(path.join(out, "app"))) {
  for (const m of readF(file, "utf8").matchAll(/(?:import|from)\s*(?:[^"']*?\s)?["'](\.{1,2}\/[^"']+)["']/g)) {
    const target = path.resolve(dirname(file), m[1]);
    try { statSync(target); } catch { throw new Error(`Bundled ${path.relative(out, file)} imports ${m[1]}, which was not copied into the skill`); }
  }
}

// A second, standalone skill (no bundled code): the standings page reader.
const second = "yahoo-fantasy-standings-json";
mkdirSync(path.join(root, "dist", second), { recursive: true });
cpSync(path.join(root, "skill", second, "SKILL.md"), path.join(root, "dist", second, "SKILL.md"));

const zip = path.join(root, "dist", `${name}.skill`);
execFileSync("python3", ["-c",
  "import zipfile,os,sys\nsrc,dst,name=sys.argv[1:4]\nz=zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED)\n" +
  "for d,_,fs in os.walk(src):\n  for f in fs:\n    p=os.path.join(d,f); z.write(p,os.path.join(name,os.path.relpath(p,src)))\nz.close()",
  out, zip, name]);
execFileSync("python3", ["-c",
  "import zipfile,os,sys\nsrc,dst,name=sys.argv[1:4]\nz=zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED)\n" +
  "for d,_,fs in os.walk(src):\n  for f in fs:\n    p=os.path.join(d,f); z.write(p,os.path.join(name,os.path.relpath(p,src)))\nz.close()",
  path.join(root, "dist", second), path.join(root, "dist", `${second}.skill`), second]);
console.log(`Built dist/${name}.skill and dist/${second}.skill`);
