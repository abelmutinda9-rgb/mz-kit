import { build } from "esbuild";
import { readdirSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const meta = JSON.parse(readFileSync("sources.json", "utf8"));
mkdirSync("dist/plugins", { recursive: true });
const alias = {
  axios: resolve("shims/axios.cjs"),
  "node:crypto": resolve("shims/crypto-global.js"), crypto: resolve("shims/crypto-global.js"),
  "node:vm": resolve("shims/vm.js"), vm: resolve("shims/vm.js"),
  "node:buffer": resolve("shims/buffer-global.js"), buffer: resolve("shims/buffer-global.js"), stream: "stream-browserify", "node:stream": "stream-browserify",
  "node:events": "events", "node:fs": resolve("shims/empty.js"), "node:fs/promises": resolve("shims/empty.js"), "node:path": resolve("shims/empty.js"), "node:url": resolve("shims/empty.js"), "node:util": "util", "node:process": "process",
};
const sha = (s) => createHash("sha256").update(s).digest("hex");
const prev = (() => { try { return JSON.parse(readFileSync("manifest.json", "utf8")); } catch { return null; } })();
const prevById = Object.fromEntries((prev?.plugins || []).map((p) => [p.id, p]));

const libBuild = await build({ entryPoints: ["shims/lib.js"], bundle: true, format: "iife", platform: "browser",
  target: "chrome100", minify: true, write: false, define: { global: "globalThis" }, logLevel: "error",
  alias: { stream: "stream-browserify", events: "events", util: "util" } });
const polyBuild = await build({ entryPoints: ["runtime/polyfills.js"], bundle: true, format: "iife", platform: "neutral", mainFields: ["module", "main"],
  target: "es2020", minify: true, write: false, logLevel: "error" });
const procBanner = "globalThis.process=globalThis.process||{env:{},browser:true,version:'v20.0.0',versions:{},platform:'android',nextTick:(f,...a)=>queueMicrotask(()=>f(...a)),cwd:()=>'/'};var process=globalThis.process;";
const prelude = polyBuild.outputFiles[0].text + "\n" + readFileSync("runtime/prelude.js", "utf8") + "\n" + readFileSync("runtime/extras.js", "utf8") + "\n" + procBanner + "\n" + libBuild.outputFiles[0].text;
writeFileSync("dist/prelude.js", prelude);
console.log("prelude", (prelude.length/1024).toFixed(0)+" KB");
const plugins = [];
for (const m of meta.plugins) {
  const r = await build({
    entryPoints: [`plugins/${m.id}.js`], bundle: true, format: "iife", platform: "browser",
    target: "chrome100", minify: true, write: false, alias,
    define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
    logLevel: "error",
  });
  const code = r.outputFiles[0].text;
  writeFileSync(`dist/plugins/${m.id}.js`, code);
  const h = sha(code);
  const old = prevById[m.id];
  const version = old ? (old.sha256 === h ? old.version : old.version + 1) : 1;
  plugins.push({ ...m, version, sha256: h, file: `plugins/${m.id}.js`, bytes: code.length });
  console.log(m.id, (code.length / 1024).toFixed(0) + " KB", "v" + version);
}
const preludeSha = sha(prelude);
const bundleVersion = (prev?.release || 0) + 1;
const manifest = {
  schema: 2,
  api: 2, // engine API version (MZ.* calls); apps check this before booting
  release: bundleVersion,
  name: "Core",
  updated: new Date().toISOString(),
  minAppBuild: meta.minAppBuild,
  prelude: { file: "prelude.js", sha256: preludeSha, version: prev && prev.prelude?.sha256 === preludeSha ? prev.prelude.version : (prev?.prelude?.version || 0) + 1 },
  race: meta.race,
  config: meta.config,
  plugins,
};
writeFileSync("manifest.json", JSON.stringify(manifest, null, 2));
writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2));
// One-file option: runtime + every plugin, for apps that just want a single script.
const all = [prelude, ...plugins.map((p) => readFileSync(`dist/${p.file}`, "utf8"))].join("\n;\n");
writeFileSync("dist/core.js", all);
manifest.bundle = { file: "core.js", sha256: sha(all), bytes: all.length };
// Same bundle as last time -> keep the release number.
if (prev?.bundle?.sha256 === manifest.bundle.sha256) { manifest.release = prev.release || manifest.release; manifest.updated = prev.updated; }
// Remote kill switches (sources.json "config"): disabled ids, order overrides, revoked releases.
manifest.revoked = meta.revoked || [];
manifest.signature = { alg: "ed25519", file: "manifest.sig", key: readFileSync("signing-public-key.txt", "utf8").trim() };
writeFileSync("manifest.json", JSON.stringify(manifest, null, 2));
writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2));
// Keep the last 5 releases so any of them can be rolled back to.
const rel = `dist/releases/r${manifest.release}`;
mkdirSync(rel, { recursive: true });
writeFileSync(`${rel}/core.js`, all);
writeFileSync(`${rel}/manifest.json`, JSON.stringify(Object.assign({}, manifest, { bundle: Object.assign({}, manifest.bundle, { file: "core.js" }) }), null, 2));
const kept = readdirSync("dist/releases").filter((d) => /^r\d+$/.test(d)).sort((a, b) => +b.slice(1) - +a.slice(1));
kept.slice(5).forEach((d) => rmSync(`dist/releases/${d}`, { recursive: true, force: true }));
console.log("manifest written, release", manifest.release);
