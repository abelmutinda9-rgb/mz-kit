// Runs dist/core.js in Node the same way an app hosts it (native fetch bridge).
import { readFileSync } from "node:fs";
const store = {};
const realFetch = globalThis.fetch;
globalThis.__mzNative = async (name, json) => {
  const p = JSON.parse(json);
  if (name === "mzFetch") {
    try {
      const r = await realFetch(p.url, { method: p.method, headers: p.headers, body: p.body ? Buffer.from(p.body, "base64") : undefined, redirect: p.redirect, signal: AbortSignal.timeout(p.timeoutMs || 15000) });
      const h = {}; r.headers.forEach((v, k) => (h[k] = v));
      return { status: r.status, headers: h, url: r.url, body: Buffer.from(await r.arrayBuffer()).toString("base64") };
    } catch (e) { return { error: String(e.message || e) }; }
  }
  if (name === "mzStorage") { if (p.op === "get") return { value: store[p.key] }; if (p.op === "set") store[p.key] = p.value; else delete store[p.key]; return {}; }
  if (name === "mzLog") return {};
  return { error: "unsupported " + name };
};
(0, eval)(readFileSync(new URL("../dist/core.js", import.meta.url), "utf8"));
MZ.configure(JSON.parse(readFileSync(new URL("../dist/manifest.json", import.meta.url), "utf8")));
export default MZ;
