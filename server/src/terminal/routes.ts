/*
 * routes.ts — embedded-terminal HTTP + WebSocket surface (iterate-2026-05-03).
 *
 * GET /api/terminal/:taskId/ws is the AUTHORITATIVE lifecycle entrypoint
 * (atomic ensure-or-create of the pty); POST /spawn is only an idempotent prewarm.
 *
 * External-review (2026-05-03) drove these contracts:
 *   - WS upgrade rejects unknown Origin (loopback CORS posture mirrored).
 *   - Writer ownership tied to the live WS conn identity; cleared on close.
 *   - Backpressure handled inside PtyManager via WS.bufferedAmount.
 *   - PTY persists across last-connection detach (ADR-068-A1 Replay-on-
 *     Attach). Orphan GC runs via the 30-min idle ceiling + explicit
 *     "Stop terminal session" / DELETE task cascade.
 *
 * Auth posture: same loopback-only CORS gate as the rest of the HTTP
 * surface. A future remote-access mode would need additional auth (see
 * ADR-067).
 *
 * Iterate-2026-05-27 (ADR-103 retirement candidate #1): the WS upgrade
 * BODY moved to `ws-upgrade-handler.ts`. This file retains:
 *   - reject-the-upgrade validations (origin, task, trustedCwd) — they
 *     MUST stay synchronous here, otherwise failure mode degrades from
 *     "HTTP upgrade rejection" to "silent WS disconnect" (external plan
 *     review HIGH #1, 2026-05-27);
 *   - HTTP route handlers (spawn, close, clear-scrollback, paste-image,
 *     append-gitignore);
 *   - the spawn-env factory (buildSpawnEnv, createNodePtySpawnFn).
 */

