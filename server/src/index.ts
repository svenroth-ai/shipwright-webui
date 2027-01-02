/*
 * Shipwright Command Center — server entry.
 *
 * Plan D'' variant-a architecture (external-launch):
 *   - Webui owns no Claude subprocess, no SSE chat stream, no NDJSON parser.
 *   - User launches Claude Code in their own terminal via a pre-bound
 *     --session-id UUID (copy-command generator at core/launcher.ts).
 *   - Webui observes the JSONL at ~/.claude/projects/<encoded-cwd>/<uuid>.jsonl
 *     via SessionWatcher + polling (core/session-watcher.ts).
 *   - Task metadata persisted at <registryDir>/sdk-sessions.json
 *     (core/sdk-sessions-store.ts).
 *
 * This file used to be 800+ LOC of chat/adapter/heartbeat wiring.
 * Sub-iterate 3 of Plan D'' trims it to ~100 LOC.
 */

import "./core/server-process-env.js"; import { Hono } from "hono"; // the first import: before any child
import { createStaticDelivery } from "./core/static-delivery.js";
import { serve } from "@hono/node-server";
import fs from "fs";
import { readFile, writeFile } from "fs/promises"; import { writeTextAtomic } from "./core/atomic-text-write.js";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname as pathDirname } from "node:path";
import { fileURLToPath as toFilePath } from "node:url";

import { getConfig } from "./config.js";
import { selectPtySpawn } from "./pty-host/select-pty-spawn.js";
import { formatBindError } from "./lib/bind-errors.js";
import { resolveHonoHost } from "./lib/resolveHonoHost.js";
import { resolveTrustedOrigins } from "./lib/resolveTrustedOrigins.js";
import { createTerminalUpgradeOriginCheck, mountCrossSiteGates } from "./lib/cross-site-write-gate.js";
import { errorHandler } from "./middleware/error-handler.js";
import { requestLogger } from "./middleware/logger.js";
import { ProjectManager, type ProjectManagerDeps } from "./core/project-manager.js";
import { SdkSessionsStore } from "./core/sdk-sessions-store.js";
import { SessionWatcher } from "./core/session-watcher.js";
import { probeClaudeVersion, type ClaudeVersionInfo } from "./core/cli-compat.js";
import { resolveClaudeBin, selfHealClaudePath } from "./core/claude-bin-resolver.js";
import { PreviewSessionManager } from "./core/preview-session-manager.js";
import {
  loadProfile as loadProfileReal,
  getProfilesDir,
} from "./core/profile-loader.js";
import { evaluatePreviewCoherence } from "./core/preview-coherence.js";
import { lockClaimRecordFile } from "./core/claim-record-lock.js";

import { createProjectRoutes } from "./routes/projects.js";
import { startSw } from "./core/sw-prime.js";
import { centralRootForTask } from "./terminal/data-target.js";
import { cascadeDeleteProjectTasks } from "./core/cascade-delete-project-tasks.js";
import { prepareDictation } from "./routes/dictation.js";
import { createSettingsRoutes } from "./routes/settings.js";
import { createProfilesRoutes } from "./routes/profiles.js";
import { createExternalRoutes } from "./external/routes.js";
import { buildExternalRoutesArgs } from "./external-routes-wiring.js";
import { wireChat } from "./chat/chat-wiring.js";
import { removeTaskPictures } from "./chat/chat-pictures.js";
import { createDiagnosticsRoutes } from "./routes/diagnostics.js";
import { createReadinessRoutes } from "./routes/readiness.js";
import { createCodexModelsRoutes } from "./routes/codex-models.js";
import { createCodextenderModelsRoutes } from "./routes/codextender-models.js";
import { createGradeRoutes } from "./routes/grade.js";
import { createTerminalAppearanceRoutes } from "./routes/terminal-appearance.js";
import { createTriageRoutes } from "./routes/triage.js";
import { mountReminders } from "./routes/reminder-mail-wiring.js";
import { createCampaignsRoutes } from "./routes/campaigns.js";
import { completionCheckProject } from "./core/sw-board.js";
import { resolveCampaignsDir } from "./core/campaign-paths.js";
import { readCampaigns } from "./core/campaign-store.js";
import { createTriageLock } from "./core/triage-lock.js";
import { readGlobalSettings } from "./core/settings-reader.js";
import { CodexTaskObserver } from "./core/codex-task-observer.js";
import { ownsAutonomousCampaign } from "./core/autonomous-session-owner.js";
import { killAllTrackedCliChildren } from "./core/cli-child-spawn.js";
import { runCodexOracle } from "./core/codex-oracle-runner.js";
import { discoverCodexThreadId, defaultCodexThreadDiscoveryDeps } from "./core/codex-thread-discovery.js";
import { PtyManager } from "./terminal/pty-manager.js";
import { createTerminalRoutes, createNodePtySpawnFn } from "./terminal/routes.js";
import { ScrollbackStore } from "./terminal/scrollback-store.js";
import { SnapshotStore } from "./terminal/snapshot-store.js";
import { runBootWipe } from "./terminal/boot-wipe.js";
import { sweepOrphanSnapshotTmp } from "./terminal/snapshot-tmp-sweep.js";
import { sweepExpiredSnapshots } from "./terminal/snapshot-sweep.js";
import {
  sweepOrphanCodextenderAuthFiles,
  DEFAULT_CODEXTENDER_AUTH_TMP_MAX_AGE_MS,
} from "./core/codextender-auth-file-sweep.js";
import { probeHeadlessDeps } from "./terminal/headless-probe.js";
import { createNodeWebSocket } from "@hono/node-ws";

