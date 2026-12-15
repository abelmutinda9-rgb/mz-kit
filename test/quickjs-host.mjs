// Runs dist/core.js inside QuickJS (no browser, no Node APIs) the way a
// Kotlin/Flutter app would host it: the app only provides __mzNative
// (networking/storage/log) and __mzTimer (setTimeout). Used to prove which
// sources work without a WebView.
import { getQuickJS } from "quickjs-emscripten";
import { readFileSync } from "node:fs";

export async function createHost({ bundle, manifest, log = false } = {}) {
  const QuickJS = await getQuickJS();
  const rt = QuickJS.newRuntime();
  rt.setMemoryLimit(512 * 1024 * 1024);
  rt.setMaxStackSize(2 * 1024 * 1024);
  const vm = rt.newContext();
  const store = {};
  let alive = true;
  const pump = () => { if (!alive) return; const r = rt.executePendingJobs(-1); if (r.error) { const e = vm.dump(r.error); r.error.dispose(); if (log) console.error("job error", e); } };

  const consoleObj = vm.newObject();
  for (const lvl of ["log", "warn", "error", "info", "debug"]) {
    const fn = vm.newFunction(lvl, (...args) => { if (log) console.log("[qjs]", ...args.map((a) => vm.dump(a))); });
    vm.setProp(consoleObj, lvl, fn); fn.dispose();
  }
  vm.setProp(vm.global, "console", consoleObj); consoleObj.dispose();

  const timer = vm.newFunction("__mzTimer", (idH, msH) => {
    const id = vm.getNumber(idH), ms = vm.getNumber(msH);
    setTimeout(() => {
      if (!alive) return;
      const r = vm.evalCode(`globalThis.__mzFireTimer(${id})`);
      if (r.error) { if (log) console.error("timer", vm.dump(r.error)); r.error.dispose(); } else r.value.dispose();
      pump();
    }, ms);
  });
  vm.setProp(vm.global, "__mzTimer", timer); timer.dispose();

  const native = vm.newFunction("__mzNative", (nameH, jsonH) => {
    const name = vm.getString(nameH); const p = JSON.parse(vm.getString(jsonH));
    const d = vm.newPromise();
    (async () => {
      let out;
      try {
        if (name === "mzFetch") {
          const r = await fetch(p.url, { method: p.method, headers: p.headers, body: p.body ? Buffer.from(p.body, "base64") : undefined, redirect: p.redirect, signal: AbortSignal.timeout(p.timeoutMs || 15000) });
          const h = {}; r.headers.forEach((v, k) => (h[k] = v));
          const buf = Buffer.from(await r.arrayBuffer());
          if (process.env.FETCHLOG) console.log("[fetch]", p.method || "GET", r.status, p.url.slice(0, 110), buf.length);
          out = { status: r.status, headers: h, url: r.url, body: buf.toString("base64") };
        } else if (name === "mzStorage") {
          if (p.op === "get") out = { value: store[p.key] }; else { if (p.op === "set") store[p.key] = p.value; else delete store[p.key]; out = {}; }
        } else if (name === "mzLog") { if (log) console.log("[mz]", p.msg); out = {}; }
        else out = { error: "unsupported " + name };
      } catch (e) { out = { error: String(e.message || e) }; if (process.env.FETCHLOG) console.log("[fetch-err]", p.url && p.url.slice(0, 110), out.error); }
      if (!alive) return;
      const s = vm.newString(JSON.stringify(out)); d.resolve(s); s.dispose(); pump();
    })();
    return d.handle;
  });
  vm.setProp(vm.global, "__mzNative", native); native.dispose();

  const errText = (h) => { try { const m = vm.getProp(h, "message"), st = vm.getProp(h, "stack"); const t = (vm.dump(m) || vm.dump(h)) + " " + (vm.dump(st) || ""); m.dispose(); st.dispose(); return t; } catch (_) { return String(vm.dump(h)); } };
  const ev = (code, file) => { const r = vm.evalCode(code, file); if (r.error) { const e = errText(r.error); r.error.dispose(); throw new Error("eval " + file + ": " + JSON.stringify(e).slice(0, 500)); } r.value.dispose(); pump(); };
  ev(bundle ?? readFileSync(new URL("../dist/core.js", import.meta.url), "utf8"), "core.js");
  ev(`MZ.configure(${JSON.stringify(manifest ?? JSON.parse(readFileSync(new URL("../dist/manifest.json", import.meta.url), "utf8")))})`, "cfg");

  let seq = 0; const waiting = {};
  const done = vm.newFunction("__hostDone", (idH, jsonH) => { const id = vm.getNumber(idH); const w = waiting[id]; delete waiting[id]; w && w(JSON.parse(vm.getString(jsonH))); });
  vm.setProp(vm.global, "__hostDone", done); done.dispose();
  // call("MZ.resolve", [req]) -> JSON result
  const call = (fn, args = [], timeoutMs = 60000) => new Promise((res, rej) => {
    const id = ++seq; waiting[id] = res;
    const t = setTimeout(() => { delete waiting[id]; rej(new Error("host timeout " + fn)); }, timeoutMs);
    const w = waiting[id]; waiting[id] = (v) => { clearTimeout(t); w(v); };
    ev(`Promise.resolve().then(() => ${fn}(...${JSON.stringify(args)})).then((v) => __hostDone(${id}, JSON.stringify(v === undefined ? null : v)), (e) => __hostDone(${id}, JSON.stringify({ __error: String(e && (e.stack || e.message) || e) })))`, "call");
  });
  return { call, eval: ev, dispose: () => { alive = false; } };
}
