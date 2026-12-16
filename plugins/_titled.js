import "../shims/globals.js";
import { bestMatch } from "../vendor/mozzai/common.js";
// Wraps a title-search anime source (MOZZAI style: search -> episodes ->
// streams) so it can join the race: MZ.resolve({ kind: "anime", title,
// altTitles, anilistId, episode, dub }).
// Apps can also call the steps directly with MZ.call(id, "search" | "episodes" | "streams", args).
export function registerTitled(id, src) {
  const findAlias = async (req) => {
    // v2 key: older cached aliases could point at the wrong show; entries now expire after 7 days.
    const key = "alias2:" + id + ":" + (req.anilistId || req.title);
    const cached = await MZ.storage.get(key).catch(() => null);
    try { const c = cached && JSON.parse(cached); if (c && c.alias && c.exp > Date.now()) return c.alias; } catch (_) {}
    const titles = [req.title, req.titleEnglish, req.titleRomaji, ...(req.altTitles || [])].filter(Boolean);
    if (src.byAnilist && req.anilistId) return String(req.anilistId);
    for (const t of [...new Set(titles)].slice(0, 3)) {
      const res = await src.search(t).catch(() => []);
      const hit = bestMatch(res, titles, req);
      if (hit) { MZ.storage.set(key, JSON.stringify({ alias: hit.alias, exp: Date.now() + 7 * 86400000 })).catch(() => {}); return hit.alias; }
    }
    return null;
  };
  MZ.register({
    id,
    kinds: ["anime"],
    search: (q) => src.search(q),
    episodes: (alias, opts = {}) => src.episodes(alias, opts),
    streams: (ep, opts = {}) => src.streams(ep, opts),
    async extract(req) {
      if (req.kind !== "anime") return [];
      const alias = await findAlias(req); if (!alias) return [];
      const eps = await src.episodes(alias, { dub: !!req.dub });
      const want = Number(req.episode || 1);
      const ep = eps.find((e) => Number(e.number) === want) || (req.absoluteEpisode && eps.find((e) => Number(e.number) === Number(req.absoluteEpisode)));
      if (!ep) return [];
      const list = await src.streams(ep.id, { dub: !!req.dub, metadata: ep.metadata });
      return list.map((s) => Object.assign({ server: s.server || id }, s));
    },
  });
}
