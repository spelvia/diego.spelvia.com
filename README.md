# Diego Studio

A photo editor that runs entirely in the browser, at [diego.spelvia.com](https://diego.spelvia.com). Images never leave the device.

Until 0.12.1 it was called Pandora, at pandora.spelvia.com. See [The old address](#the-old-address).

Svelte 5 + Vite, WebGL 2 for rendering, served as static files from Cloudflare (no server code).

## Features

- Texture, clarity, dehaze and noise reduction.
- Spot removal: tap a spot to cover it with a matching patch from nearby.
- Masks: brush, linear and radial, each with its own sliders.
- Colour mixer (hue, saturation and brightness for eight colours) and colour grading (shadows, midtones, highlights, all).
- Light, colour and detail sliders (type a value or double-click to reset), RGB and per-channel curves, crop, straighten, rotate, flip, undo.
- Zoom up to 800% (pinch, Ctrl + wheel, double-click), press and hold to see the original, before/after divider.
- Histogram with clipping warnings, white balance picker, white balance in Kelvin, copy and paste settings between photos.
- Presets with an amount slider, each previewed on your photo. Your own are kept in this browser (`localStorage`) and can be exported and imported as JSON. Lightroom `.xmp` presets import too: basic sliders, curves, colour mixer, colour grading, texture, clarity, dehaze, noise reduction, grain and vignette map across; camera calibration and perspective do not, and the app says so.
- Camera RAW (LibRaw): decoded at 16 bits, edited at 10 bits per channel with the sensor's highlight headroom. On phones and computers with little memory, sensors over 40 MP are decoded at half size. Unsupported formats open the JPEG preview inside the file.
- Export as JPEG, PNG or WebP with your own file name, or on computers as TIFF with 16 bits per colour. For that, RAW files are decoded again at full depth, so opening a photo needs no more memory than before.
- Library: open many photos at once and move between them in a filmstrip or grid. Each keeps its own edits, file name and, while the page is open, undo steps.
- Two modes over the same edit, Manual (sliders) and IDE (code). In IDE mode the look is one or more [Aureliano files](https://github.com/spelvia/aureliano): YAML in the shape of Kubernetes, with values, formulas and rules that depend on the photo. Several can be applied to one photo; a later one wins, setting by setting. Moving a slider changes one line, in the file the setting comes from, and leaves comments and other formulas alone. Copied to other photos, the formulas are worked out again for each. The layout is that of a code editor, with the same menu bar as Manual: explorer, tabs, search, a palette (Cmd/Ctrl+P), problems, a status bar and the photo beside the code. The first tabs are the files on the photo; others open beside them without touching it, until they are applied or, when it extends them, saved. Files, open tabs and unsaved text are kept in this browser (`localStorage`); files can be imported and downloaded.
- Pipelines: one photo through several jobs, each on the finished picture of another or on two of them blended, drawn as boxes and lines over a `kind: Pipeline` file. They open from a file, alone or with the files they use, from a manifest, and from a photo that holds one. Opening never replaces a file: what does not fit goes in a folder of its own.
- Stars, picks and rejects, with Lightroom's keys; filter by them, and sort by date taken or name.
- Lens and perspective: distortion, dark corners, colour fringes, and leaning buildings; masks and spots stay on their subject.
- Many at once: copy edits to selected photos, mark or remove them, and export them in a ZIP file made in the browser.
- A short tour for newcomers with a sample photo, and one for IDE mode. Settings: themes (Paper, Grey, Ink, or as the device), text size, and a reset that leaves the work alone.
- Autosave: photos and their edits are kept in this browser (IndexedDB) and come back when the page is reopened. The app shows the space used and warns when it runs out. It can be turned off, and the copies deleted, in the app. It is a workspace, not a backup: browsers may clear it.
- Works offline after the first visit.

## Security model

- **The page has no network.** CSP `default-src 'none'; connect-src 'none'`: the page's code cannot make requests. This is a second line of defence, not proof against hostile code in a dependency: such code could still open an address with something in it. Scripts, styles and fonts are `'self'` only; no inline code, no `eval`.
- **WebAssembly for Aureliano files.** `'wasm-unsafe-eval'` lets the page start WebAssembly and nothing else. The engine is written in Rust, imports nothing, may use 64 MB and is replaced after a crash. It is part of the app's script, so the page needs no way to load it. CI of [Aureliano](https://github.com/spelvia/aureliano) builds it, and `package-lock.json` pins its checksum.
- **Two workers have their own, narrower-purpose CSP** (`public/_headers`):
  - `/raw/*` decodes RAW. It can load files from this site only, and is terminated after each photo.
  - `/sw.js` saves the app's own files for offline use. It never sees photos.
- **Files that are missing for a moment, just after a deploy.** `public/boot.js` reloads the page once, and never after the app has started. It is a file of its own, so the CSP needs no exception, and its name has no hash, so a server that still has the previous version has it too.
- **LibRaw without `eval`.** Its loader generates bindings with `new Function`. `build/plugins.js` replaces both uses with plain closures, and the build fails if the package no longer matches.
- **No third parties.** No analytics, CDNs or remote fonts.
- **Isolation.** COOP/COEP/CORP same-origin, `frame-ancestors 'none'`, a deny-all Permissions-Policy, HSTS, `Referrer-Policy: no-referrer`.
- **Untrusted input.** Files are identified by magic bytes, capped at 200 MB, and scaled to at most 64 MP, or ~16.7 MP on phones, tablets and computers with little memory. SVG is rejected. Preset files are validated field by field. File names are cleaned.
- **Code is data.** Aureliano files are read by [Aureliano](https://github.com/spelvia/aureliano), which has its own small formula parser and never runs them as JavaScript. The editor is a plain text field; code is shown as text, never as HTML.
- **The library stays on the device**, as the original files with their metadata, readable by anyone using that browser profile. Saved edits are validated when read back.
- **Metadata is removed on export by default.** Keeping it is a choice, with or without location. It is rebuilt from an allow-list of EXIF tags, never copied: maker notes, thumbnails, XMP and IPTC are always dropped.
- **Supply chain.** Exact versions, `ignore-scripts`, `npm audit` in CI, GitHub Actions pinned by commit SHA, Dependabot.

## Docs

[docs.diego.spelvia.com](https://docs.diego.spelvia.com) is a Docusaurus site in `docs/`, with its own packages and its own address, so its inline scripts stay away from the photos the app keeps. `diego.spelvia.com/docs` forwards there. `test/docs.test.js` fails when it no longer matches the app.

```sh
cd docs && npm ci --ignore-scripts && npm start
SUPPORT_EMAIL=me@example.com npm run build   # with an address for support
npm run reference  # after updating Aureliano: copy its file reference
npm run build && PHOTOS=photo.arw npx playwright test -c docs/scripts   # from the root: take the pictures again
```

The address for support is in no file. The build of the manual takes it from the environment variable `SUPPORT_EMAIL`, in `docs/support-email.mjs`, and shows it on `/support` and `/privacy`. Without it a local build has the placeholder support@example.com. The deploy takes it from the repository variable of that name, and stops when it is missing or not an address. Apple links to these two pages, so they keep their addresses.

## Develop

Node version: see `.tool-versions`. The checks and the deploy on GitHub read the same file.

```sh
npm ci --ignore-scripts
npm run dev        # http://localhost:5173
npm test               # unit tests
npm run test:app       # builds, then drives the site in Brave, two browsers at a time (JOBS=n for more), with its production headers (Playwright, test/browser/*.spec.mjs)
npm run test:docs     # the live photos in the manual; build it first: (cd docs && npm run build)
npm run test:app -- vim      # only the tests in files with this in their name
npx playwright show-trace test-results/…/trace.zip   # each step of a failed test, with pictures
RAW_SAMPLES=dir npx playwright test app   # decodes your own RAW files (raw.pixls.us has CC0 ones)
npm run build && npx wrangler dev   # serves dist/ with the production headers
```

CI runs the unit and browser tests on every pull request (in Chrome), and again before a deploy. A failing test stops the deploy. Safari is not covered by CI.

Push to `main` deploys (needs the `CLOUDFLARE_API_TOKEN` secret).

## The old address

A browser keeps the data of every address apart, so photos and edits from before stay at pandora.spelvia.com. That address keeps version 0.12.1, with a notice about the new one. It comes from the branch `pandora-old`. The manual at docs.pandora.spelvia.com only forwards, see `old/docs`.

`.github/workflows/old-address.yml` puts both online. It is only ever started by hand, and only builds the one commit that is written in it.

Files that start with `apiVersion: pandora/v1` are not read any more. The app says which word to change. Exports never take over a manifest that is stored in the photo they start from, also not one of Pandora.

## Versions

[Semantic versioning](https://semver.org). Before 1.0:

- **Minor** (0.2.0 to 0.3.0): new features, or anything that works differently.
- **Patch** (0.2.0 to 0.2.1): fixes.

To release, change `version` in `package.json` and `package-lock.json` (a test checks that they agree) and merge.
Once it is live, CI makes the tag and the release. The app shows its version in the Shortcuts window and on the start page.
The version of the file format, `aureliano/v1`, is separate.

## License

[Apache License 2.0](LICENSE). Third-party packages keep their own licenses, listed in [public/licenses.txt](public/licenses.txt).
