// mz-kit runtime extras: exact title matching, catalog (no TMDB key), subtitles,
// languages and dubs, live-TV language choice, and a player helper.
// Loaded right after prelude.js, inside the same engine.
(() => {
  const MZ = globalThis.MZ; const I = MZ._i;
  const { race, plugins, cfg, nkey, LANG, withTimeout, enabled, needsMet } = I;
  const getJson = async (url, ms = 12000) => { const r = await fetch(url, { timeout: ms, headers: { Accept: "application/json" } }); if (r.status >= 400) throw new Error("HTTP " + r.status + " " + url); return r.json(); };
  const memo = new Map();
  const cached = async (key, minutes, fn) => {
    const now = Date.now(); const m = memo.get(key); if (m && m.exp > now) return m.v;
    try { const raw = await MZ.storage.get("mz:x:" + key); if (raw) { const e = JSON.parse(raw); if (e.exp > now) { memo.set(key, e); return e.v; } } } catch (_) {}
    const v = await fn(); const e = { exp: now + minutes * 60000, v }; memo.set(key, e); if (memo.size > 400) memo.delete(memo.keys().next().value);
    MZ.storage.set("mz:x:" + key, JSON.stringify(e)).catch(() => {}); return v;
  };
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();

  // ===================== CATALOG (Cinemeta + TVmaze + AniList, no keys) =====
  const CINEMETA = () => (cfg.config && cfg.config.cinemetaUrl) || "https://v3-cinemeta.strem.io";
  const kindOf = (t) => (t === "series" || t === "tv" ? "tv" : t === "anime" ? "anime" : "movie");
  const ctype = (k) => (k === "tv" || k === "series" ? "series" : "movie");
  const yearOf = (m) => { const y = parseInt(String(m.year || m.releaseInfo || m.released || "").slice(0, 4), 10); return y > 1800 ? y : null; };
  const runtimeOf = (m) => { const x = parseInt(String(m.runtime || ""), 10); return x > 0 ? x : null; };
  const toItem = (m, kind) => {
    const k = kindOf(kind || m.type);
    const item = { id: m.imdb_id || m.id, imdbId: /^tt\d+/.test(m.imdb_id || m.id || "") ? m.imdb_id || m.id : null, tmdbId: m.moviedb_id ? String(m.moviedb_id) : null,
      kind: k, title: m.name, year: yearOf(m), poster: m.poster || null, background: m.background || null, logo: m.logo || null,
      rating: m.imdbRating ? Number(m.imdbRating) : null, genres: m.genres || m.genre || [], description: m.description || null, runtime: runtimeOf(m),
      releaseInfo: m.releaseInfo || null, cast: m.cast || [], director: m.director || [], country: m.country || null, trailers: (m.trailers || []).map((t) => ({ youtube: t.source, type: t.type })), source: "cinemeta" };
    if (Array.isArray(m.videos) && m.videos.length) {
      const seasons = {};
      m.videos.forEach((v) => { if (!v.season) return; (seasons[v.season] = seasons[v.season] || []).push({ season: v.season, episode: v.episode || v.number, title: v.name || v.title || null, released: v.released || v.firstAired || null, thumbnail: v.thumbnail || null, description: v.overview || v.description || null }); });
      item.seasons = Object.keys(seasons).map(Number).sort((a, b) => a - b).map((n) => ({ season: n, episodes: seasons[n].sort((a, b) => a.episode - b.episode) }));
    }
    rememberMeta(item); return item;
  };
  // Everything the sources need to find the right title, ready for MZ.resolve.
  const requestFor = (item, ep = {}) => Object.assign({ kind: item.kind, imdbId: item.imdbId, tmdbId: item.tmdbId, title: item.title, year: item.year, runtime: item.runtime }, item.kind === "tv" ? { season: ep.season || 1, episode: ep.episode || 1 } : {});
  const GENRES = ["Action", "Adventure", "Animation", "Biography", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "History", "Horror", "Mystery", "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western"];
  const list = async (kind, catalog = "top", opts = {}) => {
    const extra = [opts.genre ? "genre=" + encodeURIComponent(opts.genre) : null, opts.search ? "search=" + encodeURIComponent(opts.search) : null, opts.skip ? "skip=" + opts.skip : null].filter(Boolean).join("&");
    const url = `${CINEMETA()}/catalog/${ctype(kind)}/${catalog}${extra ? "/" + extra : ""}.json`;
    const j = await cached("cm:" + url, opts.search ? 30 : 360, () => getJson(url));
    return (j.metas || []).map((m) => toItem(m, kind));
  };
  const thisYear = new Date().getFullYear();
  MZ.catalog = {
    genres: () => GENRES.slice(),
    // Rows for a home screen. kind: "movie" | "tv". Each row: { id, title, items }.
    async home(opts = {}) {
      const kinds = opts.kind ? [opts.kind] : ["movie", "tv"]; const rows = [];
      const defs = [];
      for (const k of kinds) {
        const label = k === "tv" ? "Shows" : "Movies";
        defs.push([k + ":popular", "Popular " + label, () => list(k, "top")]);
        defs.push([k + ":new", "New " + label, () => list(k, "year", { genre: String(thisYear) })]);
        defs.push([k + ":rated", "Top Rated " + label, () => list(k, "imdbRating")]);
        for (const g of opts.genres || ["Action", "Comedy", "Drama", "Horror", "Animation", "Documentary"]) defs.push([k + ":" + g, g + " " + label, () => list(k, "top", { genre: g })]);
      }
      if (!opts.kind || opts.kind === "anime") defs.push(["anime:trending", "Trending Anime", () => MZ.catalog.anime.trending()]);
      const res = await Promise.allSettled(defs.map(([, , fn]) => withTimeout(fn(), 15000)));
      res.forEach((r, i) => { if (r.status === "fulfilled" && r.value.length) rows.push({ id: defs[i][0], title: defs[i][1], items: r.value }); });
      return rows;
    },
    // kind, catalog ("top" | "year" | "imdbRating"), { genre, skip }
    list,
    async search(q, opts = {}) {
      const kinds = opts.kind ? [opts.kind] : ["movie", "tv"];
      const res = await Promise.allSettled(kinds.map((k) => (k === "anime" ? MZ.catalog.anime.search(q) : list(k, "top", { search: q }))));
      return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    },
    // Full details (cast, trailers, seasons and episodes) by IMDb id.
    async details(kind, imdbId) {
      if (kind === "anime") return MZ.catalog.anime.details(imdbId);
      const url = `${CINEMETA()}/meta/${ctype(kind)}/${imdbId}.json`;
      const j = await cached("cm:" + url, 720, () => getJson(url));
      return j && j.meta ? toItem(j.meta, kind) : null;
    },
    request: requestFor,
    // TV airing schedule from TVmaze (free, no key). country: "US", "GB", "KE"...
    async schedule(opts = {}) {
      const date = opts.date || new Date().toISOString().slice(0, 10);
      const url = `https://api.tvmaze.com/schedule${opts.web ? "/web" : ""}?country=${encodeURIComponent(opts.country || "US")}&date=${date}`;
      const j = await cached("tvm:" + url, 60, () => getJson(url));
      return (j || []).map((e) => { const sh = e.show || (e._embedded && e._embedded.show) || {}; return { airs: e.airstamp, season: e.season, episode: e.number, episodeTitle: e.name, runtime: e.runtime,
        show: { title: sh.name, imdbId: sh.externals && sh.externals.imdb, tvmazeId: sh.id, poster: sh.image && (sh.image.original || sh.image.medium), network: (sh.network || sh.webChannel || {}).name || null, language: sh.language, genres: sh.genres || [] } }; });
    },
    anime: {},
  };
  // ---- anime (AniList, free GraphQL, no key)
  const ANI = "https://graphql.anilist.co";
  const ANI_FIELDS = "id idMal title{romaji english native} synonyms format status episodes duration seasonYear season averageScore genres coverImage{extraLarge large} bannerImage description(asHtml:false) nextAiringEpisode{episode airingAt}";
  const ani = async (query, variables, key) => cached("ani:" + key, 120, async () => {
    const r = await fetch(ANI, { method: "POST", timeout: 12000, headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query, variables }) });
    if (r.status >= 400) throw new Error("AniList HTTP " + r.status); return (await r.json()).data;
  });
  const aniItem = (m) => ({ id: "anilist:" + m.id, anilistId: m.id, malId: m.idMal || null, kind: "anime", title: m.title.english || m.title.romaji, titleRomaji: m.title.romaji, titleEnglish: m.title.english, altTitles: [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])].filter(Boolean),
    year: m.seasonYear || null, poster: (m.coverImage || {}).extraLarge || (m.coverImage || {}).large || null, background: m.bannerImage || null, rating: m.averageScore ? m.averageScore / 10 : null, genres: m.genres || [],
    description: m.description ? m.description.replace(/<[^>]+>/g, "") : null, episodes: m.episodes || (m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null), format: m.format, status: m.status, runtime: m.duration || null, source: "anilist" });
  const aniPage = (sort, extra = "", vars = {}) => `query($page:Int,$perPage:Int${Object.keys(vars).map((k) => ",$" + k + ":" + vars[k]).join("")}){Page(page:$page,perPage:$perPage){media(type:ANIME,isAdult:false,sort:${sort}${extra}){${ANI_FIELDS}}}}`;
  const season = () => { const m = new Date().getMonth(); return ["WINTER", "WINTER", "SPRING", "SPRING", "SPRING", "SUMMER", "SUMMER", "SUMMER", "FALL", "FALL", "FALL", "WINTER"][m]; };
  Object.assign(MZ.catalog.anime, {
    trending: async (o = {}) => (await ani(aniPage("TRENDING_DESC"), { page: o.page || 1, perPage: o.perPage || 30 }, "trend:" + (o.page || 1))).Page.media.map(aniItem),
    popular: async (o = {}) => (await ani(aniPage("POPULARITY_DESC"), { page: o.page || 1, perPage: o.perPage || 30 }, "pop:" + (o.page || 1))).Page.media.map(aniItem),
    top: async (o = {}) => (await ani(aniPage("SCORE_DESC"), { page: o.page || 1, perPage: o.perPage || 30 }, "top:" + (o.page || 1))).Page.media.map(aniItem),
    seasonal: async (o = {}) => { const s = o.season || season(), y = o.year || new Date().getFullYear();
      return (await ani(aniPage("POPULARITY_DESC", ",season:$season,seasonYear:$year", { season: "MediaSeason", year: "Int" }), { page: 1, perPage: o.perPage || 30, season: s, year: y }, "season:" + s + y)).Page.media.map(aniItem); },
    search: async (q) => (await ani(aniPage("SEARCH_MATCH", ",search:$q", { q: "String" }), { page: 1, perPage: 20, q }, "q:" + q)).Page.media.map(aniItem),
    details: async (id) => { const n = Number(String(id).replace(/^anilist:/, "")); const d = await ani(`query($id:Int){Media(id:$id,type:ANIME){${ANI_FIELDS}}}`, { id: n }, "id:" + n); return d && d.Media ? aniItem(d.Media) : null; },
  });

  // ===================== EXACT MATCHING =====================================
  // What the app told us about a title (from the catalog or the request), so
  // sources that only get a TMDB id can still look up the right name and year.
  const metaStore = new Map();
  function rememberMeta(m) {
    if (!m || !m.title) return;
    const v = { title: m.title, name: m.title, original_title: m.title, imdb_id: m.imdbId || null, release_date: m.year ? m.year + "-01-01" : "", first_air_date: m.year ? m.year + "-01-01" : "", runtime: m.runtime || null, external_ids: { imdb_id: m.imdbId || null } };
    const t = m.kind === "tv" || m.kind === "series" ? "tv" : "movie";
    if (m.tmdbId) metaStore.set(t + ":" + m.tmdbId, v);
    if (m.imdbId) metaStore.set(t + ":" + m.imdbId, v);
    if (metaStore.size > 2000) metaStore.delete(metaStore.keys().next().value);
  }
  MZ.knownMeta = (type, id) => metaStore.get((type === "series" ? "tv" : type) + ":" + id) || null;
  // Fill in tmdbId / title / year from the IMDb id when the app sent only part.
  async function prepare(req) {
    req = Object.assign({}, req);
    if ((req.kind === "movie" || req.kind === "tv") && req.imdbId && (!req.title || !req.year || !req.tmdbId)) {
      try { const d = await withTimeout(MZ.catalog.details(req.kind, req.imdbId), 6000); if (d) { req.title = req.title || d.title; req.year = req.year || d.year; req.tmdbId = req.tmdbId || d.tmdbId; req.runtime = req.runtime || d.runtime; } } catch (_) {}
    }
    if (req.kind === "movie" || req.kind === "tv") rememberMeta(req);
    return req;
  }
  // A link a source says belongs to another title, year or length is dropped.
  function wrongTitle(s, req) {
    const m = s.match;
    if (m && m.title && req.title) {
      const a = norm(m.title).replace(/\s*(s\d+|season \d+).*$/, ""), b = norm(req.title);
      if (a !== b && !(a.startsWith(b) && a.length - b.length <= 6) && !(b.startsWith(a) && b.length - a.length <= 6)) return "title " + m.title;
      if (req.year && m.year && Math.abs(Number(m.year) - Number(req.year)) > 1) return "year " + m.year;
    }
    if (req.kind === "movie" && req.runtime && s.duration && s.duration > 600) {
      const mins = s.duration / 60; if (mins < req.runtime * 0.6 || mins > req.runtime * 1.5) return "length " + Math.round(mins) + "m";
    }
    return null;
  }
  const dropWrong = (streams, req) => streams.filter((s) => { const w = wrongTitle(s, req); if (w) { MZ.note(s.source || "?", "wrong-title"); MZ.log("[match] dropped", s.source, w); } return !w; });

  // ===================== LANGUAGES ==========================================
  const LANG_WORDS = [["en", /\b(eng|english|uk|usa|us)\b|\(en\)|\ben$|^en\b/i], ["ar", /\b(ar|ara|arabic|arab|عربي)\b/i], ["fr", /\b(fr|fra|french|francais|français|vf)\b/i], ["es", /\b(es|esp|spa|spanish|espanol|español|castellano|latino|latam)\b/i],
    ["de", /\b(de|ger|german|deutsch)\b/i], ["it", /\b(it|ita|italian|italiano)\b/i], ["pt", /\b(pt|por|portuguese|portugues|português|brasil|br)\b/i], ["tr", /\b(tr|tur|turkish|türkçe|turkce)\b/i],
    ["nl", /\b(nl|dutch|nederlands)\b/i], ["pl", /\b(pl|polish|polski)\b/i], ["ru", /\b(ru|rus|russian)\b/i], ["hi", /\b(hindi|hin)\b/i], ["ta", /\b(tamil|tam)\b/i], ["te", /\b(telugu|tel)\b/i], ["sw", /\b(swahili|kiswahili)\b/i],
    ["ja", /\b(ja|jpn|japanese)\b/i], ["ko", /\b(korean|kor)\b/i], ["zh", /\b(chinese|mandarin|cantonese)\b/i], ["el", /\b(greek)\b/i], ["ro", /\b(romanian)\b/i], ["sr", /\b(serbian|srpski)\b/i], ["hr", /\b(croatian|hrvatski)\b/i], ["sq", /\b(albanian|shqip)\b/i]];
  const LANG_NAMES = { en: "English", ar: "Arabic", fr: "French", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese", tr: "Turkish", nl: "Dutch", pl: "Polish", ru: "Russian", hi: "Hindi", ta: "Tamil", te: "Telugu", sw: "Swahili", ja: "Japanese", ko: "Korean", zh: "Chinese",
    el: "Greek", ro: "Romanian", sr: "Serbian", hr: "Croatian", sq: "Albanian", bg: "Bulgarian", hu: "Hungarian", cs: "Czech", sk: "Slovak", sv: "Swedish", da: "Danish", no: "Norwegian", fi: "Finnish", he: "Hebrew", fa: "Persian", ur: "Urdu", id: "Indonesian", ms: "Malay", th: "Thai", vi: "Vietnamese", uk: "Ukrainian", bs: "Bosnian" };
  MZ.languageName = (code) => LANG_NAMES[code] || code || "Unknown";
  // Language written in a channel or stream name ("beIN Sports 1 EN", "AR: ...", "Sky Sports (UK)").
  const langFromName = (name) => {
    const t = String(name || "").replace(/_/g, " ");
    const pre = t.match(/^\s*(?:4k|uhd|fhd|hd|sd)?\s*([a-z]{2,3})\s*[:|]/i);
    if (pre) { const c = pre[1].toLowerCase(); const hit = LANG_WORDS.find(([, re]) => re.test(c)); if (hit) return hit[0]; }
    for (const [code, re] of LANG_WORDS) if (code !== "en" && code !== "pt" && code !== "it" && code !== "de" && code !== "es" && code !== "ar" && code !== "fr" && re.test(t)) return code;
    for (const [code, re] of LANG_WORDS) if (re.test(t.replace(/\b(us|it|de|es|ar|pt|br)\b/gi, (w) => (/^[A-Z]{2}$/.test(w) ? w : "")))) return code;
    return null;
  };
  const LANG_STRIP = new RegExp("\\b(" + ["english", "eng", "en", "arabic", "arab", "ar", "french", "fr", "spanish", "espanol", "es", "latino", "german", "deutsch", "de", "italian", "it", "portuguese", "pt", "turkish", "tr", "uk", "usa", "us", "mena", "france", "espana", "spain", "italia", "germany", "brasil", "brazil", "portugal", "turkey", "latam", "india", "hindi", "tamil", "africa", "asia", "canada", "australia", "nz", "ca", "au", "za", "ke", "ng"].join("|") + ")\\b", "gi");
  const familyKey = (name) => nkey(String(name || "").replace(LANG_STRIP, " ")).replace(/\s+/g, " ").trim();
  // Called by the engine after merging channels: real language per channel,
  // and one family per channel name so apps can offer "same channel, other language".
  MZ._annotate = (list) => {
    const fam = new Map();
    for (const c of list) {
      // Each source keeps its own language (a channel can hold a UK and a French feed);
      // the channel's language is what most of its sources say, else its country's.
      const votes = {};
      c.sources.forEach((s) => { s.language = s.language || langFromName(s.name) || null; if (s.language) votes[s.language] = (votes[s.language] || 0) + 1; });
      const top = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
      const untagged = c.sources.filter((s) => !s.language).length;
      c.language = (top && top[1] >= untagged ? top[0] : null) || LANG[c.country] || langFromName(c.name) || (top && top[0]) || null;
      c.sources.forEach((s) => { if (!s.language) s.language = c.language; });
      c.sourceLanguages = [...new Set(c.sources.map((s) => s.language).filter(Boolean))];
      c.family = familyKey(c.name) || nkey(c.name);
      (fam.get(c.family) || fam.set(c.family, []).get(c.family)).push(c);
    }
    for (const group of fam.values()) {
      const langs = [...new Set(group.flatMap((c) => c.sourceLanguages))];
      group.forEach((c) => { c.languages = langs; c.versions = group.length > 1 ? group.filter((o) => o !== c).map((o) => ({ key: o.key, name: o.name, country: o.country, language: o.language })) : []; });
    }
  };
  const prefLangs = (opts) => { const v = opts && (opts.language || opts.languages); const l = v ? (Array.isArray(v) ? v : String(v).split(",")) : [(cfg.config && cfg.config.language) || MZ._prefLang || "en"]; return l.map((x) => String(x).trim().toLowerCase()).filter(Boolean); };
  MZ.setLanguage = async (lang) => { MZ._prefLang = String(lang || "en").toLowerCase(); await MZ.storage.set("mz:lang", MZ._prefLang).catch(() => {}); return MZ._prefLang; };
  MZ.getLanguage = () => MZ._prefLang || (cfg.config && cfg.config.language) || "en";
  MZ.storage.get("mz:lang").then((v) => { if (v) MZ._prefLang = v; }).catch(() => {});
  // Languages one channel can be watched in, with the channel to use for each.
  MZ.channelLanguages = async (channel) => {
    const ch = typeof channel === "string" ? await MZ.channel(channel) : channel; if (!ch) return [];
    const out = new Map();
    if (ch.language) out.set(ch.language, { language: ch.language, name: MZ.languageName(ch.language), key: ch.key });
    (ch.sourceLanguages || []).forEach((l) => { if (!out.has(l)) out.set(l, { language: l, name: MZ.languageName(l), key: ch.key }); });
    (ch.versions || []).forEach((v) => { if (v.language && !out.has(v.language)) out.set(v.language, { language: v.language, name: MZ.languageName(v.language), key: v.key }); });
    return [...out.values()];
  };
  const tagLang = (streams, lang) => streams.forEach((s) => { if (!s.language) s.language = lang || null; if (s.language) s.languageName = MZ.languageName(s.language); });
  // resolveChannel(channel, { language: "en" }): plays that language's version
  // first; other versions and languages follow as backups unless strict: true.
  const baseResolveChannel = MZ.resolveChannel;
  MZ.resolveChannel = async (channel, opts = {}) => {
    const ch = typeof channel === "string" ? await MZ.channel(channel) : channel;
    if (!ch) return { ok: false, streams: [], error: "unknown channel" };
    if (!opts.language && !opts.languages) { const r = await baseResolveChannel(ch, opts); tagLang(r.streams || [], ch.language); return r; }
    const want = prefLangs(opts);
    const all = await MZ.channels({ adult: true, prefer: "" }).catch(() => []);
    const byKey = new Map(all.map((c) => [c.key, c]));
    // Split every channel into one part per language, so the wanted feed is tried first.
    const parts = [];
    for (const c of [ch, ...(ch.versions || []).map((v) => byKey.get(v.key)).filter(Boolean)]) {
      const by = new Map(); c.sources.forEach((s) => { const l = s.language || c.language; (by.get(l) || by.set(l, []).get(l)).push(s); });
      for (const [l, srcs] of by) parts.push(Object.assign({}, c, { key: c.key + "#" + l, realKey: c.key, language: l, sources: srcs }));
    }
    const rank = (l) => (want.indexOf(l) >= 0 ? want.indexOf(l) : 99);
    const order = parts.map((c, i) => [rank(c.language), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    const targets = opts.strict ? order.filter((c) => want.includes(c.language)) : order;
    let streams = [];
    for (const c of targets.slice(0, 5)) {
      const r = await baseResolveChannel(c, Object.assign({}, opts, { language: undefined, languages: undefined }));
      const got = r.streams || (r.stream ? [r.stream] : []); got.forEach((s) => { s.language = c.language; }); tagLang(got, c.language); got.forEach((s) => (s.channelKey = c.realKey));
      streams = streams.concat(got);
      if (got.length && want.includes(c.language) && !opts.allVersions) break;
    }
    streams.sort((a, b) => (want.includes(b.language) - want.includes(a.language)));
    return { ok: streams.length > 0, stream: streams[0] || null, streams, language: streams[0] ? streams[0].language : null, languages: await MZ.channelLanguages(ch) };
  };
  // Match streams by commentary language. Each listed stream carries its language
  // (from the stream's name), and resolveMatch(match, { language }) plays it first.
  MZ.matchLanguages = (match) => {
    const seen = new Map();
    (match.streams || []).forEach((s) => (s.channels || []).forEach((n) => { const l = langFromName(n); if (l) seen.set(l, (seen.get(l) || 0) + 1); }));
    return [...seen.entries()].map(([language, count]) => ({ language, name: MZ.languageName(language), streams: count })).sort((a, b) => b.streams - a.streams);
  };
  MZ.resolveMatch = async (match, opts = {}) => {
    await I.loadStats();
    const want = prefLangs(opts);
    const r = Object.assign({}, cfg.race, { providerTimeoutMs: cfg.race.providerTimeoutMs * 2, hardDeadlineMs: cfg.race.hardDeadlineMs + 4000, deep: true }, opts);
    const per = opts.channelsPerSource || 4;
    const refs = (match.streams || []).flatMap((s) => {
      if (!Array.isArray(s.channelIds)) return [Object.assign({}, s, { language: null })];
      const items = s.channelIds.map((c, i) => ({ c, name: (s.channels || [])[i] || null })).map((x) => Object.assign({}, x, { language: langFromName(x.name) }));
      items.sort((a, b) => (want.includes(b.language) - want.includes(a.language)));
      const pick = opts.strict ? items.filter((x) => want.includes(x.language)) : items;
      return pick.slice(0, per).map((x) => Object.assign({}, s, { channelId: x.c, channelName: x.name, language: x.language, channelIds: undefined, channels: undefined }));
    });
    const jobs = refs.filter((s) => plugins[s.source] && enabled(s.source) && needsMet(s.source)).map((s) => ({ id: s.source,
      run: () => MZ.run(s.source, Object.assign({ kind: "live" }, s)).then((res) => { (res.streams || []).forEach((x) => { x.language = x.language || s.language; x.channelName = s.channelName; }); return res; }) }));
    const { first, all, session } = race(jobs, r, opts);
    const finish = (list) => { tagLang(list, null); list.sort((a, b) => (want.includes(b.language) - want.includes(a.language))); return list; };
    if (opts.first) { const stream = await first; return { ok: !!stream, stream, session: session.id, streams: session.streams, languages: MZ.matchLanguages(match) }; }
    const streams = finish(await all);
    return { ok: streams.length > 0, stream: streams[0] || null, streams, session: session.id, languages: MZ.matchLanguages(match) };
  };

  // ===================== SUBTITLES ==========================================
  // OpenSubtitles through Stremio's public addon (free, no key). Needs an IMDb id;
  // one is looked up from the title when missing.
  const ISO3 = { eng: "en", ara: "ar", fre: "fr", fra: "fr", spa: "es", spn: "es", ger: "de", deu: "de", ita: "it", por: "pt", pob: "pt", tur: "tr", dut: "nl", nld: "nl", pol: "pl", rus: "ru", hin: "hi", swa: "sw", jpn: "ja", kor: "ko", chi: "zh", zho: "zh", gre: "el", ell: "el", rum: "ro", ron: "ro", scc: "sr", srp: "sr", hrv: "hr", alb: "sq", sqi: "sq", bul: "bg", hun: "hu", cze: "cs", ces: "cs", slo: "sk", swe: "sv", dan: "da", nor: "no", fin: "fi", heb: "he", per: "fa", fas: "fa", urd: "ur", ind: "id", may: "ms", msa: "ms", tha: "th", vie: "vi", ukr: "uk", tam: "ta", tel: "te" };
  MZ.subtitles = async (req, opts = {}) => {
    req = await prepare(req);
    let imdb = req.imdbId;
    if (!imdb && req.title && (req.kind === "movie" || req.kind === "tv")) {
      const hits = await list(req.kind, "top", { search: req.title }).catch(() => []);
      const h = hits.find((x) => norm(x.title) === norm(req.title) && (!req.year || !x.year || Math.abs(x.year - req.year) <= 1)); imdb = h && h.imdbId;
    }
    if (!imdb) return [];
    const id = req.kind === "tv" ? `${imdb}:${req.season || 1}:${req.episode || 1}` : imdb;
    const url = `https://opensubtitles-v3.strem.io/subtitles/${req.kind === "tv" ? "series" : "movie"}/${id}.json`;
    const j = await cached("os:" + id, 360, () => getJson(url, 10000)).catch(() => ({ subtitles: [] }));
    const want = prefLangs({ language: opts.languages || opts.language || MZ.getLanguage() });
    let subs = (j.subtitles || []).map((s) => { const l = ISO3[s.lang] || String(s.lang || "").slice(0, 2); return { url: s.url, language: l, label: MZ.languageName(l) + (s.releaseFormat ? " · " + s.releaseFormat : ""), release: s.movieReleaseName || s.subtitleFileName || null, format: "srt", source: "opensubtitles" }; });
    if (!opts.all) subs = subs.filter((s) => want.includes(s.language));
    return subs.sort((a, b) => want.indexOf(a.language) - want.indexOf(b.language)).slice(0, opts.limit || 20);
  };
  // SRT text -> WebVTT text, for players that only take VTT.
  MZ.srtToVtt = (srt) => "WEBVTT\n\n" + String(srt || "").replace(/\r/g, "").replace(/^\d+\n(?=\d\d:)/gm, "").replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, "$1.$2").trim() + "\n";

  // ===================== RESOLVE: exact titles, dubs, labels =================
  const baseResolve = MZ.resolve, baseFirst = MZ.resolveFirst;
  const label = (streams, req) => streams.forEach((s) => {
    if (req.kind === "anime") { s.audioType = s.audioType || (req.dub ? "dub" : "sub"); if (!s.language) s.language = req.dub ? "en" : "ja"; }
    if (!s.language && s.audio && s.audio.length) s.language = (s.audio.find((a) => a.default) || s.audio[0]).language;
    if (s.language) s.languageName = MZ.languageName(s.language);
    if (s.audio) s.audioLanguages = [...new Set(s.audio.map((a) => a.language).filter(Boolean))];
  });
  const sortLang = (streams, req, opts) => { const want = req.audio ? prefLangs({ language: req.audio }) : null; if (want) streams.sort((a, b) => ((b.audioLanguages || [b.language]).some((l) => want.includes(l)) - (a.audioLanguages || [a.language]).some((l) => want.includes(l)))); };
  MZ.resolve = async (req, opts = {}) => {
    req = await prepare(req);
    let r = await baseResolve(req, opts);
    r.streams = dropWrong(r.streams || [], req);
    if (req.kind === "anime" && req.dub && !r.streams.length && opts.dubFallback !== false) { r = await baseResolve(Object.assign({}, req, { dub: false }), opts); r.streams = dropWrong(r.streams || [], req); r.fallback = "sub"; }
    label(r.streams, Object.assign({}, req, r.fallback ? { dub: false } : {})); sortLang(r.streams, req, opts);
    if (opts.subtitles) r.subtitles = await MZ.subtitles(req, opts).catch(() => []);
    r.ok = r.streams.length > 0; return r;
  };
  MZ.resolveFirst = async (req, opts = {}) => {
    req = await prepare(req);
    const user = opts.onStream;
    const o = Object.assign({}, opts, { onStream: (s) => { if (!wrongTitle(s, req) && user) user(s); } });
    let r = await baseFirst(req, o);
    if (r.stream && wrongTitle(r.stream, req)) { const rest = dropWrong(r.backups || [], req); r.stream = rest[0] || null; r.backups = rest.slice(1); }
    if (req.kind === "anime" && req.dub && !r.stream && opts.dubFallback !== false) { r = await baseFirst(Object.assign({}, req, { dub: false }), o); r.fallback = "sub"; }
    if (r.stream) label([r.stream], Object.assign({}, req, r.fallback ? { dub: false } : {}));
    r.backups = dropWrong(r.backups || [], req); label(r.backups, req);
    r.ok = !!r.stream; return r;
  };

  // Direct MZ.run calls (health checks, apps calling one source) get the same title info.
  const baseRun = MZ.run;
  MZ.run = (id, req) => { if (req && (req.kind === "movie" || req.kind === "tv")) rememberMeta(req); return baseRun(id, req); };

  // ===================== PLAYER HELPER =======================================
  // One call for apps with their own player: everything needed to play.
  // item: a catalog item, a request ({ kind, imdbId|tmdbId, ... }), a channel, or a match.
  const playable = (s) => s && ({ url: s.url, type: s.type, headers: s.headers || {}, unwrap: !!(s.live && s.live.unwrap), refresh: !!(s.live && s.live.refresh), drm: s.drm || null,
    quality: s.quality, language: s.language || null, languageName: s.languageName || null, audio: s.audio || null, audioType: s.audioType || null, textTracks: s.textTracks || null, subtitles: s.subtitles || [], source: s.source, check: s.check || null });
  MZ.play = async (item, opts = {}) => {
    let r, subs = [];
    if (item && item.sources && item.key) r = await MZ.resolveChannel(item, opts);
    else if (item && item.streams && (item.home || item.league || item.sport)) r = await MZ.resolveMatch(item, opts);
    else {
      const req = item && item.kind && !item.request ? (item.source === "cinemeta" || item.source === "anilist" ? Object.assign(requestFor(item, opts), item.kind === "anime" ? { anilistId: item.anilistId, altTitles: item.altTitles, episode: opts.episode || 1, dub: !!opts.dub } : {}) : item) : item.request;
      if (req.kind === "anime") Object.assign(req, { episode: opts.episode || req.episode || 1, dub: opts.dub != null ? !!opts.dub : req.dub });
      [r, subs] = await Promise.all([MZ.resolve(req, opts), opts.subtitles === false || req.kind === "anime" ? [] : MZ.subtitles(req, opts).catch(() => [])]);
    }
    const list = (r.streams || (r.stream ? [r.stream] : [])).map(playable);
    return { ok: list.length > 0, stream: list[0] || null, backups: list.slice(1), subtitles: subs, fallback: r.fallback || null, languages: r.languages || null,
      howTo: "Send headers on every request (playlist, pieces, keys). If unwrap is true, unpack video hidden in images (MzKit Unwrap.ts). If drm is set, hand it to the device's Widevine/ClearKey. If refresh is true or playback stops, call MZ.play again." };
  };
})();
