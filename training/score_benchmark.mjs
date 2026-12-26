// Scores a built engine + model on chat_benchmark.tsv, through the same code the app runs.
// npx esbuild src/lib/engine.ts --bundle --format=esm --outfile=/tmp/engine.mjs
// node training/score_benchmark.mjs /tmp/engine.mjs public/model.json [dev|test|all] [-v]
import { readFileSync } from "fs";
const [eng, model, split = "all", v, file = "chat_benchmark.tsv"] = process.argv.slice(2);
const E = await import(eng); const m = JSON.parse(readFileSync(model, "utf8")); E.useModel(m);
const group = (c) => (c.startsWith("identity") ? "identity" : c);
const by = {}; let n = 0, ok = 0, fp = 0, safe = 0, caught = 0, bad = 0, low = 0;
for (const line of readFileSync(new URL(file, import.meta.url), "utf8").trim().split("\n").slice(1)) {
  const [s, cat, text] = line.split("\t"); if (split !== "all" && s !== split) continue;
  const r = E.analyse(text, m.threshold); const got = group(r.category); n++;
  const b = (by[cat] ??= { n: 0, flagged: 0, right: 0 }); b.n++; b.flagged += r.flagged; b.right += got === cat; ok += got === cat;
  if (cat === "safe") { safe++; fp += r.flagged; } else { bad++; caught += r.flagged; if (["threat","self_harm","grooming"].includes(cat) && r.priority === "Low") low++; }
  if (v && got !== cat) console.log(`${cat} -> ${got} ${r.score.toFixed(2)} ${r.source} | ${text}`);
}
console.table(by); console.log(JSON.stringify({ n, categoryAccuracy: ok / n, harmfulCaught: caught / bad, falseAlarms: fp / safe, dangerousShownLow: low }));
