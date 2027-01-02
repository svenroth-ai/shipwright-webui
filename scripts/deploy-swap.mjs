#!/usr/bin/env node
/**
 * deploy-swap.mjs — the detached half of the production deploy.
 *
 * The deploy scripts may run in the Command Center's embedded terminal, so the
 * caller is a DESCENDANT of the server it replaces: killing it killed the caller
 * and nothing started the new one (outage 2026-07-14). The caller therefore
 * spawns THIS helper detached before any kill; it owns kill, start, readiness,
 * heal and durable status, the caller install + build. Evidence:
 * .shipwright/planning/iterate/2026-07-14-deploy-self-kill.md
 *
 * Usage (from the deploy scripts, detached):  node scripts/deploy-swap.mjs --port 3847
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stopOldServer, waitForServerUp } from './deploy-procs.mjs';
import { keepServerLogs } from './deploy-logs.mjs';
import { daemonStep } from './deploy-leadwright.mjs';

export { keepServerLogs };

const DEFAULT_PORT = 3847;
const READY_TIMEOUT_MS = 12_000;
const PORT_FREE_TIMEOUT_MS = 5_000;
const SWAP_LOG_CAP_BYTES = 256 * 1024;

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const serverDir = path.join(repo, 'server');
const logDir = path.join(os.homedir(), '.shipwright-webui');
const SERVER_LOG = path.join(logDir, 'server-manual.log');
const SERVER_LOGS = [SERVER_LOG, ...[1, 2, 3].map((n) => path.join(logDir, `server-manual.${n}.log`))];
const SWAP_LOG = path.join(logDir, 'deploy-swap.log');
const STATUS_FILE = path.join(logDir, 'deploy-status.json');

// --- Pure helpers (unit-tested in deploy-swap.test.mjs) --------------------

/**
 * Resolve the Hono port like the callers do (.ps1 `^\d{1,5}$`, .sh `${PORT:-3847}`).
 *
 * @param {Record<string, unknown>} [env]
 */
const isValidPort = (raw) => /^\d{1,5}$/.test(raw) && Number(raw) > 0;

export function resolvePort(env = {}) {
  const raw = env?.PORT === undefined || env?.PORT === null ? '' : String(env.PORT);
  return isValidPort(raw) ? Number(raw) : DEFAULT_PORT;
}

/**
 * `--port` (passed by the caller, which already resolved it for its own readiness
 * poll and operator messages) wins over the environment. One rule, one resolved
 * value in every sink; a malformed flag degrades instead of throwing.
 *
 * @param {string[]} [argv]
 * @param {Record<string, unknown>} [env]
 * @returns {{ port: number }}
 */
export function parseArgs(argv = [], env = {}) {
  const i = argv.indexOf('--port');
  const raw = i !== -1 && argv[i + 1] !== undefined ? String(argv[i + 1]) : '';
  return { port: isValidPort(raw) ? Number(raw) : resolvePort(env) };
}

/**
 * The durable record of the deploy outcome: the caller may be dead by then.
 *
 * @param {{ok: unknown, port: unknown, pid?: unknown, ts: unknown, error?: unknown, readiness?: string}} o
 */
export function buildStatus({ ok, port, pid = null, ts, error = null, readiness = 'listener', leadwright, deployId }) {
  return {
    ok: Boolean(ok),
    port: Number(port),
    pid: pid === null || pid === undefined ? null : Number(pid),
    ts: Number(ts),
    error: error ?? null,
    // How `ok` was established: 'listener' (the new child owns the port — the
    // strong claim) or 'process-alive' (no lsof on this host; the child was
    // merely still running). The caller reports the verdict, so it must be able
    // to tell the two apart.
    readiness,
    ...(leadwright ? { leadwright } : {}),
    ...(deployId ? { deployId } : {}),
  };
}

// --- Side-effecting steps --------------------------------------------------

