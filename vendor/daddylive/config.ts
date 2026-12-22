// Current DaddyLive site. The plugin switches it at run time through
// setDlhdBase() when a domain stops working (see MZ.withDomain).
export let DLHD_BASE = (process.env.DLHD_BASE ?? "https://thedaddy.li").replace(/\/+$/, "");
export function setDlhdBase(base: string) { DLHD_BASE = String(base).replace(/\/+$/, ""); }
