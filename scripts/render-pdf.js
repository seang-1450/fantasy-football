// Render the report PDF from the data file and Claude's commentary file.
//   node scripts/render-pdf.js out/<league>-week-N.json --commentary <commentary.json> [--out file.pdf] [--html-only]
// Writes <out>.html next to the PDF (default: the data file's name with .pdf). Tables, numbers and notes come from the
// data file; the commentary file holds only the prose (format: src/render.js). Uses Playwright's Chromium when it is
// installed (cloud sessions have it); otherwise, or with --html-only, it writes the HTML for another HTML-to-PDF tool.
// Text is a sans-serif TrueType font (Helvetica/Arial, or Liberation Sans on Linux) so it embeds cleanly in the PDF.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { buildHtml } from "../src/render.js";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
const dataFile = args[0];
const commentaryFile = flag("commentary");
if (!dataFile || !commentaryFile) {
  console.error("Usage: render-pdf.js <out/league-week-N.json> --commentary <commentary.json> [--out file.pdf] [--html-only]");
  process.exit(1);
}
const report = JSON.parse(readFileSync(path.resolve(dataFile), "utf8"));
const commentary = JSON.parse(readFileSync(path.resolve(commentaryFile), "utf8"));
const pdfPath = path.resolve(flag("out") ?? dataFile.replace(/\.json$/, "") + ".pdf");
const htmlPath = pdfPath.replace(/\.pdf$/, "") + ".html";

const { html, warnings } = buildHtml(report, commentary);
writeFileSync(htmlPath, html);
for (const w of warnings) console.log(`  warning: ${w}`);
console.log(`html: ${path.relative(process.cwd(), htmlPath)}`);
if (args.includes("--html-only")) process.exit(0);

let chromium;
try {
  ({ chromium } = createRequire(path.join(process.cwd(), "x.js"))("playwright"));
} catch {
  console.log("Playwright is not installed here: convert the HTML with another tool (keep Letter size and background colors).");
  process.exit(0);
}
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
await page.pdf({ path: pdfPath, format: "Letter", printBackground: true, margin: { top: "0.55in", bottom: "0.55in", left: "0.6in", right: "0.6in" } });
await browser.close();
console.log(`pdf:  ${path.relative(process.cwd(), pdfPath)}`);