const config = getConfig();
const startTime = Date.now();

const mountDictation = prepareDictation(process.env);
const honoHost = resolveHonoHost(process.env); // resolved once — org-router gate (FR-04.38) + serve() below

export const app = new Hono();

// Iterate v0.8.4 — CORS origin gate now defers to
// `resolveTrustedOrigins(process.env)` so it widens consistently with
// `HONO_HOST` / `WEBUI_TRUSTED_ORIGINS`. Same policy as the WS upgrade
// gate in `terminal/routes.ts`. Default (no env vars set) is
// loopback-only — and stricter than the prior `origin.includes("localhost")`
// substring check, which would have matched
// `http://evil-localhost-attack.com`.
//
// ADR-083 — pass tailscaleExec so SHIPWRIGHT_NETWORK_PROFILE=tailscale
// drives the policy too (loopback + tailscale-IP + *.ts.net allowed).
const tailscaleExecForOrigin = (cmd: string, opts?: object) =>
  String(execSync(cmd, opts as Parameters<typeof execSync>[1]));
const corsOriginPolicy = resolveTrustedOrigins(
  process.env,
  tailscaleExecForOrigin,
  { viteDev: process.argv.includes("--vite-dev") }, // WU 4A3: only `npm run dev` (Vite in front) passes it; unlike an env var, .env.local and child processes cannot set it
);
mountCrossSiteGates(app, corsOriginPolicy, { viteDev: process.argv.includes("--vite-dev"), requestLogger }); // FR-01.31: log, x-forwarded preflight guard, CORS, cross-site gate (lib/cross-site-write-gate.ts)
app.onError(errorHandler);

app.get("/api/health", (c) =>
  c.json({
    status: "ok",
    version: "0.1.0",
    uptime: Math.floor((Date.now() - startTime) / 1000),
  }),
);

