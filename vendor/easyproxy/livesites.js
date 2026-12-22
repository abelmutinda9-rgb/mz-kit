// Live TV / sports page resolvers ported from EasyProxy extractors (MIT):
// Freeshot (wideiptv), Matchora, HTSport, TVizle. Each takes a channel or
// event page link and returns a playable HLS link, all from the phone.
import { UA, req, get } from "./common.js";

const iframesOf = (html) => [...(html || "").matchAll(/<iframe[^>]+src=\\?["']([^"']+)["']/gi)].map((m) => m[1].replace(/\\\//g, "/").trim());
const fix = (u, base) => { if (u.startsWith("//")) return "https:" + u; if (u.startsWith("/")) return new URL(u, base).href; return u; };
const M3U8 = /(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/;
const hls = (url, headers, quality) => [{ url, type: "hls", quality, headers: Object.assign({ "User-Agent": UA }, headers), live: { refresh: true } }];

// ---- Freeshot / WideIPTV --------------------------------------------------------
const FS_H = { "User-Agent": UA, Referer: "https://thisnot.business/", Accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
export async function freeshot(url) {
  let code = url;
  if (/freeshot\.[a-z]+\//.test(url)) {
    const e = /embed\/([^/.]+)\.php/.exec(url);
    if (e) code = e[1];
    else {
      const page = (await req(url, { headers: FS_H })).text;
      const m = /stream=([^&"'\s]+)/.exec(page) || /embed\/([^/.]+)\.php/.exec(page);
      if (m) code = m[1];
    }
  }
  if (code.includes("go.php?stream=")) code = code.split("go.php?stream=").pop().split("&")[0];
  else if (/(popcdn\.day|wideiptv\.top)\/player\//.test(code)) code = code.split("/player/").pop().split("?")[0].split("/")[0];
  else if (code.startsWith("http")) {
    const parts = new URL(code).pathname.split("/").filter(Boolean);
    let c = parts.length > 1 && /^\d+$/.test(parts[parts.length - 1]) ? parts[parts.length - 2] : parts[parts.length - 1] || "";
    if (/freeshot\.[a-z]+\//.test(code)) c = c.replace("-it", "").replace(/-/g, "").replace(/\b\w/g, (x) => x.toUpperCase()).replace(/(?<=\w)\w*/g, (x) => x.toLowerCase());
    code = c;
  }
  code = code.split("?")[0].split("&")[0];
  const body = (await get(`https://wideiptv.top/player/${encodeURIComponent(code)}`, Object.assign({}, FS_H, { Referer: "https://freeshot.live/", Origin: "https://freeshot.live" }))).text;
  let m3u8;
  const m = /streamUrl\s*:\s*"([^"]+)"/.exec(body);
  if (m) m3u8 = m[1].replace(/\\/g, "");
  else {
    const f = /frameborder="0"\s+src="([^"]+)"/i.exec(body);
    const t = f && /token=([^&]+)/.exec(f[1]);
    if (!t) throw new Error("freeshot: stream not found");
    m3u8 = `https://planetary.lovecdn.ru/${code}/tracks-v1a1/mono.m3u8?token=${t[1]}`;
  }
  return hls(m3u8, { Referer: "https://wideiptv.top/", Origin: "https://wideiptv.top" }, "Freeshot");
}

// ---- Matchora -----------------------------------------------------------------
export async function matchora(url, referer = "https://htsport.ws/") {
  let ch = "", embed = url.trim();
  if (embed.startsWith("matchora://")) { ch = embed.slice(11).split("?")[0].replace(/\/+$/, ""); embed = `https://matchora.pro/embed/channel/${ch}`; }
  else if (/^\d+$/.test(embed)) { ch = embed; embed = `https://matchora.pro/embed/channel/${ch}`; }
  else { const m = /\/embed\/channel\/([\w-]+)/.exec(embed); if (m) ch = m[1]; else { try { ch = new URL(embed).searchParams.get("ch") || ""; } catch (_) {} } }
  const html = (await get(embed, { "User-Agent": UA, Referer: referer, Accept: "text/html,*/*;q=0.8" })).text;
  const v = (n) => { const m = new RegExp(`(?:var\\s+)?${n}\\s*=\\s*["']([^"']*)["']`).exec(html); return m ? m[1] : ""; };
  ch = v("CH") || ch; if (!ch) throw new Error("matchora: no channel id");
  const fx = v("FX"), pp = v("PP");
  let relay = v("RELAY"); if (!relay || relay.startsWith("_")) relay = "https://edge.matchora.pro"; relay = relay.replace(/\/+$/, "");
  const base = new URL(embed).origin;
  const qs = []; if (fx) qs.push("fx=" + encodeURIComponent(fx)); if (pp && !pp.startsWith("_")) qs.push("pp=" + encodeURIComponent(pp));
  const q = qs.length ? "?" + qs.join("&") : "";
  let stream = null;
  for (const api of [`${base}/api/cast/${encodeURIComponent(ch)}${q}`, `${base}/api/play/${encodeURIComponent(ch)}${q}`]) {
    try { const r = await req(api, { headers: { Referer: embed, Accept: "application/json, text/plain, */*" }, timeout: 8000 }); if (r.status === 200) { const d = JSON.parse(r.text); if (d && d.url) { stream = d.url; break; } } } catch (_) {}
  }
  if (!stream) throw new Error("matchora: no playback link");
  // Matchora hides its video inside PNG images: the player has to unwrap it.
  return Object.assign(hls(stream.replace(/^https?:\/\/[^/]+/, relay), { Referer: base + "/", Origin: base }, "Matchora"), { live: { unwrap: true } });
}

// ---- HTSport ------------------------------------------------------------------
const JUNK = ["googletagmanager", "recaptcha", "facebook.com", "disqus.com", "doubleclick", "google-analytics", "/ads/"];
export async function htsport(url, resolveOther, base = "https://htsport.ws") {
  let page = url.trim().replace(/^htsport:\/\//, "");
  if (!/^https?:\/\//.test(page)) page = base + "/" + page.replace(/^\/+/, "");
  const html = (await get(page, { "User-Agent": UA, Referer: base + "/", Accept: "text/html,*/*;q=0.8" })).text;
  const frames = [...new Set(iframesOf(html).map((u) => fix(u, page)).filter((u) => u && !JUNK.some((j) => u.toLowerCase().includes(j))))];
  if (!frames.length) { const m = M3U8.exec(html); if (m) return hls(m[1].replace(/\\\//g, "/"), { Referer: page }, "HTSport"); throw new Error("htsport: nothing on page"); }
  const errs = [];
  for (const f of frames.slice(0, 3)) { try { return await htsportFrame(page, f, resolveOther); } catch (e) { errs.push(e.message); } }
  throw new Error("htsport: " + errs.slice(-2).join(" | "));
}
async function htsportFrame(page, frame, resolveOther) {
  for (let i = 0; i < 3 && /asiria\.|antena\.|abisnews\.|ABC\.php|go\.php/.test(frame); i++) {
    const r = await req(frame, { headers: { Referer: page }, timeout: 8000 });
    const inner = iframesOf(r.text)[0]; if (!inner) break; frame = fix(inner, frame);
  }
  let embedded = null;
  if (/[?&](url|u|link|stream)=/.test(frame)) {
    const p = new URL(frame).searchParams; let t = p.get("url") || p.get("u") || p.get("link") || p.get("stream") || "";
    if (t) { if (t.startsWith("/") && !t.startsWith("//")) embedded = frame; t = fix(t, frame); if (t.includes(".m3u8") || t.startsWith("http")) frame = t; }
  }
  if (frame.includes("matchora.")) return matchora(frame, page);
  if (/hesgoalsss\.blogspot|wideiptv\.top|popcdn\.day/.test(frame)) {
    let t = frame; if (frame.includes("hesgoalsss.blogspot")) { const id = new URL(frame).searchParams.get("id"); if (id) t = `https://wideiptv.top/player/${id}`; }
    return freeshot(t);
  }
  if (frame.includes(".m3u8")) return hls(frame, { Referer: embedded || page }, "HTSport");
  if (resolveOther) { const r = await resolveOther(frame); if (r && r.length) return r; }
  const sub = (await req(frame, { headers: { Referer: page }, timeout: 8000 })).text;
  const m = M3U8.exec(sub); if (m) return hls(m[1].replace(/\\\//g, "/"), { Referer: frame }, "HTSport");
  const nested = iframesOf(sub)[0];
  if (nested && nested.includes(".m3u8")) return hls(fix(nested, frame), { Referer: frame }, "HTSport");
  throw new Error("htsport: no stream in " + frame);
}

// ---- TVizle (Turkish channels) ------------------------------------------------------
export async function tvizle(url) {
  const u = new URL(url); const origin = u.origin;
  const H = { "User-Agent": UA, Referer: origin + "/", Accept: "*/*" };
  let cand = null;
  if (!u.pathname.replace(/\/+$/, "").endsWith("/api/yayin")) {
    const slug = (/\/izle\/([\w-]+)/i.exec(u.pathname) || [])[1];
    if (!slug) throw new Error("tvizle: no channel in link");
    try {
      const r = await req(url, { headers: { "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" } });
      if (r.status === 200) {
        const flat = r.text.replace(/\\u0026/g, "&").replace(/\\\//g, "/").replace(/\\"/g, '"');
        const urls = [...flat.matchAll(/"url"\s*:\s*"([^"]+)"/gi)].map((m) => m[1].trim());
        const pick = urls.find((x) => x.includes("/api/yayin")) || urls.find((x) => /\.m3u8/i.test(x));
        if (pick) cand = new URL(pick, origin).href;
      }
    } catch (_) {}
    cand = cand || `${origin}/api/yayin?c=${slug}&i=0`;
  } else cand = url;
  const r = await req(cand, { headers: H });
  if (!(r.text || "").slice(0, 4000).includes("#EXTM3U")) throw new Error("tvizle: playlist not available (HTTP " + r.status + ")");
  return hls(cand, H, "TVizle");
}

// ---- Channel lists (so these show up in MZ.channels) ----------------------------
const txt = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
const titleCase = (s) => s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export async function htsportChannels(base = "https://htsport.ws") {
  const html = (await get(base + "/", { "User-Agent": UA })).text;
  const out = new Map();
  for (const m of html.matchAll(/<a[^>]+href="([a-z0-9]+)\.htm"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const id = m[1], name = txt(m[2]).replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "").trim();
    if (!name || /^(index|eventi)$/.test(id) || /eventi|links/i.test(name)) continue;
    if (!out.has(id)) out.set(id, { id, name, group: "Sports", country: "IT", logo: null });
  }
  if (!out.size) throw new Error("htsport: no channels on " + base);
  return [...out.values()];
}

export async function tvizleChannels(base = "https://tvizle.tr") {
  const html = (await get(base + "/", { "User-Agent": UA })).text;
  const out = new Map();
  for (const m of html.matchAll(/href="\/izle\/([\w-]+)">(?:(?!<\/a>)[\s\S])*?<span class="tile-name">([^<]+)<\/span>(?:<span class="tile-sub">([^<]*)<\/span>)?/g)) {
    if (!out.has(m[1])) out.set(m[1], { id: m[1], name: txt(m[2]), group: "Turkey", country: "TR", logo: `${base}/api/img?c=${m[1]}&w=160&auto=format` });
  }
  if (!out.size) throw new Error("tvizle: no channels on " + base);
  return [...out.values()];
}

export async function freeshotChannels(base = "https://freeshot.live") {
  const host = base.replace(/^https?:\/\//, "").replace(/[.]/g, "\\.");
  const home = (await get(base + "/", FS_H)).text;
  const countries = [...new Set([...home.matchAll(new RegExp(`href="https?://${host}/live-tv/([a-z0-9-]+)"`, "g"))].map((m) => m[1]))];
  const out = new Map();
  const lists = await Promise.all(countries.map((c) => req(`${base}/live-tv/${c}`, { headers: FS_H, timeout: 10000 }).then((r) => [c, r.text]).catch(() => [c, ""])));
  for (const [c, html] of lists) {
    for (const m of html.matchAll(new RegExp(`href="https?://${host}/live-tv/([a-z0-9-]+)/(\\d+)"`, "g"))) {
      const id = `${m[1]}/${m[2]}`;
      if (!out.has(id)) out.set(id, { id, name: titleCase(m[1]), group: titleCase(c), logo: null });
    }
  }
  if (!out.size) throw new Error("freeshot: no channels on " + base);
  return [...out.values()];
}
