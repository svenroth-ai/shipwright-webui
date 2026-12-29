import { defineConfig, devices } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// The ordinary suite runs through e2e/isolated-stack.mjs. It owns a temporary
// USERPROFILE/HOME and distinct Hono/Vite ports, then exports BASE_URL. A raw
// BASE_URL is never enough: it used to attach mutable fixtures to the operator's
// persistent registry. Real-device probes use playwright.quarantine.config.ts,
// which exposes no mutable default projects.
//
// A00 (iterate-2026-07-10-harness-hardening): the default is now IPv4. Node
// resolves `localhost` to `::1` first while the Hono bind is v4 — a trap this
// repo has hit repeatedly. Every env-dependent value in the suite is derived in
// e2e/helpers/env.ts; this file and that helper read the SAME `BASE_URL`.
const baseURL = process.env.BASE_URL || 'http://127.0.0.1:5173';
const isIsolated = process.env.SHIPWRIGHT_E2E_ISOLATED === '1';
const profileHome = process.env.USERPROFILE || process.env.HOME || '';
const relativeToTemp = path.relative(path.resolve(os.tmpdir()), path.resolve(profileHome));
const temporaryProfile = relativeToTemp === '' || (!relativeToTemp.startsWith('..') && !path.isAbsolute(relativeToTemp));
if (!isIsolated || !temporaryProfile || process.env.SHIPWRIGHT_E2E_HARNESS !== 'temporary-home') {
  throw new Error(
    'Refusing Playwright without the isolated temporary-home harness. Use npm run test:e2e for the isolated suite or the explicit quarantine command for real-device tests.',
  );
}

// D05 (F19/F20) — the two ADR-038 schema specs mutate sdk-sessions.json on
// disk and run ONLY under an isolated temp-USERPROFILE/HOME stack that exports
// SHIPWRIGHT_E2E_ISOLATED=1 (their isolated-store self-lock hard-aborts
// otherwise). They are ALWAYS testIgnored from the desktop project below; the
// dedicated `schema-isolated` project is added ONLY when that sentinel is set,
// so a plain `npm run test:e2e` on a developer's real USERPROFILE neither
// collects nor throws them. Playwright has no per-project process env
// (`env` exists only on webServer), so the sentinel MUST be exported by the
// isolated recipe's shell — gating the project on it makes the project's very
// existence imply the sentinel, and the spec's self-lock still additionally
// requires a temp-dir home so a misconfigured run fails loudly.
const SCHEMA_ISOLATED_SPECS = /(62-schema-migration|70-g-schema-persistence)\.spec\.ts$/;
const runSchemaIsolated = isIsolated;

// ── A00: QUARANTINE ─────────────────────────────────────────────────────────
// Specs that CANNOT run against an isolated stack because they assert on a live
// machine artefact. They are NOT deleted and NOT silently skipped — they live in
// a named project you can run and, crucially, COUNT. A quarantine is a list you
// can count; a skipped assertion is not. Every entry needs a one-line reason.
//
//   v091-tailscale-ws — asserts the CORS / WS-origin chain against a real
//     Tailscale MagicDNS hostname. The literal origins inside it are the SUBJECT
//     of its assertions, not incidental config. Needs a tailnet; already carries
//     its own `playwright.tailscale.config.ts`.
//
//   e2e/quarantine/** — one entry today:
//     v0-9-3-ac2-resume-cta-visibility — the Resume CTA's visibility is derived
//       from live-session detection, which needs a real `claude` process holding
//       the pty. An isolated stack has no claude binary; the CTA correctly
//       reappears. Weakening the assertion would leave a green test checking
//       nothing. (Its sibling AC-1 — the actual ping-pong regression fence — DOES
//       run, in e2e/flows/v0-9-3-resume-state-machine.spec.ts.)
const QUARANTINE_SPECS = [/v091-tailscale-ws\.spec\.ts$/, /quarantine[\\/].*\.spec\.ts$/];