const isMainModule =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isMainModule) {
  void (async () => {
    try {
      const FATAL_ERROR_CODES = new Set(["EADDRINUSE", "EACCES", "EADDRNOTAVAIL"]);
      process.on("uncaughtException", (err) => {
        const code = (err as NodeJS.ErrnoException).code;
        if (code && FATAL_ERROR_CODES.has(code)) {
          console.error(
            JSON.stringify({
              level: "fatal",
              message: `Fatal startup error (${code}) — exiting so tsx watch can retry`,
              error: String(err),
              code,
            }),
          );
          process.exit(1);
        }
        console.error(
          JSON.stringify({
            level: "error",
            message: "Uncaught exception (server stays alive)",
            error: String(err),
            stack: err.stack,
          }),
        );
      });
      process.on("unhandledRejection", (reason) => {
        console.error(
          JSON.stringify({
            level: "error",
            message: "Unhandled rejection (server stays alive)",
            error: String(reason),
          }),
        );
      });

      // Shared cross-process lock + file-exists guard — FR-04.28 contract, see core/claim-record-lock.ts.
      const lockPath = async (p: string) => lockClaimRecordFile(p, 3);
      const ensureFileExists = (p: string) => {
        if (!fs.existsSync(p)) fs.writeFileSync(p, "");
      };

      // ProjectManager — still used by /api/projects + wizard.
      // getTaskProjectIds (section 02) is late-bound below, after the
      // sessionsStore is constructed.
      const projectManagerDeps: ProjectManagerDeps = {
        readFile: (p: string, e: string) => readFile(p, e as BufferEncoding),
        writeFile: (p: string, d: string) => writeFile(p, d),
        existsSync: (p: string) => fs.existsSync(p),
        mkdirSync: (p: string, o?: { recursive: boolean }) => fs.mkdirSync(p, o),
        readdirSync: ((p: string, o?: { withFileTypes: boolean }) =>
          fs.readdirSync(p, o as unknown as { withFileTypes: true })) as (
          p: string,
          o?: { withFileTypes: boolean },
        ) => Array<{ name: string; isDirectory: () => boolean }>,
        lock: lockPath,
        ensureFile: ensureFileExists,
        // F07 (D08) — atomic tmp+rename persist + corrupt-file quarantine.
        rename: (from: string, to: string) => fs.promises.rename(from, to),
      };
      const projectManager = new ProjectManager(
        `${config.registryDir}/projects.json`,
        projectManagerDeps,
      );
      await projectManager.load();

      // External-launch store + watcher.
      //
      // Section 02 (iterate 3, ADR-037/038) — two cross-wirings:
      //   1. projectManager.getTaskProjectIds reads from sessionsStore so
      //      the Unassigned pseudo-project surfaces iff any task needs it.
      //   2. sdkSessionsStore.getKnownProjectIds reads from projectManager
      //      so stale projectIds on-disk (deleted projects, O26) resolve
      //      to UNASSIGNED in memory on load.
      //
      // The wiring order matters — projectManager loads first (sync
      // projects.json read) and the sessionsStore reads from it during
      // its own load(). The sessionsStore is created fresh above so we
      // pass a reference-equality callback that stays valid after both
      // stores finish loading.
      const sdkSessionsPath = `${config.registryDir}/sdk-sessions.json`;
      const sdkSessionsDeps = {
        readFile: (p: string, e: string) => readFile(p, e as BufferEncoding),
        writeFile: (p: string, d: string) => writeFile(p, d),
        existsSync: (p: string) => fs.existsSync(p),
        mkdirSync: (p: string, o?: { recursive: boolean }) => fs.mkdirSync(p, o),
        lock: lockPath,
        ensureFile: ensureFileExists,
        // F08 — atomic tmp+rename for the merge-under-lock persist path.
        rename: (from: string, to: string) => fs.promises.rename(from, to),
        getKnownProjectIds: () => new Set(projectManager.getAll().filter((p) => !p.synthesized).map((p) => p.id)),
      };
      const sdkSessionsStore = new SdkSessionsStore(sdkSessionsPath, sdkSessionsDeps);
      await sdkSessionsStore.load();

      // Late-bind getTaskProjectIds — projectManager.deps is public (mutable), so append here.
      (projectManager as unknown as { deps: { getTaskProjectIds: () => Set<string> } }).deps.getTaskProjectIds =
        () => new Set(sdkSessionsStore.list().map((t) => t.projectId));

      // Boot-time diagnostic (spec step 7). Logs once if any session
      // carries projectId="unassigned" while the on-disk file is still
      // schemaVersion: 1 — confirms the write-on-touch migration is
      // deferred as designed (ADR-038) rather than silently broken.
      try {
        if (fs.existsSync(sdkSessionsPath)) {
          const raw = fs.readFileSync(sdkSessionsPath, "utf-8");
          if (raw.trim()) {
            const parsed = JSON.parse(raw) as { schemaVersion?: number };
            const hasUnassignedInMemory = sdkSessionsStore
              .list()
              .some((t) => t.projectId === "unassigned");
            if (parsed.schemaVersion === 1 && hasUnassignedInMemory) {
              console.log(
                JSON.stringify({
                  level: "info",
                  message:
                    "sdk-sessions.json is still schemaVersion 1; v1→v2 migration will land on next task mutation (ADR-038)",
                }),
              );
            }
          }
        }
      } catch {
        // Non-fatal — the diagnostic is purely informational.
      }

      const sessionWatcher = new SessionWatcher();

      // Claude CLI version probe (refreshed on demand; post-upgrade clients
      // see the new number without a server restart).
      let claudeVersion: ClaudeVersionInfo = probeClaudeVersion();

      // iterate-2026-05-08 v0.8.8 AC-3 — boot-time PATH self-heal. When
      // the AC-2 fallback resolved a binary that's NOT on the server's
      // process.env.PATH (typical: claude installed into ~/.local/bin/
      // but server started from a shell whose PATH didn't include that
      // dir), prepend the parent dir so subsequent child-process spawns
      // (node-pty pwsh / preview-session-manager) inherit the augmented
      // PATH. Idempotent — no-op when parent dir is already on PATH.
      const resolvedBin = resolveClaudeBin();
      selfHealClaudePath({
        bin: resolvedBin,
        env: process.env,
        platform: process.platform,
      });

      const versionInfo = (): ClaudeVersionInfo => {
        if (!claudeVersion.raw) claudeVersion = probeClaudeVersion();
        return claudeVersion;
      };

      // Mount routes.
      const settingsPath = `${config.registryDir}/settings.json`;
      const settingsDeps = {
        readFile: (p: string, e: string) => readFile(p, e as BufferEncoding),
        writeFile: (p: string, d: string) => writeTextAtomic(p, d),
        existsSync: (p: string) => fs.existsSync(p),
        mkdirSync: (p: string, o?: { recursive: boolean }) => fs.mkdirSync(p, o),
        lock: lockPath,
        ensureFile: ensureFileExists,
      };
      const readSettings = () => readGlobalSettings(settingsPath, settingsDeps);
      const projectFsDeps = {
        existsSync: (p: string) => fs.existsSync(p),
        mkdirSync: (p: string, o?: { recursive: boolean }) => fs.mkdirSync(p, o),
        writeFileSync: (p: string, d: string) => fs.writeFileSync(p, d),
        renameSync: (from: string, to: string) => fs.renameSync(from, to),
      };
      // createProjectRoutes is registered below — its DELETE cascade needs the
      // scrollback + snapshot stores constructed further down.
      mountDictation(app, config.registryDir, corsOriginPolicy);
      app.route("/", createSettingsRoutes(settingsPath, settingsDeps));
      app.route("/", createProfilesRoutes({ projectManager }));
      // Section 03 (iterate 3) — preview-session manager. Single instance
      // per server process so the dedup map lives across requests. Its
      // killAll() runs on shutdown so user-spawned dev servers don't
      // linger past a webui restart.
      const previewManager = new PreviewSessionManager();

      // Iterate 5 (ADR-068-A1) — disk-backed terminal scrollback. Single
      // ScrollbackStore instance shared between PtyManager (append on
      // pty.onData + closeStream on kill) and the WS replay flow in
      // terminal/routes.ts. Boot-time init() creates the dir + caches
      // the realpath; sweep runs on boot AND on a 24h interval.
      const scrollbackStore = new ScrollbackStore(config.terminalScrollbackDir, {
        maxBytesPerTask: config.terminalScrollbackMaxBytes,
      });
      try {
        await scrollbackStore.init();
      } catch (err) {
        console.warn(
          JSON.stringify({
            level: "warn",
            message:
              "scrollback store init failed; persistence disabled this session",
            error: String(err).slice(0, 200),
          }),
        );
      }

      // Iterate C (ADR-087) — one-shot wipe of legacy `*.log*` files.
      // The chunked-replay path is retired in this iterate; the on-disk
      // scrollback files have no replay consumer. Wipe them once,
      // mark the directory, never wipe again. Idempotency marker
      // protects against repeat-runs. Best-effort; boot continues on
      // failure. Snapshot files (`.snapshot`) are PRESERVED.
      try {
        const wipeResult = await runBootWipe({
          dir: config.terminalScrollbackDir,
        });
        if (wipeResult.deleted > 0 || wipeResult.errors > 0) {
          console.log(
            JSON.stringify({
              level: "info",
              message: "iterate-C scrollback wipe",
              deleted: wipeResult.deleted,
              errors: wipeResult.errors,
              markerWritten: wipeResult.markerWritten,
            }),
          );
        }
      } catch (err) {
        console.warn(
          JSON.stringify({
            level: "warn",
            message: "iterate-C scrollback wipe threw; continuing boot",
            error: String(err).slice(0, 200),
          }),
        );
      }

      // Iterate C (ADR-087, MEDIUM-B2 fix) — pre-probe @xterm/headless +
      // @xterm/addon-serialize via dynamic import. On failure, downgrade
      // headlessMirrorEnabled=false so the server boots cleanly without
      // snapshots (rather than crashing on the static ESM import at
      // load time). Trade-off documented in ADR-087: without snapshots
      // the client sees a blank terminal with a live shell.
      const headlessProbe = await probeHeadlessDeps();
      if (!headlessProbe.ok) {
        console.warn(
          JSON.stringify({
            level: "warn",
            message:
              "headless-mirror dependencies missing; mirror disabled this session (ADR-087 MEDIUM-B2 graceful fallback)",
            reason: headlessProbe.reason,
          }),
        );
      }
      const headlessMirrorEnabledEffective =
        config.terminalHeadlessMirror && headlessProbe.ok;

      // Iterate-2026-05-11 (ADR-088) — server-side @xterm/headless mirror
      // snapshots. SnapshotStore shares the scrollback directory but
      // owns a separate `.snapshot` extension so the existing rotation
      // / sweep machinery is undisturbed. Init is best-effort; failure
      // logs and disables mirror.
      const snapshotStore = new SnapshotStore(config.terminalScrollbackDir);
      let snapshotStoreReady = false;
      if (headlessMirrorEnabledEffective && scrollbackStore.disabled) {
        snapshotStoreReady = true; // history off: live restore only, the directory is never created (terminal-history.ts)
      } else if (headlessMirrorEnabledEffective) {
        try {
          await snapshotStore.init();
          snapshotStoreReady = true;
        } catch (err) {
          console.warn(
            JSON.stringify({
              level: "warn",
              message:
                "snapshot store init failed; headless-mirror disabled this session",
              error: String(err).slice(0, 200),
            }),
          );
        }
      }
      // /api/projects/* — here so the DELETE cascade reaches the stores above (iterate-2026-07-06).
      app.route("/", createProjectRoutes(projectManager, projectFsDeps, (id) =>
        cascadeDeleteProjectTasks(id, {
          store: sdkSessionsStore,
          // D01/F01 — tear down each doomed task's live pty before its clears.
          ptyKillBestEffort: (t) => ptyManager.kill(t),
          scrollbackClearBestEffort: (t) => scrollbackStore.clearBestEffort(t),
          // D19/F26 — clearBestEffort → clear() now also sweeps `.snapshot.tmp-*`.
          snapshotClearBestEffort: (t) => snapshotStore.clearBestEffort(t),
          picturesClearBestEffort: removeTaskPictures,
        })));

      // Iterate 4 (ADR-067) — embedded-terminal pty manager.
      // PtyManager owns shell-pty lifecycle (Plan-D''-conform: shells only,
      // never `claude`). Construction is async because the @lydell/node-pty
      // backend is dynamically imported so unit tests don't pull in the
      // native binary.
      // Opt-in (SHIPWRIGHT_PTY_HOST=1): ptys live in a separate host process and
      // survive a server restart. Any failure falls back to in-process ptys.
      const ptyChoice = await selectPtySpawn({
        enabled: process.env.SHIPWRIGHT_PTY_HOST === "1",
        // Opt-in: sessions outlive the server and the next one re-adopts them. Not the default because a
        // boot that cannot adopt (host unusable, protocol change, host off) leaves them running unseen.
        keepSessions: process.env.SHIPWRIGHT_PTY_HOST_KEEP_SESSIONS === "1",
        dataDir: config.registryDir,
        distDir: pathDirname(toFilePath(import.meta.url)),
        inProcess: createNodePtySpawnFn,
      });
      const ptyManager = new PtyManager({
        spawn: ptyChoice.spawn,
        wsBufferBytes: config.terminalWsBufferBytes,
        idleTimeoutMs: config.terminalIdleTimeoutMs,
        scrollbackStore,
        // ADR-088 — wire the headless mirror only when both the env
        // flag is set AND the snapshot store initialised successfully.
        // Either alone is a no-op (see PtyManager constructor; mirror
        // requires both signals).
        // Iterate C (ADR-087, MEDIUM-B2) — `headlessMirrorEnabledEffective`
        // additionally captures the dynamic-import probe result so a
        // missing `@xterm/headless` package downgrades cleanly here.
        headlessMirrorEnabled:
          headlessMirrorEnabledEffective && snapshotStoreReady,
        snapshotStore: snapshotStoreReady ? snapshotStore : undefined,
        // ADR-092 (Iterate E) — pinned @xterm/headless version. Used by
        // serializeMirrorIfLive() so the in-memory SnapshotRecord
        // returned to the WS replay path carries the same
        // terminalVersion the disk-side gate (tryReadSnapshot) expects.
        // The probe is the primary source; fs-fallback for
        // expectedTerminalVersion happens further below (kept as a
        // defensive secondary path for the disk-read gate).
        expectedTerminalVersion: headlessProbe.terminalVersion ?? undefined,
        // AC-3b (iterate-2026-05-05) — enable the writer-stuck watchdog
        // in production. Capability auto-detected against the live WS;
        // logs warn + degrades to ws.close-driven release if missing.
        watchdogEnabled: true,
      });
      if (headlessMirrorEnabledEffective && snapshotStoreReady) {
        console.log(
          JSON.stringify({
            level: "info",
            message: scrollbackStore.disabled ? "headless-mirror enabled; history off, live restore only (no snapshots on disk)" : "headless-mirror enabled (ADR-088/087); cell-state snapshots are the sole replay primitive",
            dir: config.terminalScrollbackDir,
          }),
        );
      }

      // Boot-time TTL sweep — bounded, oldest-first, active-aware.
      // AC-11 active definition: task in sdk-sessions.json with state ∈
      // {active, idle, awaiting_external_start, jsonl_missing} OR live
      // pty entry in pty-manager (catches stale-session-but-live-pty
      // edge case — Phase-3 review fix HIGH).
      const computeActiveTaskIds = (): Set<string> => {
        const all = sdkSessionsStore.list();
        const ids = new Set<string>();
        for (const t of all) {
          if (
            t.state === "active" ||
            t.state === "idle" ||
            t.state === "awaiting_external_start" ||
            t.state === "jsonl_missing"
          ) {
            ids.add(t.taskId);
          }
        }
        for (const id of ptyManager.getLiveTaskIds()) {
          ids.add(id);
        }
        return ids;
      };
      try {
        const result = await scrollbackStore.sweepExpired(
          config.terminalScrollbackTtlDays,
          {
            activeTaskIds: computeActiveTaskIds(),
            maxFilesPerPass: config.terminalSweepMaxFilesPerPass,
          },
        );
        if (result.deleted > 0 || result.errors > 0) {
          console.log(
            JSON.stringify({
              level: "info",
              message: "scrollback boot sweep",
              deleted: result.deleted,
              remaining: result.remaining,
              errors: result.errors,
            }),
          );
        }
      } catch (err) {
        console.warn(
          JSON.stringify({
            level: "warn",
            message: "scrollback boot sweep failed",
            error: String(err).slice(0, 200),
          }),
        );
      }
      await sweepOrphanSnapshotTmp({ dir: config.terminalScrollbackDir }).catch(() => {});
      // Snapshots: own retention (also while history is off), same TTL + active definition as the logs; the boot pass runs after the PTY host re-adoption below.
      const sweepSnapshots = (): Promise<unknown> =>
        sweepExpiredSnapshots(snapshotStore, config.terminalScrollbackTtlDays, {
          isActive: (id) => computeActiveTaskIds().has(id),
          maxFilesPerPass: config.terminalSweepMaxFilesPerPass,
        }).then((r) => { if (r.deleted || r.errors) console.log(JSON.stringify({ level: "info", message: "snapshot sweep", ...r })); })
          .catch((err) => console.warn(JSON.stringify({ level: "warn", message: "snapshot sweep failed", error: String(err).slice(0, 200) })));
      // PR-review round 10 (iterate-2026-09-23) — bounded reclamation of any
      // orphaned Codextender auth-token temp file (see
      // codextender-auth-file-sweep.ts's own doc comment for why this gap
      // exists and why a short, credential-appropriate max age applies).
      // Runs on its own short interval (not the 24h scrollback/snapshot
      // cadence below): a stranded credential file should not wait up to a
      // day to be reclaimed.
      await sweepOrphanCodextenderAuthFiles({ dir: tmpdir() }).catch(() => {});
      const codextenderAuthSweepTimer = setInterval(() => {
        void sweepOrphanCodextenderAuthFiles({ dir: tmpdir() }).catch(() => {});
      }, DEFAULT_CODEXTENDER_AUTH_TMP_MAX_AGE_MS);
      codextenderAuthSweepTimer.unref();
      // Daily periodic sweep. setInterval is unref'd so it doesn't keep the
      // event loop alive past graceful shutdown.
      const dailySweepTimer = setInterval(() => {
        scrollbackStore
          .sweepExpired(config.terminalScrollbackTtlDays, {
            activeTaskIds: computeActiveTaskIds(),
            maxFilesPerPass: config.terminalSweepMaxFilesPerPass,
          })
          .catch((err: unknown) => {
            console.warn(
              JSON.stringify({
                level: "warn",
                message: "scrollback periodic sweep failed",
                error: String(err).slice(0, 200),
              }),
            );
          });
        void sweepOrphanSnapshotTmp({ dir: config.terminalScrollbackDir }).catch(() => {});
        void sweepSnapshots();
      }, 24 * 60 * 60 * 1000);
      dailySweepTimer.unref();

      const codexTaskObserver = new CodexTaskObserver({
        store: sdkSessionsStore,
        ptyManager,
        getProjectById: (id) => {
          return completionCheckProject(projectManager.getById(id));
        },
        runOracle: runCodexOracle,
        isAutonomousCampaign: ownsAutonomousCampaign,
        discoverThreadId: (args) => discoverCodexThreadId(args, defaultCodexThreadDiscoveryDeps),
      });
      const codexObserverTimer = setInterval(() => {
        codexTaskObserver.tick().catch((err: unknown) => {
          console.warn(
            JSON.stringify({
              level: "warn",
              message: "codex task observer tick failed",
              error: String(err).slice(0, 200),
            }),
          );
        });
      }, 60 * 1000);
      codexObserverTimer.unref();

      // @hono/node-ws adapter — `upgradeWebSocket` is a Hono middleware
      // factory, `injectWebSocket(server)` patches the underlying
      // http.Server (returned by `serve(...)`) to handle WS upgrades.
      const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });
      const chat = wireChat({ app, upgradeWebSocket, ptyManager, store: sdkSessionsStore, sessionWatcher, projectManager, config, policy: corsOriginPolicy, honoHost, readSettings }); // FR-01.86: before the external routes (gate composition)

      app.route(
        "/",
        createExternalRoutes(
          buildExternalRoutesArgs({
            upgradeWebSocket,
            sdkSessionsStore,
            sessionWatcher,
            projectManager,
            previewManager,
            scrollbackStore,
            snapshotStore,
            ptyManager,
            honoHost,
            config, trustedOriginPolicy: corsOriginPolicy, // WU 4A1: the CORS policy object itself
            codexWatcher: codexTaskObserver,
            // Codextender B.6 — fresh reads, never cached on the task.
            getCodexIntegrationMode: async () => (await readSettings()).codexIntegrationMode,
            getCodextenderPort: async () => (await readSettings()).codextenderPort,
            getCodexDefaultModel: async () => (await readSettings()).codexDefaultModel,
          }),
        ),
      );
      app.route(
        "/",
        createDiagnosticsRoutes({
          store: sdkSessionsStore,
          versionInfo,
          leadwrightCheckoutRoot: config.leadwrightCheckoutRoot,
        }),
      );
      // FR-01.51 — First-Contact readiness gate ("one truth"): the Intent
      // Wizard (A08) + First Contact (A14) both read this; it re-expresses the
      // bootstrapper preflight set server-side (the browser can't spawn probes).
      app.route("/", createReadinessRoutes({ versionInfo }));
      // iterate-2026-09-19-codex-model-catalog — live `codex debug models`
      // catalog for the New Iterate Codex model-tier comboboxes. Separate
      // cache lifetime from readiness on purpose (architecture review).
      app.route("/", createCodexModelsRoutes({}));
      // Codextender Part B.5 — live proxy `/v1/models` catalog; separate cache.
      const getCodextenderModelsPort = async () => (await readSettings()).codextenderPort ?? 4000;
      app.route("/", createCodextenderModelsRoutes({ getPort: getCodextenderModelsPort }));
      // FR-01.53 — read-only Grade door route. Runs shipwright-grade's grade.py
      // (shell:false, validated target) and renders the real ReportModel; no
      // project registration, no writes (a bare grade is a pure observer).
      app.route("/", createGradeRoutes());
      // FR-01.44 — Claude-theme mirror; literal path, before terminal routes.
      app.route("/", createTerminalAppearanceRoutes());

      // FR-01.30 / ADR-101 — Triage Tab routes. Mounts after /api/external
      // so it inherits the same CORS/Origin gate. The promote route uses
      // the same `proper-lockfile` pattern as sdk-sessions.json.
      app.route(
        "/",
        createTriageRoutes({
          store: sdkSessionsStore,
          getAllProjects: () =>
            projectManager
              .getAll()
              .filter((p) => !p.synthesized)
              .map((p) => ({ id: p.id, path: p.path, synthesized: p.synthesized, settings: p.settings })),
          getProjectById: (id) => {
            const p = projectManager.getById(id);
            if (!p || p.synthesized) return undefined;
            return { id: p.id, path: p.path, synthesized: p.synthesized, settings: p.settings };
          },
          // FR-01.33 — injected campaign-ref reader so the triage route can
          // annotate items with the campaign that expands them WITHOUT
          // importing any campaign module (preserves the
          // campaigns-no-triage-coupling import boundary; the composition
          // root owns the join). Best-effort: any read failure → [].
          listCampaignRefs: (projectId) => {
            const p = projectManager.getById(projectId);
            if (!p || p.synthesized) return [];
            const pr = resolveCampaignsDir({
              path: p.path,
              synthesized: p.synthesized,
            });
            if (!pr.ok) return [];
            try {
              return readCampaigns(pr.absolute, pr.projectRoot).map((cmp) => ({
                expandsTriage: cmp.expandsTriage,
                slug: cmp.slug,
                status: cmp.status,
              }));
            } catch {
              return [];
            }
          },
          // Codex Light §3.5 — promote has no per-task RuntimeToggle; read the global default directly.
          getCodexRuntimeDefault: async () => (await readSettings()).runtimeDefault,
          getCodexAvailability: async () => (await readSettings()).codexAvailability,
        }),
      );

      mountReminders(app, projectManager); // reminder routes (W1) + mail Settings routes and the unref'd mail timer (W4)

      // FR-01.31 — Campaigns lane routes. GET is a read-only sibling of the
      // triage route; mounts after /api/external so it inherits the same
      // CORS/Origin gate. FR-01.33 adds POST /:slug/start — the ONE WebUI write
      // to campaign state (draft → active), lock-protected via the same
      // collision-safe `.weblock` `createTriageLock()` pattern. All other
      // campaign-state writes still belong to campaign_init.py /
      // campaign_progress.py.
      app.route(
        "/",
        createCampaignsRoutes({
          getProjectById: (id) => {
            const p = projectManager.getById(id);
            if (!p || p.synthesized) return undefined;
            return { id: p.id, path: p.path, synthesized: p.synthesized, settings: p.settings };
          },
          lock: createTriageLock(),
        }),
      );

      // Iterate 4 (ADR-067) + Iterate 5 (ADR-068-A1) — embedded terminal
      // routes (REST + WS upgrade). scrollbackStore wires replay-on-attach
      // + Stop/Clear semantics + disabled-mode propagation.
      //
      // ADR-084 (iterate v0.9.1), FR-01.31 rule 7 — pass the own-page check built from the boot-time
      // policy (`corsOriginPolicy`, same object as the HTTP gates) as `allowedOrigins`, so the WS upgrade
      // uses the SAME policy as CORS and the write gate: a trusted origin that is not the WebUI's own page
      // is refused. A route set built without it refuses every upgrade (fails closed).
      // Without this wiring the terminal would not connect under
      // SHIPWRIGHT_NETWORK_PROFILE=tailscale (MagicDNS Origin): the original ADR-084 bug, probed with curl.
      // ADR-089 (Iterate B) — resolve the currently-pinned
      // @xterm/headless version once at boot so the WS replay path can
      // version-gate snapshot envelopes. The Iterate-C boot probe
      // (`headlessProbe.terminalVersion`) is the primary source; we
      // keep fs-fallback as a defensive secondary path in case the
      // dynamic import worked but the package.json read returned null.
      let expectedTerminalVersion: string | undefined =
        headlessProbe.terminalVersion ?? undefined;
      if (!expectedTerminalVersion) {
        try {
          const { readFileSync } = await import("node:fs");
          const { fileURLToPath } = await import("node:url");
          const pathMod = await import("node:path");
          const here = pathMod.dirname(fileURLToPath(import.meta.url));
          for (const cand of [
            pathMod.resolve(here, "../node_modules/@xterm/headless/package.json"),
            pathMod.resolve(here, "../../node_modules/@xterm/headless/package.json"),
          ]) {
            try {
              const json = JSON.parse(readFileSync(cand, "utf8")) as {
                version?: string;
              };
              if (json.version) {
                expectedTerminalVersion = json.version;
                break;
              }
            } catch {
              /* try next */
            }
          }
        } catch {
          /* fall through with undefined */
        }
      }
      createTerminalRoutes({
        store: sdkSessionsStore,
        ptyManager,
        upgradeWebSocket,
        pastesKeepLast: config.claudePastesKeepLast,
        scrollbackStore,
        // ADR-089 — snapshot store + expected version for the WS replay envelope;
        // passed only when the headless-mirror flag is effectively ON.
        snapshotStore: headlessMirrorEnabledEffective && snapshotStoreReady ? snapshotStore : undefined,
        expectedTerminalVersion,
        // Iterate v0.8.2 AC-9 — retention + dir surfaced in `ready`.
        retentionDays: config.terminalScrollbackTtlDays,
        scrollbackDirHint: config.terminalScrollbackDir,
        allowedOrigins: createTerminalUpgradeOriginCheck(corsOriginPolicy, process.argv.includes("--vite-dev")), // FR-01.31 rule 7: the handshake must come from the WebUI's own page
        centralRootFor: (t) => centralRootForTask(t, () => projectManager.getAll()),
        getProjectById: (id) => { const p = projectManager.getById(id); return p && !p.synthesized ? { id: p.id, name: p.name, path: p.path, profile: p.profile, shared: p.shared } : undefined; }, // FR-01.86 E-11: the prewarm reads the task's stored action
      })(app);

      // Section 03 — boot-time profile coherence check (plan § 2.1 matrix).
      // Warn (don't fail) when stack.frontend is declared but dev_server
      // is not wired, or vice versa. Non-fatal — the API route resolves
      // preview.enabled per request, but the log helps operators diagnose
      // "why isn't Preview showing up?" without opening devtools. An
      // intentionally-empty `stack.frontend: {}` (bundled
      // python-plugin-monorepo) is backend-only by design and stays quiet
      // (F32) — predicate + matrix live in core/preview-coherence.ts.
      try {
        const all = projectManager.getAll().filter((p) => !p.synthesized);
        for (const proj of all) {
          if (!proj.profile) continue;
          const prof = loadProfileReal(proj.profile, getProfilesDir()) as
            | (ReturnType<typeof loadProfileReal> & { stack?: { frontend?: unknown } })
            | null;
          if (!prof) continue;
          const warning = evaluatePreviewCoherence(proj.id, proj.profile, prof);
          if (warning) console.warn(JSON.stringify(warning));
        }
      } catch (err) {
        // Non-fatal — the diagnostic is purely informational.
        console.warn(
          JSON.stringify({
            level: "warn",
            message: "boot-time profile coherence check threw",
            error: String(err).slice(0, 200),
          }),
        );
      }

      // Phase-3 review fix (HIGH): shutdown is now async + awaits the
      // scrollback drain BEFORE process.exit. The hard 3s timer remains
      // as a safety fallback only.
      const shutdown = async () => {
        console.log("Shutting down…");
        // Stop new codex-oracle ticks from starting mid-drain, then
        // tree-kill any oracle/triage-cli child already in flight — the
        // per-call 30s timeout alone is not a shutdown guarantee, since
        // hardCap below can fire well inside that window (required-CI
        // PR-review finding, PR #466).
        clearInterval(codexObserverTimer);
        try {
          killAllTrackedCliChildren();
        } catch {
          // best-effort — ignore shutdown errors
        }
        try {
          previewManager.killAll();
        } catch {
          // best-effort — ignore shutdown errors
        }
        try {
          ptyChoice.endSessions(() => ptyManager.killAll());
        } catch {
          // best-effort — ignore shutdown errors
        }
        // Hard ceiling fires only if scrollbackStore.shutdown hangs.
        const hardCap = setTimeout(() => process.exit(0), 3000);
        hardCap.unref();
        try {
          await chat.flushRecord(1_000); // FR-01.86: a stop right before the shutdown must not come back
          await scrollbackStore.shutdown(2000);
        } catch (err) {
          console.warn(
            JSON.stringify({
              level: "warn",
              message: "scrollback shutdown threw",
              error: String(err).slice(0, 200),
            }),
          );
        }
        clearTimeout(hardCap);
        process.exit(0);
      };
      process.on("SIGTERM", () => void shutdown());
      process.on("SIGINT", () => void shutdown());
      process.on("exit", () => {
        try {
          killAllTrackedCliChildren();
        } catch {
          // ignore
        }
        try {
          previewManager.killAll();
        } catch {
          // ignore
        }
        try {
          ptyChoice.endSessions(() => ptyManager.killAll());
        } catch {
          // ignore
        }
      });

      // `@hono/node-server`'s `serve` returns the underlying Node
      // `http.Server`. Attach an `error` listener so bind failures
      // (EADDRINUSE from a parallel worktree, EACCES on a privileged
      // port, etc.) produce a deterministic operator-facing line and
      // a non-zero exit instead of a silent half-startup. No probe
      // before bind — that would be TOCTOU-racy on Windows.
      // Default = 127.0.0.1 (loopback). HONO_HOST=true binds dual-stack
      // (`::`); HONO_HOST=<addr> binds that interface — resolveHonoHost.ts.
      // ADR-08X exposure warning. Two paths (mirrors vite.config.ts):
      //   1. SHIPWRIGHT_NETWORK_PROFILE=open — emits exact AC-3 wording.
      //   2. Explicit HONO_HOST=true/0.0.0.0/:: with profile NOT set —
      //      legacy-escape-hatch warning (OpenAI iterate review #9).
      const explicitProfileOpen =
        process.env.SHIPWRIGHT_NETWORK_PROFILE?.trim() === "open";
      const explicitWildcardBind =
        honoHost === "0.0.0.0" || honoHost === "::" || honoHost === "true";
      if (explicitProfileOpen) {
        console.warn(
          "[network-profile] WARNING: profile=open — server is exposed on " +
            "every interface; use only on trusted networks",
        );
      } else if (explicitWildcardBind) {
        console.warn(
          `[network-profile] WARNING: Hono server is binding to all ` +
            `interfaces (${honoHost}) via explicit HONO_HOST — exposed to ` +
            `every reachable network. Use only on trusted networks ` +
            `(home/office). Consider switching to ` +
            `SHIPWRIGHT_NETWORK_PROFILE=tailscale in .env.local when on ` +
            `untrusted Wi-Fi.`,
        );
      }
      // PTY host: take over the ptys the previous server left running (browser tabs reconnect and
      // repaint through the ordinary attach + redraw path). Runs after the assistant create gate is wired and before the first request; never fails the boot.
      ptyManager.setSpawnPreflight((taskId) => ptyChoice.ensureTerminalAllowed(taskId));
      if (ptyChoice.hosted) {
        try {
          await ptyChoice.adoptSessions(ptyManager, (key) => sdkSessionsStore.get(key) !== undefined);
        } catch (err) {
          console.warn(`[pty-host] re-adoption failed: ${(err as Error).message}`);
        }
      }
      await sweepSnapshots();

      const server = serve(
        { fetch: app.fetch, port: config.port, hostname: honoHost },
        (info) => {
          const reachableLabel =
            honoHost === "127.0.0.1" || honoHost === "::1"
              ? "localhost"
              : info.address || honoHost;
          console.log(
            `Shipwright Command Center listening on http://${reachableLabel}:${info.port} (bind=${honoHost})`,
          );
          // Iterate v0.8.4 — surface the trusted-origin policy so a
          // mute terminal over Tailscale immediately shows whether the
          // gate is loopback-only (the bug we just fixed) or widened.
          console.log(`Trusted-Origin policy: ${corsOriginPolicy.describe()}`);
          if (corsOriginPolicy.warning) console.warn(corsOriginPolicy.warning); // WU 4A3: e.g. tailscale, MagicDNS name unreadable
          startSw(projectManager); // 2.0 boards: first status read before anyone opens one
          void chat.reconnectAfterRestart(); // FR-01.86: chats that ran with Remote Control connect again
        },
      );
      server.on("error", (err: unknown) => {
        const { message, exitCode } = formatBindError(err, config.port);
        console.error(`FATAL: ${message}`);
        process.exit(exitCode);
      });

      // Iterate 4 (ADR-067) — attach @hono/node-ws to the underlying
      // http.Server so the /api/terminal/:taskId/ws upgrade fires.
      // Must be called AFTER serve(...) since it patches that server.
      injectWebSocket(server);
    } catch (err) {
      console.error("FATAL: Server startup failed:", err);
      process.exit(1);
    }
  })();
}

// Static delivery + SPA fallback (iterate-2026-05-22-spa-fallback,
// iterate-2026-12-07-frontend-delivery-performance): compressed siblings,
// cache policy, /assets 404 and the shell for client routes live in
// core/static-delivery.ts. /api/* keeps its JSON-404 contract.
const staticDelivery = createStaticDelivery(config.staticDir);
app.use("/*", staticDelivery.files);
app.get("*", staticDelivery.fallback);

app.notFound((c) => c.json({ error: "Not found" }, 404));
