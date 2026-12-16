# mz-kit engine API (v2)

The engine is one JavaScript file (`dist/core.js`) plus a signed manifest. Your app downloads it, checks it, and runs it locally (QuickJS, a hidden WebView or Node). Every request goes out from the user's own phone and network. No server is involved.

## Files

| File | What it is |
|---|---|
| `dist/manifest.json` | Release number, API version, plugin list with SHA-256 hashes, race settings and remote config |
| `dist/manifest.sig` | Base64 Ed25519 signature over the exact bytes of `manifest.json` |
| `dist/core.js` | Runtime and every source in one script (hash: `manifest.bundle.sha256`) |
| `dist/prelude.js`, `dist/plugins/*.js` | The same code split up, for hosts that load sources one by one |
| `dist/releases/rN/` | The last 5 releases, kept for rollback |
| `signing-public-key.txt` | Public key: `2v0VdYTXJjBwAorX8+/bbdiUCKZ9eb14q+aGNmcY2Tw=` |

Update check: fetch the manifest and the signature, verify the signature, refuse `api` higher than your host supports, download `core.js` only when `bundle.sha256` changed, verify the hash, then cache it. Keep the last good copy if any step fails.

## Booting

```js
// host provides: fetch-like bridge, MZ.storage (get/set/remove), timers
MZ.configure(manifest, { wasm: false, browser: true });   // tell the engine what the host can do
```

Sources with `needs: ["wasm"]` (VidLink, VidZee, AutoEmbed, VidSrc) or `needs: ["browser"]` (PPV) only run when the host says it can. `MZ.info()` shows which sources are usable.

## Movies, TV, anime

```js
await MZ.resolve({ kind: "movie", tmdbId: 27205, title: "Inception", year: 2010 })
await MZ.resolve({ kind: "tv", tmdbId: 1396, season: 1, episode: 1 })
await MZ.resolve({ kind: "anime", anilistId: 154587, title: "Frieren", altTitles: ["Sousou no Frieren"], episode: 1, dub: false })
// -> { ok, streams: [{ source, url, type: "hls"|"file"|"dash", quality, headers, subtitles, ... }] }  best first, already checked

const { stream, session } = await MZ.resolveFirst(req)   // returns on the first checked link
MZ.backups(session)                                       // links found since then, for silent fallback
MZ.prefetch([req, nextEpisodeReq])                        // warm the cache before Play
```

Always send `stream.headers` with every playlist, segment and key request.

## Live TV

```js
await MZ.channels({ category: "kids", country: "KE", q: "nick", adult: false })
await MZ.channelFilters()           // categories and countries with counts
await MZ.resolveChannel(channel)    // races every source carrying that channel
```

Sources: MovieBox Live, DaddyLive, HUHU, StreamSports99, PPV, Vavoo, Freeshot, HTSport, TVizle. Channels with the same name are merged, and `channel.sources` lists the backups. Adult channels are hidden unless `adult: true`.

Live streams may carry `live: { unwrap: true }` (segments disguised as images: strip the fake header before decoding) and `live: { refresh: true }` (re-resolve when the playlist expires).

## Sports

```js
const { live, upcoming, leagues } = await MZ.sports()   // merged from all live sources, ESPN scores attached
await MZ.resolveMatch(match, { first: true })
await MZ.scores()                                        // ESPN scoreboards only
```

## Calling a source directly

```js
await MZ.call("anikoto", "search", ["frieren"])
await MZ.call("anikoto", "episodes", [alias, { dub: false }])
await MZ.call("anikoto", "streams", [episodeId, { metadata }])
await MZ.run("vidrock", req)
```

## Learning and switches

- `MZ.report(source, "played" | "broken", url)` tells the engine what actually played. Sources that work on this phone move up.
- `MZ.stats()` returns per-source counts. MovieBox also counts `notes.clip` and `notes.full`, showing whether this network gets the 23-second notice clip or the real file.
- `MZ.setSourceEnabled(id, false | true | null)` sets a per-user switch.
- Remote settings live in `sources.json` `config`: `disabled: [ids]`, `priority: { id: n }` and `race: { ... }`. They reach every app with the next manifest.

## Rollback

Run the **rollback** workflow with a release such as `r3`. It copies that release back to `dist/` and re-signs it. Apps pick it up on their next update check.

## Android

Use the `android-vX` release AAR (`dev.mzkit.MzKit`). It needs OkHttp, Coroutines, Media3 (exoplayer, hls, dash, datasource-okhttp) and `net.i2p.crypto:eddsa`:

