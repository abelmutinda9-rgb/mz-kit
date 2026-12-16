// Replaces TMDB-Embed-API's utils/tmdb.js without any TMDB key: title, year and
// IMDb id come from the request the app sent (MZ.knownMeta, usually filled by
// MZ.catalog), falling back to Cinemeta when only an IMDb id is known.
async function getDetails(type, id) {
  const k = globalThis.MZ && MZ.knownMeta ? MZ.knownMeta(type, id) : null;
  if (k) return k;
  throw new Error("no title for " + type + " " + id + " (send title/year/imdbId with the request)");
}
async function getExternalIds(type, id) { const d = await getDetails(type, id); return { imdb_id: d.imdb_id || null }; }
async function resolveImdbId(type, id) { try { return (await getExternalIds(type, id)).imdb_id || null; } catch { return null; } }
module.exports = { getDetails, getExternalIds, resolveImdbId };
