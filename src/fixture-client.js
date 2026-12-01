// A fake Yahoo client that serves fixtures/<dir>/*.json, for tests and offline previews.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function fixtureGet(dir) {
  const read = (file) => {
    const p = path.join(root, "fixtures", dir, file);
    if (!existsSync(p)) throw new Error(`no fixture ${dir}/${file}`);
    return JSON.parse(readFileSync(p, "utf8"));
  };
  return async (p) => {
    let m;
    if ((m = p.match(/scoreboard;week=(\d+)/))) return read(`scoreboard-${m[1]}.json`);
    if ((m = p.match(/^team\/.+\.t\.(\d+)\/roster/))) return read(`roster-${m[1]}.json`);
    if (p.endsWith("/settings")) return read("settings.json");
    if (p.endsWith("/teams")) return read("teams.json");
    if (p.endsWith("/standings")) return read("standings.json");
    if (p.includes("/transactions")) return read("transactions.json");
    return read("league.json");
  };
}
