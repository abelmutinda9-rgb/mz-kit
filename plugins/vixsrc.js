import "../shims/globals.js";
import { vixsrc } from "../vendor/easyproxy/vixsrc.js";
MZ.register({ id: "vixsrc", kinds: ["movie", "tv"], async extract(req) { return vixsrc(req); } });
