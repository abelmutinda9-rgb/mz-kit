// WebCrypto subtle for hosts without it (QuickJS), built on crypto-browserify.
// Covers what the sources use: digest, AES-GCM/CBC/CTR, PBKDF2, HMAC, ECDSA P-256.
import cb from "crypto-browserify";
import elliptic from "elliptic";

const u8 = (d) => d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
const B = (d) => globalThis.Buffer.from(u8(d));
const ab = (b) => { const x = u8(b); return x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength); };
const algName = (a) => (typeof a === "string" ? a : a.name).toUpperCase();
const hashName = (h) => ({ "SHA-1": "sha1", "SHA-256": "sha256", "SHA-384": "sha384", "SHA-512": "sha512", "MD5": "md5" })[algName(h)] || String(h).toLowerCase();
const b64u = (b) => B(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ec = () => (subtle._ec = subtle._ec || new elliptic.ec("p256"));

class CryptoKey { constructor(type, algorithm, extractable, usages, data) { this.type = type; this.algorithm = algorithm; this.extractable = extractable; this.usages = usages; this._d = data; } }

const subtle = {
  async digest(alg, data) { return ab(cb.createHash(hashName(alg)).update(B(data)).digest()); },
  async importKey(format, keyData, algorithm, extractable, usages) {
    const name = algName(algorithm);
    if (format === "raw") return new CryptoKey("secret", typeof algorithm === "string" ? { name } : algorithm, extractable, usages, B(keyData));
    if (format === "jwk" && keyData.k) return new CryptoKey("secret", algorithm, extractable, usages, globalThis.Buffer.from(keyData.k.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
    throw new Error("importKey: unsupported " + format + " " + name);
  },
  async exportKey(format, key) {
    if (format === "raw" && key._d && globalThis.Buffer.isBuffer(key._d)) return ab(key._d);
    if (format === "jwk" && key._ec) {
      const pub = key._ec.getPublic();
      const j = { kty: "EC", crv: "P-256", x: b64u(pub.getX().toArrayLike(globalThis.Buffer, "be", 32)), y: b64u(pub.getY().toArrayLike(globalThis.Buffer, "be", 32)), ext: true, key_ops: key.usages };
      if (key.type === "private") j.d = b64u(key._ec.getPrivate().toArrayLike(globalThis.Buffer, "be", 32));
      return j;
    }
    if (format === "jwk" && key._d) return { kty: "oct", k: b64u(key._d), ext: true };
    throw new Error("exportKey: unsupported " + format);
  },
  async generateKey(algorithm, extractable, usages) {
    const name = algName(algorithm);
    if (name === "ECDSA" || name === "ECDH") {
      const kp = ec().genKeyPair({ entropy: B(globalThis.crypto.getRandomValues(new Uint8Array(32))) });
      const pub = new CryptoKey("public", algorithm, true, usages.filter((u) => u === "verify")); pub._ec = ec().keyFromPublic(kp.getPublic());
      const priv = new CryptoKey("private", algorithm, extractable, usages.filter((u) => u !== "verify")); priv._ec = kp;
      return { publicKey: pub, privateKey: priv };
    }
    if (name.startsWith("AES") || name === "HMAC") {
      const len = (algorithm.length || 256) / 8; return new CryptoKey("secret", algorithm, extractable, usages, B(globalThis.crypto.getRandomValues(new Uint8Array(len))));
    }
    throw new Error("generateKey: unsupported " + name);
  },
  async sign(algorithm, key, data) {
    const name = algName(algorithm);
    if (name === "HMAC") return ab(cb.createHmac(hashName(key.algorithm.hash || algorithm.hash || "SHA-256"), key._d).update(B(data)).digest());
    if (name === "ECDSA") {
      const h = cb.createHash(hashName(algorithm.hash || "SHA-256")).update(B(data)).digest();
      const s = key._ec.sign(h);
      return ab(globalThis.Buffer.concat([s.r.toArrayLike(globalThis.Buffer, "be", 32), s.s.toArrayLike(globalThis.Buffer, "be", 32)]));
    }
    throw new Error("sign: unsupported " + name);
  },
  async verify(algorithm, key, signature, data) {
    const name = algName(algorithm);
    if (name === "HMAC") return B(await subtle.sign(algorithm, key, data)).equals(B(signature));
    if (name === "ECDSA") { const h = cb.createHash(hashName(algorithm.hash || "SHA-256")).update(B(data)).digest(); const s = B(signature); return key._ec.verify(h, { r: s.subarray(0, 32), s: s.subarray(32) }); }
    throw new Error("verify: unsupported " + name);
  },
  async deriveBits(algorithm, key, length) {
    const name = algName(algorithm);
    if (name === "PBKDF2") return ab(cb.pbkdf2Sync(key._d, B(typeof algorithm.salt === "string" ? new TextEncoder().encode(algorithm.salt) : algorithm.salt), algorithm.iterations, length / 8, hashName(algorithm.hash)));
    if (name === "HKDF") throw new Error("deriveBits: HKDF unsupported");
    throw new Error("deriveBits: unsupported " + name);
  },
  async deriveKey(algorithm, key, derived, extractable, usages) {
    const bits = await subtle.deriveBits(algorithm, key, derived.length || 256);
    return new CryptoKey("secret", derived, extractable, usages, B(bits));
  },
  async decrypt(algorithm, key, data) { return aes(algorithm, key, data, false); },
  async encrypt(algorithm, key, data) { return aes(algorithm, key, data, true); },
};
function aes(algorithm, key, data, enc) {
  const name = algName(algorithm); const k = key._d; const bits = k.length * 8; const d = B(data);
  if (name === "AES-GCM") {
    const tagLen = (algorithm.tagLength || 128) / 8; const iv = B(algorithm.iv);
    if (enc) { const c = cb.createCipheriv(`aes-${bits}-gcm`, k, iv); if (algorithm.additionalData) c.setAAD(B(algorithm.additionalData)); const out = globalThis.Buffer.concat([c.update(d), c.final()]); return ab(globalThis.Buffer.concat([out, c.getAuthTag()])); }
    const c = cb.createDecipheriv(`aes-${bits}-gcm`, k, iv); if (algorithm.additionalData) c.setAAD(B(algorithm.additionalData));
    c.setAuthTag(d.subarray(d.length - tagLen)); return ab(globalThis.Buffer.concat([c.update(d.subarray(0, d.length - tagLen)), c.final()]));
  }
  if (name === "AES-CBC") { const c = (enc ? cb.createCipheriv : cb.createDecipheriv)(`aes-${bits}-cbc`, k, B(algorithm.iv)); return ab(globalThis.Buffer.concat([c.update(d), c.final()])); }
  if (name === "AES-CTR") { const c = (enc ? cb.createCipheriv : cb.createDecipheriv)(`aes-${bits}-ctr`, k, B(algorithm.counter)); return ab(globalThis.Buffer.concat([c.update(d), c.final()])); }
  throw new Error("aes: unsupported " + name);
}
export default subtle;