```kotlin
val mz = MzKit.get(context); mz.start()
val first = mz.resolveFirst(MzRequest(kind = "movie", tmdbId = "27205", title = "Inception"))
val ep = mz.resolve(MzRequest(kind = "anime", anilistId = "154587", title = "Frieren", episode = 1, extra = mapOf("dub" to false)))
val kids = mz.channels(category = "kids", country = "KE")
val sports = mz.sports()
```

## Daily health

`.github/workflows/health.yml` runs every source each day from a GitHub server and writes `health/report.md`. A source failing there may still work on phones, so the report never switches anything off by itself.

## EasyProxy sources (merged)

Three plugins came from EasyProxy (MIT). The EasyProxy server itself lives in `server/` — see `server/MERGED.md`.

- `vixsrc` — movies and TV by TMDB id, like the other movie sources.
- `vavoo` — live TV. `MZ.call("vavoo", "channels", [])` returns `[{ id, name, group, logo, tvg }]`; play with `MZ.run("vavoo", { kind: "live", channelId })`.
- `hosts` — turns a file-host embed link into a playable link.
  - `MZ.call("hosts", "resolve", [url, hostHint?])` -> streams
  - `MZ.call("hosts", "detect", [url])` -> host id or null
  - `MZ.call("hosts", "list", [])` -> supported host ids
  - `MZ.call("hosts", "proxy", [url, headers, { mpd, clearkey }])` -> a link through your EasyProxy server (null when none is set)

Optional server: pass `easyproxy: { url, password }` in the host object of `MZ.configure`, or set `config.easyproxy` in `sources.json`. Sources fall back to it when Cloudflare, Turnstile or DRM blocks the phone.

## TMDB-Embed-API sources

`castletv`, `netmirror`, `dahmermovies` and `streamflix` come from Inside4ndroid/TMDB-Embed-API (MIT, see `vendor/tmdbembed/LICENSE.md`). Their code is kept as-is under `vendor/tmdbembed/providers/`; `shims/axios.cjs` and `vendor/tmdbembed/utils/` stand in for the Node libraries they expect.

## Locked (DRM) streams

A stream can carry `drm`. The engine never unlocks Widevine itself; the app's player hands it to the phone's own Widevine:

```js
{ url, type: "dash", headers, drm: { scheme: "widevine", licenseUrl, headers } }   // phone's Widevine asks licenseUrl
{ url, type: "dash", headers, drm: { scheme: "clearkey", keys: { kidHex: keyHex } } } // played locally
```

`MzPlayer.mediaSource()` in the Android kit does both (Media3 DASH + DRM). Sources using it: RaiPlay and Mediaset (Italy only), through `hosts`.

## More live TV (from EasyProxy, on the phone)

- `freeshot` — about 320 channels from freeshot.live / WideIPTV, many countries.
- `htsport` — about 30 Italian sports channels; resolves Matchora, Freeshot and direct links inside.
- `tvizle` — about 100 Turkish channels (most only play from Turkey).
- `hosts` also resolves `freeshot.live`, `wideiptv.top`, `matchora.*`, `htsport.*`, `tvizle.*`, `raiplay.it` and `mediasetinfinity.mediaset.it` links.

## Black screens, logos and language (live TV)

