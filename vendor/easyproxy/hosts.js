// File-host resolvers ported from EasyProxy extractors/ (MIT).
// resolveHost(embedUrl) -> [{ url, type, quality, headers }] or [] when the host is not known.
import { raiplay, mediaset } from "./italy.js";
import { freeshot, matchora, htsport, tvizle } from "./livesites.js";
import { UA, req, get, isChallenge, withUnpacked, firstMatch, abs, origin, typeOf, viaServer } from "./common.js";
import { streamwish as mozStreamwish } from "../mozzai/extractors.js";

const NOT_FOUND = /can't find the video|video you are looking for|file was deleted|file not found|this file does not exist|video not found|no longer available|has been deleted/i;
const out = (url, page, extra = {}, quality) => [{ url, type: typeOf(url), quality: quality || "Auto", headers: Object.assign({ "User-Agent": UA, Referer: page, Origin: origin(page) }, extra) }];
async function page(url, headers) {
  const r = await req(url, { headers });
  if (isChallenge(r.text, r.status)) throw Object.assign(new Error("cloudflare"), { challenge: true });
  if (NOT_FOUND.test(r.text) && !/sources|file:|m3u8/.test(r.text)) throw new Error("video removed");
  if (r.status >= 400) throw new Error("HTTP " + r.status);
  return r;
}
// Generic "fetch page, unpack, regex" resolver used by many XFileSharing-style hosts.
const packed = (patterns, opts = {}) => async (url) => {
  const r = await page(url, opts.headers ? opts.headers(url) : { Referer: url });
  const t = withUnpacked(r.text);
  const u = firstMatch(t, patterns);
  if (!u) throw new Error("no source");
  return out(abs(u, r.url), url);
};

