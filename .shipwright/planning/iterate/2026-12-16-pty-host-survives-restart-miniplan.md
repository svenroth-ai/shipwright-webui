# Mini-Plan: terminal sessions survive a server restart (iterate 1 of 2)

1. **Goal:** host process + protocol + synchronous proxy handle + fallback, opt-in. Adoption comes in iterate 2.
2. **Files:** server/src/pty-host/{protocol,host-core,host-main,host-client,host-runtime,host-launcher}.ts and
   tests; server/src/index.ts (select spawn fn, detach on shutdown).
3. **Approach:** host-core is pure and testable (fake pty); host-main wires sockets; the client returns a sync
   handle; the launcher probes, installs the runtime copy, starts via an intermediate, falls back on any failure.
4. **Tests:** protocol + core unit tests; client against a real local socket; PtyManager on the host link; a real
   compiled-host integration test (survive link cut, survive tree kill, idle exit).
5. **Risks:** allowlist bypass through the host (re-checked in the host); a host that never exits; token leakage;
   macOS untested; swallowed uncaught exceptions in the host.
6. **Alternative approach considered, rejected because:** tmux/dtach wrappers do not exist on Windows and bring
   their own terminal emulation that clashes with the xterm snapshot model; making restarts rarer does not remove
   the loss.
7. **Rollback:** the switch is off by default; unsetting it restores in-process ptys.
