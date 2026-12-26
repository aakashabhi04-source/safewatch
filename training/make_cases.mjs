// Writes what the parent app's engine says about every benchmark message, for the Android parity test.
// node training/make_cases.mjs <engine.mjs>   (run after every change to the engine or the model)
import { readFileSync, writeFileSync } from "fs";
const E = await import(process.argv[2]); const at = (p) => new URL(p, import.meta.url);
E.useModel(JSON.parse(readFileSync(at("../public/model.json"), "utf8")));
const texts = ["chat_benchmark.tsv", "chat_final.tsv", "tanglish_benchmark.tsv"].flatMap((f) => readFileSync(at(f), "utf8").trim().split("\n").slice(1).map((l) => l.split("\t")[2]));
texts.push("your OTP is 482913", "kal school aana", "school", "madarchod", "you are a waste of space", "go back to your country", "I'll kill you if you're late lol");
const rows = texts.map((text) => { const r = E.analyse(text); return { text, category: r.category, priority: r.priority, source: r.source, score: +r.score.toFixed(5) }; });
writeFileSync(at("../android/engine/src/test/resources/chat_cases.json"), JSON.stringify(rows, null, 0).replaceAll("},{", "},\n{") + "\n");
console.log(rows.length, "cases");
