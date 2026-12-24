// Daily source check: runs every source inside QuickJS (the same way a phone
// app hosts the engine) and writes health/report.json + health/report.md.
// Results come from a GitHub data-centre machine; a source failing here may
// still work on phones, so this report never disables anything by itself.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createHost } from "./quickjs-host.mjs";
const CASES = {
  movie: { kind: "movie", tmdbId: 27205, imdbId: "tt1375666", title: "Inception", year: 2010, runtime: 148 },
  tv: { kind: "tv", tmdbId: 1396, imdbId: "tt0903747", title: "Breaking Bad", year: 2008, season: 1, episode: 1 },
  anime: { kind: "anime", anilistId: 154587, title: "Frieren: Beyond Journey's End", altTitles: ["Sousou no Frieren"], episode: 1 },
};
const v = (r) => (r && r.value !== undefined ? r.value : r);
const host = await createHost();
const manifest = JSON.parse(readFileSync(new URL("../dist/manifest.json", import.meta.url), "utf8"));
const rows = [];
for (const p of manifest.plugins) {
  const kinds = p.kinds || [];
  const kind = kinds.find((k) => CASES[k]);
  const t0 = Date.now(); let row = { id: p.id, kind: kind || kinds[0], needs: p.needs || [] };
  try {
    if (kind) {
      const r = await host.call("MZ.run", [p.id, CASES[kind]], 45000).catch((e) => ({ ok: false, error: e.message }));
      const streams = (r && r.streams) || [];
      const checks = await Promise.all(streams.slice(0, 3).map((s) => host.call("MZ.validate", [s], 15000).catch(() => null)));
      row = Object.assign(row, { links: streams.length, playable: checks.filter((c) => c && v(c) && v(c).ok).length, error: r && r.error ? String(r.error).slice(0, 200) : null });
    } else if (kinds.includes("live")) {
      const list = v(await host.call("MZ.call", [p.id, "channels", []], 60000).catch(() => null));
      row = Object.assign(row, { channels: Array.isArray(list) ? list.length : 0 });
      if (Array.isArray(list) && list.length && !(p.needs || []).includes("browser")) {
        // Five channels spread across the list, not just the first, so dead channels show up.
        const n = Math.min(5, list.length);
        const pick = Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]);
        const res = await Promise.all(pick.map((c) => host.call("MZ.run", [p.id, { kind: "live", channelId: c.id }], 30000).catch(() => null)));
        const counts = res.map((r) => (r && r.streams && r.streams.length) || 0);
        row.links = counts.reduce((a, x) => a + x, 0);
        row.tested = n; row.working = counts.filter((x) => x > 0).length;
        row.dead = pick.filter((_, i) => !counts[i]).map((c) => c.name || c.id).slice(0, 5);
      }
    } else if (p.id === "espn") {
      const sc = v(await host.call("MZ.scores", [], 30000).catch(() => null));
      row = Object.assign(row, { games: Array.isArray(sc) ? sc.length : 0 });
    }
  } catch (e) { row.error = String(e.message || e).slice(0, 200); }
  row.ms = Date.now() - t0;
  row.status = row.tested && !row.working ? "no-streams" : row.playable > 0 || row.channels > 0 || row.games > 0 ? (row.tested && row.working < row.tested ? "partly" : "ok") : (p.needs || []).length ? "needs-" + p.needs.join("+") : "failing";
  rows.push(row); console.log(row.status.padEnd(14), p.id, JSON.stringify(row));
}
mkdirSync("health", { recursive: true });
// Which domain each moving source worked on (or that all its domains failed).
const domains = v(await host.call("MZ.domainStatus", [], 5000).catch(() => null)) || {};
// Ready-made channel list for phones that have nothing saved yet (config.channelSnapshot).
try {
  const snap = v(await host.call("MZ._i.loadChannels", [true], 180000));
  if (Array.isArray(snap) && snap.length > 500) {
    // Small starter list for first launch: the 3,000 channels with the most sources, with only
    // what playing needs. The full list replaces it in the background a few seconds later.
    const slim = snap.slice(0, 3000).map((c) => ({ ...c, sources: (c.sources || []).map(({ source, channelId, language }) => (language ? { source, channelId, language } : { source, channelId })) }));
    writeFileSync("health/channels.json", JSON.stringify({ at: new Date().toISOString(), list: slim }));
  }
  console.log("channel snapshot", Array.isArray(snap) ? snap.length : 0);
} catch (e) { console.log("channel snapshot failed", e.message); }
const histFile = "health/history.json";
const hist = existsSync(histFile) ? JSON.parse(readFileSync(histFile, "utf8")) : [];
hist.push({ at: new Date().toISOString(), ok: rows.filter((r) => r.status === "ok" || r.status === "partly").map((r) => r.id) });
writeFileSync(histFile, JSON.stringify(hist.slice(-30), null, 1));
writeFileSync("health/report.json", JSON.stringify({ at: new Date().toISOString(), release: manifest.release, domains, rows }, null, 2));
const md = ["# Source health", "", `Checked ${new Date().toUTCString()} from a GitHub server (release ${manifest.release}).`, "", "| Source | Kind | Status | Links | Playable | Channels | Live checked | Time |", "|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.id} | ${r.kind || ""} | ${r.status} | ${r.links ?? ""} | ${r.playable ?? ""} | ${r.channels ?? r.games ?? ""} | ${r.tested ? r.working + "/" + r.tested : ""} | ${(r.ms / 1000).toFixed(1)}s |`),
  "", "## Domains", "", ...Object.entries(domains).map(([id, d]) => `- ${id}: ${d.base || "ALL FAILED " + (d.errors || []).join("; ")}`)];
writeFileSync("health/report.md", md.join("\n") + "\n");
host.dispose(); process.exit(0);
