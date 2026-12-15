// Shared helpers for the sources ported from EasyProxy (MIT, https://github.com/realbestia1/EasyProxy).
// Every request goes out from the phone. When an EasyProxy server is set
// (sources.json config.easyproxy or MZ.configure(m, { easyproxy })), sources
// that hit a Cloudflare wall, Turnstile or DRM hand the link to that server.
import { unpack as unpackPacked } from "../mozzai/common.js";

export const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export async function req(url, { headers = {}, method = "GET", body, timeout = 12000, redirect } = {}) {
  const h = Object.assign({ "User-Agent": UA }, headers);
  let b = body;
  if (body && typeof body === "object" && !(body instanceof Uint8Array)) {
    if ((h["Content-Type"] || "").includes("json")) b = JSON.stringify(body);
    else { b = new URLSearchParams(body).toString(); h["Content-Type"] = h["Content-Type"] || "application/x-www-form-urlencoded"; }
  }
  const r = await fetch(url, { method, headers: h, body: b, timeout, redirect });
  const text = redirect === "manual" && r.status >= 300 && r.status < 400 ? "" : await r.text();
  return { status: r.status, url: r.url || url, text, headers: r.headers, cookies: cookieHeader(r) };
}
export async function get(url, headers, opts = {}) {
  const r = await req(url, Object.assign({ headers }, opts));
  if (opts.ok !== false && (r.status < 200 || r.status >= 300)) throw new Error("HTTP " + r.status + " " + url);
  return r;
}
export function cookieHeader(r) {
  try { return (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(";")[0].trim()).filter(Boolean).join("; "); } catch (_) { return ""; }
}
export const isChallenge = (html, status) => status === 403 && /just a moment|cf-chl|challenge-platform/i.test(html || "")
  || /<title>Just a moment\.\.\.<\/title>|cf-browser-verification|challenges\.cloudflare\.com\/turnstile/i.test(html || "");

export function unpack(src) { try { return unpackPacked(src); } catch (_) { return ""; } }
// Page text plus every P.A.C.K.E.R. block in it, unpacked.
export function withUnpacked(html) {
  let out = html || "";
  for (const m of out.matchAll(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\('\|'\)[^)]*\)\)/g)) out += "\n" + unpack(m[0]);
  return out;
}
export function firstMatch(text, patterns) {
  for (const p of patterns) { const m = (p instanceof RegExp ? p : new RegExp(p, "i")).exec(text); if (m) return (m.groups && m.groups.url) || m[1] || m[0]; }
  return null;
}
export const abs = (u, base) => { if (!u) return u; u = u.replace(/\\\//g, "/"); if (u.startsWith("//")) return "https:" + u; try { return new URL(u, base).href; } catch (_) { return u; } };
export const origin = (u) => { try { return new URL(u).origin; } catch (_) { return ""; } };
export const typeOf = (u) => (/\.m3u8|\/playlist\/|\/hls/i.test(u) ? "hls" : /\.mpd/i.test(u) ? "dash" : "file");
export const b64d = (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - (s.length % 4)) % 4); return Buffer.from(s, "base64").toString("latin1"); };

// ---- optional EasyProxy server -------------------------------------------
export function server() {
  try {
    const host = (globalThis.MZ && MZ.hostConfig && MZ.hostConfig()) || {};
    const conf = (globalThis.MZ && MZ.remoteConfig && MZ.remoteConfig()) || {};
    const s = host.easyproxy || conf.easyproxy;
    if (s && s.url) return { url: String(s.url).replace(/\/+$/, ""), password: s.password || "" };
  } catch (_) {}
  return null;
}
// Ask the EasyProxy server to extract a link. Returns a stream or null.
export async function viaServer(url, { host, label } = {}) {
  const s = server(); if (!s) return null;
  const q = new URLSearchParams({ d: url, redirect_stream: "false" });
  if (host) q.set("host", host); if (s.password) q.set("api_password", s.password);
  try {
    const r = await req(`${s.url}/extractor/video?${q}`, { timeout: 45000, headers: { Accept: "application/json" } });
    if (r.status !== 200) return null;
    const d = JSON.parse(r.text);
    // Prefer the server's own proxied link: it carries headers, cookies and DRM keys.
    if (d.mediaflow_proxy_url) {
      const full = abs(d.mediaflow_proxy_url, s.url) + "?" + new URLSearchParams(d.query_params || {}).toString();
      return { url: full, type: d.mediaflow_endpoint === "proxy_stream_endpoint" ? "file" : "hls", quality: label || "EasyProxy", headers: {} };
    }
    if (d.destination_url) return { url: d.destination_url, type: typeOf(d.destination_url), quality: label || "EasyProxy", headers: d.request_headers || {} };
  } catch (_) {}
  return null;
}
// Wrap any HLS/MPD link in the server's proxy (MPD -> HLS, ClearKey, header injection).
export function proxyThroughServer(url, headers = {}, { mpd = false, clearkey } = {}) {
  const s = server(); if (!s) return null;
  const q = new URLSearchParams({ d: url });
  Object.entries(headers || {}).forEach(([k, v]) => q.set("h_" + k.toLowerCase(), v));
  if (clearkey) q.set("clearkey", clearkey);
  if (s.password) q.set("api_password", s.password);
  return `${s.url}${mpd ? "/proxy/mpd/manifest.m3u8" : "/proxy/hls/manifest.m3u8"}?${q}`;
}
