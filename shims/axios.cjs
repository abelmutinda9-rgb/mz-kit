// Minimal axios on top of the engine's fetch (get/post, res.data, timeout, headers).
async function request(cfg) {
  const { url, method = "GET", headers = {}, timeout = 15000, data, params, responseType } = cfg;
  let u = url; if (params) u += (u.includes("?") ? "&" : "?") + new URLSearchParams(params);
  let body = data; const h = Object.assign({}, headers);
  if (data instanceof URLSearchParams) body = data.toString();
  else if (data && typeof data === "object" && !(data instanceof Uint8Array)) { body = JSON.stringify(data); h["Content-Type"] = h["Content-Type"] || "application/json"; }
  const r = await fetch(u, { method, headers: h, body, timeout });
  const text = await r.text();
  let out = text;
  if (responseType !== "text") { try { out = JSON.parse(text); } catch (_) {} }
  const res = { data: out, status: r.status, headers: r.headers, request: { res: { responseUrl: r.url } } };
  if ((cfg.validateStatus || ((s) => s >= 200 && s < 300))(r.status)) return res;
  const e = new Error("Request failed with status code " + r.status); e.response = res; throw e;
}
const axios = (cfg) => request(cfg);
axios.request = request;
axios.get = (url, cfg = {}) => request(Object.assign({}, cfg, { url, method: "GET" }));
axios.head = (url, cfg = {}) => request(Object.assign({}, cfg, { url, method: "HEAD" }));
axios.post = (url, data, cfg = {}) => request(Object.assign({}, cfg, { url, data, method: "POST" }));
axios.create = (base = {}) => { const a = (c) => request(Object.assign({}, base, c)); a.get = (u, c = {}) => axios.get(u, Object.assign({}, base, c)); a.post = (u, d, c = {}) => axios.post(u, d, Object.assign({}, base, c)); return a; };
axios.default = axios;
module.exports = axios;