const SRC = [/sources:\s*\[\s*\{\s*file:\s*["']([^"']+)/i, /["']hls4["']\s*:\s*["']([^"']+)/i, /["']hls2["']\s*:\s*["']([^"']+)/i, /file\s*:\s*["']([^"']+\.m3u8[^"']*)/i];

const R = {
  supervideo: packed([/file:"(.*?)"/, ...SRC]),
  filelions: packed(SRC),
  lulustream: packed([/sources:\s*\[\{file:\s*["']([^"']+)/i, ...SRC]),
  turbovidplay: packed([...SRC, /["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i]),
  async fastream(url) {
    const u = new URL(url); let code = u.pathname.replace(/\/+$/, "").split("/").pop().split("-").pop().replace(/\.html$/, "");
    const r = await req(`${u.origin}/dl`, { method: "POST", body: { op: "embed", file_code: code, auto: "1", referer: url }, headers: { Accept: "text/html,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.5" } });
    if (isChallenge(r.text, r.status)) throw new Error("cloudflare");
    const v = firstMatch(withUnpacked(r.text), [/file:"(.*?)"/, ...SRC]);
    if (!v) throw new Error("fastream: no source");
    return out(abs(v, u.origin), u.origin + "/", { Accept: "*/*" });
  },
  async vidsonic(url) {
    const r = await page(url, { Referer: url, Accept: "text/html,*/*;q=0.8" });
    const html = r.text; let blob = null;
    const cfg = /data-config="([^"]+)"/.exec(html);
    if (cfg) { try { blob = JSON.parse(Buffer.from(cfg[1], "base64").toString("utf8")).source || null; } catch (_) {} }
    if (!blob) { const m = /['"]([0-9a-fA-F]+(?:\|[0-9a-fA-F]+){15,})['"]/.exec(html); blob = m && m[1]; }
    if (!blob) { const c = html.match(/['"]([0-9a-fA-F]{2}(?:\|[0-9a-fA-F]{2})+)['"]/g) || []; blob = c.sort((a, b) => b.length - a.length)[0]; blob = blob && blob.slice(1, -1); }
    if (!blob) throw new Error("vidsonic: no blob");
    let s = blob;
    if (!/^http/.test(blob)) { const hex = blob.replace(/\|/g, ""); s = Buffer.from(hex, "hex").toString("utf8").split("").reverse().join(""); }
    if (!/m3u8|mp4/.test(s)) throw new Error("vidsonic: not media");
    return [{ url: s, type: typeOf(s), quality: "Auto", headers: { "User-Agent": UA } }];
  },

  async streamhg(url) {
    const id = (/\/e\/([^/?#]+)/i.exec(url) || [])[1];
    const tries = [url]; if (id && /dhcplay\.com/i.test(url)) tries.push(`https://vibuxer.com/e/${id}`);
    for (const u of tries) {
      try {
        const r = await page(u, { Referer: "https://dhcplay.com/" });
        const t = withUnpacked(r.text);
        const s = firstMatch(t, [/["']hls2["']\s*:\s*["']([^"']+)/i, /["']hls4["']\s*:\s*["']([^"']+)/i, /file\s*:\s*["']([^"']+\.m3u8[^"']*)/i]);
        if (s) return out(abs(s, r.url), "https://dhcplay.com/");
      } catch (_) {}
    }
    throw new Error("streamhg: no source");
  },

  async streamwish(url) {
    try { const s = await mozStreamwish(url, { label: "StreamWish" }); if (s && s.length) return s.map((x) => Object.assign({ type: typeOf(x.url) }, x)); } catch (_) {}
    return packed(SRC)(url);
  },

  async okru(url) {
    const r = await page(url.replace("/video/", "/videoembed/"));
    const m = /data-module="OKVideo"[^>]*data-options="([^"]+)"/.exec(r.text) || /data-options="([^"]+)"[^>]*data-module="OKVideo"/.exec(r.text);
    if (!m) throw new Error("okru: no player");
    const data = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    let meta = data.flashvars && data.flashvars.metadata; if (typeof meta === "string") meta = JSON.parse(meta);
    const u = meta && (meta.hlsMasterPlaylistUrl || meta.hlsManifestUrl || meta.ondemandHls);
    if (!u) throw new Error("okru: no stream");
    return out(u, url);
  },

  async streamtape(url) {
    for (let i = 0; i < 3; i++) {
      const r = await page(url);
      const ms = r.text.match(/id=.*?(?=')/g) || [];
      let pick = null;
      for (let j = 1; j < ms.length; j++) if (ms[j - 1] === ms[j] && ms[j].includes("ip=")) { pick = ms[j]; break; }
      pick = pick || ms.find((x) => x.includes("ip="));
      if (pick) return [{ url: `https://stape.me/get_video?${pick}`, type: "file", quality: "Auto", headers: { "User-Agent": UA, Referer: url } }];
    }
    throw new Error("streamtape: no link");
  },

  async vidmoly(url) {
    const id = (/\/embed-([a-zA-Z0-9]+)\.html/.exec(url) || [])[1];
    if (!id) throw new Error("vidmoly: bad url");
    const h = { Cookie: `cf_turnstile_demo_pass_${id}=1`, Referer: url, Accept: "text/html,*/*;q=0.8" };
    const r = await page(url, h);
    const m = /sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)/.exec(r.text);
    if (!m) throw new Error("vidmoly: no source");
    return out(abs(m[1], url), url, { Cookie: h.Cookie });
  },

  async filemoon(url) {
    const u = new URL(url);
    if (/(^|\.)filemoon\.org$/i.test(u.hostname)) {
      const code = u.pathname.split("/").find((s) => /^[0-9A-Za-z]{8,16}$/.test(s));
      if (!code) throw new Error("filemoon: no id");
      const s = `${u.origin}/${code}/stream`;
      const r = await req(s, { headers: { Referer: url, Accept: "*/*" }, redirect: "manual" });
      const loc = r.headers.get && r.headers.get("location");
      const dest = loc ? abs(loc, s) : firstMatch(r.text, [/https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4|mkv)[^"'\s<>]*/i]);
      if (!dest) throw new Error("filemoon: no media");
      return out(dest, url);
    }
    // Byse platform (filemoon.sx and mirrors) needs attestation + proof of work: server only.
    const v = await viaServer(url, { host: "filemoon", label: "FileMoon" });
    if (v) return [v];
    return packed(SRC)(url);
  },

  async doodstream(url) {
    const u = new URL(url); const id = u.pathname.replace(/\/+$/, "").split("/").pop();
    const embed = url.includes("/e/") ? url : `${u.origin}/e/${id}`;
    const r = await page(embed);
    const html = r.text;
    const pass = firstMatch(html, [/['"](\/pass_md5\/[^'"]+)['"]/i, /(\/pass_md5\/[A-Za-z0-9\-._]+\/[A-Za-z0-9]+)/i]);
    if (!pass) throw new Error("dood: no pass_md5");
    const tail = pass.replace(/\/+$/, "").split("/").pop();
    const token = /^[A-Za-z0-9]{8,}$/.test(tail) ? tail : firstMatch(html, [/\?token=([A-Za-z0-9]+)&expiry=/i, /token=([A-Za-z0-9]+)/i]);
    const base = (await get(abs(pass, r.url), { Referer: r.url })).text.trim();
    if (!base || base.includes("RELOAD") || base.length < 5) throw new Error("dood: bad pass");
    const tok = firstMatch(html, [/\?token=([A-Za-z0-9]+)&expiry=/i, /token=([A-Za-z0-9]+)/i]) || token;
    const ex = (/expiry[:=]\s*['"]?(\d{10,})/i.exec(html) || [])[1] || String(Date.now());
    const rand = Array.from({ length: 10 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
    return [{ url: `${base}${rand}?token=${tok}&expiry=${ex}`, type: "file", quality: "Auto", headers: { "User-Agent": UA, Referer: origin(r.url) + "/" } }];
  },

  async mixdrop(url) {
    const u = new URL(url.trim().replace(/ /g, "%20"));
    let path = u.pathname.replace(/\/+$/, "").replace(/\/(f|mix|emb)\//, "/e/");
    const doms = [u.hostname, "mxdrop.top", "m1xdrop.bz", "m1xdrop.net", "mixdrop.co", "mixdrop.vip", "mixdrop.ch", "mixdrop.ps", "mixdrop.ag"];
    const tryOne = async (d) => {
      const pageUrl = `https://${d}${path}${u.search}`;
      const r = await page(pageUrl, { Referer: pageUrl });
      const t = withUnpacked(r.text);
      const v = firstMatch(t, [/(?:MDCore|vsConfig)\.wurl\s*=\s*["']([^"']+)/, /source\s*src\s*=\s*["']([^"']+)/, /wurl\s*:\s*["']([^"']+)/, /["'](https?:\/\/[^\s"']+\.(?:mp4|m3u8)[^\s"']*)["']/]);
      if (!v) throw new Error("mixdrop: none");
      return [{ url: abs(v, r.url), type: typeOf(v), quality: "Auto", headers: { "User-Agent": UA, Referer: r.url, Origin: origin(r.url), ...(r.cookies ? { Cookie: r.cookies } : {}) } }];
    };
    return Promise.any([...new Set(doms)].map(tryOne)).catch(() => { throw new Error("mixdrop: no source"); });
  },

  async voe(url, depth = 0) {
    const r = await page(url);
    const t = r.text;
    const red = firstMatch(t, [/window\.location\.href\s*=\s*'([^']+)/, /window\.location\s*=\s*'([^']+)/, /location\.href\s*=\s*'([^']+)/, /window\.location\.replace\('([^']+)'\)/, /window\.location\s*=\s*"([^"]+)/]);
    if (red && depth < 5) return R.voe(abs(red, url), depth + 1);
    const pick = (o) => o && (o.source || o.direct_access_url || o.file);
    const blobs = [...t.matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1].trim());
    for (const b of blobs) { const s = pick(voeDecode(b)); if (s) return out(s, url); }
    const s2 = firstMatch(t, [/var\s+source\s*=\s*'([^']+)/, /hls['"]:\s*['"]([^'"]+)/]);
    if (s2) return out(s2.startsWith("aHR0") ? Buffer.from(s2, "base64").toString() : s2, url);
    throw new Error("voe: payload not found");
  },

  async vidoza(url) {
    const u = new URL(url);
    if (/vidoza\.in$/i.test(u.hostname)) {
      const id = u.pathname.replace(/\/+$/, "").split("/").pop();
      const r = await get(`https://vidoza.in/client/video/detailsOfVideo?userId=000000000000000000000000&videoId=${id}&videoType=1`, { Accept: "application/json", "x-client-type": "web", "secret-key": "5TIvw5cpc0", Referer: url });
      const v = (JSON.parse(r.text).detailsOfVideo || {}).videoUrl; if (!v) throw new Error("vidoza: none");
      return [{ url: v, type: "file", quality: "Auto", headers: { "User-Agent": UA } }];
    }
    const r = await page(url, { Referer: "https://vidoza.net/" });
    const m = /["']?\s*(?:file|src)\s*["']?\s*[:=,]?\s*["']([^"']+)(?:[^}>\]]+)["']?\s*res\s*["']?\s*[:=]\s*["']?([^"',]+)/i.exec(r.text);
    if (!m) throw new Error("vidoza: none");
    return [{ url: abs(m[1], url), type: "file", quality: m[2] + "p", headers: { "User-Agent": UA, Referer: "https://vidoza.net/", ...(r.cookies ? { Cookie: r.cookies } : {}) } }];
  },

  async uqload(url) {
    const P = [/sources:\s*\[\s*["']([^"']+)["']/i, /file\s*:\s*["']([^"']+\.(?:m3u8|mp4)(?:\?[^"']*)?)["']/i, /video_url\s*=\s*["']([^"']+)/i, /player\.src\s*\(\s*["']([^"']+)/i];
    const r = await page(url, { Accept: "text/html,*/*;q=0.8" });
    let v = firstMatch(withUnpacked(r.text), P);
    if (!v) {
      const pu = new URL(r.url); const code = pu.pathname.replace(/\/+$/, "").split("/").pop().replace(/\.html$/i, "").split("-").pop();
      const p = await req(`${pu.origin}/dl`, { method: "POST", body: { op: "embed", file_code: code, auto: "1", referer: "" }, headers: { Referer: r.url, Origin: pu.origin, "X-Requested-With": "XMLHttpRequest" } });
      v = firstMatch(withUnpacked(p.text), P);
    }
    if (!v) throw new Error("uqload: none");
    return out(abs(v, r.url), origin(url) + "/");
  },

  async dropload(url) {
    const r = await req(url, { headers: { Referer: origin(url) + "/", Accept: "*/*" } });
    const t = withUnpacked(r.text);
    const v = firstMatch(t, [/https?:\/\/[^"'\s]+\.m3u8[^"'\s]*/, /https?:\/\/[^"'\s]+\.mp4[^"'\s]*/, /file:"(.*?)"/, /sources:\s*\[\s*\{\s*file:\s*"([^"]+)"/]);
    if (v) return out(abs(v, url), url);
    // Turnstile gate: needs the server's FlareSolverr.
    const s = await viaServer(url, { host: "dropload", label: "Dropload" });
    if (s) return [s];
    throw new Error("dropload: turnstile");
  },
};

function voeDecode(raw) {
  try {
    let obf; try { const a = JSON.parse(raw); obf = Array.isArray(a) ? a[0] : null; } catch (_) { obf = raw.startsWith('["') ? raw.slice(2, -2) : null; }
    if (typeof obf !== "string") return null;
    let s = obf.replace(/[a-zA-Z]/g, (c) => String.fromCharCode((c <= "Z" ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26));
    for (const p of ["@$", "^^", "~@", "%?", "*~", "!!", "#&"]) s = s.split(p).join("");
    const d1 = Buffer.from(s.replace(/\\/g, ""), "base64").toString("utf8");
    const sh = Array.from(d1, (c) => String.fromCharCode(c.charCodeAt(0) - 3)).join("");
    return JSON.parse(Buffer.from(sh.split("").reverse().join(""), "base64").toString("utf8"));
  } catch (_) { return null; }
}

// Host name -> resolver. Mirrors of the same platform share one resolver.
const HOSTS = [
  [/freeshot\.live|wideiptv\.top|popcdn\.day/i, "freeshot"], [/matchora\./i, "matchora"], [/(^|\.)htsport\./i, "htsport"], [/(^|\.)tvizle\./i, "tvizle"],
  [/(^|\.)raiplay\.it$|^mediapolisvod\.rai\.it$/i, "raiplay"], [/(^|\.)(mediasetinfinity\.mediaset\.it|wittytv\.it)$/i, "mediaset"],
  [/supervideo|serversicuro/i, "supervideo"], [/filelions|vidhide|dlions|alions|kinoger|mivalyo|vidhidepro|vidhidevip|callistanise/i, "filelions"],
  [/lulustream|luluvdo|lulu\.st|cdn1\.site/i, "lulustream"], [/ok\.ru|odnoklassniki/i, "okru"], [/streamtape|stape|tapecontent|strtape|streamta\.pe/i, "streamtape"],
  [/vidmoly/i, "vidmoly"], [/filemoon|bysejikuar|moonmov|kerapoxy|smdfs/i, "filemoon"], [/dhcplay|vibuxer|streamhg|hanerix|haxloppd|kravaxxa|davioad/i, "streamhg"],
  [/dood|ds2play|ds2video|d0o0d|do0od|d000d|playmogo|dooood|vidply|all3do|doply|vide0|d-s\.io/i, "doodstream"],
  [/mixdrop|m1xdrop|mxdrop|mixdroop/i, "mixdrop"], [/voe\.sx|voe-|voeun|voe\.|jilliandescribecompany|launchreliantcleaverriver|megankiddifference|kellywhatcould|jamiesamewalk/i, "voe"],
  [/vidoza|videzz/i, "vidoza"], [/uqload/i, "uqload"], [/dropload|dr0pstream/i, "dropload"], [/streamwish|swish|wishfast|strwish|embedwish|playerwish|sfastwish|wishembed|awish|dwish|medixiru|hlswish|cdnwish|flaswish|obeywish|jodwish|asnwish/i, "streamwish"],
  [/turbovid|turboviplay|emturbovid/i, "turbovidplay"], [/fastream/i, "fastream"], [/vidsonic|vixeo/i, "vidsonic"],
];
export const hostOf = (url) => { let h = ""; try { h = new URL(url).hostname; } catch (_) { return null; } const e = HOSTS.find(([re]) => re.test(h)); return e ? e[1] : null; };
export const knownHosts = () => [...new Set(HOSTS.map((h) => h[1]))];

R.raiplay = raiplay; R.mediaset = mediaset;
R.freeshot = freeshot; R.matchora = (u) => matchora(u); R.tvizle = tvizle;
R.htsport = (u) => htsport(u, (f) => (hostOf(f) && hostOf(f) !== "htsport" ? resolveHost(f, { server: false }) : null));

export async function resolveHost(url, { server = true, host } = {}) {
  const id = (host && R[host] ? host : null) || hostOf(url);
  if (!id) return [];
  try {
    const r = await R[id](url);
    return (r || []).map((s) => Object.assign({ host: id }, s));
  } catch (e) {
    // Cloudflare / Turnstile / proof-of-work: let the EasyProxy server try.
    if (server) { const s = await viaServer(url, { host: id, label: id }); if (s) return [Object.assign({ host: id }, s)]; }
    throw e;
  }
}
