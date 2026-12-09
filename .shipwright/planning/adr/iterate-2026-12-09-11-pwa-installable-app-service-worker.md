# Installable app: a precache-only service worker with a kill switch

Run: iterate-2026-12-09-11-pwa (campaign mobile-app, unit 11). FR-01.38.

## Decision

- The build writes `sw.js` from `client/build/sw-template.js`: one cache per build, filled at install from the
  build's own files (hashed assets, icons, manifest, backdrops) and the start page `/`. Nothing is added to a
  cache afterwards (no runtime cache). `/api`, the worker script itself, every non-GET and every other origin
  are never handled. Source maps and compressed siblings are not precached; a redirected or non-OK answer
  aborts the install.
- A page is answered network-first and falls back to the stored shell only when the server is unreachable
  (network error, 502, 503, 504). A 404 or 500 of a running server is shown as it is. A precached file follows the same rule (network first, stored copy when unreachable): a stale tab that has not yet got the new worker would otherwise be answered with an old screen file from the old cache and never reload (found by the Stage-1 spec review).
- The new worker calls `skipWaiting` and `clients.claim`, and activation deletes caches of older builds. An open
  tab that asks for a screen file of the old build gets the network's 404; `lazyPage.ts`'s one-time reload then
  loads the new shell (pages are network-first). Taking over at once makes the next visit use the new precache and
  offline shell without waiting for every tab to close.
- The page registers only in a production build on a secure origin. It tells an open tab once (notice with a
  Reload button) and never reloads by itself.
- `SHIPWRIGHT_SW_KILL=1` makes static delivery answer `/sw.js` with a worker that deletes the build caches and
  unregisters itself. The script and manifest stay `no-cache`.

## Architecture Review

External (glm, openai): approve. Internal architecture reviewer: revise (not reject).

| Finding | Disposition |
|---|---|
| Smallest option is no worker at all (manifest, iOS tags, install entries) | rejected-with-reason: the spec requires an offline start page and an installability check that the worker controls the page; the owner's origin is HTTPS |
| Transport must be named | accepted-and-fixed: registration needs a secure origin; dev server and plain LAN HTTP never register |
| Start page must be static | accepted-and-fixed: it is the plain build output, precached from the build folder |
| Kill switch must be operable | accepted-and-fixed: environment variable, documented in the guide, covered by a server test and an end-to-end test |

## External-Plan-Review-Findings

| Finding | Disposition |
|---|---|
| Activation deletes the old cache while an old tab lazily loads old chunks | rejected-with-reason: the old chunks are gone from the server too, so the one-time reload to the new shell is the designed recovery; end-to-end test "gone chunk reloads once" |
| Fall back on any non-2xx navigation | rejected-with-reason: would hide a real server error as "offline" |
| Kill switch must not be re-registered by the page; must skipWaiting | accepted-and-fixed for skipWaiting; the page re-registers the same URL on each visit, which re-installs the self-removing worker while the variable is set (documented) |
| Precache by allowlist, no source maps, reject redirects, no credentials | accepted-and-fixed: maps skipped, redirect or non-OK aborts the install; the list is a plain build output and is asserted equal to the cache content |
| Cold offline deep link must not need API or state | accepted-and-fixed: end-to-end offline deep link test with the notice and no user data |
| Also run one ordinary spec with the worker on | rejected-with-reason: the worker is on in the pwa spec; other specs mock the network and stay blocked |

## Internal-Plan-Review-Findings (opus)

| Finding | Disposition |
|---|---|
| Offline banner follows the browser's online flag, the worker falls back on an unreachable server (502, 503, 504) | deferred, reported to the operator: the shell opens without the banner when the phone is online but the server is down; a reachability signal needs a client-side change beyond this unit |
| Wrong reason given for taking over at once | accepted-and-fixed: wording corrected here and in the worker header |
| Stored shell not checked against the build's asset list | deferred (low): a promote during an install is rare and the next visit retries |
| Kill switch shows the update notice; doc said no restart needed | accepted-and-fixed for the doc (restart needed); the notice is harmless and documented |
| Large backdrops re-downloaded on every build | deferred (low) |
| Precache list in the unit result, FOLD reasoning | accepted-and-fixed: both are in the result and handback; FOLD into FR-01.38 because the requirement already owns app delivery on phone and tablet |
| Scope `/` assumes the origin serves only this app | accepted: assumption noted |

## Code-review findings (code-reviewer, all low)

| Finding | Disposition |
|---|---|
| A refused install prompt became an unhandled rejection | accepted-and-fixed: answers unavailable, unit test added |
| Network-first has no timeout, so a silently dropping network delays the stored shell | deferred: the browser's own timeout applies; reported next to the banner item |
| Hardcoded colour fallback in the install steps | accepted-and-fixed |
| Test for missing worker support did not test the guard | accepted-and-fixed |
| Two over-long comment lines | accepted-and-fixed |

## External-Code-Review-Findings (glm approve, openai revise)

