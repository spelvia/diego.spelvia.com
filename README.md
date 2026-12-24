# pandora.frandika.com

A photo editor that runs entirely in the browser. Images never leave the device.

Svelte 5 + Vite, WebGL 2 for rendering, served as static files from Cloudflare (no server code).

## Security model

- **No network.** CSP `connect-src 'none'` (and `default-src 'none'`): the page cannot send image data anywhere, even if a dependency were compromised. Scripts, styles and fonts are `'self'` only; no inline script or style, no `eval`.
- **No third parties.** No analytics, CDNs or remote fonts. Fonts are self-hosted.
- **Isolation.** COOP/COEP/CORP same-origin, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, a deny-all Permissions-Policy, HSTS, `Referrer-Policy: no-referrer`. See `public/_headers`.
- **Untrusted input.** Files are identified by magic bytes, capped at 200 MB and ~16.7 MP, and decoded by the browser's own decoder (`createImageBitmap`). SVG and other scriptable formats are rejected. Download names are sanitised.
- **Privacy on export.** Re-encoding through a canvas drops EXIF, GPS and camera metadata.
- **Supply chain.** Dev-only dependencies, exact versions, `ignore-scripts`, `npm audit` in CI, GitHub Actions pinned by commit SHA, Dependabot.

## Develop

```sh
npm ci --ignore-scripts
npm run dev        # http://localhost:5173
npm test
npm run test:browser   # exports through the real renderer in Brave (macOS) and checks grain is in the file
npm run build && npx wrangler dev   # serves dist/ with the production headers
```

Push to `main` deploys (needs the `CLOUDFLARE_API_TOKEN` secret in the `production` environment).
