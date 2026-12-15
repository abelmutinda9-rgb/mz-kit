import { createHost } from "./quickjs-host.mjs";
const h = await createHost({ log: !!process.env.LOG });
console.log(JSON.stringify(await h.call("MZ.info")).slice(0, 1500));
const t=Date.now();
const r = await h.call("MZ.resolve", [{ kind: "movie", tmdbId: 27205, title: "Inception", year: 2010 }], 90000);
console.log("resolve", Date.now()-t, "ms", r.__error || "", (r.streams||[]).map(s => s.source+":"+s.type+":"+s.check+":"+s.ms).join(" | "));
const st = await h.call("MZ.stats"); console.log(JSON.stringify(st));
h.dispose(); process.exit(0);
