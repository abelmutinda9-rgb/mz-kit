// Rolls the live engine back to a kept release: node rollback.mjs r12
// Copies dist/releases/<r>/ over dist/ so every app picks it up on its next
// update check. (Run from the "rollback" workflow; sign.mjs re-signs after.)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const r = process.argv[2];
if (!r || !existsSync(`dist/releases/${r}/manifest.json`)) { console.error("no such release", r); process.exit(1); }
const m = JSON.parse(readFileSync(`dist/releases/${r}/manifest.json`, "utf8"));
writeFileSync("dist/core.js", readFileSync(`dist/releases/${r}/core.js`));
m.rolledBackFrom = JSON.parse(readFileSync("dist/manifest.json", "utf8")).release;
m.updated = new Date().toISOString();
writeFileSync("dist/manifest.json", JSON.stringify(m, null, 2));
writeFileSync("manifest.json", JSON.stringify(m, null, 2));
console.log("rolled back to", r);