import type { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { stat as fsStat } from "node:fs/promises";

import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";
import { pathGuard, realPathGuard } from "../core/path-guard.js";
import { resolveTrustedOrigins } from "../lib/resolveTrustedOrigins.js";
import { buildSpawnEnv } from "./spawn-env.js";
import type { ExternalRouteProjectView } from "../external/_shared/helpers.js";
import { chatRefusesPrewarm, registryChatPort } from "../external/launch/chat-target.js";
import type {
  PtyHandleApi,
  PtyManager,
  PtySpawnFn,
  ShellKind,
} from "./pty-manager.js";
import { PtySpawnFailedError, quotePathForShell } from "./pty-manager.js";
import { PtyCreateRefusedError, PtyStrandedError } from "./pty-create-gate.js";
import { chatRefusedUpgrade } from "./chat-refused-upgrade.js";
import {
  appendGitignoreLine,
  ImagePasteError,
  MAX_IMAGE_BYTES,
  savePastedImage,
} from "./image-paste.js";
import type { ScrollbackStore } from "./scrollback-store.js";
import type { SnapshotStore } from "./snapshot-store.js";
import { clearTerminalHistory, diskReplayStore } from "./terminal-history.js";
import {
  buildWsHandlers,
  type ValidatedWsUpgradeContext,
} from "./ws-upgrade-handler.js";

// Re-export `deriveTerminalReset` for any historical importer. The
// canonical home is `./terminal-reset.js` (extracted in iterate-2026-
// 05-27-ws-upgrade-handler-split to break the routes.ts ↔ ws-upgrade-
// handler.ts cycle — external plan review MED #3, 2026-05-27).
export { deriveTerminalReset } from "./terminal-reset.js";

export interface TerminalRoutesDeps {
  store: SdkSessionsStore;
  ptyManager: PtyManager;
  upgradeWebSocket: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>;
  /** Allowed Origin header values for the WS upgrade. */
  allowedOrigins?: (origin: string | null) => boolean;
  /**
   * Shell resolver — defaults to pwsh.exe on win32, $SHELL || /bin/bash
   * elsewhere. Can be overridden for tests. Returned value MUST be on
   * the PtyManager whitelist or spawn() will reject.
   */
  resolveShell?: () => string;
  /** Per-task.cwd image-paste retention (default 20). */
  pastesKeepLast?: number;
  /** Central data dir for the task's (non-shared) project, by id or cwd. */
  centralRootFor?: (task: { projectId?: string; cwd?: string }) => string | null;
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined; /* FR-01.86 E-11 */
  /**
   * Iterate-2026-05-04 (ADR-068-A1) — disk-backed scrollback. Optional
   * for tests; production uses a single ScrollbackStore instance shared
   * with PtyManager so append + replay see the same disk state.
   */
  scrollbackStore?: ScrollbackStore;
  /**
   * Iterate-2026-05-11 (ADR-089, Iterate B) — headless-mirror snapshot
   * store. When wired AND a snapshot exists on disk for the task AND
   * the snapshot's `terminalVersion` matches the currently-pinned
   * `@xterm/headless` version, the WS attach emits a single
   * `replay_snapshot` envelope. When missing or version-mismatched
   * (Iterate C, ADR-087), no replay history is sent — the client gets
   * a blank terminal with a live shell. The legacy chunked-replay
   * fallback path has been retired.
   */
  snapshotStore?: SnapshotStore;
  /**
   * Iterate-2026-05-11 (ADR-089) — currently-pinned `@xterm/headless`
   * version. Used to gate the snapshot path: header.terminalVersion
   * must equal this string for the snapshot to be served, otherwise
   * no replay history is sent (Iterate C / ADR-087 retired the chunked
   * fallback). Production wires the value read from `@xterm/headless`'s
   * package.json so the gate stays coupled to the npm pin.
   */
  expectedTerminalVersion?: string;
  /**
   * Iterate v0.8.2 AC-9 — retention TTL surfaced in the WS `ready`
   * envelope so the disclosure footer can interpolate the actual value.
   * Defaults to 1 day to match `SHIPWRIGHT_TERMINAL_SCROLLBACK_TTL_DAYS`
   * default in config.ts.
   */
  retentionDays?: number;
  /**
   * Iterate v0.8.2 AC-9 — resolved scrollback directory path surfaced
   * in the WS `ready` envelope. Defaults to a placeholder when no
   * scrollbackStore is wired (test config).
   */
  scrollbackDirHint?: string;
}

// Iterate v0.8.4 — the WS upgrade Origin gate now defers to
// `resolveTrustedOrigins(process.env)` so it widens consistently with
// `HONO_HOST` / `WEBUI_TRUSTED_ORIGINS`. The default (no env vars set)
// remains loopback-only, identical to the pre-iterate behaviour.
//
// External code-review F4 still binds: `null` / empty Origin is
// rejected unconditionally (browsers always send an Origin header on
// WS upgrades from a real page; absent = non-browser caller, which
// falls outside the CORS contract regardless of policy mode).
function defaultAllowedOrigins(origin: string | null): boolean {
  return resolveTrustedOrigins(process.env).isAllowed(origin);
}

/**
 * Probe the Windows shell fallback chain pwsh → powershell → cmd. Returns
 * the first executable we can resolve via the PATH. Cached per-process —
 * shells don't disappear during a server lifetime. ESM-safe (no require).
 */
let cachedWinShell: string | null = null;
function resolveWindowsShell(): string {
  if (cachedWinShell !== null) return cachedWinShell;
  for (const candidate of ["pwsh.exe", "powershell.exe", "cmd.exe"]) {
    const r = spawnSync("where", [candidate], { stdio: "ignore" });
    if (r.status === 0) {
      cachedWinShell = candidate;
      return candidate;
    }
  }
  // Last-resort: cmd.exe is essentially always present on Windows.
  cachedWinShell = "cmd.exe";
  return "cmd.exe";
}

/**
 * Resolve task.cwd through realpath BEFORE using it as the trusted root
 * for any path-guard check. Without this, a symlinked task.cwd could
 * pass child-path checks while pointing the new write surface outside
 * the intended project root (external review F2 v2 — security HIGH).
 *
 * Returns the realpath-resolved absolute cwd, or null if cwd is missing
 * or unresolvable. Caller must hard-fail (404 / 403) on null.
 */
function resolveTrustedCwd(rawCwd: string | undefined | null): string | null {
  if (!rawCwd || typeof rawCwd !== "string") return null;
  if (rawCwd.indexOf("\0") !== -1) return null;
  if (!existsSync(rawCwd)) return null;
  try {
    return realpathSync(rawCwd);
  } catch {
    return null;
  }
}

function defaultResolveShell(): string {
  if (os.platform() === "win32") {
    return process.env.SHIPWRIGHT_TERMINAL_SHELL ?? resolveWindowsShell();
  }
  return process.env.SHIPWRIGHT_TERMINAL_SHELL ?? process.env.SHELL ?? "/bin/bash";
}

export function createTerminalRoutes(deps: TerminalRoutesDeps) {
  const { store, ptyManager, upgradeWebSocket, centralRootFor, getProjectById } = deps;
  const allowedOrigins = deps.allowedOrigins ?? defaultAllowedOrigins;
  const resolveShell = deps.resolveShell ?? defaultResolveShell;
  const pastesKeepLast = deps.pastesKeepLast ?? 20;
  const scrollbackStore = deps.scrollbackStore;
  const snapshotStore = deps.snapshotStore;
  const expectedTerminalVersion = deps.expectedTerminalVersion;
  // Iterate v0.8.2 AC-9: defaults match config.ts so a wired path is
  // always preferred but the constructor stays optional.
  const retentionDays = deps.retentionDays ?? 1;
  const scrollbackDirHint = deps.scrollbackDirHint ?? "<scrollback>";

  return (app: Hono): Hono => {
    // --- POST /api/terminal/:taskId/spawn — idempotent prewarm ------------
    app.post("/api/terminal/:taskId/spawn", async (c) => {
      const taskId = c.req.param("taskId");
      if (!taskId) return c.json({ error: "missing_task_id" }, 400);
      const task = store.get(taskId);
      if (!task) return c.json({ error: "task_not_found" }, 404);
      const trustedCwd = resolveTrustedCwd(task.cwd);
      if (!trustedCwd) return c.json({ error: "task_cwd_unresolvable" }, 404);
      if (await chatRefusesPrewarm(registryChatPort, task, getProjectById)) return c.json({ error: "chat_target" }, 409); // FR-01.86 E-11: no terminal behind a chat

      try {
        await ptyManager.preflight(taskId);
        // ptyManager.spawn() is the in-house pty API; `shell` is a whitelisted
        // shell binary NAME (ADR-067 basename-allowlist + loopback Origin gate),
        // NOT child_process({shell:true}). Semgrep false positive.
        // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
        const meta = ptyManager.spawn(taskId, {
          cwd: trustedCwd,
          shell: resolveShell(),
          // Codex Light §2.4 — spawn() is idempotent ensure-or-create, so
          // whichever call reaches it first (this prewarm route or the WS
          // upgrade) must carry the same env for a Codex task.
          env:
            task.runtime === "codex"
              ? { SHIPWRIGHT_SESSION_ID: task.sessionUuid }
              : undefined,
        });
        return c.json({
          taskId: meta.taskId,
          shell: meta.shell,
          shellKind: meta.shellKind,
          cwd: meta.cwd,
        });
      } catch (err) {
        // iterate-2026-07-15 — a spawn failure is NOT a whitelist rejection: a
        // vanished cwd (267/ENOENT/ENOTDIR) → 409 task_cwd_unusable; anything
        // else (EMFILE/EPERM) → neutral 500 pty_spawn_failed.
        if (err instanceof PtyStrandedError) return c.json({ error: err.code, detail: err.message }, 409);
        if (err instanceof PtyCreateRefusedError && (err.reason === "chat_session_running" || err.reason === "view_switching")) return c.json({ error: err.reason }, 409); // FR-01.86
        if (err instanceof PtySpawnFailedError) {
          return err.isLikelyCwdError
            ? c.json({ error: "task_cwd_unusable", detail: err.message }, 409)
            : c.json({ error: "pty_spawn_failed", detail: err.message }, 500);
        }
        return c.json(
          { error: "pty_spawn_rejected", detail: String((err as Error).message) },
          400,
        );
      }
    });

    // --- POST /api/terminal/:taskId/close ---------------------------------
    // ADR-068-A1: kill pty only — scrollback is RETAINED on disk.
    // Re-attach replays the history. Use /clear-scrollback to delete.
    app.post("/api/terminal/:taskId/close", (c) => {
      const taskId = c.req.param("taskId");
      if (!taskId) return c.json({ error: "missing_task_id" }, 400);
      ptyManager.kill(taskId);
      return c.body(null, 204);
    });

    // --- POST /api/terminal/:taskId/clear-scrollback (ADR-068-A1) --------
    // Loud destructive: deletes <taskId>.log + .log.1 AND the screen snapshot, and resets the live screen copy
    // of a running terminal (terminal-history.ts: clear wins over a pending snapshot write). Throws on failure
    // (5xx) so the UI surfaces an inline error. Independent of /close - the pty may stay alive.
    app.post("/api/terminal/:taskId/clear-scrollback", async (c) => {
      const taskId = c.req.param("taskId");
      if (!taskId) return c.json({ error: "missing_task_id" }, 400);
      try {
        await clearTerminalHistory({ ptyManager, scrollbackStore, snapshotStore }, taskId);
        return c.body(null, 204);
      } catch (err) {
        const detail = String((err as Error).message);
        // invalid_task_id -> 400; path-guard escape (either store) -> 403; everything else (EACCES, ...) -> 500.
        const code = (err as { code?: string }).code;
        if (code === "invalid_task_id") return c.json({ error: "invalid_task_id", detail }, 400);
        if (code === "scrollback_path_outside_dir" || code === "snapshot_path_outside_dir") {
          return c.json({ error: code, detail }, 403);
        }
        return c.json({ error: "clear_failed", detail }, 500);
      }
    });

    // --- POST /api/terminal/:taskId/paste-image ---------------------------
    // Multipart "image: File" -> <task.cwd>/.shipwright-webui/pastes/img-*
    // (non-shared: <central data dir>/pastes), prune keep-last-N, pty.write()
    // the shell-quoted path + space. 413 fast-fail on large Content-Length.
    app.post("/api/terminal/:taskId/paste-image", async (c) => {
      // Timing logs gated by SHIPWRIGHT_DEBUG_PASTE_TIMING (off by default).
      const debugTiming =
        process.env.SHIPWRIGHT_DEBUG_PASTE_TIMING === "1" ||
        process.env.SHIPWRIGHT_DEBUG_PASTE_TIMING === "true";
      const t0 = debugTiming ? performance.now() : 0;
      const mark = (label: string): void => {
        if (!debugTiming) return;
        const elapsed = (performance.now() - t0).toFixed(1);
        // eslint-disable-next-line no-console
        console.log(`[paste-image] ${label} t+${elapsed}ms`);
      };
      const taskId = c.req.param("taskId");
      if (!taskId) return c.json({ error: "missing_task_id" }, 400);
      const task = store.get(taskId);
      if (!task) return c.json({ error: "task_not_found" }, 404);
      const trustedCwd = resolveTrustedCwd(task.cwd);
      if (!trustedCwd) return c.json({ error: "task_cwd_unresolvable" }, 404);

      // Content-Length precheck — refuse before buffering. 9 MiB ceiling
      // gives 1 MiB of headroom over the 8 MiB blob cap (multipart envelope
      // overhead). External review F2 v2: also refuse missing/invalid
      // Content-Length so chunked-transfer can't bypass the precheck.
      const rawLen = c.req.header("content-length");
      if (!rawLen) {
        return c.json({ error: "content_length_required" }, 411);
      }
      const contentLength = parseInt(rawLen, 10);
      if (!Number.isFinite(contentLength) || contentLength <= 0) {
        return c.json({ error: "content_length_invalid" }, 400);
      }
      if (contentLength > 9 * 1024 * 1024) {
        return c.json({ error: "image_too_large" }, 413);
      }

      let body: Awaited<ReturnType<typeof c.req.parseBody>>;
      try {
        body = await c.req.parseBody();
      } catch (err) {
        return c.json({ error: "invalid_multipart", detail: String((err as Error).message) }, 400);
      }
      mark("parseBody-done");
      const file = body.image;
      if (!(file instanceof File)) {
        return c.json({ error: "missing_image_field" }, 400);
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch (err) {
        return c.json({ error: "image_read_failed", detail: String((err as Error).message) }, 400);
      }
      mark(`bytes-extracted size=${bytes.byteLength}`);

      // External review F3 (v2): if no pty exists yet, ensure-or-create
      // it so paste-image works even when the user pastes into a freshly
      // opened terminal tab. The writer-gate still applies — paste-image
      // never writes if the current writer is a different tab.
      try {
        let meta = ptyManager.get(taskId);
        if (!meta) {
          try {
            await ptyManager.preflight(taskId);
            // ptyManager.spawn(): `shell` is a whitelisted binary NAME (ADR-067),
            // not child_process({shell:true}). Semgrep false positive.
            // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
            meta = ptyManager.spawn(taskId, {
              cwd: trustedCwd,
              shell: resolveShell(),
              env:
                task.runtime === "codex"
                  ? { SHIPWRIGHT_SESSION_ID: task.sessionUuid }
                  : undefined,
            });
          } catch (e) {
            if (e instanceof PtyStrandedError || (e instanceof PtyCreateRefusedError && (e.reason === "chat_session_running" || e.reason === "view_switching"))) throw e; // 409 below: a terminal (or the chat) of this task may still run
            meta = undefined; // other spawn failures are non-fatal: the file save succeeds, ptyWritten=false
          }
        }
        const result = await savePastedImage({
          cwd: trustedCwd,
          bytes,
          keepLast: pastesKeepLast,
          centralDir: centralRootFor?.(task) ?? undefined,
        });
        mark("savePastedImage-done");
        let ptyWritten = false;
        if (meta && ptyManager.hasActiveWriter(taskId)) {
          const quoted = quotePathForShell(result.absolutePath, meta.shellKind);
          ptyManager.write(taskId, quoted + " ");
          ptyWritten = true;
        }
        mark(`response-out ptyWritten=${ptyWritten}`);
        return c.json({
          path: result.absolutePath,
          kind: result.kind,
          gitignoreSuggestion: result.gitignoreSuggestion,
          ptyWritten,
          kept: result.prune.kept,
          deleted: result.prune.deleted,
        });
      } catch (err) {
        if (err instanceof PtyStrandedError) return c.json({ error: err.code, detail: err.message }, 409);
        if (err instanceof PtyCreateRefusedError) return c.json({ error: err.reason }, 409); // FR-01.86: chat_session_running
        if (err instanceof ImagePasteError) {
          const status = err.code === "image_too_large" ? 413 : 400;
          return c.json({ error: err.code, detail: err.message }, status);
        }
        return c.json(
          { error: "internal_error", detail: String((err as Error).message) },
          500,
        );
      }
    });

    // --- POST /api/terminal/:taskId/append-gitignore ----------------------
    // Idempotent append of `.shipwright-webui/` to <task.cwd>/.gitignore
    // (iterate v0.8.2 AC-6). realpath-guarded so a symlinked .gitignore can't
    // redirect the write outside cwd (external review F11).
    app.post("/api/terminal/:taskId/append-gitignore", async (c) => {
      const taskId = c.req.param("taskId");
      if (!taskId) return c.json({ error: "missing_task_id" }, 400);
      const task = store.get(taskId);
      if (!task) return c.json({ error: "task_not_found" }, 404);
      if (centralRootFor?.(task)) {
        return c.json({ error: "data_not_in_repo" }, 409);
      }
      const trustedCwd = resolveTrustedCwd(task.cwd);
      if (!trustedCwd) return c.json({ error: "task_cwd_unresolvable" }, 404);

      const guard = pathGuard(trustedCwd, ".gitignore");
      if (!guard.ok) {
        return c.json({ error: "path_guard_traversal", detail: guard.reason }, 403);
      }
      // External code-review F2: existence FIRST, then realPathGuard.
      // realPathGuard internally calls realpathSync, which throws on
      // ENOENT — without this ordering, a missing .gitignore returns
      // 403 gitignore_symlink_escape (wrong) instead of 404
      // gitignore_missing (the spec'd behavior).
      try {
        await fsStat(guard.absolute);
      } catch {
        return c.json({ error: "gitignore_missing" }, 404);
      }
      const real = realPathGuard(trustedCwd, guard.absolute);
      if (!real.ok) {
        return c.json({ error: "gitignore_symlink_escape", detail: real.reason }, 403);
      }
      try {
        const did = await appendGitignoreLine(real.absolute);
        if (!did) {
          // Already present (we already proved the file exists).
          return c.json({ ok: true, appended: false, reason: "already_present" });
        }
        return c.body(null, 204);
      } catch (err) {
        return c.json(
          { error: "internal_error", detail: String((err as Error).message) },
          500,
        );
      }
    });

    // Iterate C (ADR-087): the legacy chunked-replay path
    // (replay_start → replay_chunk* → replay_separator → replay_end)
    // has been RETIRED. Cell-state snapshots produced by the
    // @xterm/headless mirror (ADR-088/089) are the sole replay
    // primitive. When a snapshot is unavailable (missing on disk,
    // version mismatch, or `headlessMirrorEnabled=false`), the client
    // gets a blank terminal with a live shell — per the plan's
    // explicit trade-off.

    // --- GET /api/terminal/:taskId/ws — authoritative lifecycle entry ----
    //
    // VALIDATION TIMING contract (external plan review HIGH #1, 2026-05-27): every
    // reject-the-upgrade check below MUST throw inside the `upgradeWebSocket(async (c) => …)`
    // factory (the only await is the PTY-host preflight) BEFORE `buildWsHandlers` returns: a throw
    // here rejects the HTTP Upgrade, one inside `onOpen` only closes an already-upgraded socket.
    // Do NOT move these checks into the ws-upgrade-handler.ts body.
    app.get(
      "/api/terminal/:taskId/ws",
      upgradeWebSocket(async (c) => {
        const taskId = c.req.param("taskId");
        if (!taskId) throw new Error("missing_task_id");
        const origin = c.req.header("origin") ?? null;
        if (!allowedOrigins(origin)) {
          throw new Error("origin_not_allowed"); // upgrade rejection: the client sees the socket close at once
        }
        const task = store.get(taskId);
        if (!task) throw new Error("task_not_found");
        const trustedCwd = resolveTrustedCwd(task.cwd);
        if (!trustedCwd) throw new Error("task_cwd_unresolvable");
        const ctx: ValidatedWsUpgradeContext = {
          taskId,
          task,
          trustedCwd,
          ptyManager,
          store,
          scrollbackStore,
          snapshotStore: diskReplayStore(scrollbackStore, snapshotStore), // none while history is off
          expectedTerminalVersion,
          retentionDays,
          scrollbackDirHint,
          resolveShell,
        };
        // A terminal of this task may still run in the PTY host: take it over or refuse the upgrade.
        await ptyManager.preflight(taskId).catch((err: unknown) => { throw err instanceof PtyStrandedError ? new Error(err.code) : err; });
        // iterate-2026-07-15 — `buildWsHandlers` calls `ptyManager.spawn()`
        // synchronously; if the cwd validated above but CreateProcess can't use
        // it (removed / delete-pending), it throws PtySpawnFailedError. Reject
        // the upgrade deterministically instead of an uncaught 267 log line.
        try {
          return (await chatRefusedUpgrade(task, ptyManager.get(taskId) !== undefined)) ?? buildWsHandlers(ctx); // R-16c: a chat reason is a dedicated close, not a replay
        } catch (err) {
          if (err instanceof PtySpawnFailedError) {
            const reason = err.isLikelyCwdError
              ? "task_cwd_unusable"
              : "pty_spawn_failed";
            // eslint-disable-next-line no-console
            console.warn(
              `[terminal] pty spawn failed for ${taskId} (${reason}` +
                `${err.code !== null ? `, code ${err.code}` : ""}); rejecting WS upgrade`,
            );
            throw new Error(reason);
          }
          throw err;
        }
      }),
    );

    return app;
  };
}

// ---------------------------------------------------------------------------
// PtySpawnFn factory — wraps @lydell/node-pty so PtyManager stays
// dependency-injection-friendly + native-binary-free in tests.
// ---------------------------------------------------------------------------

export async function createNodePtySpawnFn(): Promise<PtySpawnFn> {
  // Lazy import keeps the native binary out of the module-load path for
  // unit tests that mock PtyManager.
  const { spawn: nodePtySpawn } = await import("@lydell/node-pty");
  return (shell, args, opts) => {
    const termEnv = buildSpawnEnv(
      process.env as Record<string, string | undefined>,
      opts.env,
    );
    const handle = nodePtySpawn(shell, args, {
      cwd: opts.cwd,
      cols: opts.cols ?? 120,
      rows: opts.rows ?? 30,
      env: termEnv,
      // node-pty's own `name` is the conpty pseudo-terminal name (some Win32
      // conpty paths key off it); keep "xterm". Independent of `env.TERM`
      // (now `xterm-256color` by default — FR-01.44 / spawn-env.ts).
      name: opts.name ?? "xterm",
    });
    // The library's IPty matches our PtyHandleApi shape; cast is safe.
    return handle as unknown as PtyHandleApi;
  };
}

export type { ShellKind };
