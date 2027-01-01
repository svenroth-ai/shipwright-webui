/** Windows production launcher only. The daemon's native managed control is
 * authoritative for whether it is running; process discovery only identifies
 * its installed version and detects replacement during the WebUI swap.
 */
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { findListenerPids } from './deploy-procs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimePattern = /^[a-f0-9]{40}-[a-f0-9]{40}$/;
const failure = (message) => ({ state: 'failed', message });
const skipped = (message) => ({ state: 'skipped', message });

// Only matching daemon argv shapes leave PowerShell, never unrelated process
// command lines. No process is signalled by this discovery.
const discoverScript = String.raw`
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$ErrorActionPreference='Stop'
$pattern = '^(?:"[^"]+"|\S+)\s+(?:"(?<entry>[^"]+\\dist\\daemon\\index\.js)"|(?<entry>\S+\\dist\\daemon\\index\.js))\s+--config\s+(?:"(?<config>[^"]+)"|(?<config>\S+))$'
$rows = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object {
  if ($_.CommandLine -match $pattern) {
    [pscustomobject]@{ pid=$_.ProcessId; born=$_.CreationDate.ToUniversalTime().Ticks.ToString(); entry=$Matches.entry; config=$Matches.config }
  }
})
ConvertTo-Json -InputObject $rows -Compress
`;
/** Run the local operator helper with the same .env.local as the new server. */
export function daemonStep(action, port, serverDir, plan) {
  const result = spawnSync(process.execPath, [
    '--env-file-if-exists=../.env.local', path.join(here, 'deploy-leadwright.mjs'),
    action, String(port), ...(plan ? [JSON.stringify(plan)] : []),
  ], {
    cwd: serverDir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    timeout: action === 'probe' ? 20_000 : 190_000, maxBuffer: 16 * 1024,
  });
  try {
    if (result.status !== 0) throw new Error('daemon helper failed');
    const frames = result.stdout.split(/\r?\n/).filter((line) => line.startsWith('LW_DEPLOY_RESULT '));
    if (frames.length !== 1) throw new Error('missing daemon result');
    const answer = JSON.parse(frames[0].slice('LW_DEPLOY_RESULT '.length));
    if (action === 'probe' && answer?.state === 'restart' &&
        /^[a-f0-9]{40}-[a-f0-9]{40}$/.test(answer.runtime) && /^[a-f0-9]{40}-[a-f0-9]{40}$/.test(answer.target) &&
        /^\d+:\d+$/.test(answer.identity) && /^[a-f0-9]{64}$/.test(answer.scope)) return answer;
    if (!['restarted', 'skipped', 'failed'].includes(answer?.state) || typeof answer.message !== 'string')
      throw new Error('invalid daemon result');
    return answer;
  } catch {
    return { state: 'failed', message: 'Leadwright status could not be confirmed. Check its status in Org before retrying.' };
  }
}

function canonical(name) {
  try { const real = fs.realpathSync(name); return process.platform === 'win32' ? real.toLowerCase() : real; } catch { return undefined; }
}

export function identifyRuntime(rows, configFile, runtimeDir) {
  const root = canonical(runtimeDir);
  if (!canonical(configFile) || !root || !Array.isArray(rows)) return undefined;
  // The native launcher resolves --config to an absolute path. Compare that
  // name lexically first; never follow paths supplied by unrelated processes.
  const lexical = (name) => process.platform === 'win32' ? path.resolve(name).toLowerCase() : path.resolve(name);
  const matches = rows.filter((row) => typeof row?.config === 'string' && path.isAbsolute(row.config) &&
    lexical(row.config) === lexical(configFile));
  if (matches.length !== 1) return undefined;
  const { entry, pid, born } = matches[0];
  if (typeof entry !== 'string' || !path.isAbsolute(entry) || !Number.isSafeInteger(pid) || pid <= 0 ||
      typeof born !== 'string' || !/^\d+$/.test(born)) return undefined;
  const relative = path.relative(lexical(runtimeDir), lexical(entry)).split(path.sep);
  if (relative.length !== 5 || !runtimePattern.test(relative[0]) ||
      relative.slice(1).join('/') !== 'leadwright/dist/daemon/index.js') return undefined;
  if (canonical(entry) !== path.join(root, ...relative)) return undefined;
  return { runtime: relative[0], identity: `${pid}:${born}` };
}

function discover(configFile, runtimeDir) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', discoverScript], {
    encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 64 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) return undefined;
  try { return identifyRuntime(JSON.parse(result.stdout), configFile, runtimeDir); }
  catch { return undefined; }
}

export async function probe(control) {
  if (!control) return skipped('No automatically installed Leadwright runtime is configured.');
  const view = await control.status();
  if (view?.status === 'stopped') return skipped('Leadwright was stopped; it was left stopped.');
  if (view?.status !== 'running') return view?.status === 'unknown' && !view.transition
    ? skipped('Leadwright status is unknown (which includes unmanaged daemons). It was left untouched; check Org if you expected it to run.')
    : failure('Leadwright is transitioning or could not be checked. Check its status in Org.');
  const actual = control.discover();
  if (!actual) return failure('The running Leadwright installation could not be identified. It was left untouched; check Org.');
  if (actual.runtime === control.runtime) return skipped('Leadwright is already running the selected runtime.');
  return { state: 'restart', ...actual, scope: control.scope, target: control.runtime };
}

async function waitFor(control, wanted, deadline, pause, now) {
  while (now() < deadline) {
    const view = await control.status();
    if (view?.status === wanted) return !view.startFailed;
    if (view?.status !== 'unknown' || !view.transition) return false;
    await pause(1000);
  }
  return false;
}

