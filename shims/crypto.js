// node:crypto replacement: sync hashing/ciphers from crypto-browserify,
// WebCrypto (subtle, getRandomValues, randomUUID) from the browser.
import cb from "crypto-browserify";
import subtleShim from "./subtle.js";
const web = globalThis.crypto || (globalThis.crypto = {});
if (!web.subtle) { try { web.subtle = subtleShim; } catch (_) { Object.defineProperty(web, "subtle", { value: subtleShim }); } }
const out = Object.assign({}, cb, {
  subtle: web.subtle || subtleShim,
  webcrypto: web,
  getRandomValues: (a) => web.getRandomValues(a),
  randomUUID: () => (web.randomUUID ? web.randomUUID() : cb.randomBytes(16).toString("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5")),
});
export default out;
export const createHash = out.createHash, createHmac = out.createHmac,
  createCipheriv = out.createCipheriv, createDecipheriv = out.createDecipheriv,
  randomBytes = out.randomBytes, subtle = out.subtle, webcrypto = out.webcrypto,
  getRandomValues = out.getRandomValues, randomUUID = out.randomUUID;