- **Hidden video.** Some live sources (Matchora/HTSport, DaddyLive, PPV) send each video piece disguised as a PNG or WebP image. For live channels the engine now opens one real video piece while checking a link: dead pieces are dropped, and disguised ones get `live: { unwrap: true }`. `MzPlayer` then pulls the video out of the image (`Unwrap` in `MzPlayer.kt`, same methods as EasyProxy's server). An app using its own player must do the same, or it shows a black screen.
- **Logos.** Channels whose source sends no logo get one from `dist/logos.json`, built from the public-domain iptv-org database by `tools/logos.mjs` on every build. The engine downloads it about once a week and keeps only the matches. Override the address with `config.logosUrl`.
- **Language.** Every channel has `language` (from its country, e.g. `en`, `de`, `ar`, or null). `MZ.channels({ language: "en" })` keeps only English channels; `prefer` (default `"en"`, or `config.language`) lists those first, also in search. `MZ.channelFilters()` returns counts per language. `MzPlayer.play(..., languages = listOf("en"))` picks English audio and subtitles when a stream has several.

## Catalog (no TMDB key)

Movies and shows come from Cinemeta (Stremio's free catalog), schedules from TVmaze, anime from AniList. None need a key.

```js
const rows = await MZ.catalog.home({ kind: "movie" });   // [{ id, title, items }]
const hits = await MZ.catalog.search("the office", { kind: "tv" });
const show = await MZ.catalog.details("tv", "tt0386676"); // cast, trailers, seasons[].episodes[]
await MZ.catalog.list("movie", "top", { genre: "Comedy", skip: 50 }); // "top" | "year" | "imdbRating"
await MZ.catalog.schedule({ country: "KE" });              // what airs today
await MZ.catalog.anime.trending(); // also popular, top, seasonal, search(q), details(id)
const req = MZ.catalog.request(show, { season: 1, episode: 2 }); // ready for MZ.resolve / MZ.play
```

Each item has `imdbId`, `tmdbId` (when Cinemeta knows it), `title`, `year`, `runtime`, `poster`, `background`, `genres`, `rating`.

## Getting the right title

Always send what the poster knows: `imdbId` (best), `title`, `year`, and the right `kind` ("movie" / "tv").
`MZ.resolve` fills in missing title, year and TMDB id from the IMDb id, and drops links a source reports
for a different title, a year more than one off, or a film whose length is far from the expected runtime.
Cached links are stored per id + year + dub, so one title can no longer show another's links.
Anime title matches are strict (sequels, seasons, movies and OVAs must agree) and expire after 7 days.

## Subtitles

```js
const subs = await MZ.subtitles({ kind: "movie", imdbId: "tt1375666" }, { languages: ["en", "sw"] });
// [{ url, language, label, release, format: "srt", source: "opensubtitles" }]
MZ.srtToVtt(srtText); // for players that need WebVTT
```

Free OpenSubtitles results through Stremio's public addon. `MZ.resolve(req, { subtitles: true })` adds them as `result.subtitles`.

## Dubs and audio languages

- Anime: `MZ.resolve({ kind: "anime", ..., dub: true })`. If no dub exists the result falls back to subtitles and says `fallback: "sub"` (turn off with `dubFallback: false`). Streams carry `audioType: "dub" | "sub"`.
- Movies/TV: every HLS link that lists audio tracks gets `audio: [{ language, name, default }]`, `audioLanguages` and `textTracks`. Ask for a language with `req.audio = "en"` to sort those links first.
- Streams carry `language` and `languageName` where known.

## Live TV languages

- Every channel has `language`, `sourceLanguages` (one channel can hold feeds in several languages), `family`, `languages` (all languages this channel exists in) and `versions` (the same channel in other countries/languages).
- `MZ.channelLanguages(channel)` → `[{ language, name, key }]` for a language picker.
- `MZ.resolveChannel(channel, { language: "en" })` plays the English feed or version first, others as backup; add `strict: true` for that language only.
- `MZ.setLanguage("en")` saves the default; `MZ.getLanguage()` reads it.
- Matches: `MZ.matchLanguages(match)` lists commentary languages found in stream names; `MZ.resolveMatch(match, { language: "en" })` tries those streams first.
- New source `freetv`: free, legal channels from the public iptv-org lists (English, Kenya, Swahili), including Pluto TV and Samsung TV Plus.

## Your own player: `MZ.play`

```js
const p = await MZ.play(item, { episode: 1, dub: true, language: "en" }); // item: catalog item, request, channel or match
// p.stream = { url, type: "hls" | "dash" | "file", headers, unwrap, refresh, drm, language, audio, subtitles, ... }
// p.backups = more links in order, p.subtitles = subtitle files
```

Rules for any player:
1. Send `headers` on every request: the playlist, every video piece and every key.
2. If `unwrap` is true the pieces are video hidden inside images; unpack them (see `android/mzkit/.../Unwrap`), or use the MzKit player.
3. If `drm` is set, pass `drm.licenseUrl`, `drm.headers` and the scheme to the phone's own Widevine/ClearKey.
4. Links expire. If `refresh` is true or playback stops, call `MZ.play` again; then try `backups`.

## App profiles

`sources.json` → `config.profiles` holds per-app rules that change over the air:

```json
"profiles": {
  "mozzatv": {
    "onlyCountries": { "moviebox-live": ["KE"], "huhu": ["KE"], "vavoo": ["KE"], "freetv": ["KE"], "tvizle": ["KE"] },
    "blockHosts": ["youtube.com", "youtu.be", "googlevideo.com"]
  }
}
```

- `onlyCountries`: from that source, only channels of those countries are listed and played. Sources not named keep everything.
- `blockHosts`: streams on those hosts are never returned.

JS: `MZ.setProfile("mozzatv")`. Kotlin: `MzKit.get(ctx).setProfile("mozzatv")` (kept across engine updates).
