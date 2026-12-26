// Whole-detector comparison (rules + model) on the held-out rows of every source.
// node training/compare.mjs <engine.mjs> <model.json> <test_rows.json>
import { readFileSync } from "fs";
const [e, m, t] = process.argv.slice(2); const E = await import(e); E.useModel(JSON.parse(readFileSync(m, "utf8")));
const MAP = { age: "identity", ethnicity: "identity", gender: "identity", religion: "identity", other_cyberbullying: "harassment", not_cyberbullying: "safe" };
const S = {};
for (const r of JSON.parse(readFileSync(t, "utf8"))) for (const k of [r.source, "label:" + (MAP[r.label] ?? r.label), "ALL"]) {
  const x = (r.res ??= E.analyse(r.text, 0.74)), want = MAP[r.label] ?? r.label, got = x.category.split("_")[0] === "identity" ? "identity" : x.category;
  const s = (S[k] ??= { n: 0, ok: 0, bad: 0, caught: 0, safe: 0, fp: 0 }); s.n++; s.ok += got === want;
  if (want === "safe") { s.safe++; s.fp += x.flagged; } else { s.bad++; s.caught += x.flagged; }
}
const pc = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "-");
console.table(Object.fromEntries(Object.entries(S).map(([k, s]) => [k, { n: s.n, "right category": pc(s.ok, s.n), caught: pc(s.caught, s.bad), "false alarms": pc(s.fp, s.safe) }])));
