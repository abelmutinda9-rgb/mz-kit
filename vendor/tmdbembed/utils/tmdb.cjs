// Small replacement for TMDB-Embed-API's utils/tmdb.js using the engine's fetch.
const { getTmdbApiKey } = require("./tmdbKey.cjs");
const cache = new Map();
async function j(path) {
  if (cache.has(path)) return cache.get(path);
  const r = await fetch(`https://api.themoviedb.org/3${path}${path.includes("?") ? "&" : "?"}api_key=${getTmdbApiKey()}`, { timeout: 15000 });
  if (!r.ok) throw new Error("TMDB " + r.status);
  const d = await r.json(); cache.set(path, d); return d;
}
const getDetails = (type, id) => j(`/${type}/${id}`);
const getExternalIds = (type, id) => j(`/${type}/${id}/external_ids`);
async function resolveImdbId(type, id) { try { return (await getExternalIds(type, id)).imdb_id || null; } catch { return null; } }
module.exports = { getDetails, getExternalIds, resolveImdbId };