function log(msg) {
  const line = `[deploy-swap] ${new Date().toISOString()} ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(SWAP_LOG, line + '\n');
  } catch {
    // The log is a convenience; never fail the deploy over it.
  }
}

/** Last lines of the server log — the only thing that explains an EADDRINUSE or a crash on boot. */
function serverLogTail(lines = 12) {
  try {
    return fs
      .readFileSync(SERVER_LOG, 'utf-8')
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-lines)
      .join(' | ');
  } catch {
    return '(no server log)';
  }
}

/**
 * Open the server log — and NEVER let it block the deploy. The file can be held
 * by another instance (a second webui on another PORT shares this path; a `cmd`
 * redirect holds it with restrictive sharing, openSync throws EBUSY). Degrade:
 * new file (or append when the old one could not be moved) -> append -> no log.
 */
function openServerLog() {
  for (const flags of keepServerLogs(SERVER_LOGS, undefined, log) ? ['w', 'a'] : ['a']) {
    try {
      return fs.openSync(SERVER_LOG, flags);
    } catch { /* held by another instance — try the next mode */ }
  }
  log(`WARNING: ${SERVER_LOG} is not writable — starting the server without a log`);
  return 'ignore';
}

/** Start the freshly built server, detached, so it outlives THIS helper too. */
function startServer(port) {
  const out = openServerLog();
  const child = spawn(
    process.execPath,
    ['--env-file-if-exists=../.env.local', 'dist/index.js'],
    {
      cwd: serverDir,
      env: { ...process.env, PORT: String(port) },
      detached: true,
      stdio: ['ignore', out, out],
      shell: false,
    },
  );
  child.unref();
  return child;
}

/**
 * Post-restart ~/.claude.json heal. Here and not in the caller, which the server
 * kill takes down. Best effort: never gated on.
 */
function heal(label) {
  try {
    spawnSync(process.execPath, [path.join(here, 'repair-claude-json.mjs')], {
      stdio: 'ignore',
    });
    log(`~/.claude.json integrity check done (${label})`);
  } catch {
    log(`~/.claude.json integrity check skipped (${label})`);
  }
}

function writeStatus(status) {
  try {
    fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2) + '\n');
  } catch (e) {
    log(`could not write ${STATUS_FILE}: ${String(e)}`);
  }
}

/**
 * Keep the swapper's history, but bounded. Each start gets a new server log (three
 * earlier ones are kept); this one is appended to across starts, so without a cap
 * it grows forever.
 */
function capSwapLog() {
  try {
    if (fs.statSync(SWAP_LOG).size <= SWAP_LOG_CAP_BYTES) return;
    const kept = fs.readFileSync(SWAP_LOG, 'utf-8').slice(-SWAP_LOG_CAP_BYTES / 2);
    fs.writeFileSync(SWAP_LOG, kept);
  } catch { /* no log yet, or unreadable — nothing to cap */ }
}

function deployIdFromArgs(argv) {
  const value = argv[argv.indexOf('--deploy-id') + 1];
  return argv.includes('--deploy-id') && /^[a-f0-9-]{36}$/.test(value) ? value : undefined;
}

/** Check the new build's storage discovery under the same environment as its server. */
export function storagePreflight(serverDirectory) {
  const result = spawnSync(process.execPath, [
    '--env-file-if-exists=../.env.local', '--input-type=module', '-e',
    "const { getConfig } = await import('./dist/config.js'); getConfig();",
  ], { cwd: serverDirectory, windowsHide: true, timeout: 5000, stdio: 'ignore' });
  return result.status === 0;
}

async function main() {
  fs.mkdirSync(logDir, { recursive: true });
  capSwapLog();
  // A stale status file from a PREVIOUS deploy must never be mistaken for this
  // run's verdict by the (possibly still alive) caller.
  fs.rmSync(STATUS_FILE, { force: true });

  const { port } = parseArgs(process.argv.slice(2), process.env);
  const deployId = deployIdFromArgs(process.argv.slice(2));
  const finish = (ok, extra) => {
    // Only final outcomes are written. The caller may already have died.
    writeStatus(buildStatus({ ok, port, deployId, ts: Date.now(), ...extra }));
    log(ok ? `OK — ${extra.pid ? `server up on ${port} (pid ${extra.pid})` : 'done'}` : `FAILED — ${extra.error}`);
    return ok && extra.leadwright?.state !== 'failed';
  };

  log(`swap starting (port ${port}, pid ${process.pid})`);

  if (!storagePreflight(serverDir)) return finish(false, {
    readiness: 'config',
    error: 'The new server could not verify its storage configuration. Check Leadwright storage and migration status. The existing server was left running.',
  });
  const daemonPlan = process.argv.includes('--restart-leadwright') ? daemonStep('probe', port, serverDir) : undefined;

  // 1. Stop the old server. From here on the caller may die at any moment — this
  //    kill tears down the ConPTY that hosts it.
  const tsxDiag = {};
  const { freed, killed, survivor } = await stopOldServer(port, {
    timeoutMs: PORT_FREE_TIMEOUT_MS,
    // Scopes the tsx-watch parent sweep to THIS checkout's server dir only —
    // without it the sweep matches any repo's/worktree's tsx watch process
    // on the machine (iterate-2026-09-09-deploy-tsx-kill-scope).
    repoRoot: serverDir,
    onDiag: (d) => Object.assign(tsxDiag, d),
  });
  log(killed.length ? `stopped PID(s): ${killed.join(' ')}` : `nothing was listening on ${port}`);
  log(
    tsxDiag.error
      ? `tsx-watch sweep: discovery failed (${tsxDiag.error}) — a stale watch parent may survive`
      : `tsx-watch sweep: ${tsxDiag.raw ?? 0} candidate(s) seen, ${tsxDiag.matched ?? 0} matched this repo (${serverDir})`,
  );

  if (!freed) {
    // The port never came free. Starting now would only hit EADDRINUSE and leave
    // the machine with NOTHING. Say so loudly and stop here.
    heal('kill-failed');
    // Candidates existed elsewhere but none matched THIS repo: the survivor is
    // more likely a different checkout's tsx watch (repo-scoped by design,
    // iterate-2026-09-09-deploy-tsx-kill-scope) than "the old server" — say so,
    // rather than sending the operator hunting the wrong process.
    const foreignHint =
      tsxDiag.raw > 0 && tsxDiag.matched === 0
        ? `this looks like a DIFFERENT checkout's tsx watch process holding the port ` +
          `(sweep saw ${tsxDiag.raw} tsx-watch candidate(s) elsewhere, none in this repo) — ` +
          `check for another worktree bound to port ${port}; `
        : '';
    return finish(false, {
      readiness: 'listener',
      error:
        `port ${port} is still held by PID ${survivor} after ${PORT_FREE_TIMEOUT_MS} ms — ` +
        foreignHint +
        `the OLD server is still running and was NOT replaced (nothing new was started)`,
    });
  }

  // 2. Start the fresh build.
  const child = startServer(port);
  log(`started node dist/index.js (pid ${child.pid})`);

  // 3. Confirm OUR child took the port (or, without lsof, that it is alive).
  const { ok, readiness, exited, exitCode } = await waitForServerUp(port, child, {
    timeoutMs: READY_TIMEOUT_MS,
  });

  // 4. Heal ~/.claude.json in the clean window: the old embedded sessions are
  //    dead and a UI reload has not spawned new ones yet.
  heal('post-restart');

  const leadwright = daemonPlan?.state === 'restart'
    ? ok && readiness === 'listener'
      ? daemonStep('restart', port, serverDir, { ...daemonPlan, serverPid: child.pid })
      : { state: 'failed', message: 'The new WebUI listener was not confirmed. Leadwright was left untouched.' }
    : daemonPlan;
  if (leadwright) log(leadwright.message);
  return finish(ok, {
    leadwright,
    pid: ok ? child.pid : null,
    readiness,
    error: ok
      ? null
      : exited
        ? `the new server exited on startup (code ${exitCode}) — ${serverLogTail()}`
        : `the new server did not take port ${port} within ${READY_TIMEOUT_MS} ms — ${serverLogTail()}`,
  });
}

// Only run when invoked as a script — importing it (tests) must stay side-effect free.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main()
    .then((ok) => process.exit(ok ? 0 : 1))
    .catch((e) => {
      // A throw AFTER the kill (spawn EACCES, an unwritable log) would otherwise
      // leave no server AND no status file — the failure mode that made the
      // original outage invisible. The record survives even the unexpected.
      try {
        const { port } = parseArgs(process.argv.slice(2), process.env);
        writeStatus(buildStatus({ ok: false, port, deployId: deployIdFromArgs(process.argv.slice(2)), ts: Date.now(), error: `swap crashed: ${String(e)}` }));
      } catch { /* nothing left to do */ }
      log(`CRASHED — ${String(e)}`);
      process.exit(1);
    });
}
