// Converts public/model.json into a compact binary model for the Android app:
// magic "SWM1", int nClasses, nClasses x (utf string), float[nClasses] intercepts, float threshold,
// int nTerms, nTerms x (utf term, float idf, float[nClasses] coefficients). Big-endian (Java DataInputStream).
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { dirname } from "path";
const [src = "public/model.json", out = "android/app/src/main/assets/model.bin"] = process.argv.slice(2);
const m = JSON.parse(readFileSync(src, "utf8"));
const terms = Object.entries(m.vocabulary).sort((a, b) => a[1] - b[1]);
const K = m.classes.length;
const chunks = [];
const buf = (n) => { const b = Buffer.alloc(n); chunks.push(b); return b; };
const utf = (s) => { const d = Buffer.from(s, "utf8"); const b = buf(2); b.writeUInt16BE(d.length); chunks.push(d); };
const int = (v) => buf(4).writeInt32BE(v);
const flt = (v) => buf(4).writeFloatBE(v);
chunks.push(Buffer.from("SWM1"));
int(K); m.classes.forEach(utf); m.intercepts.forEach(flt); flt(m.threshold ?? 0.74);
int(terms.length);
for (const [t, j] of terms) { utf(t); flt(m.idf[j]); for (let k = 0; k < K; k++) flt(m.coefficients[k][j]); }
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat(chunks));
console.log(`model.bin: ${terms.length} terms, ${K} classes -> ${out}`);
