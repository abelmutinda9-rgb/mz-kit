# EasyProxy server (merged into mz-kit)

This folder is EasyProxy (MIT, © realbestia1 and contributors — see `LICENSE`),
copied from abelmutinda9-rgb/EasyProxy at `b3474c4`.

What lives where now:

| Part | Where | Runs on |
|---|---|---|
| File-host resolvers (DoodStream, Mixdrop, VOE, StreamTape, FileMoon, StreamWish, StreamHG, LuluStream, FileLions, Supervideo, Vidmoly, Vidoza, Uqload, Dropload, OK.ru, Fastream, VidSonic, TurboVidPlay) | `vendor/easyproxy/hosts.js` -> plugin `hosts` | phone |
| VixSrc movies/TV | `vendor/easyproxy/vixsrc.js` -> plugin `vixsrc` | phone, server fallback on Cloudflare |
| Vavoo live TV (~9,700 channels) | `vendor/easyproxy/vavoo.js` -> plugin `vavoo` | phone |
| RaiPlay, Mediaset (DRM handed to the phone's own Widevine) | `vendor/easyproxy/italy.js` -> `hosts` | phone |
| Freeshot, Matchora, HTSport, TVizle | `vendor/easyproxy/livesites.js` -> plugins `freeshot`, `htsport`, `tvizle` + `hosts` | phone |
| Turnstile / FlareSolverr, WARP, Tor, ClearKey + MPD->HLS, DVR, admin dashboard, playlist builder, all other extractors | this folder | server |

Left out on purpose: the prebuilt `easyproxy.apk`. The Widevine device file is not stored in the repo; a server that needs it
reads it from `WIDEVINE_DEVICE_PATH`. The phone engine never uses it.
The upstream Docker publish workflow was removed (it pushed to the upstream image name).

## Run it

```
cd server
docker compose up -d        # or: pip install -r requirements.txt && python app.py
```

## Point the app at it

```js
MZ.configure(manifest, { browser: true, easyproxy: { url: "https://your-server", password: "..." } });
```

or set it remotely in `sources.json`:

```json
"config": { "easyproxy": { "url": "https://your-server", "password": "" } }
```

With no server set, everything that can run on the phone still works; sources
that hit Cloudflare, Turnstile or DRM just return no streams.
