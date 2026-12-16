# Iterate Spec: terminal sessions survive a server restart (iterate 1 of 2)

- **Run ID:** iterate-2026-12-16-pty-host-survives-restart
- **Type:** feature
- **Complexity:** medium (classifier said small; overridden: new process, security boundary, cross-component)
- **Status:** implemented

## Goal

A small PTY host process owns the embedded terminal ptys so that stopping or restarting the server does not end
a running Claude session. Iteration 1 delivers the host, its local protocol, the proxy handle behind the existing
spawn function, and the in-process fallback, all behind `SHIPWRIGHT_PTY_HOST=1` (default off). Iteration 2 delivers
re-adoption of live sessions on boot, version handover, and dev-mode (tsx) support.

## Acceptance Criteria

Frozen in `.shipwright/planning/iterate/iterate-2026-12-16-pty-host-survives-restart/ac-record.jsonl` (five ACs on FR-01.28).

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.28 Embedded terminal: add the optional PTY host
- **ADD / REMOVE:** none

## Out of Scope

Re-adoption on boot, scroll-history continuity across a restart, host version handover, dev mode (tsx), a generic
session-backend layer, server-side auto-resume.

## Design Notes

- `PtyHandleApi` stays synchronous: the host client returns a proxy handle at once and queues frames until the
  host answers hello. The cwd is checked by the server before the host sees it, so the task_cwd_unusable WS reject
  path is unchanged. Host-only failures arrive as onExit(-1).
- The host re-checks the shell/claude allowlist (rules 1 + 17); access = local endpoint (named pipe on Windows,
  0700 directory socket on POSIX) plus a 0600 token file. The token never goes on the wire: protocol 2 is a
  mutual challenge-response (hello{nonce} -> challenge{HMAC proof} -> auth{HMAC mac} -> ready), so a process that
  squatted the endpoint name learns nothing and receives no spawn frame (which carries the server environment). The
  endpoint name is derived from the secret token. Control frames only reach sessions owned by the same connection or
  detached ones.
- Host runs from `<dataDir>/pty-host/runtime/<hash>/` with its own node-pty copy (Windows keeps native modules
  locked). Started via an intermediate that exits at once, so a process-tree kill cannot reach it.
- **Session policy lives in `hello` (`keep`).** Default: the host ends a connection's sessions when it closes (what a
  server-owned pty always did, also after a server crash). Only `SHIPWRIGHT_PTY_HOST_KEEP_SESSIONS=1` detaches them.
  Reason: without re-adoption (iteration 2) a kept session is unreachable and `Resume` would start a second Claude
  on it (DO-NOT #5). In the acceptance criteria "terminal host option" means hosting plus session keeping; hosting
  alone is a safe sub-mode with today's lifetime. Detached sessions are ended after an orphan TTL (default 6 h).
- **Fallback is per spawn, not only at boot:** when the host link dies, new terminals start in-process and shutdown
  kills them.
- **Token is the boundary** (allowlist is defence in depth). Windows directory ACL is granted by SID via the
  system `icacls`; the named pipe keeps libuv's default DACL, so unauthenticated peers are cut after 5 s / 4 KB.
- End state of the fallback (open, for iteration 2): remove the switch and keep the in-process path only as automatic
  failure fallback, or contract-test both paths against the same PtyHandleApi suite.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| server host client | host process | NDJSON frames over a local pipe/socket, token-authenticated |
| host process | server host client | NDJSON frames |
| server | `<dataDir>/pty-host/host.token` (0600) | hex secret |
| host | `<dataDir>/pty-host/host.json` | JSON {pid, endpoint, protocol, hostVersion} |

## Confidence Calibration

- **Boundaries touched:** pipe/socket protocol, token file, info file, runtime copy of node-pty.
- **Empirical probes run:** real compiled host + real node-pty + real pwsh: session survives link cut; host
  survives a process-tree kill (taskkill /F /T); idle host exits and removes its info file
  (`host-real.integration.test.ts`).
- **Test Completeness Ledger:** 9 behaviors, all `tested`, 0 untested-testable; 5 of 5 ACs covered (F5 `test_completeness`). 59 host tests plus the 6998 server tests green in F0 (WSL); the client suite (6322) is green too.
- **Confidence-pattern check:** not verified on macOS; adoption on boot not built (iterate 2).

## Internal Architecture Review

architecture-internal-reviewer (opus): **revise**. Build it (A is the smallest option meeting Windows + dev restart).
High: detach-on-shutdown without adoption invites a second Claude on a live session. Resolved: `keep` is an explicit
second opt-in, default kills (see Design Notes). Medium: orphan lifetime (orphan TTL added), Windows ACL (SID ACL,
pre-auth deadline), env passed per spawn from the server (already so), unknown protocol refused with fallback (already
so), stale runtime copies (NOT done, see below).

## Internal Plan Review

opus-plan-reviewer: **high** findings all fixed: inert warning (logger now defaults to console.warn and is forwarded,
tested), op_failed no longer ends a proxy (only spawn-phase errors do, tested), dead link now falls back in-process per
spawn (tested). Medium fixed: orphan TTL, host-side pre-auth deadline and byte cap, honest allowlist wording. Low
fixed: lstat on the socket dir, ACL by SID, node-pty version in the runtime hash, host.log for swallowed exceptions,
linear line splitter.

## External Plan Review

GLM: revise, Codex: revise (no contradiction). Applied: handshake deadline (client), Windows ACL, start lock
(proper-lockfile), socket probe before unlink, node ABI in the runtime hash, surviving-sessions warning. Architecture
call: both **approve** (GLM notes the fallback must not rot: see end state above).

## Known Limitations / Not done

- Not verified on macOS; not verified under the production autostart (scheduled task / job object): breakaway from a
  kill-on-close job is unproven. Stale `runtime/<hash>` directories are not pruned. A second ordinary Windows account
  was not tested against the token/pipe. Dev mode (tsx) has no `dist/`, so the switch falls back there.
- A running host is reused across server restarts, so a changed host build only takes effect after the host idled
  out; the launcher logs the version difference. Active handover is iteration 2.
- Doubt review (Stage 3) found and the iterate fixed: raw token on the wire (now mutual challenge-response), a
  second `endSessions` call undoing a keep-mode detach (now idempotent), control frames reaching other servers'
  sessions (now owner-scoped), a leaking test host (TTL bounded).
