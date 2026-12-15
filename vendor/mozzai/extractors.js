// Stream extractors ported from MOZZAI's Dart code: Kwik, StreamWish,
// VidTube and MegaPlay (with its AES / HMAC signing).
import { get, getJson, parse, unpack } from "./common.js";

export async function kwik(url, { quality, server } = {}) {
  const html = await get(url, { Referer: "https://animepahe.pw/" });
  for (const sc of parse(html).querySelectorAll("script")) {
    const t = sc.innerHTML; if (!/eval\(function\(p,a,c,k,e,d\)/.test(t)) continue;
    const m = /const\s+source\s*=\s*'([^']+\.m3u8)'/.exec(unpack(t));
    if (m) return [{ url: m[1], type: "hls", quality: quality || "Auto", server: server || "Kwik", headers: { Referer: "https://kwik.cx/" } }];
  }
  throw new Error("kwik: no stream");
}

export async function streamwish(url, { label, headers } = {}) {
  const html = await get(url);
  let link = "", data = "";
  for (const sc of parse(html).querySelectorAll("script")) {
    if (link) break;
    const t = sc.innerHTML;
    const f = /file:\s*"(.*?)"/.exec(t);
    if (f) { data = t; link = f[1]; }
    else if (/eval\(function\(p,a,c,k,e,d\)/.test(t)) {
      try { data = unpack(t); const s = /sources:\s*\[([\s\S]*?)\]/.exec(data); link = s ? s[1].replace(/{|}|"|file:/g, "") : ""; } catch (_) {}
    }
    if (link && !/^https?:/.test(link)) {
      const lo = /var\s+links\s*=\s*\{([\s\S]*?)\};/.exec(data); const map = {};
      if (lo) for (const m of lo[1].matchAll(/"?(\w+)"?\s*:\s*"((?:\\.|[^"\\])*)"/g)) map[m[1]] = m[2];
      let out = "";
      for (const v of link.split("||")) { const p = v.split("."); if (p.length === 2 && p[0].trim() === "links" && map[p[1].trim()]) { out = map[p[1].trim()]; break; } }
      link = out.startsWith("/") ? new URL(out, url).href : out;
    }
  }
  if (!link) throw new Error("streamwish: no stream");
  const tr = /tracks:\[([\s\S]*?)\]/.exec(data);
  const sub = tr && /\{[^}]*file\s*:\s*"([^"]+)"[^}]*label\s*:\s*"English"[^}]*kind\s*:\s*"captions"/i.exec(tr[1]);
  return [{ url: link, type: /\.m3u8/i.test(link) ? "hls" : "file", quality: "Auto", server: label || "StreamWish",
    headers: headers || { Referer: url, Origin: new URL(url).origin }, subtitles: sub ? [{ url: sub[1], lang: "English" }] : [] }];
}

export async function vidtube(url, { quality, server } = {}) {
  const u = new URL(url);
  const id = parse(await get(url)).querySelector("#megaplay-player")?.getAttribute("data-id");
  if (!id) throw new Error("vidtube: no id");
  const type = u.pathname.split("/").filter(Boolean).pop();
  const j = await getJson(`https://vidtube.site/stream/getSourcesNew?id=${id}&type=${type}`, { "X-Requested-With": "XMLHttpRequest" });
  const file = j && j.sources && j.sources.file; if (!file) throw new Error("vidtube: no file");
  const caps = (j.tracks || []).filter((t) => t.kind === "captions");
  const sub = (caps.find((s) => String(s.lang || s.label).toLowerCase() === "english") || caps.find((s) => s.default) || {}).file;
  return [{ url: file, type: "hls", quality: quality || "Auto", server: server || "VidTube", dub: type === "dub",
    headers: { Referer: "https://vidtube.site/", Origin: "https://vidtube.site" }, subtitles: sub ? [{ url: sub, lang: "English" }] : [] }];
}

// ---- MegaPlay ----
const MP_KEY = "i?LMTAx0Q6,:}50U", MP_IV = "W0;27ToaUpl_P%'c", MP_TOKEN = "MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s";
const te = new TextEncoder();
const b64url = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const fromB64url = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
export async function megaplaySourceFile(resp) {
  if (typeof resp.enc === "string" && resp.enc) {
    const key = new Uint8Array(32); key.set(te.encode(MP_KEY));
    const k = await crypto.subtle.importKey("raw", key, { name: "AES-CBC" }, false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-CBC", iv: te.encode(MP_IV) }, k, fromB64url(resp.enc));
    return JSON.parse(new TextDecoder().decode(plain)).file || null;
  }
  const s = resp.sources;
  if (s && !Array.isArray(s) && s.file) return s.file;
  if (Array.isArray(s) && s[0] && s[0].file) return s[0].file;
  return null;
}
export async function megaplaySign(fileUrl) {
  const u = new URL(fileUrl); const m = /\/([a-f0-9]{32})\/([a-f0-9]{32})\//i.exec(u.pathname);
  if (!m) return fileUrl;
  const payload = te.encode(`${Math.floor(Date.now() / 1000) + 90}|${m[1].toLowerCase()}/${m[2].toLowerCase()}`);
  const k = await crypto.subtle.importKey("raw", te.encode(MP_TOKEN), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, payload));
  u.searchParams.set("token", b64url(payload) + "." + b64url(sig));
  return u.href;
}
export async function megaplay(url, { quality, server, dub, referer } = {}) {
  const html = await get(url, { Referer: referer || "https://anikototv.to/" });
  const id = parse(html).querySelector("#megaplay-player")?.getAttribute("data-id");
  if (!id) throw new Error("megaplay: no id");
  const page = new URL(url);
  for (const ep of ["getSources", "getSourcesNew"]) {
    try {
      const q = new URL("/stream/" + ep, page); q.searchParams.set("id", id); if (page.searchParams.get("s")) q.searchParams.set("s", page.searchParams.get("s"));
      const j = await getJson(q.href, { "X-Requested-With": "XMLHttpRequest", Referer: url });
      const file = await megaplaySourceFile(j); if (!file) continue;
      const caps = (j.tracks || []).filter((t) => t.kind === "captions");
      const sub = (caps.find((t) => String(t.label || "").toLowerCase() === "english") || caps.find((t) => t.default) || {}).file;
      return [{ url: await megaplaySign(file.replace(/\\/g, "")), type: "hls", quality: quality || "Auto", server: server || "MegaPlay", dub: !!dub,
        headers: { Referer: "https://megaplay.buzz/", Origin: "https://megaplay.buzz" }, subtitles: sub ? [{ url: sub.replace(/\\/g, ""), lang: "English" }] : [] }];
    } catch (_) {}
  }
  throw new Error("megaplay: no source");
}
