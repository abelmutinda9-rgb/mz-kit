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
        const r = await host.call("MZ.run", [p.id, { kind: "live", channelId: list[0].id }], 30000).catch(() => null);
        row.links = (r && r.streams && r.streams.length) || 0;
      }
    } else if (p.id === "espn") {
      const sc = v(await host.call("MZ.scores", [], 30000).catch(() => null));
      row = Object.assign(row, { games: Array.isArray(sc) ? sc.length : 0 });
    }
  } catch (e) { row.error = String(e.message || e).slice(0, 200); }
  row.ms = Date.now() - t0;
  row.status = row.playable > 0 || row.channels > 0 || row.games > 0 ? "ok" : (p.needs || []).length ? "needs-" + p.needs.join("+") : "failing";
  rows.push(row); console.log(row.status.padEnd(14), p.id, JSON.stringify(row));
}
mkdirSync("health", { recursive: true });
const histFile = "health/history.json";
const hist = existsSync(histFile) ? JSON.parse(readFileSync(histFile, "utf8")) : [];
hist.push({ at: new Date().toISOString(), ok: rows.filter((r) => r.status === "ok").map((r) => r.id) });
writeFileSync(histFile, JSON.stringify(hist.slice(-30), null, 1));
writeFileSync("health/report.json", JSON.stringify({ at: new Date().toISOString(), release: manifest.release, rows }, null, 2));
const md = ["# Source health", "", `Checked ${new Date().toUTCString()} from a GitHub server (release ${manifest.release}).`, "", "| Source | Kind | Status | Links | Playable | Channels | Time |", "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.id} | ${r.kind || ""} | ${r.status} | ${r.links ?? ""} | ${r.playable ?? ""} | ${r.channels ?? r.games ?? ""} | ${(r.ms / 1000).toFixed(1)}s |`)];
writeFileSync("health/report.md", md.join("\n") + "\n");
host.dispose(); process.exit(0);
