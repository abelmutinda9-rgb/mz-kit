// Browser APIs the sources rely on, installed only when the host lacks them.
// A WebView already has all of these; QuickJS (the fast, browser-free engine
// used by Kotlin/Flutter apps) has none, so this file makes every non-browser
// source run there unchanged. Loaded before anything else in the prelude.
import URLImpl from "core-js-pure/stable/url/index.js";
import URLSearchParamsImpl from "core-js-pure/stable/url-search-params/index.js";

const g = globalThis;
g.self = g.self || g;

// ---- timers (host provides __mzTimer(id, ms) and calls __mzFireTimer(id)) ----
if (typeof g.setTimeout !== "function" && typeof g.__mzTimer === "function") {
  const timers = new Map(); let seq = 0;
  g.__mzFireTimer = (id) => {
    const t = timers.get(id); if (!t) return;
    if (t.repeat) g.__mzTimer(id, t.ms); else timers.delete(id);
    try { t.fn(...t.args); } catch (e) { g.console && console.error && console.error(String(e && e.stack || e)); }
  };
  g.setTimeout = (fn, ms = 0, ...args) => { const id = ++seq; timers.set(id, { fn, ms: Math.max(0, +ms || 0), args }); g.__mzTimer(id, Math.max(0, +ms || 0)); return id; };
  g.setInterval = (fn, ms = 0, ...args) => { const id = ++seq; timers.set(id, { fn, ms: Math.max(1, +ms || 1), args, repeat: true }); g.__mzTimer(id, Math.max(1, +ms || 1)); return id; };
  g.clearTimeout = g.clearInterval = (id) => { timers.delete(id); };
}
if (typeof g.queueMicrotask !== "function") g.queueMicrotask = (f) => Promise.resolve().then(f);
if (!g.performance) { const t0 = Date.now(); g.performance = { now: () => Date.now() - t0, timeOrigin: t0 }; }
if (!g.console) { const n = () => {}; g.console = { log: n, warn: n, error: n, info: n, debug: n }; }

// ---- URL ----
if (typeof g.URL !== "function") g.URL = URLImpl;
if (typeof g.URLSearchParams !== "function") g.URLSearchParams = URLSearchParamsImpl;

// ---- base64 ----
// QuickJS string concatenation is slow, so everything works on byte arrays
// and builds strings in 32 KB chunks.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64L = new Int16Array(256).fill(-1);
for (let i = 0; i < 64; i++) B64L[B64.charCodeAt(i)] = i;
B64L[45] = 62; B64L[95] = 63; // url-safe - _
const B64C = new Uint8Array(64); for (let i = 0; i < 64; i++) B64C[i] = B64.charCodeAt(i);
const bytesToStr = (u8) => { const parts = []; for (let i = 0; i < u8.length; i += 0x8000) parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))); return parts.join(""); };
const b64ToBytes = (s) => {
  s = String(s || ""); const n = s.length; const out = new Uint8Array(Math.ceil(n * 3 / 4)); let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i); const v = c < 256 ? B64L[c] : -1;
    if (v < 0) { if (c === 61 || c === 32 || c === 10 || c === 13 || c === 9) continue; throw new Error("atob: invalid character"); }
    buf = ((buf << 6) | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
  }
  return out.subarray(0, o);
};
const bytesToB64 = (u8) => {
  const n = u8.length; const out = new Uint8Array(Math.ceil(n / 3) * 4); let o = 0;
  for (let i = 0; i < n; i += 3) {
    const a = u8[i], b = i + 1 < n ? u8[i + 1] : 0, c = i + 2 < n ? u8[i + 2] : 0; const x = (a << 16) | (b << 8) | c;
    out[o++] = B64C[(x >> 18) & 63]; out[o++] = B64C[(x >> 12) & 63];
    out[o++] = i + 1 < n ? B64C[(x >> 6) & 63] : 61; out[o++] = i + 2 < n ? B64C[x & 63] : 61;
  }
  return bytesToStr(out);
};
g.__mzB64ToBytes = b64ToBytes; g.__mzBytesToB64 = bytesToB64; g.__mzBytesToStr = bytesToStr;
if (typeof g.btoa !== "function") g.btoa = (s) => {
  s = String(s); const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c > 255) throw new Error("btoa: invalid character"); u[i] = c; }
  return bytesToB64(u);
};
if (typeof g.atob !== "function") g.atob = (s) => bytesToStr(b64ToBytes(s));

