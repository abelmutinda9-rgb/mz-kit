// Turns a TMDB-Embed-API provider into an mz-kit extract().
const typeOf = (u) => (/\.m3u8|\/hls/i.test(u) ? "hls" : /\.mpd/i.test(u) ? "dash" : "file");
export function adapt(fn) {
  return async function extract(req) {
    const tv = req.kind === "tv";
    const list = await fn(String(req.tmdbId), tv ? "tv" : "movie", tv ? Number(req.season || 1) : null, tv ? Number(req.episode || 1) : null);
    return (list || []).filter((s) => s && s.url).map((s) => ({
      url: s.url, type: s.type || typeOf(s.url), quality: s.quality || "Auto",
      headers: s.headers || {}, subtitles: s.subtitles || [], title: s.title,
    }));
  };
}
