# Mini-Plan: frontend-delivery-performance

- **Run ID:** iterate-2026-12-07-frontend-delivery-performance
- **Spec:** `.shipwright/planning/iterate/2026-12-07-frontend-delivery-performance.md`
- **Revision:** 3 (after the internal reviews and the external plan review)

## 1. Files

| File | Change |
|---|---|
| `client/build/precompress.mjs` | new - pure functions: walk a directory, write `.br` (quality 11, text mode, size hint) and `.gz` (level 9) for `.js .css .html .svg .json` files >= 1024 bytes, with a concurrency cap of 8, skip a sibling that is not smaller than the original. Node `zlib` only. Returns the list of files and which got siblings |
| `client/build/bundle-budget.mjs` | new - pure functions: parse `dist/index.html`, collect the entry script plus every `modulepreload` script (the whole first-load script set), sum the size of their `.gz` siblings (the bytes actually served; the identity size where a sibling was legitimately skipped), fail at 400,000 bytes or more (strictly under passes); fail closed when the entry is missing; also fail when a file under `dist/assets` does not carry a Vite content hash |
| `client/build/deliveryPlugin.ts` | new - inline Vite plugin (`apply: 'build'`, `closeBundle`): runs precompress, then the budget check, prints the measured sizes, writes the result marker `dist/.delivery.json` (budget, measured bytes, per-file sibling list) only on success, throws on a budget or hash failure. The budget constant carries its justification (baseline 616,344 bytes on 3 December 2026) in a comment. Every caller of `vite build` gets it: `npm run build`, the isolated E2E stack (`client/e2e/isolated-stack.mjs:383`), CI (`ci.yml:178/209`), the bootstrapper, production start |
| `client/vite.config.ts` | edit - register the plugin |
| `client/package.json` | edit - script `check:bundle` (`node build/bundle-budget.mjs --json`) for a standalone measurement; `build` itself stays `tsc -b && vite build` |
| `bootstrapper/scripts/build-package.mjs` | edit - when it reuses an existing `client/dist`, refuse a `client/dist` without a valid `dist/.delivery.json` marker, or whose marker lists a sibling that is not on disk (a dist built before this change, a hand-copied one, or a build whose plugin error was swallowed). An assertion only, never a second compression path |
| `server/src/core/static-delivery.ts` | new - `cachePolicyFor(urlPath)` decided on the URL (`c.req.path`), never on the file-system path (backslashes on Windows): `/assets/` (case-insensitive) -> `public, max-age=31536000, immutable`; everything else -> `no-cache`. `serveStatic` options: `precompressed: true`, `onFound` sets `Cache-Control` and adds `Accept-Encoding` to `Vary` only when not already present. `/assets/*` 404 guard (case-insensitive). One shell handler serves `index.html` (with its compressed variants and `no-cache`) for `/`, `/index.html` and every client route |
| `server/src/index.ts` | edit - wiring only (the file is at its size ceiling); the SPA fallback goes through the shell handler and never answers under `/assets/` |
| `client/src/router.tsx` | edit - page components become `React.lazy` imports through `lazyPage()`; route objects stay static (`element` + `handle.nav` unchanged, `navDestinations.ts` untouched, `HiddenInStandaloneView` wrappers kept). Eager: `MainLayout`, `RootRoute` (board and first contact). A pathless layout child carries the `errorElement` so the shell stays when a page fails. `/preview` (outside `MainLayout`) gets its own `Suspense` and error element |
| `client/src/layouts/MainLayout.tsx` | edit - `<Suspense fallback={<RouteFallback/>}>` around `<Outlet/>` (line 140) |
| `client/src/components/common/RouteFallback.tsx` | new - static block, `flex-1 min-h-0`, no overflow, no animation at all |
| `client/src/components/common/RouteError.tsx` | new - error screen with a Reload button |
| `client/src/lib/lazyPage.ts` | new - wraps a page `import()`; only a chunk-LOAD failure (the browser's dynamic-import fetch error, not an error thrown while the module evaluates) calls the guarded reload: reload only when no reload happened in this tab in the last 30 seconds (tab-wide cooldown, timestamp in `sessionStorage`); if the cooldown cannot be stored (storage unavailable) do not reload; otherwise rethrow to the error element |
| `client/src/main.tsx` | no `vite:preloadError` listener at all: `preventDefault()` there would swallow the import error that `lazyPage` and the components' own handlers need (Vite build guide, load error handling). A failed non-route chunk (terminal, editor, mermaid) rejects into that component's own error handling and never reloads the tab |

## 2. Work breakdown

1. **Server delivery** - `static-delivery.ts` + wiring. Tests through `app.request` against a fixture directory with `.br`/`.gz` siblings: three `Accept-Encoding` cases with and without an `Origin` header (CORS merges headers differently), decoded body equals the file, the comma-joined `Vary` value contains `Accept-Encoding` exactly once, a built `.svg` is served compressed, the shell is served compressed with `no-cache` on `/`, `/index.html` and a client route, cache policy per path incl. `/` and `/index.html` with `br`, `gzip` and identity, a Windows-style file path passed to the policy function, `/assets/missing.js` and `/Assets/missing.js` -> 404 (AC1-AC4).
2. **Build plugin** - precompress + budget + hash check. Unit tests on temp directories: siblings decode to the original, no sibling when not smaller, budget sums entry + modulepreload from `.gz` sizes, fails closed on a missing entry, fails on an unhashed file under `assets` (AC5, AC6).
3. **Route splitting** - `React.lazy` pages, Suspense in `MainLayout`, error element, `lazyPage`. Unit tests: every nav route still resolves and the palette list is unchanged; wrapped routes still render inside `HiddenInStandaloneView`; two import failures within 30 s give one reload then the error screen; a failure after the window reloads again; a failed non-route chunk never calls `location.reload`; `RouteFallback` class fence (no animation, no overflow) (AC8, AC9).
4. **Measure and tune** - run the real build, read the plugin's numbers; split further only where the first-load set is still above budget (candidates by size: markdown renderer + highlighter, wizards, org pages). Report before and after, and the added build time.
5. **E2E** - `client/e2e/flows/delivery-performance.spec.ts` on the isolated production stack: AC1-AC4 through Playwright `request.get` with explicit `Accept-Encoding` (`br`, `gzip`, `identity`), body compared with the bytes on disk; hard reload of every screen incl. `/preview` with console-error watch and the navigation visible (AC7, AC8); on in-app navigation with a delayed page chunk the previous heading stays until the new one appears (AC8); AC9 in two tests - a one-shot 404 on a page chunk (one reload, then the heading) and a persistent 404 (exactly one reload, then the error screen), reloads counted with `framenavigated`.
6. **Packaging** - the `build-package.mjs` check from the file table; report the package size delta.

## 3. Component hierarchy

`MainLayout` (eager) -> `Suspense(RouteFallback)` -> `<Outlet>` -> pathless layout route with `errorElement` -> lazy page.

## 4. Data model changes

None.

## 5. Test strategy

- Server: `server/src/test/static-delivery.test.ts`; `spa-fallback.test.ts` extended for `no-cache` and the asset 404.
- Client unit: the build functions, `lazyPage`, router, `RouteFallback`.
- E2E: one new spec, tagged `@FR-01.38`; the existing smoke subset stays green.
- Performance layer (`touches_build`): the budget check inside `vite build` is the gate and therefore runs in CI's existing client build steps - no workflow file changes.
- Visual baselines: no change to any screen's final rendered state; the visual suite is not regenerated.

## 6. Known limitations (accepted)

- `serveStatic` sends `Last-Modified` but answers no conditional request, and the HTML fallback has no validator: `no-cache` on the shell means a full 200 of about 1 KB on every visit, never a 304.
- On navigation between screens React keeps the previous screen until the new code has loaded (a transition); the placeholder appears on a hard reload or deep link. AC8 says so.

- A weighted `Accept-Encoding` such as `br;q=0, gzip` is matched by token, not by weight, in the installed static handler; browsers do not send `q=0` for an encoding they list, so this is accepted.
- Stale-tab recovery is proven with a one-shot 404 on a page chunk, not with two real builds: the isolated stack serves one build, and the reload fetches the shell with `no-cache` (AC3), which is what makes the new build reachable.
- `/preview` is a standalone pop-out without navigation; its placeholder and error screen show without the shell.

## 7. Alternative approach

Compress at request time with a server middleware instead of at build time.
Rejected: Hono's `compress()` offers gzip and deflate only (no Brotli), spends
CPU on every request on the operator's own machine, and the static handler of
the installed `@hono/node-server` 2.1.11 already serves precompressed siblings
(`precompressed: true`), so build-time files need no new dependency.
