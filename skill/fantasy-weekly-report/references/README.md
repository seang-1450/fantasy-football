# Where the skill's reference files come from

`SKILL.md` points to files under `references/` (and `app/`) that are not all stored in this folder.
`npm run build:skill` (`scripts/build-skill.js`) assembles them into `dist/fantasy-weekly-report.skill`:

| In the built skill | Source in the repo |
|---|---|
| `SKILL.md` | `skill/fantasy-weekly-report/SKILL.md` |
| `references/report-spec.md` | `prompts/weekly-report.md` |
| `references/chrome-capture.md` | `prompts/chrome-capture.md` |
| `references/data-formats.md` | `skill/fantasy-weekly-report/references/data-formats.md` (this folder) |
| `app/src/`, `app/scripts/`, `app/config/` | `src/`, `scripts/`, `config/` (the files listed in the build script) |
| `app/prompts/weekly-report.md` | `prompts/weekly-report.md` (a second copy, read by `report-leagueloom.js`) |
| `app/examples/leagueloom-a/` | `fixtures/leagueloom-a/` |

So to change the report's layout, sections or voice, edit `prompts/weekly-report.md`: it is the single source for
both the repo flow and the skill. If `report-spec.md` is edited in claude.ai, sync it back into
`prompts/weekly-report.md`. After any change, rebuild and re-upload the skill.

This README is not copied into the built skill.
