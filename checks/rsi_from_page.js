// Runs the page's own rsi() (copied out of site/app.js at run time, not retyped) on data.json; writes rsi_js.json.
const fs = require("fs");
const src = fs.readFileSync("site/app.js", "utf8");
const m = src.match(/function rsi\(closes, n\) \{[\s\S]*?\n  \}\n/);
if (!m) { console.error("rsi() not found in site/app.js"); process.exit(1); }
const rsi = new Function(m[0] + "\nreturn rsi;")();
const data = JSON.parse(fs.readFileSync("site/data.json", "utf8"));
const out = {};
for (const key of ["daily", "month15", "intraday"]) {
  const closes = data[key].map((r) => r[4]);
  out[key] = {};
  for (const n of [7, 14, 21]) out[key][n] = rsi(closes, n);
}
fs.writeFileSync("rsi_js.json", JSON.stringify(out));
console.log("page rsi() computed for", Object.keys(out).join(", "));
