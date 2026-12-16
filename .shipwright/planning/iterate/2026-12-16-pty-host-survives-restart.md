# Iterate Spec: terminal sessions survive a server restart (iterate 1 of 2)

- **Run ID:** iterate-2026-12-16-pty-host-survives-restart
- **Type:** feature
- **Complexity:** medium (classifier said small; overridden: new process, security boundary, cross-component)
- **Status:** built, in review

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
  0700 directory socket on POSIX) plus a 0600 token file.
- Host runs from `<dataDir>/pty-host/runtime/<hash>/` with its own node-pty copy (Windows keeps native modules
  locked). Started via an intermediate that exits at once, so a process-tree kill cannot reach it.
- Shutdown paths (SIGTERM, SIGINT, process exit) detach instead of kill when hosted.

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
- **Test Completeness Ledger:** see F5 `test_completeness`.
- **Confidence-pattern check:** not verified on macOS; adoption on boot not built (iterate 2).
