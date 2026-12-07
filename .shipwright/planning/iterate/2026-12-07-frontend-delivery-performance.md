# Iterate Spec: frontend-delivery-performance

- **Run ID:** iterate-2026-12-07-frontend-delivery-performance
- **Type:** change
- **Complexity:** medium
- **Status:** implemented

## Goal

The Command Center opens fast on a phone or tablet over HTTPS: the built client
is delivered compressed, hashed files are cached by the browser for good, and
the first screen no longer downloads the code of every other screen. Wave 1 of
the frontend modernisation; no change to any screen's final rendered state
(the loading placeholder and the one-time reload are intended new behaviour).

Baseline measured on the 3 December 2026 production build: entry script
2,101,669 bytes raw, 616,344 bytes gzip, served uncompressed and without cache
headers (`server/src/index.ts:933`).

## Acceptance Criteria

- [x] **AC1 (compressed delivery).** GET of a built script or stylesheet with
  `Accept-Encoding: br` returns 200 with `Content-Encoding: br`; with
  `Accept-Encoding: gzip` returns `Content-Encoding: gzip`; with
  `Accept-Encoding: identity` returns the plain body. Each of the three carries
  `Vary` containing `Accept-Encoding` exactly once (also when the request
  carries an `Origin` header), and the decoded body is byte-identical to the
  file on disk.
- [x] **AC2 (long cache for hashed files).** GET of a file under `/assets/`
  returns `Cache-Control: public, max-age=31536000, immutable`, on Windows and
  Linux alike (the rule is decided on the URL, not the file path).
- [x] **AC3 (the shell is always revalidated).** GET `/`, GET `/index.html` and
  GET of any client route (`/triage`, `/settings`, `/tasks/abc`) return
  `Cache-Control: no-cache` and the shell in the requested encoding, with
  `Accept-Encoding` `br`, `gzip` and `identity` alike. Images and fonts outside `/assets/` (`/favicon-32.png`)
  are cached for one day (`public, max-age=86400`); everything else outside `/assets/`
  (`/manifest.json`) is `no-cache`; nothing outside `/assets/` is ever `immutable`.
- [x] **AC4 (a missing asset is a 404).** GET `/assets/does-not-exist.js` and
  GET `/Assets/does-not-exist.js` return 404, not the HTML shell with 200.
- [x] **AC5 (build output).** After `vite build` in `client/` (however it is
  started), every `.js`, `.css`, `.html`, `.svg` and `.json` file in
  `client/dist` of 1024 bytes or more has a `.br` and a `.gz` sibling whose
  decoded content equals the file, unless the sibling would not be smaller.
  The build's own result marker `client/dist/.delivery.json` is excepted: it
  is build metadata for packaging, written after compression, not a file the
  app loads.
  Every file under `client/dist/assets` carries a content hash in its name.
- [x] **AC6 (first-load budget).** The scripts the start page loads first (the
  entry script plus every `modulepreload` script in `client/dist/index.html`)
  total strictly under 400,000 bytes as served gzip. `vite build` fails and prints the
  measured size when they do not, and fails when the entry cannot be found.
- [x] **AC7 (every screen still opens).** Hard reload of `/`, `/projects`,
  `/inbox`, `/triage`, `/org`, `/settings`, `/diagnostics`, a task detail, a
  Ship's Log and `/preview` shows that screen's own heading, with no error
  screen and no uncaught console error.
