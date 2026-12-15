// Signs dist/manifest.json (and each kept release) with the Ed25519 key in
// MZ_SIGNING_KEY (base64 32-byte seed, stored as a GitHub Actions secret).
// Apps verify manifest.sig with the public key in signing-public-key.txt.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
const seed = process.env.MZ_SIGNING_KEY;
if (!seed) { console.log("MZ_SIGNING_KEY not set; manifest left unsigned"); process.exit(0); }
const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(seed, "base64")]);
const key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
const pub = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(12).toString("base64");
if (pub !== readFileSync("signing-public-key.txt", "utf8").trim()) { console.error("signing key does not match signing-public-key.txt"); process.exit(1); }
const files = ["dist/manifest.json", "manifest.json"];
if (existsSync("dist/releases")) for (const d of readdirSync("dist/releases")) files.push(`dist/releases/${d}/manifest.json`);
for (const f of files) {
  if (!existsSync(f)) continue;
  const body = readFileSync(f); const sig = sign(null, body, key);
  if (!verify(null, body, createPublicKey(key), sig)) throw new Error("self-check failed " + f);
  writeFileSync(f.replace(/manifest\.json$/, "manifest.sig"), sig.toString("base64"));
  console.log("signed", f);
}
