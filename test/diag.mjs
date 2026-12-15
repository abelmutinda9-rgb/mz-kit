import { createHost } from "./quickjs-host.mjs";
const req = JSON.parse(process.argv[2] || '{"kind":"movie","tmdbId":27205,"title":"Inception","year":2010}');
const ids = (process.argv[3] || "moviebox,vidrock,framex,purstream,vidprime,xpass").split(",");
const mode = process.env.HOST || "qjs";
let call;
if (mode === "node") { const MZ = (await import("./node-host.mjs")).default; call = (fn, args) => fn.split(".").slice(1).reduce((o,k)=>o[k], MZ).apply(MZ, args); }
else { const h = await createHost({ log: !!process.env.LOG }); call = (fn, args, t) => h.call(fn, args, t || 30000); }
await Promise.all(ids.map(async (id) => {
  const t = Date.now(); const r = await call("MZ.run", [id, req], 45000).catch((e) => ({ ok: false, error: e.message })); const ms = Date.now() - t;
  const s = (r.streams || [])[0]; let v = null; if (s) { v = await call("MZ.validate", [s], 15000); }
  console.log(mode, id, ms + "ms", r.ok ? "ok" : "ERR " + String(r.error).slice(0, 160), (r.streams||[]).length, s ? s.type + " " + s.url.slice(0, 70) : "", v ? JSON.stringify(v) : "");
}));
process.exit(0);