- [x] **AC8 (no blank screen while a screen's code loads).** On a hard reload
  or deep link, the navigation is visible while the screen's code loads and the
  content area shows a static placeholder with no animation. On navigation
  between screens the previous screen stays until the new one is ready.
- [x] **AC9 (a tab from before an update recovers).** When a screen's code file
  no longer exists on the server and the start page is reachable, the tab reloads itself once
  and shows the screen; when the start page is not reachable, the error screen shows at once. A second failure in the same tab within 30 seconds (any screen) shows an error screen with a
  Reload button and the navigation still visible; it never reloads in a loop.
  A failed file of a part inside a screen (terminal, editor, diagram) never
  reloads the tab, and an error thrown by a screen's own code never does.
- [x] **AC10 (old package build is refused).** Packaging refuses a client build
  without the build's delivery marker or with a listed compressed sibling
  missing on disk.

**Pre-build AC record (Step 2a):** frozen in `ac-record.jsonl`.

## Spec Impact

- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.38 (Responsive tablet / phone layout) - new acceptance
  criteria for fast delivery on a phone or tablet. FOLD, not MINT: delivery
  speed serves the same purpose as that requirement (the Command Center is
  usable on tablets and phones); no new product function appears.
- **REMOVE:** none

## Out of Scope

- Mobile shell (tab bar, sheets), PWA / service worker, restyling (waves 2-4).
- Preloading of screens on hover or idle.
- Runtime compression of `/api` responses.
- Any change to the dev server (`npm run dev`).

## Design Notes

No design work. The loading placeholder reuses existing tokens; it is a static
block, no spinner, no new colours.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `client/build/precompress.mjs` via the Vite plugin (build) | `@hono/node-server` `serveStatic({ precompressed: true })` | `<file>.br` / `<file>.gz` siblings |
| `client` build (`dist/`) | `bootstrapper/scripts/build-package.mjs` (copies `client/dist`) | directory tree |

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** high
- **Summary:** Server direction sound; two defects before build: precompression in the npm script is bypassed by the isolated E2E stack and a reused package dist, and route-level `lazy` cannot keep the shell visible as AC8 requires.
- **Findings:**
  - completeness, high, fixed: precompression moved into a Vite plugin (`closeBundle`) so every `vite build` caller gets it; packaging refuses a dist without siblings (AC10).
  - architecture, high, fixed: `React.lazy` pages + `Suspense` around `<Outlet/>` in `MainLayout`, route objects stay static; AC8 reworded for navigation.
  - architecture, medium, fixed: automatic reload scoped to route page imports; `vite:preloadError` only prevented and logged (AC9).
  - architecture, medium, fixed: reload guard is a 30-second time window, not a boolean.
  - architecture, medium, fixed: cache policy decided on `c.req.path`, pinned by a Windows-path test (AC2).
  - completeness, medium, fixed: `Vary` added once, also on identity responses; tested with and without `Origin` (AC1).
  - performance, medium, fixed: budget covers entry + modulepreload from the `.gz` sizes served, enforced inside `vite build` and so in CI's existing build steps (AC6).
  - completeness, medium, fixed: error element on a pathless layout child; `/preview` gets its own boundary and joins AC7.
  - completeness, medium, fixed: E2E uses `request.get` with explicit `Accept-Encoding`; AC9 as two tests (one-shot and persistent 404).
  - architecture, low, fixed: router unit test for wrappers and nav list (moot for route `lazy`, kept for `React.lazy`).
  - performance, low, disclosed: no 304 for the shell (see Known limitations).
  - security, low, fixed: build fails on an unhashed file under `dist/assets`; 404 guard case-insensitive (AC4, AC5).
  - performance, low, fixed: Brotli text mode + size hint, parallel, skip non-smaller siblings; build time reported.
  - architecture, low, fixed: `RouteFallback` is a static `flex-1 min-h-0` block with a class fence test.
- **Known limitations:** `no-cache` on the shell means a full 200 of about 1 KB per visit, never a 304 (no conditional-request handling in the static handler).
- **Status:** 13 fixed, 1 disclosed, 0 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Worth building, nothing existing absorbs it; take option A, with D (compression and caching only) as the fallback if the split slips.
- **Findings:**
  - necessity, low, accepted: problem verified in code; build it.
  - smallest-option, medium, accepted: A chosen; D recorded as fallback deliverable.
  - completeness, medium, fixed: the budget check runs inside `vite build` (CI builds the client at `ci.yml:178/209`) and fails closed on a missing entry.
  - completeness, low, fixed: constraint reworded to "no change to any screen's final rendered state".
  - completeness, low, fixed: `no-cache` asserted on every encoded variant of the shell, set in one place (AC3).
  - completeness, low, fixed: reload guard cannot loop and can recover again later (AC9).
  - complexity-cost, low, fixed: packaging refuses a dist without siblings (AC10); size cost accepted.
  - security, low, accepted: no gap; `/api/*` stays out of the long-cache rule.
- **Known limitations:** none
- **Status:** 5 fixed, 0 disclosed, 0 declined (3 accepted as confirmation)

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-frontend-delivery-performance/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed (option A)
- **Findings:** proportionality, low, accepted-and-fixed: AC10 stays a cheap assertion in the packaging script (marker check), never a second compression path. ownership, low, accepted-and-fixed: the budget constant carries its measured justification in a comment.
- **Reconciliation:** the mini-plan had rejected request-time compression (no Brotli in Hono's middleware, CPU per request, the static handler already serves precompressed siblings); both reviewers chose the same option without seeing that reason. No conflict.

## External Plan Review (glm + openai, both `revise`)
- fixed: packaging check contradicted the skip rules of AC5 -> marker file written by the build, packaging validates the marker (glm high, openai medium).
- fixed: `preventDefault()` on `vite:preloadError` would swallow the import error -> no listener at all (openai high, glm medium).
- fixed: the shell's compressed variants on client routes -> one shell handler for `/`, `/index.html` and the fallback (openai high).
- fixed: budget counts identity size where a sibling was skipped; strict `<` (openai medium).
- fixed: reload only on chunk-load failures, tab-wide cooldown, no reload when the cooldown cannot be stored (openai medium, glm medium - the tab-wide window is now the documented choice).
- fixed: E2E for "previous screen stays during navigation" with a delayed chunk (openai medium).
- fixed: `Vary` asserted on the joined value; built SVG served compressed is tested; precompress concurrency capped (glm low, openai medium).
- disclosed: weighted `Accept-Encoding` (`q=0`) is matched by token only (openai medium).
- declined: a two-build E2E for stale-tab recovery (openai medium) - the isolated stack serves one build; the one-shot 404 plus `no-cache` on the shell covers the mechanism.

## Confidence Calibration

- **Boundaries touched:** server static delivery and SPA fallback (HTTP headers, encodings); the client build output (`vite build` -> `dist`); the packaging script's reuse of `client/dist`; the router (every screen's code now loads on demand).
- **Empirical probes run:**
  - Installed static handler read at source: sibling chosen by `Accept-Encoding` token, `Vary` only set when a sibling is served, `onFound` gets the file-system path -> policy decided on the URL.
  - Failed dynamic import in Chromium, Firefox and WebKit: three different `TypeError` messages; module evaluation errors do not match them.
  - A real build over budget (843,442 bytes) made `vite build` exit 1 and left no marker.
  - Entry chunk module map: one static import (`ComplianceDetailModal`) pulled the markdown and highlight pipeline into the first load; made lazy, first-load set 394,581 -> 229,485 bytes.
  - Percent-encoded asset path (`/%61ssets/...`) answers 404, not the shell.
- **Test Completeness Ledger:**

| Behavior | Status | Evidence |
|---|---|---|
| br / gzip / identity delivery, body byte-identical, `Vary` once (AC1) | tested | `server/src/test/static-delivery.test.ts`, `client/e2e/flows/delivery-performance.spec.ts` |
| immutable cache under `/assets/`, decided on the URL (AC2) | tested | `static-delivery.test.ts`, `spa-fallback.test.ts`, E2E |
| shell `no-cache` in every encoding on `/`, `/index.html`, client routes (AC3) | tested | `static-delivery.test.ts`, E2E |
| missing asset is 404, any case, encoded path (AC4) | tested | `static-delivery.test.ts`, `spa-fallback.test.ts`, E2E |
| build writes siblings, skips small / non-smaller, all assets hashed (AC5) | tested | `client/build/delivery.test.ts` |
| first-load budget incl. static import graph, strict, fails closed (AC6) | tested | `client/build/delivery.test.ts` |
| every screen opens on a hard reload (AC7) | tested | E2E |
| navigation stays, static placeholder, previous screen stays (AC8) | tested | E2E, `RouteFallback.test.tsx` |
| one self-reload, then error screen; parts never reload (AC9) | tested | `client/src/lib/lazyPage.test.tsx`, `LazyPart.test.tsx`, E2E |
| packaging refuses a dist without marker or sibling (AC10) | tested | `bootstrapper/test/packaging.test.mjs` |
| compliance detail modal loads on first click | tested | `ComplianceGradeBadge.test.tsx`, `client/e2e/flows/95-compliance-grade.spec.ts` |
| recovery of a tab opened before a real second deployment | untestable (`covered-by-existing-test`) | the isolated stack serves one build; the one-shot 404 E2E plus `no-cache` on the shell covers the mechanism |
| speed on a real phone over mobile data | untestable (`requires-physical-device`) | owner test after deploy |

- **Confidence-pattern check:** depth - the last two probes (entry module map, encoded path) found one real issue (1.4 percent budget headroom, fixed) and nothing after it. Breadth - server, build, client runtime and packaging each have their own test file plus one E2E on the production build; no cross-component framework machinery is touched.

## Verification (medium+)

- **Surface:** web
- **Runner command:** `cd client && node e2e/isolated-stack.mjs --project=chromium e2e/flows/delivery-performance.spec.ts`
- **Evidence path:** `.shipwright/runs/iterate-2026-12-07-frontend-delivery-performance/`
