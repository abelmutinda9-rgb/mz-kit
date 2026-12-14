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

  const b64ToBytes = (b64) => { const s = atob(b64 || ""); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const bytesToB64 = (u8) => { let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); };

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
          language: s.language || s.lang || null, audio: s.audio || null, live: s.live || null,
        })) };
      } catch (e) { return { ok: false, error: String((e && e.message) || e), streams: [] }; }
    },
  };
  // ---- engine-level helpers any app can call -------------------------------
  const cfg = { race: { providerTimeoutMs: 6000, graceAfterFirstMs: 2500, hardDeadlineMs: 9000 }, meta: {} };
  MZ.__reply = (id, json) => {
    const p = pending[id]; if (!p) return; delete pending[id];
    try { p.resolve(typeof json === "string" ? JSON.parse(json) : json); } catch (e) { p.reject(e); }
  };
  // Apps pass the downloaded manifest so the engine knows priorities/timeouts.
  MZ.configure = (manifest) => {
    if (!manifest) return;
    if (manifest.race) Object.assign(cfg.race, manifest.race);
    (manifest.plugins || []).forEach((p) => { cfg.meta[p.id] = p; });
  };
  // Hidden-browser link sniffer provided by the app (optional).
  MZ.sniff = (opts) => native("mzSniff", opts).then((r) => (r && r.url) || null).catch(() => null);
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  const prio = (id) => (cfg.meta[id] && cfg.meta[id].priority) || 0;
  const ids = (kind) => Object.keys(plugins)
    .filter((id) => (plugins[id].kinds || []).includes(kind) && (cfg.meta[id] ? cfg.meta[id].enabled !== false : true))
    .sort((a, b) => prio(b) - prio(a));
  // One call that races every source of req.kind ("movie" | "tv" | "anime" | "live")
  // and returns all working links, best first. Apps can still race themselves via MZ.run.
  MZ.resolve = (req, opts = {}) => new Promise((done) => {
    const r = Object.assign({}, cfg.race, opts);
    const list = (opts.only || ids(req.kind)).filter((id) => plugins[id]);
    const results = []; const seen = new Set(); let left = list.length; let finished = false; let graceTimer = null; let hard = null;
    const finish = () => {
      if (finished) return; finished = true; clearTimeout(hard); clearTimeout(graceTimer);
      results.sort((a, b) => b.priority - a.priority);
      done({ ok: results.length > 0, streams: results });
    };
    if (!left) return finish();
    hard = setTimeout(finish, r.hardDeadlineMs);
    list.forEach((id) => {
      withTimeout(MZ.run(id, req), r.providerTimeoutMs).then((res) => {
        (res.streams || []).forEach((s) => {
          if (seen.has(s.url)) return; seen.add(s.url);
          results.push(Object.assign({ source: id, priority: prio(id) }, s));
        });
      }).catch(() => {}).finally(() => {
        left--;
        if (left === 0) return finish();
        if (results.length && !graceTimer && !finished) graceTimer = setTimeout(finish, r.graceAfterFirstMs);
      });
    });
  });
  const norm = (n) => String(n || "").toLowerCase().replace(/\b(hd|fhd|uhd|4k|sd|\d{3,4}p)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  // Every live channel from every live source, merged by name; each entry keeps
  // all its sources so MZ.resolveChannel can race them.
  MZ.channels = async () => {
    const per = await Promise.allSettled(ids("live").filter((id) => plugins[id].channels)
      .map(async (id) => ({ id, list: await withTimeout(plugins[id].channels(), 25000) })));
    const map = new Map();
    per.forEach((p) => {
      if (p.status !== "fulfilled") return;
      (p.value.list || []).forEach((c) => {
        const key = norm(c.name);
        let e = map.get(key);
        if (!e) map.set(key, (e = { key, name: c.name, group: c.group || null, logo: c.logo || null, sources: [] }));
        if (!e.logo && c.logo) e.logo = c.logo;
        e.sources.push({ source: p.value.id, channelId: c.id, group: c.group || null });
      });
    });
    return Array.from(map.values());
  };
  MZ.events = async () => {
    const per = await Promise.allSettled(ids("live").filter((id) => plugins[id].events)
      .map(async (id) => ({ source: id, events: await withTimeout(plugins[id].events(), 25000) })));
    return per.filter((p) => p.status === "fulfilled").map((p) => p.value);
  };
  // Race every source of one merged channel (from MZ.channels).
  MZ.resolveChannel = async (channel, opts = {}) => {
    const r = Object.assign({}, cfg.race, opts);
    const out = await Promise.allSettled((channel.sources || []).map((s) =>
      withTimeout(MZ.run(s.source, { kind: "live", channelId: s.channelId }), r.providerTimeoutMs * 2)
        .then((res) => (res.streams || []).map((x) => Object.assign({ source: s.source, priority: prio(s.source) }, x)))));
    const seen = new Set();
    const streams = out.filter((o) => o.status === "fulfilled").flatMap((o) => o.value).filter((x) => !seen.has(x.url) && seen.add(x.url)).sort((a, b) => b.priority - a.priority);
    return { ok: streams.length > 0, streams };
  };
  MZ.list = () => Object.keys(plugins).map((id) => ({ id, kinds: plugins[id].kinds || [], priority: prio(id) }));
  globalThis.MZ = MZ;
  globalThis.CORE = MZ;
})();