| Finding | Disposition |
|---|---|
| A stale tab can load a retired immutable screen file from the browser's HTTP cache (warm because the old worker precached it) and never reload | rejected-with-reason: this is how a stale tab behaved before the worker (it keeps running its own, coherent old version); the tab is told once when the new worker installs and offers Reload, and the next visit is network-first. Revalidating every file on each visit was judged the worse trade |
| Shell hash is not checked against the asset list while an install overlaps a promote | deferred (low in practice, same as the internal finding) |
| The precache list must not contain /api files | accepted-and-fixed: files under api/ are skipped, unit test added |
| matchMedia override in a test not restored | accepted-and-fixed |

## Doubt-review objections (doubt-reviewer)

| Objection | Disposition |
|---|---|
| Medium: a build with no worker answered /sw.js with the HTML shell, so an installed worker could never be dropped after a revert or on a stale dist | accepted-and-fixed: /sw.js without a file is a 404, and (round 1) the worker removes itself: on activation and, at most every ten minutes, on a visit it fetches /sw.js uncached and, when that is 404, 410 or a page instead of a script, deletes its caches and unregisters (an unreachable server is no reason). The rollback procedure is in docs/guide.md. A rollback should still keep SHIPWRIGHT_SW_KILL available while old browsers remain |
| Low: a hard-reloaded tab (no controller) gets no update notice; a second deploy into one long-lived tab is silent | accepted: a missed notice, not a broken tab; lazyPage covers a gone file |
| Low: a failed install left a half-filled cache | accepted-and-fixed: the install deletes its own cache before failing |

## Round 1 after the campaign review

| Finding | Disposition |
|---|---|
| Install steps were a full-height side panel on tablet | fixed: the shared form dialog (bottom sheet on a phone, centred dialog of about 560 px elsewhere), "Got it" right-aligned on a tablet |
| Offline banner broke into a narrow column on the phone; the Inbox said Loading, an error card and "(0 open)" at once | fixed: one text flow that wraps; the Inbox shows one calm line and no count, no loading, no retry card |
| The banner followed the browser's online flag only | fixed: the worker marks the stored shell it serves because the server could not be reached; the banner then says the server cannot be reached and offers Reload (end-to-end test with a 502 while the browser is online) |
| A retry fetched twice and could drop a real 5xx | fixed: one fetch per request, a real answer is never replaced |
| The kill switch's worker showed "new version ready" | fixed: the page asks the controlling worker which build it is; only a build worker answers |
| The cache name changed only with the precache files | fixed: the version also hashes the worker's own code, so a failed install never deletes the active worker's cache |
| Quarantine and other Playwright configs did not block workers | fixed: every config blocks them, a meta-test keeps it so |
| Stored responses kept content-encoding and content-length (breaks Safari offline) | fixed: stored without transfer headers; unit tested (not run on WebKit here) |
| Unhashed files fetched with cache reload | fixed: revalidated with no-cache instead |

## Round 2 after the campaign review

| Finding | Disposition |
|---|---|
| The offline Inbox note was bare text on the photo and unreadable at tablet and desktop widths | fixed: it sits in the same card the empty Inbox uses (`inbox-card inbox-empty-card`) at every size |
| The Inbox tab, rail and sidebar showed a red "!" while offline, against the calm banner and unlike the unreachable state | fixed: while the browser is offline or the stored shell is open, TabBar and SidebarNav pass no count and no problem mark; tested for both bars and both away states |
| The Inbox hid its count and entries whenever away | fixed: the calm note shows only when nothing is loaded yet; entries already on screen keep their count; "unreachable" ends by a reload only, noted in code |
| A captive portal answering the worker check could remove the worker | fixed: the check ignores a redirected answer and one whose URL is not the origin's `/sw.js`; tested with redirected and foreign answers |
| serviceWorker.test.ts (322 lines) and 120-pwa.spec.ts (323 lines) crossed the file-size cap | fixed: worker harness in `serviceWorker.harness.ts`, retire tests in `serviceWorker.retire.test.ts`, update and recovery specs in `121-pwa-updates.spec.ts` with page helpers in `helpers/sw-page.ts`; no bloat baseline change |
| Phone update notice wrapped to two lines | fixed: "A new version is ready." |
| Doubt low: a transient 404 on `/sw.js` removes the worker until the next visit registers it again | accepted and documented (docs/guide.md, sw-template.js): the page registers the worker on every visit, the loss is one offline-capable visit |
| Doubt low: the ten minute throttle lives in the running worker, so an idle worker the browser stopped checks again on its next start | accepted; wording corrected in sw-template.js and docs/guide.md |
| Doubt low: shell and stored files can disagree during a promote | stays deferred (unchanged from the doubt round) |
| Deviation from the prototype: step 1 reads "Tap the Share button in the browser toolbar." without "In Safari" | the steps are shown on every Apple browser and the browser's name is not known to the page |
| Five behaviours implemented beyond the first eight criteria were not in spec.md | added as five FR-01.38 criteria (install dialog form, server unreachable notice, calm Inbox while away, worker self-removal rules, 404 without a worker script and a refused install prompt); the AC record is superseded with all 13 and `ac-claims.json` rebuilt |
