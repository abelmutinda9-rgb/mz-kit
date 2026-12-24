/* Core engine runtime (loaded into the app's hidden browser).
 * Provides: fetch/Response/Headers backed by the app's native networking
 * (no CORS, any header allowed), persistent storage, and a plugin registry.
 * Updated over the air together with the plugins. */
(function () {
  if (globalThis.MZ && globalThis.MZ.__ready) return;
  const pending = {}; let pendingSeq = 0;
  const native = (name, payload) => {
    if (globalThis.flutter_inappwebview && globalThis.flutter_inappwebview.callHandler)
      return globalThis.flutter_inappwebview.callHandler(name, payload);
    if (globalThis.__mzNative) return globalThis.__mzNative(name, JSON.stringify(payload)).then((r) => (typeof r === "string" ? JSON.parse(r) : r));
    // Android (Kotlin) apps: WebView.addJavascriptInterface(bridge, "CoreAndroid");
    // bridge.postMessage(json) does the work and answers with
    // evaluateJavascript("MZ.__reply(id, json)").
    if (globalThis.CoreAndroid && globalThis.CoreAndroid.postMessage) {
      const id = String(++pendingSeq);
      return new Promise((resolve, reject) => {
        pending[id] = { resolve, reject };
        globalThis.CoreAndroid.postMessage(JSON.stringify({ id, name, payload }));
      });
    }
    return Promise.reject(new Error("no native bridge"));
  };

  const b64ToBytes = globalThis.__mzB64ToBytes || ((b64) => { const s = atob(b64 || ""); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; });
  const bytesToB64 = globalThis.__mzBytesToB64 || ((u8) => { let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); });

  class MZHeaders {
    constructor(init) {
      this._h = {};
      if (!init) return;
      if (init instanceof MZHeaders || (typeof init.forEach === "function" && !Array.isArray(init))) init.forEach((v, k) => this.set(k, v));
      else if (Array.isArray(init)) init.forEach(([k, v]) => this.set(k, v));
      else Object.keys(init).forEach((k) => this.set(k, init[k]));
    }
    set(k, v) { this._h[String(k).toLowerCase()] = String(v); }
    append(k, v) { const key = String(k).toLowerCase(); this._h[key] = this._h[key] ? this._h[key] + ", " + v : String(v); }
    get(k) { const v = this._h[String(k).toLowerCase()]; return v === undefined ? null : v; }
    has(k) { return String(k).toLowerCase() in this._h; }
    delete(k) { delete this._h[String(k).toLowerCase()]; }
    forEach(cb) { Object.keys(this._h).forEach((k) => cb(this._h[k], k, this)); }
    entries() { return Object.entries(this._h)[Symbol.iterator](); }
    keys() { return Object.keys(this._h)[Symbol.iterator](); }
    values() { return Object.values(this._h)[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
    getSetCookie() { const v = this._h["set-cookie"]; return v ? v.split(/,(?=[^;]+=)/) : []; }
    toObject() { return Object.assign({}, this._h); }
  }

  class MZResponse {
    constructor(bytes, init = {}) {
      this._bytes = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(bytes == null ? "" : String(bytes));
      this.status = init.status === undefined ? 200 : init.status;
      this.statusText = init.statusText || "";
      this.ok = this.status >= 200 && this.status < 300;
      this.headers = new MZHeaders(init.headers || {});
      this.url = init.url || "";
      this.redirected = !!init.redirected;
      this.bodyUsed = false;
    }
    async arrayBuffer() { this.bodyUsed = true; return this._bytes.buffer.slice(this._bytes.byteOffset, this._bytes.byteOffset + this._bytes.byteLength); }
    async text() { this.bodyUsed = true; return new TextDecoder().decode(this._bytes); }
    async json() { return JSON.parse(await this.text()); }
    async blob() { return new Blob([this._bytes]); }
    async bytes() { return this._bytes; }
    clone() { return new MZResponse(this._bytes, { status: this.status, headers: this.headers, url: this.url }); }
    get body() { const b = this._bytes; return new ReadableStream({ start(c) { c.enqueue(b); c.close(); } }); }
  }

  async function encodeBody(body) {
    if (body == null) return null;
    if (typeof body === "string") return bytesToB64(new TextEncoder().encode(body));
    if (body instanceof URLSearchParams) return bytesToB64(new TextEncoder().encode(body.toString()));
    if (body instanceof ArrayBuffer) return bytesToB64(new Uint8Array(body));
    if (ArrayBuffer.isView(body)) return bytesToB64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    if (body instanceof Blob) return bytesToB64(new Uint8Array(await body.arrayBuffer()));
    return bytesToB64(new TextEncoder().encode(String(body)));
  }

  async function mzFetch(input, init = {}) {
    let url = input, method = init.method, headers = init.headers, body = init.body;
    if (input && typeof input === "object" && !(input instanceof URL)) {
      url = input.url; method = method || input.method; headers = headers || input.headers; body = body !== undefined ? body : input.body;
    }
    url = String(url);
    if (url.startsWith("data:")) return globalThis.__nativeFetch(url);
    const h = new MZHeaders(headers || {});
    if (init.body instanceof URLSearchParams && !h.has("content-type")) h.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
    const timeoutMs = init.timeout || 15000;
    const req = native("mzFetch", {
      url, method: (method || "GET").toUpperCase(), headers: h.toObject(),
      body: await encodeBody(body), redirect: init.redirect || "follow", timeoutMs,
    });
    const signal = init.signal;
    const res = await (signal ? Promise.race([req, new Promise((_, rej) => {
      if (signal.aborted) rej(new DOMException("Aborted", "AbortError"));
      signal.addEventListener && signal.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
    })]) : req);
    if (!res || res.error) throw new TypeError("fetch failed: " + ((res && res.error) || "unknown"));
    return new MZResponse(b64ToBytes(res.body), { status: res.status, headers: res.headers, url: res.url || url, redirected: res.url && res.url !== url });
  }

  globalThis.__nativeFetch = globalThis.fetch && globalThis.fetch.bind(globalThis);
  globalThis.fetch = mzFetch;
  globalThis.Headers = MZHeaders;
  globalThis.Response = MZResponse;
  if (!AbortSignal.timeout) AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };

  const plugins = {};
  const MZ = {
    __ready: true,
    version: 1,
    plugins,
    native,
    register(def) { if (!def || !def.id) throw new Error("plugin needs id"); plugins[def.id] = def; },
    storage: {
      get: (k) => native("mzStorage", { op: "get", key: k }).then((r) => (r && r.value !== undefined ? r.value : null)),
      set: (k, v) => native("mzStorage", { op: "set", key: k, value: v }),
      remove: (k) => native("mzStorage", { op: "remove", key: k }),
    },
    log: (...a) => { try { native("mzLog", { msg: a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") }); } catch (_) {} },
    // Called by the app: call any plugin method (anime episodes/watch etc).
    async call(id, method, args) {
      const p = plugins[id];
      if (!p || typeof p[method] !== "function") return { ok: false, error: "missing " + id + "." + method };
      try { return { ok: true, value: await p[method](...(args || [])) }; }
      catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    },
    // Called by the app: run one plugin and return normalized streams.
    async run(id, req) {
      const p = plugins[id];
      if (!p) return { ok: false, error: "plugin not loaded: " + id, streams: [] };
      try {
        const streams = (await p.extract(req)) || [];
        return { ok: true, streams: streams.filter((s) => s && s.url).map((s) => ({
          url: s.url, type: s.type || (/\.m3u8/i.test(s.url) ? "hls" : "file"),
          quality: s.quality || s.label || "Auto", headers: s.headers || {},
          subtitles: s.subtitles || s.captions || [], size: s.size || null, duration: s.duration || null,
          language: s.language || s.lang || null, audio: s.audio || null, live: s.live || null, drm: s.drm || null, match: s.match || null, audioType: s.audioType || null,
        })) };
      } catch (e) { return { ok: false, error: String((e && e.message) || e), streams: [] }; }
    },
  };
  // =========================================================================
  // Engine API v2. Everything below is the same for every app (Kotlin,
  // Flutter, web): apps download this file, call these functions, and play
  // the links they get back. v1 calls (run, call, resolve, channels, events,
  // resolveChannel, list) keep working unchanged.
  // =========================================================================
  MZ.apiVersion = 2;
  MZ.version = 2;
  const cfg = {
    race: { providerTimeoutMs: 6000, graceAfterFirstMs: 2500, hardDeadlineMs: 9000, validateTimeoutMs: 3500, cacheMinutes: 180, liveCacheMinutes: 2, channelListHours: 6, validate: true, learn: true },
    meta: {}, host: { browser: null, wasm: null }, engine: { version: 0, updated: null },
  };
  MZ.__reply = (id, json) => {
    const p = pending[id]; if (!p) return; delete pending[id];
    try { p.resolve(typeof json === "string" ? JSON.parse(json) : json); } catch (e) { p.reject(e); }
  };
  // The app passes the downloaded manifest (priorities, on/off switches,
  // timeouts) and, optionally, what the host can do: { browser, wasm }.
  MZ.configure = (manifest, host) => {
    if (manifest) {
      if (manifest.race) Object.assign(cfg.race, manifest.race);
      (manifest.plugins || []).forEach((p) => { cfg.meta[p.id] = p; });
      cfg.engine = { version: manifest.engineVersion || (manifest.prelude && manifest.prelude.version) || 0, updated: manifest.updated || null };
      if (manifest.config) cfg.config = manifest.config;
      // Remote settings in sources.json "config": { disabled: [ids], priority: { id: n }, race: {...} }
      const c = cfg.config || {};
      Object.entries(c.priority || {}).forEach(([id, n]) => { if (cfg.meta[id]) cfg.meta[id].priority = n; });
      if (c.race) Object.assign(cfg.race, c.race);
      cfg.engine.release = manifest.release || null;
    }
    if (host) Object.assign(cfg.host, host);
    return MZ.info();
  };
  // Read by sources that can hand work to an EasyProxy server (config.easyproxy / host.easyproxy).
  MZ.hostConfig = () => cfg.host;
  MZ.remoteConfig = () => cfg.config || {};
  MZ.setHost = (host) => { Object.assign(cfg.host, host || {}); return MZ.capabilities(); };
  MZ.capabilities = () => ({
    apiVersion: MZ.apiVersion,
    wasm: cfg.host.wasm != null ? !!cfg.host.wasm : typeof globalThis.WebAssembly === "object",
    browser: cfg.host.browser != null ? !!cfg.host.browser : !!(globalThis.flutter_inappwebview || globalThis.CoreAndroid || globalThis.document),
    subtle: !!(globalThis.crypto && globalThis.crypto.subtle),
  });
  const needsMet = (id) => {
    const need = (cfg.meta[id] && cfg.meta[id].needs) || (plugins[id] && plugins[id].needs) || [];
    const cap = MZ.capabilities();
    return need.every((n) => cap[n]);
  };
  MZ.info = () => ({ apiVersion: MZ.apiVersion, engine: cfg.engine, capabilities: MZ.capabilities(), sources: MZ.list() });

  // Hidden-browser link sniffer provided by the app (optional).
  MZ.sniff = (opts) => native("mzSniff", opts).then((r) => (r && r.url) || null).catch(() => null);
  // Hidden-browser bot-check pass (Cloudflare, DDoS-Guard): returns { cookie, ua }
  // for the page's site, kept 30 minutes. Null when the app has no browser.
  const cookieMem = {};
  MZ.browserCookies = async (url, opts = {}) => {
    let host; try { host = new URL(url).host; } catch (_) { return null; }
    const c = cookieMem[host]; if (c && c.exp > Date.now() && !opts.fresh) return c;
    if (opts.cachedOnly) return null;
    const r = await native("mzCookies", { url, timeoutMs: opts.timeoutMs || 15000 }).catch(() => null);
    if (!r || !r.cookie) return null;
    return (cookieMem[host] = { cookie: r.cookie, ua: r.ua || null, exp: Date.now() + (opts.minutes || 30) * 60000 });
  };
  // Fire-and-forget events to the app (new backup link found, etc).
  const emit = (type, data) => { try { const p = native("mzEvent", { type, data }); p && p.catch && p.catch(() => {}); } catch (_) {} };
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

  // ---- domain fallback ------------------------------------------------------
  // Sites move domains often. Each source lists its known domains; remote
  // config (sources.json config.domains[id]) can add more without an app
  // update. The last domain that worked is remembered on the phone and tried
  // first. If every known domain fails, config.discover[id] (landing pages,
  // redirectors, mirror lists) is followed to find a new one.
  const domMem = {}; const domFound = {}; const domStatus = {};
  const trimBase = (u) => String(u || "").trim().replace(/\/+$/, "");
  MZ.domains = async (id, defaults) => {
    const remote = ((cfg.config && cfg.config.domains) || {})[id] || [];
    if (domMem[id] === undefined) { let v = null; try { v = await MZ.storage.get("mz:dom:" + id); } catch (_) {} domMem[id] = v || null; }
    const order = [domMem[id], ...remote, ...(defaults || []), ...(domFound[id] || [])].map(trimBase).filter(Boolean);
    return [...new Set(order)];
  };
  MZ.domainOk = (id, base) => {
    base = trimBase(base); domStatus[id] = { base, at: Date.now() };
    if (domMem[id] === base) return; domMem[id] = base; MZ.storage.set("mz:dom:" + id, base).catch(() => {});
  };
  async function discoverDomains(id, known) {
    const list = ((cfg.config && cfg.config.discover) || {})[id] || [];
    const seen = new Set(known); const out = [];
    for (const d of list) {
      const e = typeof d === "string" ? { url: d } : d;
      try {
        const r = await fetch(e.url, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" }, timeout: 8000 });
        const cands = [];
        if (r.url && r.url !== e.url) cands.push(new URL(r.url).origin);
        if (e.match) { const t = await r.text(); for (const m of t.matchAll(new RegExp(e.match, "gi"))) cands.push(m[1] || m[0]); }
        for (let c of cands) { if (!/^https?:\/\//.test(c)) c = "https://" + c; try { c = new URL(c).origin; } catch (_) { continue; } if (!seen.has(c)) { seen.add(c); out.push(c); } }
      } catch (_) {}
    }
    domFound[id] = out; return out;
  }
  // Run fn(base) on each domain until one returns without throwing.
  MZ.withDomain = async (id, defaults, fn) => {
    const known = await MZ.domains(id, defaults); const errs = [];
    for (const base of known) { try { const r = await fn(base); MZ.domainOk(id, base); return r; } catch (e) { errs.push(base.replace(/^https?:\/\//, "") + ": " + String((e && e.message) || e).slice(0, 80)); } }
    for (const base of await discoverDomains(id, known)) { try { const r = await fn(base); MZ.domainOk(id, base); emit("domain", { id, base }); return r; } catch (e) { errs.push(base + ": " + String((e && e.message) || e).slice(0, 80)); } }
    domStatus[id] = { base: null, at: Date.now(), errors: errs.slice(-4) };
    throw new Error(id + ": all domains failed (" + errs.slice(-3).join(" | ") + ")");
  };
  // Base that worked last (or the first known one) without probing, for code that just needs a URL.
  MZ.domain = async (id, defaults) => (await MZ.domains(id, defaults))[0];
  MZ.domainStatus = () => domStatus;

  // ---- per-phone learning: speed + reliability of every source ------------
  const stats = {}; let statsLoaded = false; let statsDirty = null;
  const loadStats = async () => { if (statsLoaded) return; statsLoaded = true; try { const s = await MZ.storage.get("mz:stats"); if (s) Object.assign(stats, JSON.parse(s)); } catch (_) {} };
  const saveStats = () => { if (statsDirty) return; statsDirty = setTimeout(() => { statsDirty = null; MZ.storage.set("mz:stats", JSON.stringify(stats)).catch(() => {}); }, 1500); };
  const stat = (id) => (stats[id] = stats[id] || { ok: 0, fail: 0, ms: 0, played: 0, broken: 0, notes: {} });
  const record = (id, ok, ms) => {
    const s = stat(id); if (ok) { s.ok++; s.ms = s.ms ? Math.round(s.ms * 0.7 + ms * 0.3) : ms; } else s.fail++;
    // keep recent behaviour weighted: decay old counts
    if (s.ok + s.fail > 60) { s.ok = Math.round(s.ok / 2); s.fail = Math.round(s.fail / 2); }
    s.last = Date.now(); saveStats();
  };
  // Sources call this to count things (e.g. MovieBox "clip" vs "full").
  MZ.note = (id, key, n = 1) => { const s = stat(id); s.notes[key] = (s.notes[key] || 0) + n; saveStats(); };
  // Apps call this when a link fails or works in the player.
  MZ.report = (source, outcome, url) => {
    const s = stat(source); if (outcome === "played") s.played++; else { s.broken++; s.fail++; }
    if (url && outcome !== "played") badUrls.add(url);
    saveStats(); return true;
  };
  MZ.stats = async () => { await loadStats(); return JSON.parse(JSON.stringify(stats)); };
  MZ.resetStats = async () => { Object.keys(stats).forEach((k) => delete stats[k]); await MZ.storage.remove("mz:stats"); return true; };
  const basePrio = (id) => (cfg.meta[id] && cfg.meta[id].priority) || (plugins[id] && plugins[id].priority) || 0;
  // priority from the manifest, adjusted by how this phone has actually done
  const score = (id) => {
    if (!cfg.race.learn) return basePrio(id);
    const s = stats[id]; if (!s || s.ok + s.fail < 3) return basePrio(id);
    const rel = (s.ok + s.played) / (s.ok + s.fail + s.played + s.broken + 1);
    const speed = s.ms ? Math.max(0, 1 - s.ms / 8000) : 0.5;
    return basePrio(id) * 0.5 + rel * 35 + speed * 15;
  };
  const prio = basePrio;
  // Off if the app user switched it off, else if remotely disabled, else the manifest flag.
  const userToggles = {};
  MZ.storage && MZ.storage.get && MZ.storage.get("mz:toggles").then((raw) => raw && Object.assign(userToggles, JSON.parse(raw))).catch(() => {});
  const enabled = (id) => {
    if (id in userToggles) return !!userToggles[id];
    if (((cfg.config || {}).disabled || []).includes(id)) return false;
    return cfg.meta[id] ? cfg.meta[id].enabled !== false : true;
  };
  MZ.setSourceEnabled = (id, on) => { if (on == null) delete userToggles[id]; else userToggles[id] = !!on; return MZ.storage.set("mz:toggles", JSON.stringify(userToggles)).then(() => enabled(id)); };
  // App profiles (sources.json config.profiles), e.g. "mozzatv":
  //   { onlyCountries: { huhu: ["KE"] }, blockHosts: ["youtube.com"] }
  // An app picks one with MZ.setProfile(name); it is changed remotely like any setting.
  let profileName = null;
  MZ.setProfile = (name) => { profileName = name || null; return MZ.profile(); };
  MZ.profile = () => (profileName && ((cfg.config || {}).profiles || {})[profileName]) || null;
  const srcAllowed = (s, country) => {
    const pr = MZ.profile(); const only = pr && pr.onlyCountries && pr.onlyCountries[s.source];
    return !only || (country && only.map((x) => String(x).toUpperCase()).includes(country));
  };
  const blockedHost = (url) => {
    const pr = MZ.profile(); const hosts = (pr && pr.blockHosts) || [];
    let h = ""; try { h = new URL(url).hostname.toLowerCase(); } catch (_) { h = String(url || "").toLowerCase(); }
    return hosts.some((b) => h === b || h.endsWith("." + b) || (!h.includes(".") && h.includes(b)));
  };
  MZ._blockedHost = blockedHost;
  const profiled = (list) => {
    const pr = MZ.profile(); if (!pr || !pr.onlyCountries) return list;
    const out = [];
    for (const c of list) {
      const sources = c.sources.filter((s) => srcAllowed(s, c.country));
      if (!sources.length) continue;
      out.push(sources.length === c.sources.length ? c : Object.assign({}, c, { sources, sourceCount: sources.length }));
    }
    return out;
  };
  const ids = (kind, opts = {}) => Object.keys(plugins)
    .filter((id) => (plugins[id].kinds || []).includes(kind) && enabled(id) && (opts.all || needsMet(id)))
    .sort((a, b) => score(b) - score(a));

  // ---- link checks: read only the playlist or the first bytes -------------
  const badUrls = new Set();
  const isPlaceholder = (s) => {
    const u = String(s.url || "");
    if (/aoneroom\.com\/other\/|\/notice\.mp4|1c7de0bd3393702d9191801f15f88f8d|9a0461bc39da389663bf3dbb17091d3f|b164fbfb4347792950bdfbfb563d39d9/i.test(u)) return "moviebox-clip";
    if (s.size && Number(s.size) === 824720) return "moviebox-clip";
    if (s.duration && s.expectDuration && Number(s.duration) < Number(s.expectDuration) * 0.5) return "too-short";
    return null;
  };
  // Live channels: a playlist can look fine while the video inside is dead or
  // hidden in images (black screen). Look at one real video piece.
  const magic = (b) => {
    if (b.length < 12) return "tiny";
    if (b[0] === 0x47) return "ts";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image";
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) return "image";
    if ((b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) || (b[0] === 0x42 && b[1] === 0x4d)) return "image";
    const box = String.fromCharCode(b[4], b[5], b[6], b[7]);
    if (/ftyp|moof|styp|sidx|emsg|free/.test(box)) return "mp4";
    if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return "id3";
    if (b[0] === 0xff && (b[1] & 0xf0) === 0xf0) return "aac";
    if (b[0] === 0x3c || b[0] === 0x7b) return "text";
    return "other";
  };
  async function deepCheck(s, text, base, headers, ms) {
    try {
      const pick = (t) => t.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
      let t = text, b = base;
      if (/#EXT-X-STREAM-INF/i.test(t)) {
        const v = pick(t)[0]; if (!v) return { ok: false, why: "no variant" };
        const r = await fetch(new URL(v, b).href, { headers, timeout: ms });
        if (r.status >= 400) return { ok: false, why: "variant HTTP " + r.status };
        t = await r.text(); b = r.url || b;
        if (!t.trimStart().startsWith("#EXTM3U")) return { ok: false, why: "variant not a playlist" };
      }
      if (/#EXT-X-KEY:METHOD=(AES-128|SAMPLE-AES)/i.test(t)) return { ok: true, why: "playlist (encrypted, not probed)" };
      const segs = pick(t); if (!segs.length) return { ok: false, why: "no video pieces" };
      const seg = new URL(segs[segs.length - 1], b).href;
      const r = await fetch(seg, { headers: Object.assign({}, headers, { Range: "bytes=0-65535" }), timeout: ms });
      if (r.status >= 400) return { ok: false, why: "video HTTP " + r.status };
      const bytes = new Uint8Array(await r.arrayBuffer());
      const kind = magic(bytes);
      if (kind === "text") return { ok: false, why: "video is a web page" };
      if (kind === "tiny") return { ok: false, why: "video empty" };
      if (kind === "image" || kind === "other") s.live = Object.assign({}, s.live || {}, { unwrap: true });
      return { ok: true, why: "video " + (kind === "other" ? "hidden" : kind) };
    } catch (e) { return { ok: true, soft: true, why: "playlist (video check timed out)" }; }
  }
  MZ.validate = async (s, opts = {}) => {
    if (!s || !s.url) return { ok: false, why: "no url" };
    if (badUrls.has(s.url)) return { ok: false, why: "reported broken" };
    const ph = isPlaceholder(s); if (ph) return { ok: false, why: ph };
    if (s.type === "dash" || /\.mpd(\?|$)/i.test(s.url)) return { ok: true, why: "dash (not probed)" };
    const headers = Object.assign({}, s.headers || {});
    const ms = opts.timeoutMs || cfg.race.validateTimeoutMs;
    try {
      if (s.type === "hls" || /\.m3u8/i.test(s.url)) {
        const r = await fetch(s.url, { headers, timeout: ms });
        if (r.status >= 400) return { ok: false, why: "HTTP " + r.status };
        const t = (await r.text()).trimStart();
        if (!t.startsWith("#EXTM3U")) return { ok: false, why: "not a playlist" };
        if (!/#EXT-X-STREAM-INF|#EXTINF/i.test(t)) return { ok: false, why: "empty playlist" };
        const tracks = (type) => [...t.matchAll(new RegExp("#EXT-X-MEDIA:[^\\n]*TYPE=" + type + "[^\\n]*", "g"))].map((m) => ({ language: ((m[0].match(/LANGUAGE="([^"]+)"/) || [])[1] || "").toLowerCase().slice(0, 2) || null, name: (m[0].match(/NAME="([^"]+)"/) || [])[1] || null, default: /DEFAULT=YES/.test(m[0]) }));
        const au = tracks("AUDIO"), tx = tracks("SUBTITLES");
        if (au.length) s.audio = au; if (tx.length) s.textTracks = tx;
        if (opts.deep) return await deepCheck(s, t, r.url || s.url, headers, ms);
        return { ok: true, why: "playlist" };
      }
      headers.Range = "bytes=0-2047";
      const r = await fetch(s.url, { headers, timeout: ms });
      if (r.status !== 200 && r.status !== 206) return { ok: false, why: "HTTP " + r.status };
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      if (/text\/html|application\/json/.test(ct)) return { ok: false, why: "not media (" + ct + ")" };
      const range = r.headers.get("content-range"); const total = range ? Number(range.split("/")[1]) : Number(r.headers.get("content-length") || 0);
      if (total && total === 824720) return { ok: false, why: "moviebox-clip" };
      return { ok: true, why: "media", bytes: total || null };
    } catch (e) { return { ok: false, why: String(e.message || e) }; }
  };

  // ---- link cache (memory + phone storage) ---------------------------------
  const memCache = new Map();
  const reqKey = (req) => [req.kind, req.tmdbId || req.imdbId || req.anilistId || "", req.tmdbId || req.imdbId || req.anilistId ? "" : (req.title || "") + "(" + (req.year || "") + ")", req.season || "", req.episode || "", req.dub ? "dub" : "", req.channelKey || req.channelId || "", req.matchId || ""].join(":");
  const cacheGet = async (key) => {
    const now = Date.now(); let e = memCache.get(key);
    if (!e) { try { const raw = await MZ.storage.get("mz:c:" + key); if (raw) e = JSON.parse(raw); } catch (_) {} }
    if (!e || e.exp < now) return null;
    e.streams = (e.streams || []).filter((s) => !badUrls.has(s.url)); return e.streams.length ? e : null;
  };
  const cachePut = (key, streams, minutes) => {
    if (!streams.length) return; const e = { exp: Date.now() + minutes * 60000, streams };
    memCache.set(key, e); if (memCache.size > 300) memCache.delete(memCache.keys().next().value);
    MZ.storage.set("mz:c:" + key, JSON.stringify(e)).catch(() => {});
  };
  MZ.clearCache = async (req) => { if (req) { const k = reqKey(req); memCache.delete(k); await MZ.storage.remove("mz:c:" + k); } else memCache.clear(); return true; };

  // ---- the race --------------------------------------------------------------
  // jobs: [{ id, run: () => Promise<{streams}> }]. Calls onStream for every
  // checked link as it arrives; resolves `first` on the first good one and
  // `all` when done (grace period after first, or hard deadline).
  const sessions = new Map(); let sessionSeq = 0;
  function race(jobs, r, opts = {}) {
    const session = { id: String(++sessionSeq), streams: [], done: false };
    sessions.set(session.id, session); if (sessions.size > 50) sessions.delete(sessions.keys().next().value);
    let firstResolve; const first = new Promise((res) => (firstResolve = res));
    let allResolve; const all = new Promise((res) => (allResolve = res));
    const seen = new Set(); let left = jobs.length, grace = null, checking = 0;
    // Link checks run a few at a time so they don't choke a slow phone connection.
    const slow = []; const waiting = []; let active = 0; const maxChecks = r.validateConcurrency || 6;
    const pumpChecks = () => { while (active < maxChecks && waiting.length) { active++; waiting.shift()().finally(() => { active--; pumpChecks(); }); } };
    const queueCheck = (fn) => { waiting.push(fn); pumpChecks(); };
    const finish = () => {
      if (session.done) return; session.done = true; clearTimeout(hard); clearTimeout(grace);
      // nothing passed in time: hand back the links that only timed out rather than nothing
      if (!session.streams.length && slow.length) session.streams.push(...slow);
      // links whose video was actually fetched go first, then ones only the playlist answered for
      session.streams.sort((a, b) => (b.checked === true) - (a.checked === true) || (!!a.soft) - (!!b.soft) || b.score - a.score);
      firstResolve(session.streams[0] || null); allResolve(session.streams);
      emit("done", { session: session.id, count: session.streams.length });
    };
    const hard = setTimeout(finish, r.hardDeadlineMs);
    const maybeDone = () => { if (left === 0 && checking === 0) finish(); };
    const accept = (s) => {
      if (session.done) return;
      session.streams.push(s);
      if (r.validate === false || !s.soft) firstResolve(s);
      if (opts.onStream) { try { opts.onStream(s); } catch (_) {} }
      emit("stream", { session: session.id, stream: s });
      if (!grace) grace = setTimeout(finish, r.graceAfterFirstMs);
    };
    if (!left) finish();
    jobs.forEach((job) => {
      const t0 = Date.now();
      withTimeout(job.run(), job.timeoutMs || r.providerTimeoutMs).then((res) => {
        const list = (res && res.streams) || [];
        record(job.id, list.length > 0, Date.now() - t0);
        list.forEach((s) => {
          if (seen.has(s.url) || badUrls.has(s.url) || blockedHost(s.url)) return; seen.add(s.url);
          const item = Object.assign({ source: job.id, priority: prio(job.id), score: score(job.id), ms: Date.now() - t0 }, s);
          if (isPlaceholder(item)) { MZ.note(job.id, "placeholder"); return; }
          const meta = cfg.meta[job.id] || {};
          if (r.validate === false || meta.noValidate) return accept(item);
          checking++;
          queueCheck(() => MZ.validate(item, { deep: !!r.deep && !meta.noDeep, timeoutMs: meta.validateTimeoutMs || r.validateTimeoutMs || undefined }).then((v) => {
            item.checked = v.ok; item.check = v.why; if (v.soft) item.soft = true;
            if (v.ok) accept(item);
            else { MZ.note(job.id, "badlink"); if (/timeout|abort/i.test(v.why || "")) slow.push(Object.assign(item, { checked: false, soft: true })); }
          }).finally(() => { checking--; maybeDone(); }));
        });
      }).catch(() => record(job.id, false, Date.now() - t0)).finally(() => { left--; maybeDone(); });
    });
    return { session, first, all };
  }
  const pluginJobs = (req, list) => list.filter((id) => plugins[id]).map((id) => ({ id, run: () => MZ.run(id, req), timeoutMs: (cfg.meta[id] && cfg.meta[id].timeoutMs) || undefined }));

  // Every working link for a movie / episode / anime episode, best first.
  // One search per title at a time: a prefetch started on the details page is
  // reused when the user taps Play, instead of starting again from zero.
  const inflight = new Map();
  const searchFor = (req, opts, r, key) => {
    const plain = !opts.only && !opts.noCache && !opts.onStream && !opts.sources && !opts.kinds;
    const hit = plain && inflight.get(key);
    if (hit && !hit.session.done) return hit;
    const run = race(pluginJobs(req, opts.only || ids(req.kind, opts)), r, opts);
    run.all.then((streams) => cachePut(key, streams, req.kind === "live" ? r.liveCacheMinutes : r.cacheMinutes));
    if (plain) { inflight.set(key, run); run.all.finally(() => { if (inflight.get(key) === run) inflight.delete(key); }); }
    return run;
  };
  MZ.resolve = async (req, opts = {}) => {
    await loadStats();
    const r = Object.assign({}, cfg.race, opts); const key = reqKey(req);
    if (!opts.noCache) { const c = await cacheGet(key); if (c) return { ok: true, streams: c.streams, cached: true }; }
    const { all, session } = searchFor(req, opts, r, key);
    const streams = await all;
    return { ok: streams.length > 0, streams, session: session.id };
  };
  // Returns as soon as ONE checked link is ready; the rest keep arriving as
  // backups (MZ.backups(session) or "stream" events to the app).
  MZ.resolveFirst = async (req, opts = {}) => {
    await loadStats();
    const r = Object.assign({}, cfg.race, opts); const key = reqKey(req);
    if (!opts.noCache) { const c = await cacheGet(key); if (c) return { ok: true, stream: c.streams[0], backups: c.streams.slice(1), cached: true }; }
    const { first, session } = searchFor(req, opts, r, key);
    const stream = await first;
    return { ok: !!stream, stream, session: session.id, backups: session.streams.filter((s) => s !== stream) };
  };
  MZ.backups = (sessionId) => { const s = sessions.get(String(sessionId)); return s ? { done: s.done, streams: s.streams } : { done: true, streams: [] }; };
  // Start finding links before the user taps Play (details page opened,
  // poster focused on TV, next episode, Continue Watching). Cheap to call often.
  const prefetching = new Map();
  MZ.prefetch = (reqs, opts = {}) => {
    (Array.isArray(reqs) ? reqs : [reqs]).forEach((req) => {
      const key = reqKey(req); if (prefetching.has(key)) return;
      const p = (req.kind === "live" && req.channel ? MZ.resolveChannel(req.channel, opts) : MZ.resolve(req, opts)).catch(() => null).finally(() => setTimeout(() => prefetching.delete(key), 30000));
      prefetching.set(key, p);
    });
    return { started: true, pending: prefetching.size };
  };

  // ===================== LIVE TV =============================================
  const COUNTRY_CODES = { usa: "US", us: "US", uk: "GB", gb: "GB", de: "DE", ger: "DE", fr: "FR", es: "ES", spain: "ES", it: "IT", italy: "IT", nl: "NL", pt: "PT", br: "BR", ca: "CA", au: "AU", nz: "NZ", ie: "IE", tr: "TR", turkey: "TR", pl: "PL", ro: "RO", bg: "BG", hr: "HR", rs: "RS", serbia: "RS", croatia: "HR", bih: "BA", se: "SE", dk: "DK", denmark: "DK", no: "NO", fi: "FI", gr: "GR", greece: "GR", ru: "RU", ar: "AR", mx: "MX", in: "IN", pk: "PK", za: "ZA", ke: "KE", ng: "NG", uae: "AE", ae: "AE", qa: "QA", sa: "SA", israel: "IL", il: "IL", at: "AT", ch: "CH", be: "BE", al: "AL", my: "MY", ph: "PH", latam: "LATAM", arabia: "ARAB" };
  const GROUP_COUNTRIES = { germany: "DE", turkey: "TR", arabia: "ARAB", france: "FR", "france sport": "FR", albania: "AL", "united kingdom": "GB", poland: "PL", italy: "IT", balkans: "BALKANS", russia: "RU", spain: "ES", romania: "RO", portugal: "PT", netherlands: "NL", bulgaria: "BG", croatia: "HR" };
  const CATS = [
    ["adult", /(^|\b)(18\+|xxx|adult|playboy|hustler|brazzers|penthouse|dorcel|vivid|redlight|private tv|blue hustler|venus|erox|babes|hot ?club|pink ?x)(\b|$)/i],
    ["kids", /kid|cartoon|nick|disney|boomerang|baby ?tv|duck ?tv|junior|toon|pbs kids|kika|cartoonito|jim ?jam|spacetoon|minimax|da vinci|gulli|tiji|piwi|super rtl|teen ?nick|universal kids/i],
    ["sports", /sport|spor\b|espn|bein|dazn|tnt sports|supersport|eleven|arena|nba|nfl|nhl|mlb|golf|tennis|\bf1\b|motor|racing|fight|ufc|wwe|premier league|laliga|bundesliga|serie a|cricket|astro|setanta|willow|sportsnet|tsn|movistar (liga|depor)|ziggo|viaplay|eurosport|polsat sport|nova sport|digi sport|alkass|abu dhabi sports|ssc|ad sports|rally|racing|match!|sky sport|canal\+ sport|rmc sport|fox sports|acc network|big ten|sec network|tyc|tudn|gol\b|ptv sports/i],
    ["news", /news|cnn|bbc world|msnbc|cnbc|bloomberg|al ?jazeera|euronews|france 24|dw\b|rt\b|nhk world|sky tg|tg ?24|24 ?h|noticias|nachrichten|haber|info\b|n-tv|welt|lci|bfm|cnews|franceinfo|i24/i],
    ["movies", /movie|cinema|film|kino|cine|hbo|cinemax|showtime|starz|paramount|mgm|tcm|amc|sky cinema|sony max|zee cinema|star movies|action|thriller|blockbuster|filmbox/i],
    ["documentary", /discovery|nat ?geo|national geographic|history|docu|wild|nature|planet|animal|science|investigation|crime|viasat (explore|history|nature)|ahc|smithsonian|curiosity/i],
    ["music", /music|mtv|hits|vh1|\bfm\b|radio|jazz|vevo|trace|kiss|club|dance|country music|clubbing/i],
    ["religion", /church|gospel|christ|islam|quran|god|catholic|faith|bible|tbn|daystar|sunnah|makkah|madinah|ewtn|hope|praise|glory|ministr|jesus|prayer|loveworld|3abn|sat ?7|emmanuel/i],
    ["shopping", /shop|qvc|hsn|teleshop/i],
    ["weather", /weather|meteo/i],
  ];
  const categoryOf = (name, group) => { const t = name + " " + (group || ""); for (const [c, re] of CATS) if (re.test(t)) return c; return "entertainment"; };
  const cleanName = (n) => String(n || "")
    .replace(/\s*\((?:\d+|backup[^)]*|live during events only)\)\s*/gi, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/^\s*(?:4k|uhd|fhd|hd|sd)?\s*[a-z]{2,3}\s*[:|]\s*/i, "")
    .replace(/\bB\*\*N\b/gi, "BEIN")
    .replace(/\b(hevc|raw|h265|h264|backup|\+1)\b/gi, " ")
    .replace(/\b(uhd|fhd|hd\+?|sd|4k|1080p|720p|540p|50fps)\b/gi, " ")
    .replace(/\s+/g, " ").trim();
  const splitCountry = (name) => {
    const m = name.match(/\s+\(?([A-Za-z]{2,7})\)?$/);
    if (m && COUNTRY_CODES[m[1].toLowerCase()] && !/^(tv|one|two|max|plus|news|live|hd|mix|action|kids)$/i.test(m[1])) return { base: name.slice(0, m.index).trim(), cc: COUNTRY_CODES[m[1].toLowerCase()] };
    return { base: name, cc: null };
  };
  const nkeyLatin = (n) => n.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
  // Names in other scripts (Cyrillic, Chinese, Arabic) keep their letters, so they are not all merged into one channel.
  const nkey = (n) => nkeyLatin(String(n || "")) || String(n || "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  // ---- logos for channels whose source sends none (iptv-org database, public domain)
  const LOGOS_URL = "https://raw.githubusercontent.com/abelmutinda9-rgb/mz-kit/main/dist/logos.json";
  // Keep in step with logoKey() in tools/logos.mjs.
  const LOGO_SYN = [[/\bpro\s*7\b/g, "prosieben"], [/\bkabel\s*1\b/g, "kabel eins"], [/\bt rk\b/g, "turk"]];
  const logoLatin = (n) => { let x = String(n || "").toLowerCase(); for (const [r, v] of LOGO_SYN) x = x.replace(r, v);
    return x.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/sp0rt/g, "sport").replace(/&/g, "and").replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(hd|fhd|uhd|sd|4k|hdr|tv|channel|television|\d{3,4}p|vip|plus)\b|\+/g, " ").replace(/[^a-z0-9]+/g, ""); };
  const logoKey = (n) => logoLatin(n) || String(n || "").toLowerCase().normalize("NFKC").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^\p{L}\p{N}]+/gu, "");
  // Our country codes vs the logo database's (it uses UK, and real countries for regions).
  const LOGO_CC = { GB: ["UK"], ARAB: ["SA", "AE", "QA", "EG", "LB", "KW"], BALKANS: ["RS", "HR", "BA", "SI", "MK", "ME"], LATAM: ["MX", "AR", "CO", "CL"] };
  const LOGO_FAMILY = /\s+(premium|premuim|bar|event|live|extra|select|special|max|ultra|classics?|fun|action|hits?)?\s*\d*\s*\+?\s*$/i;
  const LOGO_COUNTRY_WORDS = /\s+(france|romania|poland|czech|cz|uk|usa|us|spain|espana|italy|italia|germany|deutschland|portugal|brasil|brazil|arg|argentina|mexico|mx|turkey|serbia|croatia|greece|netherlands|belgium|arabia|arab|ksa|mena|asia|africa|canada|australia|india|israel|hungary|bulgaria|slovakia|denmark|sweden|norway|finland|east|west|latam|latino)$/i;
  // Main spoken language by country, so apps can show English channels first or only.
  const LANG = { US: "en", GB: "en", IE: "en", AU: "en", NZ: "en", CA: "en", KE: "en", NG: "en", ZA: "en", GH: "en", UG: "en", TZ: "en", ZM: "en", ZW: "en", RW: "en", JM: "en", TT: "en", PH: "en", SG: "en", MT: "en",
    DE: "de", AT: "de", CH: "de", FR: "fr", BE: "fr", ES: "es", MX: "es", AR: "es", CL: "es", CO: "es", PE: "es", VE: "es", DO: "es", EC: "es", LATAM: "es", IT: "it", PT: "pt", BR: "pt", NL: "nl", TR: "tr",
    ARAB: "ar", AE: "ar", SA: "ar", QA: "ar", EG: "ar", MA: "ar", DZ: "ar", TN: "ar", IQ: "ar", JO: "ar", LB: "ar", KW: "ar", PL: "pl", RO: "ro", RU: "ru", UA: "uk", BG: "bg", GR: "el", HR: "hr", RS: "sr", BA: "bs", BALKANS: "sr",
    AL: "sq", HU: "hu", CZ: "cs", SK: "sk", SE: "sv", DK: "da", NO: "no", FI: "fi", IL: "he", IR: "fa", IN: "hi", PK: "ur", ID: "id", MY: "ms", TH: "th", VN: "vi", CN: "zh", JP: "ja", KR: "ko" };
  let logoMap = null; let logoLoading = null;
  const LOGO_STORE = "mz:logos2";
  function logoLookup(idx, pre, e) {
    const s1 = e.name.replace(LOGO_COUNTRY_WORDS, ""); const s2 = s1.replace(/\s*\d+\s*\+?\s*$/, ""); const s3 = s2.replace(LOGO_FAMILY, "");
    const keys = [...new Set([logoKey(e.name), logoKey(s1), logoKey(s2), logoKey(s3)])].filter(Boolean);
    const ccs = [e.country || "", ...(LOGO_CC[e.country] || [])];
    for (const k of keys) {
      for (const cc of ccs) { const i = idx.c[k + "|" + cc]; if (i !== undefined) return i; }
      if (idx.n[k] !== undefined) return idx.n[k];
    }
    if (idx.m) for (const k of keys) if (idx.m[k] !== undefined) return idx.m[k];
    // close names in the same country: "WDR" -> "WDR Fernsehen", "BBC One London" -> "BBC One"
    for (const k of keys) for (const cc of ccs) {
      const L = pre[cc]; if (!L) continue;
      if (k.length >= 3) { const h = L.find((x) => x.startsWith(k)); if (h) return idx.c[h + "|" + cc]; }
      let h = null; for (const x of L) if (x.length >= 5 && x.length < k.length && k.startsWith(x)) h = x;
      if (h) return idx.c[h + "|" + cc];
    }
    return null;
  }
  async function loadLogoIndex(missing) {
    const r = await fetch((cfg.config && cfg.config.logosUrl) || LOGOS_URL, { timeout: 30000 });
    if (r.status >= 400) throw new Error("logos HTTP " + r.status);
    const idx = await r.json();
    const url = (i) => { const x = idx.urls[i]; const m = /^(\d+):/.exec(x); return m ? idx.prefixes[+m[1]] + x.slice(m[0].length) : x; };
    const pre = {};
    for (const ck of Object.keys(idx.c)) { const j = ck.lastIndexOf("|"); const cc = ck.slice(j + 1); (pre[cc] || (pre[cc] = [])).push(ck.slice(0, j)); }
    for (const cc in pre) pre[cc].sort((a, b) => a.length - b.length);
    const map = Object.assign({}, logoMap && logoMap.exp > Date.now() ? logoMap.map : {});
    for (const e of missing) { const hit = logoLookup(idx, pre, e); map[e.key] = hit === null || hit === undefined ? 0 : url(hit); }
    logoMap = { exp: Date.now() + 7 * 86400000, map };
    MZ.storage.set(LOGO_STORE, JSON.stringify(logoMap)).catch(() => {});
  }
  const applyLogos = (list) => { let n = 0; if (logoMap) for (const e of list) if (!e.logo) { const l = logoMap.map[e.key]; if (l) { e.logo = l; n++; } } return n; };
  // Fills logos in place. If the logo list is slow to download, the fill finishes
  // later and onLate(count) runs, so saved channel lists get their logos too.
  async function fillLogos(list, onLate) {
    const missing = list.filter((e) => !e.logo);
    if (!missing.length) return 0;
    if (!logoMap) { try { const raw = await MZ.storage.get(LOGO_STORE); if (raw) logoMap = JSON.parse(raw); } catch (_) {} }
    const unknown = (m) => missing.filter((e) => !(e.key in m.map)).length;
    if (!logoMap || logoMap.exp < Date.now() || unknown(logoMap) > Math.max(50, missing.length * 0.05)) {
      if (!logoLoading) logoLoading = loadLogoIndex(missing).finally(() => { logoLoading = null; });
      const job = logoLoading;
      try { await withTimeout(job, 8000); } catch (_) {
        job.then(() => { const n = applyLogos(list); if (n && onLate) onLate(n); }).catch(() => {});
        return applyLogos(list);
      }
    }
    return applyLogos(list);
  }
  let channelCache = null; let channelLoading = null;
  // Merge per-source channel lists into one list (same channel from several sources = one entry).
  async function mergeChannels(per) {
      const map = new Map();
    per.forEach((p) => {
      if (p.status !== "fulfilled") return;
      (p.value.list || []).forEach((c) => {
        if (c.event) return; // one-off games live under MZ.matches
        const raw = String(c.name || "").trim(); if (!raw) return;
        const cleaned = cleanName(raw); const { base, cc } = splitCountry(cleaned);
        const country = c.country || cc || GROUP_COUNTRIES[String(c.group || "").toLowerCase()] || null;
        const key = nkey(base) + "|" + (country || "");
        let e = map.get(key);
        if (!e) map.set(key, (e = { key, name: base || cleaned, country, countryName: c.countryName || null, category: c.category || categoryOf(base, c.group), adult: false, logo: c.logo || null, sources: [] }));
        if (!e.logo && c.logo) e.logo = c.logo;
        if (!e.countryName && c.countryName) e.countryName = c.countryName;
        e.sources.push({ source: p.value.id, channelId: c.id, name: raw, group: c.group || null, language: c.language || null });
      });
    });
    // channels with no country fold into the single same-named channel that has one
    const byName = new Map();
    for (const e of map.values()) { const n = e.key.split("|")[0]; (byName.get(n) || byName.set(n, []).get(n)).push(e); }
    for (const list of byName.values()) {
      const none = list.find((e) => !e.country); const withC = list.filter((e) => e.country);
      if (none && withC.length === 1) { withC[0].sources.push(...none.sources); if (!withC[0].logo) withC[0].logo = none.logo; map.delete(none.key); }
    }
    const list = Array.from(map.values()).map((e) => {
      e.adult = e.category === "adult"; e.sourceCount = e.sources.length; e.language = LANG[e.country] || null;
      e.sources.sort((a, b) => score(b.source) - score(a.source)); return e;
    }).sort((a, b) => b.sourceCount - a.sourceCount || a.name.localeCompare(b.name));
    if (MZ._annotate) { try { MZ._annotate(list); } catch (e) { MZ.log && MZ.log("annotate", String(e)); } }
    await fillLogos(list, () => { if (channelCache && channelCache.list === list) { saveChannels(list, Math.max(0, (channelCache.exp - Date.now()) / 3600000)); emit("channels", { count: list.length, logos: true }); } }).catch(() => {});
    return list;
  }
  const saveChannels = (list, hours) => {
    channelCache = { exp: Date.now() + hours * 3600000, at: Date.now(), list };
    MZ.storage.set("mz:channels", JSON.stringify(channelCache)).catch(() => {});
    return list;
  };
  // Full refresh from every live source. Each source has its own time limit,
  // so one slow site never holds up the others for long.
  async function fetchAllChannels() {
    const per = await Promise.allSettled(ids("live", { all: true }).filter((id) => plugins[id].channels)
      .map(async (id) => ({ id, list: await withTimeout(plugins[id].channels(), cfg.race.channelSourceTimeoutMs || 30000) })));
    return mergeChannels(per);
  }
  function refreshInBackground() {
    if (channelLoading) return channelLoading;
    channelLoading = fetchAllChannels().then((list) => {
      if (list.length) { saveChannels(list, cfg.race.channelListHours); emit("channels", { count: list.length }); }
      return list;
    }).catch(() => (channelCache && channelCache.list) || []).finally(() => { channelLoading = null; });
    return channelLoading;
  }
  // Ready-made list built daily on GitHub (config.channelSnapshot), so a phone
  // with nothing saved still shows channels in a second or two.
  async function snapshotChannels() {
    const url = cfg.config && cfg.config.channelSnapshot; if (!url) return null;
    try { const r = await fetch(url, { timeout: (cfg.race && cfg.race.snapshotTimeoutMs) || 25000 }); if (!r.ok) return null; const j = await r.json(); return Array.isArray(j) ? j : j && Array.isArray(j.list) ? j.list : null; } catch (_) { return null; }
  }
  // Users never wait on a refresh: a saved list (even an old one) shows at
  // once and is refreshed quietly; the app gets an "channels" event when the
  // new list is ready.
  async function loadChannels(refresh) {
    if (refresh) return refreshInBackground();
    if (!channelCache) { try { const raw = await MZ.storage.get("mz:channels"); if (raw) { const c = JSON.parse(raw); if (c && Array.isArray(c.list) && c.list.length) channelCache = c; } } catch (_) {} }
    if (channelCache) {
      if (channelCache.exp <= Date.now()) refreshInBackground();
      else if (!channelCache.logosChecked) {
        // lists saved before the logo list arrived (or from older engines) get their logos now
        channelCache.logosChecked = true; const saved = channelCache;
        const done = (n) => { if (n && channelCache === saved) { MZ.storage.set("mz:channels", JSON.stringify(saved)).catch(() => {}); emit("channels", { count: saved.list.length, logos: true }); } };
        fillLogos(saved.list, done).then(done).catch(() => {});
      }
      return channelCache.list;
    }
    const live = refreshInBackground();
    const snap = await Promise.race([snapshotChannels(), live.then(() => null)]);
    if (snap && snap.length && !channelCache) { channelCache = { exp: 0, at: Date.now(), list: snap }; return snap; }
    return live;
  }
  MZ.channelsInfo = () => ({ count: channelCache ? channelCache.list.length : 0, savedAt: channelCache ? channelCache.at || null : null, refreshing: !!channelLoading });
  // Merged channel list. opts: { country, category, q, adult (default false), source, limit, offset, refresh }
  MZ.channels = async (opts = {}) => {
    let list = profiled(await loadChannels(opts.refresh));
    if (!opts.adult) list = list.filter((c) => !c.adult);
    if (opts.country) { const cc = String(opts.country).toUpperCase(); list = list.filter((c) => c.country === cc); }
    if (opts.category) list = list.filter((c) => c.category === opts.category);
    // language: "en" or ["en","sw"] keeps only those; prefer (default "en", or config.language) puts them first.
    const langs = (v) => (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
    if (opts.language) { const L = langs(opts.language); list = list.filter((c) => L.includes(c.language)); }
    const prefer = langs(opts.prefer !== undefined ? opts.prefer || "" : (cfg.config && cfg.config.language) || "en");
    if (prefer.length) list = list.map((c, i) => [prefer.includes(c.language) ? 0 : 1, i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    if (opts.source) list = list.filter((c) => c.sources.some((s) => s.source === opts.source));
    if (opts.q) {
      const q = nkey(String(opts.q)); const words = q.split(" ").filter(Boolean);
      list = list.map((c) => { const n = nkey(c.name); const sc = n === q ? 3 : n.startsWith(q) ? 2 : words.every((w) => n.includes(w)) ? 1 : 0; return [sc, c]; })
        .filter(([s]) => s > 0).sort((a, b) => b[0] - a[0] || (prefer.includes(b[1].language) - prefer.includes(a[1].language)) || b[1].sourceCount - a[1].sourceCount).map(([, c]) => c);
    }
    if (opts.offset || opts.limit) list = list.slice(opts.offset || 0, (opts.offset || 0) + (opts.limit || list.length));
    return list;
  };
  MZ.searchChannels = (q, opts = {}) => MZ.channels(Object.assign({}, opts, { q }));
  // Countries and categories with counts, for building the channel browser.
  MZ.channelFilters = async (opts = {}) => {
    const list = profiled(await loadChannels(opts.refresh)).filter((c) => opts.adult || !c.adult);
    const countries = {}, categories = {}, languages = {};
    list.forEach((c) => { const l = c.language || "other"; languages[l] = (languages[l] || 0) + 1; });
    list.forEach((c) => { const k = c.country || "INTL"; countries[k] = countries[k] || { code: k, name: c.countryName || null, count: 0 }; countries[k].count++; if (!countries[k].name && c.countryName) countries[k].name = c.countryName; categories[c.category] = (categories[c.category] || 0) + 1; });
    return { total: list.length, countries: Object.values(countries).sort((a, b) => b.count - a.count), categories, languages };
  };
  MZ.channel = async (key) => profiled(await loadChannels()).find((c) => c.key === key) || null;
  // Now/next guide for a channel, when one of its sources has it.
  MZ.guide = async (channel) => {
    const ch = typeof channel === "string" ? await MZ.channel(channel) : channel; if (!ch) return null;
    for (const s of ch.sources) { const p = plugins[s.source]; if (p && p.guide) { try { const g = await p.guide(s.channelId); if (g && g.length) return g; } catch (_) {} } }
    return null;
  };
  // Every source of one channel raced; first checked stream wins, rest are backups.
  MZ.resolveChannel = async (channel, opts = {}) => {
    await loadStats();
    const ch = typeof channel === "string" ? await MZ.channel(channel) : channel;
    if (!ch) return { ok: false, streams: [], error: "unknown channel" };
    const r = Object.assign({}, cfg.race, { providerTimeoutMs: cfg.race.providerTimeoutMs * 2, hardDeadlineMs: cfg.race.hardDeadlineMs + 4000, deep: true, validate: true, validateTimeoutMs: cfg.race.liveValidateTimeoutMs || 5000 }, opts);
    const key = "live:" + (ch.key || ch.name);
    if (!opts.noCache) { const c = await cacheGet(key); if (c) return { ok: true, stream: c.streams[0], streams: c.streams, cached: true }; }
    const jobs = (ch.sources || []).filter((s) => plugins[s.source] && enabled(s.source) && needsMet(s.source) && srcAllowed(s, ch.country))
      .map((s) => ({ id: s.source, run: () => MZ.run(s.source, { kind: "live", channelId: s.channelId }) }));
    const { first, all, session } = race(jobs, r, opts);
    all.then((streams) => cachePut(key, streams, r.liveCacheMinutes));
    if (opts.first) { const stream = await first; return { ok: !!stream, stream, session: session.id, streams: session.streams }; }
    const streams = await all;
    return { ok: streams.length > 0, stream: streams[0] || null, streams, session: session.id };
  };

  // ===================== LIVE SPORTS =========================================
  const teamKey = (n) => nkey(String(n || "").replace(/\b(fc|cf|sc|afc|ac|cd|ud|sk|fk|club|de|the|united|city)\b/gi, " ")).replace(/\s+/g, " ").trim();
  const splitTeams = (title) => {
    const t = String(title || "").replace(/^[^\p{L}\p{N}]+/u, "");
    const m = t.match(/^(.+?)\s+(?:vs\.?|v\.?|at|@|-)\s+(.+?)(?:\s*[|(\[].*)?$/i);
    return m ? { home: m[1].trim(), away: m[2].trim() } : null;
  };
  const SPORT = (s) => { s = String(s || "").toLowerCase(); if (/soccer|football(?! am)|⚽/.test(s) && !/american/.test(s)) return "football"; if (/american football|nfl|ncaaf|🏈/.test(s)) return "american-football"; if (/basket|nba|🏀/.test(s)) return "basketball"; if (/hockey|nhl|🏒/.test(s)) return "hockey"; if (/baseball|mlb|⚾/.test(s)) return "baseball"; if (/tennis|🎾/.test(s)) return "tennis"; if (/cricket|🏏/.test(s)) return "cricket"; if (/fight|mma|ufc|box|🥊/.test(s)) return "fighting"; if (/motor|f1|formula|racing|rally|🏎|🏁/.test(s)) return "motorsport"; if (/rugby|🏉/.test(s)) return "rugby"; if (/golf|⛳/.test(s)) return "golf"; if (/dart|🎯/.test(s)) return "darts"; return s || "other"; };
  // Each live source turns its feed into common match objects via plugin.matches().
  MZ.matches = async (opts = {}) => {
    await loadStats();
    const per = await Promise.allSettled(ids("live", { all: true }).filter((id) => plugins[id].matches)
      .map(async (id) => ({ id, list: await withTimeout(plugins[id].matches(), 25000) })));
    const out = [];
    const findSame = (m) => out.find((o) => {
      if (m.start && o.start && Math.abs(m.start - o.start) > 3 * 3600000) return false;
      if (m.home && o.home) { const a = [teamKey(m.home), teamKey(m.away)].sort().join("|"), b = [teamKey(o.home), teamKey(o.away)].sort().join("|"); if (a === b) return true;
        const ta = teamKey(m.home), tb = teamKey(o.home), ua = teamKey(m.away), ub = teamKey(o.away);
        return ta && tb && ua && ub && (ta.includes(tb) || tb.includes(ta)) && (ua.includes(ub) || ub.includes(ua)); }
      return nkey(m.title) === nkey(o.title);
    });
    per.forEach((p) => {
      if (p.status !== "fulfilled") return;
      (p.value.list || []).forEach((m) => {
        if (!m || !m.title) return;
        const teams = m.home ? { home: m.home, away: m.away } : splitTeams(m.title) || {};
        const item = { id: null, title: m.title, home: teams.home || null, away: teams.away || null, homeLogo: m.homeLogo || null, awayLogo: m.awayLogo || null,
          league: m.league || null, round: m.round || null, sport: SPORT(m.sport || m.title), start: m.start || null, end: m.end || null,
          status: m.status || null, score: m.score || null, logo: m.logo || null, poster: m.poster || null, streams: [] };
        const same = findSame(item);
        const ref = Object.assign({ source: p.value.id }, m.ref);
        if (same) {
          same.streams.push(ref);
          for (const k of ["home", "away", "homeLogo", "awayLogo", "league", "round", "score", "logo", "poster", "end"]) if (!same[k] && item[k]) same[k] = item[k];
          if (item.status === "live") same.status = "live";
        } else { item.streams.push(ref); out.push(item); }
      });
    });
    const now = Date.now();
    out.forEach((m, i) => {
      m.id = nkey((m.home || m.title) + " " + (m.away || "")).replace(/ /g, "-") + "-" + (m.start ? new Date(m.start).toISOString().slice(0, 10) : "x");
      if (!m.status) m.status = m.start && m.start <= now && (!m.end || m.end > now) ? "live" : m.start && m.start > now ? "upcoming" : m.end && m.end < now ? "finished" : "unknown";
      if (m.status === "upcoming" && m.start && m.start <= now) m.status = "live";
      m.sourceCount = m.streams.length;
    });
    if (opts.scores !== false && plugins.espn && plugins.espn.scores) {
      try {
        const sc = await withTimeout(plugins.espn.scores(), 8000);
        out.forEach((m) => { if (!m.home) return; const hit = sc.find((s) => { const a = [teamKey(s.home), teamKey(s.away)]; const b = [teamKey(m.home), teamKey(m.away)]; return a.every((x) => b.some((y) => x && y && (x.includes(y) || y.includes(x)))); });
          if (hit) { m.score = m.score || hit.score; m.clock = hit.clock || null; m.status = hit.status || m.status; m.homeLogo = m.homeLogo || hit.homeLogo; m.awayLogo = m.awayLogo || hit.awayLogo; m.league = m.league || hit.league; } });
      } catch (_) {}
    }
    let list = out;
    if (opts.sport) list = list.filter((m) => m.sport === opts.sport);
    if (opts.status) list = list.filter((m) => m.status === opts.status);
    if (opts.league) { const l = nkey(opts.league); list = list.filter((m) => m.league && nkey(m.league).includes(l)); }
    if (opts.q) { const q = nkey(opts.q); list = list.filter((m) => nkey(m.title + " " + (m.league || "")).includes(q)); }
    const order = { live: 0, upcoming: 1, unknown: 2, finished: 3 };
    return list.sort((a, b) => order[a.status] - order[b.status] || (a.start || 9e15) - (b.start || 9e15));
  };
  // Grouped view: live now, upcoming, by league.
  MZ.sports = async (opts = {}) => {
    const list = await MZ.matches(opts); const leagues = {};
    list.forEach((m) => { const l = m.league || "Other"; (leagues[l] = leagues[l] || []).push(m); });
    return { live: list.filter((m) => m.status === "live"), upcoming: list.filter((m) => m.status === "upcoming"), leagues };
  };
  // Every stream of one match raced.
  MZ.resolveMatch = async (match, opts = {}) => {
    await loadStats();
    const r = Object.assign({}, cfg.race, { providerTimeoutMs: cfg.race.providerTimeoutMs * 2, hardDeadlineMs: cfg.race.hardDeadlineMs + 4000, deep: true }, opts);
    // A stream ref may list several channels (channelIds); each becomes its own job, up to 4 per source.
    const refs = (match.streams || []).flatMap((s) => (Array.isArray(s.channelIds) ? s.channelIds.slice(0, opts.channelsPerSource || 4).map((c) => Object.assign({}, s, { channelId: c, channelIds: undefined })) : [s]));
    const jobs = refs.filter((s) => plugins[s.source] && enabled(s.source) && needsMet(s.source)).map((s) => ({ id: s.source, run: () => MZ.run(s.source, Object.assign({ kind: "live" }, s)) }));
    const { first, all, session } = race(jobs, r, opts);
    if (opts.first) { const stream = await first; return { ok: !!stream, stream, session: session.id, streams: session.streams }; }
    const streams = await all; return { ok: streams.length > 0, stream: streams[0] || null, streams, session: session.id };
  };
  MZ.scores = async (opts) => (plugins.espn && plugins.espn.scores ? plugins.espn.scores(opts) : []);
  // Raw per-source event feeds (v1).
  MZ.events = async () => {
    const per = await Promise.allSettled(ids("live", { all: true }).filter((id) => plugins[id].events)
      .map(async (id) => ({ source: id, events: await withTimeout(plugins[id].events(), 25000) })));
    return per.filter((p) => p.status === "fulfilled").map((p) => p.value);
  };
  MZ.list = () => Object.keys(plugins).map((id) => ({ id, name: (cfg.meta[id] && cfg.meta[id].name) || id, kinds: plugins[id].kinds || [], priority: prio(id), enabled: enabled(id),
    needs: (cfg.meta[id] && cfg.meta[id].needs) || plugins[id].needs || [], usable: enabled(id) && needsMet(id), runs: needsMet(id) ? "engine" : "browser" }));
  // Internals for runtime/extras.js (catalog, subtitles, languages, player helper).
  Object.defineProperty(MZ, "_i", { enumerable: false, value: { race, ids, enabled, needsMet, plugins, cfg, cacheGet, cachePut, reqKey, loadChannels, nkey, LANG, withTimeout, loadStats, score, prio } });
  globalThis.MZ = MZ;
  globalThis.CORE = MZ;
})();