// ---- TextEncoder / TextDecoder (UTF-8, plus latin1/utf-16le decode) ----
if (typeof g.TextEncoder !== "function") {
  g.TextEncoder = class TextEncoder {
    get encoding() { return "utf-8"; }
    encode(str = "") {
      str = String(str); const out = []; 
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) { const d = str.charCodeAt(i + 1); if (d >= 0xdc00 && d < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; } else c = 0xfffd; }
        else if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
      return new Uint8Array(out);
    }
    encodeInto(str, dest) { const b = this.encode(str); const n = Math.min(b.length, dest.length); dest.set(b.subarray(0, n)); return { read: str.length, written: n }; }
  };
}
if (typeof g.TextDecoder !== "function") {
  g.TextDecoder = class TextDecoder {
    constructor(label = "utf-8", opts = {}) { this.encoding = String(label).toLowerCase().replace("utf8", "utf-8"); this.fatal = !!opts.fatal; this.ignoreBOM = !!opts.ignoreBOM; }
    decode(input) {
      if (input == null) return "";
      const u = input instanceof Uint8Array ? input : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input);
      if (this.encoding === "latin1" || this.encoding === "iso-8859-1" || this.encoding === "ascii" || this.encoding === "windows-1252") { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return s; }
      if (this.encoding === "utf-16le") { let s = ""; for (let i = 0; i + 1 < u.length; i += 2) s += String.fromCharCode(u[i] | (u[i + 1] << 8)); return s; }
      let i = (!this.ignoreBOM && u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf) ? 3 : 0; const parts = []; let chunk = [];
      const bad = () => { if (this.fatal) throw new TypeError("invalid utf-8"); return 0xfffd; };
      while (i < u.length) {
        const a = u[i++]; let c;
        if (a < 0x80) c = a;
        else if (a >= 0xc2 && a < 0xe0 && i < u.length && (u[i] & 0xc0) === 0x80) c = ((a & 31) << 6) | (u[i++] & 63);
        else if (a >= 0xe0 && a < 0xf0 && i + 1 < u.length && (u[i] & 0xc0) === 0x80 && (u[i + 1] & 0xc0) === 0x80) { c = ((a & 15) << 12) | ((u[i] & 63) << 6) | (u[i + 1] & 63); i += 2; }
        else if (a >= 0xf0 && a < 0xf5 && i + 2 < u.length && (u[i] & 0xc0) === 0x80 && (u[i + 1] & 0xc0) === 0x80 && (u[i + 2] & 0xc0) === 0x80) { c = ((a & 7) << 18) | ((u[i] & 63) << 12) | ((u[i + 1] & 63) << 6) | (u[i + 2] & 63); i += 3; }
        else c = bad();
        if (c > 0xffff) { c -= 0x10000; chunk.push(0xd800 + (c >> 10), 0xdc00 + (c & 1023)); } else chunk.push(c);
        if (chunk.length > 0x4000) { parts.push(String.fromCharCode.apply(null, chunk)); chunk = []; }
      }
      parts.push(String.fromCharCode.apply(null, chunk));
      return parts.join("");
    }
  };
}

// ---- DOMException / events / abort ----
if (typeof g.DOMException !== "function") g.DOMException = class DOMException extends Error { constructor(message = "", name = "Error") { super(message); this.name = name; } };
if (typeof g.EventTarget !== "function") {
  g.EventTarget = class EventTarget {
    constructor() { this.__l = {}; }
    addEventListener(t, f) { (this.__l[t] = this.__l[t] || []).push(f); }
    removeEventListener(t, f) { this.__l[t] = (this.__l[t] || []).filter((x) => x !== f); }
    dispatchEvent(e) { (this.__l[e.type] || []).slice().forEach((f) => { try { f.call(this, e); } catch (_) {} }); const h = this["on" + e.type]; if (typeof h === "function") h.call(this, e); return true; }
  };
  g.Event = class Event { constructor(type) { this.type = type; } };
}
if (typeof g.AbortController !== "function") {
  class AbortSignal extends g.EventTarget {
    constructor() { super(); this.aborted = false; this.reason = undefined; this.onabort = null; }
    throwIfAborted() { if (this.aborted) throw this.reason; }
    static abort(reason) { const c = new g.AbortController(); c.abort(reason); return c.signal; }
    static timeout(ms) { const c = new g.AbortController(); setTimeout(() => c.abort(new g.DOMException("timeout", "TimeoutError")), ms); return c.signal; }
    static any(list) { const c = new g.AbortController(); for (const s of list) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener("abort", () => c.abort(s.reason)); } return c.signal; }
  }
  g.AbortSignal = AbortSignal;
  g.AbortController = class AbortController {
    constructor() { this.signal = new AbortSignal(); }
    abort(reason) { const s = this.signal; if (s.aborted) return; s.aborted = true; s.reason = reason === undefined ? new g.DOMException("Aborted", "AbortError") : reason; s.dispatchEvent(new g.Event("abort")); }
  };
}

// ---- Blob / ReadableStream (just enough for Response) ----
if (typeof g.Blob !== "function") {
  g.Blob = class Blob {
    constructor(parts = [], opts = {}) {
      const enc = new g.TextEncoder(); const chunks = parts.map((p) => typeof p === "string" ? enc.encode(p) : p instanceof g.Blob ? p._u : p instanceof ArrayBuffer ? new Uint8Array(p) : new Uint8Array(p.buffer, p.byteOffset, p.byteLength));
      const n = chunks.reduce((a, c) => a + c.length, 0); this._u = new Uint8Array(n); let o = 0; for (const c of chunks) { this._u.set(c, o); o += c.length; }
      this.type = opts.type || ""; this.size = n;
    }
    async arrayBuffer() { return this._u.slice().buffer; }
    async text() { return new g.TextDecoder().decode(this._u); }
    slice(a, b, t) { const x = new g.Blob([], { type: t }); x._u = this._u.slice(a, b); x.size = x._u.length; return x; }
  };
}
if (typeof g.ReadableStream !== "function") {
  g.ReadableStream = class ReadableStream {
    constructor(src = {}) { this._q = []; this._done = false; const c = { enqueue: (x) => this._q.push(x), close: () => { this._done = true; }, error: (e) => { this._err = e; } }; src.start && src.start(c); }
    getReader() { return { read: async () => this._err ? Promise.reject(this._err) : this._q.length ? { value: this._q.shift(), done: false } : { value: undefined, done: true }, releaseLock() {}, cancel: async () => {} }; }
  };
}

// ---- crypto.getRandomValues / randomUUID (subtle is added after lib.js) ----
g.crypto = g.crypto || {};
if (typeof g.crypto.getRandomValues !== "function") {
  g.crypto.getRandomValues = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) u[i] = (Math.random() * 256) | 0; return a; };
}
if (typeof g.crypto.randomUUID !== "function") {
  g.crypto.randomUUID = () => { const b = g.crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
}
if (typeof g.structuredClone !== "function") g.structuredClone = (v) => JSON.parse(JSON.stringify(v));