export async function restart(control, plan, { pause = sleep, now = Date.now, stopMs = 90_000, startMs = 65_000 } = {}) {
  if (!control || control.scope !== plan.scope || control.runtime !== plan.target)
    return failure('The Leadwright configuration changed during deployment. No daemon action was taken.');
  const before = await control.status();
  if (before?.status === 'stopped') return skipped('Leadwright was stopped during deployment; it was left stopped.');
  const actual = control.discover();
  if (before?.status !== 'running' || actual?.identity !== plan.identity || actual.runtime !== plan.runtime)
    return failure('The running Leadwright daemon changed during deployment. It was left untouched; check Org.');
  if (!await control.healthy()) return failure('New WebUI health could not be confirmed. Leadwright was left untouched.');
  const stopping = await control.write('stop', plan.identity);
  if (stopping?.status === 'stopped') return skipped('Leadwright was already stopped; it was left stopped.');
  if (stopping?.status !== 'unknown' || stopping.transition !== 'stopping')
    return failure('Leadwright did not confirm the stop request. Check its status in Org before retrying.');
  if (!await waitFor(control, 'stopped', now() + stopMs, pause, now))
    return failure('Leadwright did not confirm a clean stop in time. No start was attempted; check Org.');
  if (!await control.healthy()) return failure('WebUI health could not be confirmed after Leadwright stopped. Start Leadwright in Org once WebUI is healthy.');
  const starting = await control.write('start');
  if (starting?.status !== 'unknown' || starting.transition !== 'starting')
    return failure('Leadwright did not confirm a new start. Check its status in Org.');
  if (!await waitFor(control, 'running', now() + startMs, pause, now))
    return failure('Leadwright did not confirm the selected runtime in time. Check its status in Org.');
  const current = control.discover();
  if (!current || current.runtime !== control.runtime || current.identity === plan.identity)
    return failure('Leadwright did not confirm a new daemon on the selected runtime. Check its status in Org.');
  return { state: 'restarted', message: 'Leadwright restarted on the selected runtime.' };
}

async function createControl(port, serverPid) {
  // This script runs in its own local operator-launched process with the same
  // .env.local precedence as the new WebUI. Use the existing authenticated
  // CLI bridge; its operator secret is read fresh and only sent on stdin.
  if (process.env.SHIPWRIGHT_LEADWRIGHT_CHECKOUT || process.platform !== 'win32') return undefined;
  if (['LEADWRIGHT_TASK_ID', 'LEADWRIGHT_ASSISTANT', 'LEADWRIGHT_CONFIG', 'LEADWRIGHT_BEAT'].some((key) => process.env[key]))
    throw new Error('Not an operator deployment');
  const dist = path.resolve(here, '../server/dist');
  const { getConfig } = await import(new URL('../server/dist/config.js', import.meta.url));
  const { deployedLeadwright } = await import(new URL('../server/dist/core/leadwright-install.js', import.meta.url));
  const { runLeadwrightCli, runLeadwrightOperatorCli, leadwrightChildEnv } = await import(new URL('../server/dist/core/leadwright-cli-client.js', import.meta.url));
  const { checkLeadwrightConfigAgreement } = await import(new URL('../server/dist/core/leadwright-cli-env.js', import.meta.url));
  const config = getConfig();
  const installed = deployedLeadwright(dist);
  if (!installed || installed.root !== config.leadwrightCheckoutRoot) return undefined;
  const runtime = path.basename(path.dirname(installed.root));
  const options = { leadsRoot: config.leadsRoot, sdkSessionsPath: path.join(config.registryDir, 'sdk-sessions.json'),
    timeoutMs: 5000, maxOutputBytes: 64 * 1024,
    // If the transport times out, end only its CLI child. A newly launched
    // daemon is detached and must never be killed by the transport timeout.
    treeKill: (child) => child.kill() };
  const agreement = checkLeadwrightConfigAgreement({ checkoutRoot: installed.root, ...options, childEnv: leadwrightChildEnv(options) });
  if (!agreement.ok) throw new Error('Configuration mismatch');
  if (!agreement.configPath) return undefined;
  const runtimeDir = path.dirname(path.dirname(installed.root));
  const scope = createHash('sha256').update(JSON.stringify([config.leadsRoot, options.sdkSessionsPath, agreement.configPath])).digest('hex');
  const view = (result) => result.kind === 'ok' ? result.reply : undefined;
  return {
    runtime, scope,
    status: async () => view(await runLeadwrightCli(installed.root, ['daemon', 'status'], options)),
    discover: () => discover(agreement.configPath, runtimeDir),
    write: async (action, identity) => view(await runLeadwrightOperatorCli(installed.root, ['daemon', action], {
      ...options, requiredCommandUsage: `daemon ${action} --stdin`,
      beforeDispatch: () => action === 'stop'
        ? discover(agreement.configPath, runtimeDir)?.identity === identity
        : true,
    })),
    healthy: async () => {
      try {
        if (!Number.isSafeInteger(serverPid) || !findListenerPids(port).includes(String(serverPid))) return false;
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) });
        return response.ok && (await response.json()).status === 'ok';
      } catch { return false; }
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [action, port, raw] = process.argv.slice(2);
    if (!['probe', 'restart'].includes(action)) throw new Error('Invalid action');
    const plan = action === 'restart' ? JSON.parse(raw) : undefined;
    const control = await createControl(Number(port), plan?.serverPid);
    const result = action === 'probe' ? await probe(control) : await restart(control, plan);
    console.log('LW_DEPLOY_RESULT ' + JSON.stringify(result));
  } catch {
    console.log('LW_DEPLOY_RESULT ' + JSON.stringify(failure('Leadwright could not be checked safely. Check its status in Org.')));
  }
}
