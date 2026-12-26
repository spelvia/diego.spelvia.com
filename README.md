# pandora.frandika.com

A photo editor that runs entirely in the browser. Images never leave the device.

Svelte 5 + Vite, WebGL 2 for rendering, served as static files from Cloudflare (no server code).

## Features

- Texture, clarity, dehaze and noise reduction.
- Spot removal: tap a spot to cover it with a matching patch from nearby.
- Masks: brush, linear and radial, each with its own sliders.
- Colour mixer (hue, saturation and brightness for eight colours) and colour grading (shadows, midtones, highlights, all).
- Light, colour and detail sliders (type a value or double-click to reset), RGB and per-channel curves, crop, straighten, rotate, flip, undo.
- Zoom up to 800% (pinch, Ctrl + wheel, double-click), press and hold to see the original, before/after divider.
- Histogram with clipping warnings, white balance picker, copy and paste settings between photos.
- Presets with an amount slider, each previewed on your photo. Your own are kept in this browser (`localStorage`) and can be exported and imported as JSON. Lightroom `.xmp` presets import too: basic sliders, curves, colour mixer, colour grading, texture, clarity, dehaze, noise reduction, grain and vignette map across; camera calibration and perspective do not, and the app says so.
- Camera RAW (LibRaw): decoded at 16 bits, edited at 10 bits per channel with the sensor's highlight headroom. Sensors over 40 MP are decoded at half size. Unsupported formats open the JPEG preview inside the file.
- Export as JPEG, PNG or WebP with your own file name.
- Autosave: the last photo and its edits are kept in this browser (IndexedDB) and come back when the page is reopened. It can be turned off, and the saved copy deleted, in the app.
- Works offline after the first visit.

## Security model

- **The page has no network.** CSP `default-src 'none'; connect-src 'none'`: the page cannot make requests, even if a dependency were compromised. Scripts, styles and fonts are `'self'` only; no inline code, no `eval`, no WebAssembly.
- **Two workers have their own, narrower-purpose CSP** (`public/_headers`):
  - `/raw/*` decodes RAW. It is the only place WebAssembly may run. It can load files from this site only, and is terminated after each photo.
  - `/sw.js` saves the app's own files for offline use. It never sees photos.
- **LibRaw without `eval`.** Its loader generates bindings with `new Function`. `build/plugins.js` replaces both uses with plain closures, and the build fails if the package no longer matches.
- **No third parties.** No analytics, CDNs or remote fonts.
- **Isolation.** COOP/COEP/CORP same-origin, `frame-ancestors 'none'`, a deny-all Permissions-Policy, HSTS, `Referrer-Policy: no-referrer`.
- **Untrusted input.** Files are identified by magic bytes, capped at 200 MB, and scaled to ~16.7 MP. SVG is rejected. Preset files are validated field by field. File names are cleaned.
- **The autosaved photo stays on the device**, as the original file with its metadata, readable by anyone using that browser profile. Saved edits are validated when read back.
- **Metadata is removed on export by default.** Keeping it is a choice, with or without location. It is rebuilt from an allow-list of EXIF tags, never copied: maker notes, thumbnails, XMP and IPTC are always dropped.
- **Supply chain.** Exact versions, `ignore-scripts`, `npm audit` in CI, GitHub Actions pinned by commit SHA, Dependabot.

## Develop

```sh
npm ci --ignore-scripts
npm run dev        # http://localhost:5173
npm test               # unit tests
npm run test:app       # builds, then drives the site in Brave with its production headers (test/browser/all.mjs)
npm run test:app -- files   # one suite: flows-1, flows-2, files, controls, grain
RAW_SAMPLES=dir node test/browser/app.mjs   # decodes your own RAW files (raw.pixls.us has CC0 ones)
npm run build && npx wrangler dev   # serves dist/ with the production headers
```

CI runs the unit and browser tests on every pull request (in Chrome), and again before a deploy. A failing test stops the deploy. Safari is not covered by CI.

Push to `main` deploys (needs the `CLOUDFLARE_API_TOKEN` secret in the `production` environment).
