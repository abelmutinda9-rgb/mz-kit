// Shared helpers for anime sources ported from MOZZAI (animestream, GPL-3.0).
// HTML parser lives once in the shared prelude (node-html-parser).
export const parse = (html) => globalThis.__mzParseHTML(html);
export const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36";

export async function get(url, headers = {}, opts = {}) {
  const r = await fetch(url, { headers: Object.assign({ "User-Agent": UA }, headers), timeout: opts.timeout || 8000, redirect: opts.redirect });
  if (opts.raw) return r;
  const text = await r.text();
  if (opts.ok !== false && (r.status < 200 || r.status >= 300)) throw new Error("HTTP " + r.status + " " + url);
  return text;
}
export const getJson = async (url, headers, opts) => JSON.parse(await get(url, headers, opts));
// Like get(), but when the site answers with a bot check (Cloudflare / DDoS-Guard)
// it passes the check once in the app's hidden browser and retries with its cookies.
const GUARD = /just a moment|cf-chl|challenge-platform|ddos-guard|checking your browser/i;
export async function guardedGet(url, headers = {}, opts = {}) {
  const origin = new URL(url).origin;
  const pass = await MZ.browserCookies(origin + "/", { cachedOnly: true }).catch(() => null);
  const h = (p) => Object.assign({}, headers, p ? { Cookie: [headers.Cookie, p.cookie].filter(Boolean).join("; ") } : {}, p && p.ua ? { "User-Agent": p.ua } : {});
  const first = await get(url, h(pass && pass.cookie ? pass : null), Object.assign({}, opts, { raw: true }));
  const text = await first.text();
  if (first.status >= 200 && first.status < 300 && !GUARD.test(text.slice(0, 3000))) return text;
  const fresh = await MZ.browserCookies(origin + "/", { fresh: true }).catch(() => null);
  if (!fresh) throw new Error("HTTP " + first.status + " (bot check) " + url);
  return get(url, h(fresh), opts);
}
export const guardedJson = async (url, headers, opts) => JSON.parse(await guardedGet(url, headers, opts));
export async function post(url, body, headers = {}, opts = {}) {
  const form = typeof body === "string" ? body : new URLSearchParams(body).toString();
  const r = await fetch(url, { method: "POST", body: form, redirect: opts.redirect, timeout: opts.timeout || 12000,
    headers: Object.assign({ "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" }, headers) });
  if (opts.raw) return r;
  return r.text();
}
// "\u0022" escaped JSON inside Alpine x-data attributes.
export const unescapeAlpine = (s) => String(s).split("\\u0022").join('"');
// Every Alpine `JSON.parse('...')` blob in a page, decoded as a JS string literal.
export function alpineJson(html, pick) {
  for (const m of String(html).matchAll(/JSON\.parse\('((?:\\.|[^'\\])*)'\)/g)) {
    const lit = m[1].replace(/&amp;/g, "&").replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, g) => (g[0] === "u" && g.length === 5 ? String.fromCharCode(parseInt(g.slice(1), 16)) : g === "n" ? "\n" : g));
    try { const v = JSON.parse(lit); if (!pick || pick(v, m.index, html)) return v; } catch (_) {}
  }
  return null;
}

// P.A.C.K.E.R. unpacker (eval(function(p,a,c,k,e,d)...)).
export function unpack(src) {
  const m = /}\s*\('(.*)',\s*(.*?),\s*(\d+),\s*'(.*?)'\.split\('\|'\)/s.exec(src);
  if (!m) throw new Error("not packed");
  const payload = m[1].replace(/\\\\/g, "\\").replace(/\\'/g, "'");
  const radix = parseInt(m[2], 10) || 36; const sym = m[4].split("|");
  const A = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const toN = (w) => { let n = 0; for (const c of w) n = n * radix + A.indexOf(c); return n; };
  return payload.replace(/\b\w+\b/g, (w) => { const n = toN(w); return (n < sym.length && sym[n]) || w; });
}

// Title matching shared by every title-search source.
export const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, "and").replace(/\b(the|season|part|cour)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
export function bestMatch(results, titles, kindHint) {
  const want = titles.filter(Boolean).map(norm).filter(Boolean);
  // Sequel / season markers that must not be ignored ("Attack on Titan Season 2", "Movie", "OVA").
  const marks = (t) => (t.match(/\b(season \d+|\d+(st|nd|rd|th) season|part \d+|movie|film|ova|ona|special|specials|recap|\d+)\b/g) || []).join(" ");
  let best = null, bestScore = 0;
  for (const r of results || []) {
    const n = norm(r.name); if (!n) continue;
    let s = 0;
    for (const w of want) {
      let v = 0;
      if (n === w) v = 100;
      else if (n.startsWith(w) || w.startsWith(n)) v = 70 - Math.abs(n.length - w.length) * 1.5;
      else if (n.includes(w) || w.includes(n)) v = 35 - Math.abs(n.length - w.length) / 2;
      if (v && v < 100 && marks(n.replace(w, "")) !== marks(w.replace(n, ""))) v -= 35;
      s = Math.max(s, v);
    }
    if (kindHint && /\bdub\b/i.test(r.name) !== !!kindHint.dub) s -= 5;
    if (s > bestScore) { bestScore = s; best = r; }
  }
  return bestScore >= 60 ? best : null;
}
