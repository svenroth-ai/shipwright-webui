# Iterate: PTY host - stranded kept sessions

run_id: `iterate-2026-12-17-pty-host-stranded-sessions` - type: feature - complexity: medium (raised from the history prior `small`: a new persisted file, a protocol change, boot and terminal-route wiring)

## Problem

DO-NOT #5 ("never a second Claude next to a live one") only holds while the PTY host is reachable and speaks the server's protocol. A protocol bump, a host that is unusable at boot, or a lost link make `selectPtySpawn` fall back to in-process ptys. Resume then starts a normal terminal beside the session that is still running in the host (until the 6 h orphan TTL).

Root cause (verified): `host-core.ts` answers a `hello` with a different protocol as `auth_failed` and closes, which is indistinguishable from a wrong token; `connectOrStartHost` turns that into "pty host present but unusable"; nothing remembers which tasks were hosted.

## Decisions (Sven, 2026-12-17)

1. No "end terminal" button: a stranded task gets a clear refusal until its session ends.
2. Reach older hosts (part 2) is in.
3. Keep mode stays opt-in; out of scope: default-on, macOS, server-side auto-resume.

## Design

1. **Protocol 4, compatible with 3.** The only wire change is the answer to a mismatching `hello`: `{t:"error", code:"protocol_mismatch", hostProtocol}` instead of `auth_failed`. `hello -> challenge -> auth -> ready` is FROZEN (pinned by a test). The server speaks any protocol in `SUPPORTED_PROTOCOLS = [4, 3]`: when a hello is refused (`auth_failed` from a v3 host, `protocol_mismatch` from v4+), the probe retries with the next lower supported version and the link keeps that version. A v3 host therefore stays fully usable (list, attach, spawn, kill). Rule for the future: a frame change must keep the older version working or drop it from the list on purpose.
2. **Hosted-keys file** `<dataDir>/pty-host/hosted-keys.json` (keep mode only, `proper-lockfile`, DO-NOT #6): a key is added when a hosted pty is spawned or adopted and removed when it exits for real (not when the link is lost).
3. **Stranded set.** A key from the file that is neither adopted nor confirmed gone is stranded; a spawn for it throws a clear message. Confirmed gone = the host answered a list without it, or the host process is not alive (`host.json` pid probe). Boot with an unusable host keeps every file key stranded while the host pid is alive.
4. **Adopt on demand.** `PtySpawnChoice.adoptOnDemand(manager, key)` runs before a terminal is created for a task (WS upgrade, prewarm, paste-image): it adopts a detached session the boot pass missed (timeout, host slow) and a session whose attach arrived after the 5 s timeout (the link now keeps such a late attach instead of only logging it).
5. **Carried fixes:** the weak post-adoption assertion in `host-real.integration.test.ts` (token assembled in the shell); `killRequested` is cleared after a grace period if the child survives the kill; pruning checks whether the pid in a leftover `host.json` is alive; spec wording (own-session key_busy exemption, pruning); document the boot wait (up to ~11 s for a silent host).
6. **Checked, not a defect:** the boot task predicate `sdkSessionsStore.get(key)` is the same store the terminal routes use (`index.ts` passes `store: sdkSessionsStore`); pinned by a restart test.

## Acceptance criteria

- AC-1 A host speaking the previous protocol is used, not refused: a v4 server connects to a v3 host, lists, adopts and spawns.
- AC-2 A protocol mismatch is answered `protocol_mismatch` with `hostProtocol`; a wrong token stays `auth_failed`. The handshake frames are pinned.
- AC-3 In keep mode the hosted task keys are persisted and removed on a real exit.
- AC-4 After boot, a key that is alive in an unreachable or unadoptable host gets no second terminal (clear message); a key confirmed gone does.
- AC-5 A detached session missed at boot, or attached late, is adopted when the task terminal is opened.
- AC-6 The carried fixes in design item 5 hold, each with a test.

## Known limits

- One data dir, one server. A stranded key whose host stays alive but unreachable lasts until the host ends it (orphan TTL 6 h).
- An adopted claude pty has no `inputReady`; an adopted shell starts with an empty live mirror (unchanged).
- Boot can wait ~11 s in the worst case for a silent host (list 5 s + attach 5 s + retry): documented, not rebuilt.
- Assistant `claude` sessions are never adopted; their key stays stranded until they end.

## Follow-up with an owner

The keep trial exit criterion: flip the default only after this guard has run a clean trial; otherwise retire keep mode. Owner: Sven decides after the trial.

## Plan review reconciliation (internal opus plan review + external GLM/OpenAI, all "revise"; design v2)

The design above stands; these changes are binding and supersede it where they differ.

1. **Guard in every branch.** The stranded guard also wraps the in-process spawn when hosting or keep mode is off (the file is READ whenever it exists; only WRITING keys stays keep-mode only). Reason: switching the option off after a keep run must not allow a second Claude (DO-NOT #5).
2. **Write-ahead.** A key is reserved in the hosted-keys file BEFORE the spawn frame is sent. The in-memory set is the source of truth; the file is written through one serialized writer (`proper-lockfile`, temp file plus rename); ELOCKED retries, a write is never dropped. A `key_busy` refusal proves the key alive and keeps it.
3. **First upgrade and unreadable file.** No file, or an unreadable one, plus a host that is alive but unreachable: every keyed spawn is refused (wildcard) until the host is confirmed gone. Boot seeds the file from the host's `list` (all keyed sessions, owned ones and claude ones included).
4. **Confirmed gone.** The endpoint is authoritative (a refused connection or a missing pipe or socket = gone); the `host.json` pid is only a secondary signal (pid reuse). A timeout or indeterminate probe is "unresolved", never "gone". A dead link is re-checked with a fresh short-lived connection that lists.
5. **Downgrade trigger.** Retry with protocol 3 only when the refusal arrives in answer to `hello`, before any challenge (a failure after the challenge is final). `ready.protocol` must equal the negotiated version; the link is built with the negotiated version; a `protocol_mismatch` on a link is a lost link.
6. **On-demand adopt = a single-flight gate** `ensureSpawnAllowed(key)` per key, awaited before every creation path: WS upgrade, prewarm, paste-image, and the two assistant claude start routes. It runs only when no pty exists for the key and the key is hosted or stranded; budget about 2 s; it never kills a session on refusal (no `pty.kill()` fallback as at boot); it re-attaches regardless of `owned` (the host allows the same connection and refuses another server's). The late-attach handle is NOT kept: on demand re-attaches instead (one mechanism). A late attach after an in-process spawn of the same key must not replace the live pty (test).
7. **Typed refusal.** `PtyStrandedError` maps to `409 terminal_still_running` with a plain message on prewarm, paste-image, WS upgrade and `start-in-terminal`. The assistant-work route keeps its published error contract (no new error name for Leadwright): a refusal there is a plain `start_failed` (that contract carries no message) and the new card is taken back (judgement call, flagged to the operator). The client shows it where it already shows the cwd refusal.
8. **Modules.** New `pty-host/hosted-keys-store.ts` and `pty-host/stranded-guard.ts`; `selectPtySpawn` moves to `pty-host/select-pty-spawn.ts` and `adoptAll` to `pty-host/host-adopt.ts` (importers updated; no re-export, to avoid an import cycle). Each touched baseline file (`pty-manager.ts`, `routes.ts`, `ws-upgrade-handler.ts`, `index.ts`) gets one await line and is offset in the same file.
9. **Tests are real.** AC-1 runs against a genuine host PROCESS (real node-pty shell) whose compiled protocol and core files are rewritten to the version-3 wire behaviour (supports only 3, answers any other hello with `auth_failed`), not a mock and not a copy of the old sources (those are not guaranteed to exist in a shallow CI checkout).
10. **Limits added.** Rolling the server back to a protocol-3 build leaves a protocol-4 host unusable for it (rollback cost, documented). Two servers on one data dir stay unsupported. A v3 host lacks the `killRequested` grace change.

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes (late: the pass was missed before the build and run after the cascade; no finding required rework)
- **Severity:** medium
- **Summary:** Building something is justified; the smaller variant "handshake plus wildcard refusal, no per-key file" would have sufficed for an opt-in trial, but keeping the built option is fine.
- **Findings:** necessity, low, no rework (options 1, 3, 5 rightly out) · smallest-option, medium, disclosed (judgement call, keep) · complexity-cost, medium, disclosed (retire the modules together with keep mode if the trial fails; the wiring fence test guards the gate) · completeness, medium, disclosed (the 409 message should name the manual remedy, ending the host process via the pid in host.json; follow-up) · completeness, low, disclosed (assistant-work answers a plain start_failed; a distinguishable code needs a versioned contract) · security, low, no action (drop protocol 3 from SUPPORTED_PROTOCOLS once v3 hosts are gone).
- **Known limitations:** the five disclosed items above.
- **Status:** 0 fixed, 5 disclosed, 0 declined
