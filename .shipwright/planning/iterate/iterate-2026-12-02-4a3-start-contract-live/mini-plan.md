# Mini-plan: 4A3 start contract, live gate, plain-http operator guard, store fixes

Goal: publish the start route contract as a versioned file with a drift test; define the WebUI live-test gate (one env var, a manifest, a drift test, a CI exclusion test) and one gated live test; apply the operator-decided plain-http Tailscale rule to the operator-route guard; fix the task-store BOM data loss and the failed-persist stale baseline; close the small 4A1/4A2 review items.

## Work
1. server/src/lib/operator-route-guard.ts: a PRESENT Sec-Fetch-Site must be same-origin; when ABSENT the trusted Origin alone decides; neither header = refused. Tests: guard, start route (four cases), archived restore, learnings fold; a wiring test through createExternalRoutes for the restore guard hand-off.
2. server/src/contracts/start-in-terminal.contract.json + contract test: drives the real POST and GET routes, validates every success field and type, every refusal status, and source-scans every file that writes a refusal code.
3. scripts/live-test-manifest.ts, scripts/run-live-tests.ts, server `npm run test:live`, server/src/live-test-gate.test.ts (manifest forward and reverse, no workflow sets the gate), docs/live-tests.md, one gated live test (real http server on a temp port, real PtyManager, real claude, temp task list).
4. sdk-sessions-store: strip a leading UTF-8 BOM on load and on the merge re-read; set a corrupt file with content aside before the rewrite (refuse to write when the copy fails); after the merge re-read the baseline is the rows read from disk, so a failed write leaves no stale baseline.
5. Small items: fork refreshes the row from disk and names the reason in its 409; the start route re-checks for a terminal after the record is written; PtyManager.touchIdle ignores a torn-down or replaced entry; the waiting_for_you menu marker needs a numbered option; inbox notice wording; a comment fix.

## Tests
New: contract test, gate test, store BOM and failed-write test, restore wiring test, fork-on-disk-claim test, touchIdle test, idle-input-box negative, terminal-appears-during-save test.
