import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const here = path.dirname(fileURLToPath(import.meta.url));
const oldRuntime = `${'a'.repeat(40)}-${'b'.repeat(40)}`;
const newRuntime = `${'c'.repeat(40)}-${'b'.repeat(40)}`;

async function until(check, timeout = 60_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Synthetic deployment did not reach its expected state');
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// Real Windows PIDs, listener ownership, detached swapper, environment-file
// precedence and native control *transport boundary*. The synthetic control
// implementation never imports a real Leadwright installation or secret.
test('detached Windows deploy confirms the actual new daemon and reports partial failure separately', {
  skip: process.platform !== 'win32', timeout: 130_000,
}, async (t) => {
  for (const rejectStop of [false, true]) {
    await t.test(rejectStop ? 'refused stop' : 'cooperative replacement', async (sub) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw detached '));
      const home = path.join(root, 'home');
      const state = path.join(root, 'state.json');
      const config = path.join(root, 'daemon-config.json');
      const shutdown = path.join(root, 'shutdown');
      const old = path.join(root, 'server/.leadwright-runtime', oldRuntime, 'leadwright');
      const next = path.join(root, 'server/.leadwright-runtime', newRuntime, 'leadwright');
      const port = await freePort();
      const write = (name, text) => {
        const file = path.join(root, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      };
      fs.mkdirSync(home);
      sub.after(async () => {
        // The disposable processes exit themselves when this fixture marker
        // exists; no PID from any external data is ever terminated.
        fs.writeFileSync(shutdown, '');
        await delay(1200);
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      });
      write('server/package.json', '{"type":"module"}');
      write('daemon-config.json', '{}');
      write('state.json', JSON.stringify({ status: 'starting' }));
      write('.env.local', 'SYNTHETIC_CONFIG_SOURCE=file\n');
      for (const name of ['deploy-swap.mjs', 'deploy-procs.mjs', 'deploy-logs.mjs', 'deploy-tsx-scope.js', 'kill-targets.js', 'deploy-leadwright.mjs']) {
        write(`scripts/${name}`, fs.readFileSync(path.join(here, name)));
      }
      write('scripts/repair-claude-json.mjs', '// synthetic: no real settings are read\n');
      write('server/dist/config.js', `
        export function getConfig() {
          console.log('synthetic diagnostic before framed result');
          if (process.env.SYNTHETIC_CONFIG_SOURCE !== 'file') throw new Error('missing .env.local');
          return { leadsRoot: ${JSON.stringify(root)}, registryDir: ${JSON.stringify(root)}, leadwrightCheckoutRoot: ${JSON.stringify(next)} };
        }`);
      write('server/dist/core/leadwright-install.js', `export const deployedLeadwright = () => ({ root: ${JSON.stringify(next)} });`);
      write('server/dist/core/leadwright-cli-env.js', `export const checkLeadwrightConfigAgreement = () => ({ ok: true, configPath: ${JSON.stringify(config)} });`);
      write('server/dist/core/leadwright-cli-client.js', `
        import fs from 'node:fs';
        import { spawn } from 'node:child_process';
        import path from 'node:path';
        const state = ${JSON.stringify(state)};
        const read = () => JSON.parse(fs.readFileSync(state, 'utf8'));
        const write = (view) => fs.writeFileSync(state, JSON.stringify(view));
        export const leadwrightChildEnv = () => ({});
        export const runLeadwrightCli = async () => ({ kind: 'ok', reply: read() });
        export async function runLeadwrightOperatorCli(root, args) {
          const health = await fetch('http://127.0.0.1:${port}/api/health').then(r => r.json());
          if (health.source !== 'new') throw new Error('control before the new WebUI');
          fs.appendFileSync(${JSON.stringify(path.join(root, 'actions.log'))}, args[1] + '\\n');
          if (args[1] === 'stop') {
            if (${rejectStop}) return { kind: 'refused' };
            const view = { status: 'unknown', transition: 'stopping' };
            write(view); return { kind: 'ok', reply: view };
          }
          const view = { status: 'unknown', transition: 'starting' };
          write(view);
          const child = spawn(process.execPath, [path.join(root, 'dist/daemon/index.js'), '--config', ${JSON.stringify(config)}], { detached: true, windowsHide: true, stdio: 'ignore' });
          child.unref(); return { kind: 'ok', reply: view };
        }`);
      const nodeServer = (source) => `
        import http from 'node:http';
        import fs from 'node:fs';
        const server = http.createServer((req, res) => res.end(JSON.stringify({ status: 'ok', source: '${source}' })));
        server.listen(Number(process.env.PORT), '127.0.0.1');
        setInterval(() => { if (fs.existsSync(${JSON.stringify(shutdown)})) process.exit(0); }, 100);`;
      write('old-server.mjs', nodeServer('old'));
      write('server/dist/index.js', nodeServer('new'));
      const daemon = `
        import fs from 'node:fs';
        const state = ${JSON.stringify(state)};
        fs.writeFileSync(state, JSON.stringify({ status: 'running' }));
        setInterval(() => {
          if (fs.existsSync(${JSON.stringify(shutdown)})) process.exit(0);
          if (JSON.parse(fs.readFileSync(state, 'utf8')).transition === 'stopping') {
            fs.writeFileSync(state, JSON.stringify({status:'stopped'})); process.exit(0);
          }
        }, 150);`;
      for (const runtime of [oldRuntime, newRuntime]) write(`server/.leadwright-runtime/${runtime}/leadwright/dist/daemon/index.js`, daemon);
      const env = { ...process.env, USERPROFILE: home, HOME: home, PORT: String(port) };
      for (const name of ['SHIPWRIGHT_LEADWRIGHT_CHECKOUT', 'LEADWRIGHT_TASK_ID', 'LEADWRIGHT_ASSISTANT', 'LEADWRIGHT_CONFIG', 'LEADWRIGHT_BEAT', 'SYNTHETIC_CONFIG_SOURCE']) delete env[name];
      const start = (script, args = []) => spawn(process.execPath, [script, ...args], { cwd: root, env, windowsHide: true, detached: true, stdio: 'ignore' });
      const prior = start(path.join(root, 'old-server.mjs'));
      prior.unref();
      start(path.join(old, 'dist/daemon/index.js'), ['--config', config]).unref();
      await until(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => null);
        return response && (await response.json()).source === 'old' && JSON.parse(fs.readFileSync(state, 'utf8')).status === 'running';
      });
      const deployId = randomUUID();
      const swap = start(path.join(root, 'scripts/deploy-swap.mjs'), ['--port', String(port), '--restart-leadwright', '--deploy-id', deployId]);
      const exit = new Promise((resolve) => swap.once('exit', resolve));
      const statusFile = path.join(home, '.shipwright-webui/deploy-status.json');
      const result = await until(() => {
        if (swap.exitCode !== null && !fs.existsSync(statusFile)) throw new Error('Swapper exited without a verdict: ' + swap.exitCode);
        try { return JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { return undefined; }
      });
      assert.equal(await exit, rejectStop ? 1 : 0);
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.deployId, deployId);
      assert.equal(result.readiness, 'listener');
      assert.equal(result.leadwright.state, rejectStop ? 'failed' : 'restarted', result.leadwright.message);
      assert.equal(fs.readFileSync(path.join(root, 'actions.log'), 'utf8'), rejectStop ? 'stop\n' : 'stop\nstart\n');
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/health`).then(r => r.json())).source, 'new');
      assert.equal(JSON.parse(fs.readFileSync(state, 'utf8')).status, 'running');
    });
  }
});
