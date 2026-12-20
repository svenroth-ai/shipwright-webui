# Mini-Plan: terminal-take-over

Spec: `.shipwright/planning/iterate/2026-12-20-terminal-take-over.md`.

## Steps

1. Tests first (server): a handover unit test over `PtyManager` (reader takes, former writer demoted, E-1 to E-5), a WS handler test for `take-writer` (accepted from a reader, ignored for replay-only and unbound connections, `writer-demoted` and `writer-promoted` sent to the right sockets).
2. Server: `takeWriter(taskId, conn)` on the manager as a thin method that delegates to a new module (`terminal/writer-handover.ts`), an `onDemoteToReader` subscription callback beside `onPromoteToWriter`, the `take-writer` branch in the WS handler.
3. Tests first (client): socket hook sets role on `writer-demoted`, exposes `takeOver()`; banner shows the button and calls it; after promotion by take over the size sync and one `redraw` go out; no auto-launch.
4. Client: wire types, `takeOver` in the socket hook (logic in a small helper), button in `TerminalBanners.tsx`, post-promotion size sync and redraw.
5. Browser flow with two pages on one task: second page read-only, takes over, types, first page shows the notice and takes it back. Desktop and phone project.
6. Bloat baseline notes where a ceiling file grew.

## Alternative considered

Last attach wins automatically. Rejected by the operator's decision: a background tab reconnecting after standby would take the terminal away.

## Risks

- Auto-launch fires on the role change: pinned by E-5 on both sides.
- Size ping-pong: only the writer sends `resize` (existing gate); the demoted tab stops because its role flips.