// The visual project owns e2e/visual/**; the functional projects must not also
// collect it (a screenshot assertion running under `chromium` would resolve no
// baseline and silently write one).
const VISUAL_SPECS = /visual[\\/].*\.spec\.ts$/;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['json', { outputFile: 'e2e-results.json' }], ['html', { open: 'never' }]],
  // A00 — deterministic, platform-agnostic baseline paths. Playwright's default
  // template appends the platform (…-win32.png / …-linux.png). We deliberately do
  // NOT: baselines are generated in exactly ONE environment (the pinned Linux
  // container CI runs), so a Windows-generated PNG must never be able to
  // masquerade as a valid baseline under a different filename. A stable path is
  // also what lets the manifest guard predict and assert each route's baseline.
  snapshotPathTemplate: '{testDir}/visual/__screenshots__/{arg}{ext}',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // iterate-2026-05-23 (terminal-selection-uxd) — spec 86 verifies the
    // copy-on-selection pipeline by reading navigator.clipboard. Localhost
    // is a secure context, but Chromium still requires explicit permission.
    permissions: ['clipboard-read', 'clipboard-write'],
    // FR-01.38 (unit pwa): the production build registers a service worker. Specs that
    // mock the network with page.route / context.route must keep seeing every request, so
    // the worker stays off everywhere except in e2e/flows/120-pwa.spec.ts and 121-pwa-updates.spec.ts, which opt in
    // with test.use({ serviceWorkers: 'allow' }) and tests it on this isolated stack only.
    serviceWorkers: 'block',
  },
  projects: [
    // Browser coverage for shared dictation; the test itself supplies synthetic media.
    { name: 'dictation-webkit', use: { ...devices['Desktop Safari'], permissions: [] }, testMatch: /dictation\.spec\.ts$/ },
    // Desktop project runs every spec EXCEPT the phone spec (which needs a
    // coarse/touch device — see plan-review C1, iterate phone-responsive-view),
    // the schema-isolated pair, the visual suite, and the quarantine list.
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [
        /90-phone-responsive\.spec\.ts/,
        /90b-phone-new-task-touch-safety\.spec\.ts/,
        /mobile-work-mode(-mission)?\.spec\.ts/,
        /A20-mobile-visual-fixes\.spec\.ts/,
        /chat-touch\.spec\.ts/,
        /tablet-density(-hits)?\.spec\.ts/,
        SCHEMA_ISOLATED_SPECS,
        VISUAL_SPECS,
        ...QUARANTINE_SPECS,
      ],
    },
    // Touch phone project runs ONLY the phone spec. Pixel 5 sets
    // hasTouch + isMobile + a 393px viewport so `(pointer: coarse)` and
    // `(max-width: 767px)` actually resolve true.
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 5'] },
      testMatch: /(90-phone-responsive|90b-phone-new-task-touch-safety|90c-phone-up-band-guard|mobile-work-mode(-mission)?|A20-mobile-visual-fixes|mobile-taskdetail-polish|board-toolbar-equal-height|triage-card-block-display|leadwright-observation|chat-pane|chat-field-after-send|chat-links|chat-commands-more|chat-images|chat-remote-start|chat-activity|chat-remote|chat-colours|chat-mission-tab|chat-terminal-handover|terminal-take-over|chat-touch|chat-older-messages|chat-step-detail|chat-unknown-lines|chat-take-back|chat-turn-interrupted|chat-phone-header-guards|chat-pictures|128-transcript-memory-bound)\.spec\.ts/,
    },
    // Touch tablet (an iPad-sized Chromium: coarse pointer, 820 px wide; the spec also drives 1180 px landscape and a phone width).
    // Runs ONLY the touch spec of the chat (FR-01.86 unit 3a) and the tablet density spec (FR-01.38); every other spec keeps its project.
    {
      name: 'tablet-touch',
      use: { ...devices['Pixel 5'], viewport: { width: 820, height: 1180 } },
      testMatch: /(chat-touch|chat-older-messages|chat-step-detail|chat-unknown-lines|chat-take-back|chat-turn-interrupted|chat-phone-header-guards|chat-pictures|tablet-density(-hits)?)\.spec\.ts/,
    },
    // A00 — visual regression. Deterministic capture is the whole game: a
    // baseline that drifts is worse than no baseline, because it trains people to
    // reach for `--update-snapshots` reflexively. Fixed viewport, animations off,
    // seeded fixtures only, live pty masked (see e2e/visual/*.spec.ts).
    {
      name: 'visual',
      testMatch: VISUAL_SPECS,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
        // NOTE: no `colorScheme` override. The app ships a single (light) palette —
        // there is no dark block in index.css — so forcing `dark` only changed
        // user-agent defaults (scrollbars, form controls) and made the baselines
        // look like a theme the product does not have.
        //
        // A20 (FR-01.64) — capture the PRIMARY user state. Sven runs Windows with
        // animations off, so `prefers-reduced-motion: reduce` is his everyday
        // state, not an edge case. Emulating it here (a) makes the baselines the
        // reduced-motion FINAL state the motion iterate is contracted to render,
        // and (b) makes JS-driven earned moments (the grade-ring count-up) settle
        // to their final value deterministically — `animations: 'disabled'` only
        // fast-forwards CSS motion, not requestAnimationFrame. Expected baseline
        // delta from this line: zero (no shipped element rendered differently
        // under reduce before A20 — the only reduced-motion CSS was an off-route
        // spinner). The final states are identical to the animations-off capture.
        reducedMotion: 'reduce',
      },
      expect: {
        toHaveScreenshot: {
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
          // ── CALIBRATED BY THE AC1 DRILL, NOT BY GUESSWORK ────────────────────
          // The first attempt used `maxDiffPixelRatio: 0.01`. The drill (flip
          // `--color-border` to red) then PASSED — because 1% of a 1280px-wide page
          // is ~10k pixels, and recolouring 1px borders changes far fewer than that.
          // A gate that shrugs at a wholesale token change is theatre; that is the
          // exact thing AC1 exists to catch, and it caught it.
          //
          // Absolute budget instead: capture is deterministic (pinned container,
          // fixed viewport, animations off, seeded fixtures, frozen clock), so the
          // honest noise floor is ~0 and 100 px is pure anti-aliasing slack.
          maxDiffPixels: 100,
          // Per-pixel sensitivity (0-1, default 0.2). Lowered so a subtle shade
          // shift registers as a differing pixel at all, instead of being absorbed.
          threshold: 0.1,
        },
      },
    },
    // A00 — quarantine. Runnable on demand (`npm run test:e2e:quarantine`) on a
    // machine that HAS the prerequisite; never part of the default run or of CI.
    {
      name: 'quarantine',
      use: { ...devices['Desktop Chrome'] },
      testMatch: QUARANTINE_SPECS,
    },
    // D05 isolated schema guards — present ONLY under the isolated recipe
    // (SHIPWRIGHT_E2E_ISOLATED=1). See the SCHEMA_ISOLATED_SPECS note above.
    ...(runSchemaIsolated
      ? [
          {
            name: 'schema-isolated',
            use: { ...devices['Desktop Chrome'] },
            testMatch: SCHEMA_ISOLATED_SPECS,
          },
        ]
      : []),
  ],
});
