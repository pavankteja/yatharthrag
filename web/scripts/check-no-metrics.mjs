// Fails if web/src contains numeric literals that look like metric values (0.87, 97%, 31/32).
// Metrics must come from the API (eval/results/*.json), never from the frontend source.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const PATTERNS = [
  { re: /(?<![\w.])0\.\d{2,}(?!\d*px)/g, why: "decimal that looks like a rate/score" },
  { re: /(?<![\w.#-])(?!100%|0%)\d+(\.\d+)?\s?%/g, why: "percentage literal" },
  { re: /(?<![\w./])\d+\/\d+(?![\w./])/g, why: "count ratio such as 31/32" },
];
const isTest = (p) => /\.test\.(t|j)sx?$/.test(p) || /__tests__/.test(p);
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(t|j)sx?$/.test(p) && !isTest(p)) files.push(p);
  }
})(root);

const hits = [];
for (const f of files) {
  readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
    if (/check:no-metrics-ignore/.test(line)) return;
    for (const { re, why } of PATTERNS) {
      for (const m of line.matchAll(re)) hits.push(`${relative(root, f)}:${i + 1}: "${m[0]}" (${why})  ${line.trim()}`);
    }
  });
}
if (hits.length) {
  console.error(`check:no-metrics FAILED: ${hits.length} metric-like literal(s) in web/src\n` + hits.join("\n"));
  process.exit(1);
}
console.log(`check:no-metrics OK: ${files.length} source files scanned, no metric-like literals`);
