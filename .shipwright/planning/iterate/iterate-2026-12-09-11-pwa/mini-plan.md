# Mini-plan: Installable app (FR-01.38, unit 11 pwa)

## Approach
Hand-written service worker (no plugin dependency), generated at build time; client install entries; one small server switch. No new route and no new API field.

1. Build: `client/build/serviceWorker.mjs` fills `client/build/sw-template.js` with the precache list of the build (every file of the staging folder except compressed siblings, dot files, the worker itself and the splash images; `index.html` is stored as the shell `/`) and a version = hash of all precached bytes. It runs on the staging folder before the delivery gates, so the worker is precompressed and promoted with the build.
2. Worker: install stores everything into one cache named after the build and then calls skipWaiting; activate deletes caches of older builds and claims the tabs. Fetch: GET + same origin only; `/api`, the worker script and everything not precached are never handled; a page (navigation) is answered network-first and only falls back to the stored shell when the server is unreachable (network error or 502/503/504); a precached file comes from the cache. Nothing is added to a cache after the install.
3. Why skipWaiting: the tab's one-time self-reload (lazyPage.ts) must reach the NEW shell; a waiting worker would answer it with the old one.
4. Page: register only in a production build on a secure origin; `controllerchange` after an earlier controller tells the tab once (notice with Reload, never an automatic reload); visibility change asks for a newer worker at most every 10 minutes.
5. Kill switch: `SHIPWRIGHT_SW_KILL=1` makes the existing static delivery answer `/sw.js` with a worker that deletes its caches and unregisters itself. The script and the manifest stay `no-cache` (already the policy).
6. UI: More row and a Settings card "Install as app" (browser prompt where there is one, the Share / Add to Home Screen steps on Apple touch devices, hidden when installed); offline banner in the shell; the notice toast may carry one action button.
7. iOS: remaining meta tags and launch images (flat title-bar colour with the wheel, one per device size); manifest gets id, scope, description. The status bar style is not touched (unit 0).
8. Tests: unit tests (worker run in a fake scope, registration, install state, offline banner, entries), server tests (kill switch, headers), Playwright on the isolated stack through a small proxy that can serve another build. The worker is blocked in every other Playwright spec so their network mocks keep working.

## Alternatives considered
vite-plugin-pwa (workbox): rejected, the precache rule is small and a generated worker with runtime-cache defaults is the thing we must not have. Waiting worker with a "Reload to update" gate: rejected, it breaks the self-reload.

## Risks
A bug in the worker is sticky in browsers; hence the kill switch and the 'no-cache' script. Precache size (about 100 files, lazy chunks included) is downloaded once per build in the background.
