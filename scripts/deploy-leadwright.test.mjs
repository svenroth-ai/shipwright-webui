import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { identifyRuntime, probe, restart } from './deploy-leadwright.mjs';
import { buildStatus } from './deploy-swap.mjs';

const oldRuntime = `${'a'.repeat(40)}-${'b'.repeat(40)}`;
const newRuntime = `${'c'.repeat(40)}-${'b'.repeat(40)}`;
const plan = { state: 'restart', runtime: oldRuntime, identity: '12:1234', scope: 'scope', target: newRuntime };
const stopped = { status: 'stopped' };
const running = { status: 'running' };
const stopping = { status: 'unknown', transition: 'stopping' };
const starting = { status: 'unknown', transition: 'starting' };

function fixture(overrides = {}) {
  let clock = 0;
  const calls = [];
  const control = {
    runtime: newRuntime, scope: 'scope',
    status: async () => running,
    discover: () => ({ runtime: oldRuntime, identity: plan.identity }),
    write: async (action) => { calls.push(action); return action === 'stop' ? stopping : starting; },
    healthy: async () => true,
    ...overrides,
  };
  const timing = { pause: async (ms) => { clock += ms; }, now: () => clock, stopMs: 3000, startMs: 3000 };
  return { control, calls, timing };
}

test('only a confirmed managed daemon with a different actual runtime is eligible', async () => {
  assert.equal((await probe(undefined)).state, 'skipped');
  assert.equal((await probe(fixture({ status: async () => stopped }).control)).state, 'skipped');
  assert.equal((await probe(fixture({ status: async () => ({ status: 'unknown' }) }).control)).state, 'skipped');
  assert.equal((await probe(fixture({ status: async () => stopping }).control)).state, 'failed');
  assert.equal((await probe(fixture({ status: async () => undefined }).control)).state, 'failed');
  assert.equal((await probe(fixture({ discover: () => undefined }).control)).state, 'failed');
  assert.equal((await probe(fixture({ discover: () => ({ runtime: newRuntime }) }).control)).state, 'skipped');
  assert.deepEqual(await probe(fixture().control), plan);
});

test('the process identity matches an exact config and runtime, never a different organisation or ambiguous process', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lw runtime '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = path.join(root, 'daemon-config.json');
  const other = path.join(root, 'other.json');
  fs.writeFileSync(config, '{}');
  fs.writeFileSync(other, '{}');
  const dir = path.join(root, '.leadwright-runtime');
  const entry = path.join(dir, oldRuntime, 'leadwright', 'dist', 'daemon', 'index.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, '');
  const row = { pid: 12, born: '1234', config, entry };
  assert.deepEqual(identifyRuntime([row, { ...row, config: other }], config, dir), { runtime: oldRuntime, identity: '12:1234' });
  assert.equal(identifyRuntime([row, { ...row, pid: 13 }], config, dir), undefined);
  assert.equal(identifyRuntime([{ ...row, config: other }], config, dir), undefined);
  assert.equal(identifyRuntime([{ ...row, entry: path.join(root, 'unmanaged.js') }], config, dir), undefined);
  assert.equal(identifyRuntime([{ ...row, born: 1 }], config, dir), undefined);
});

test('cooperative stop, confirmed release, health recheck and selected-runtime running proof in order', async () => {
  const views = [running, stopping, stopped, starting, running];
  let reads = 0;
  let discoveries = 0;
  const events = [];
  const f = fixture({
    status: async () => { events.push('status'); return views[reads++]; },
    discover: () => ({ runtime: discoveries === 0 ? oldRuntime : newRuntime, identity: discoveries++ === 0 ? plan.identity : '13:1245' }),
    healthy: async () => { events.push('health'); return true; },
    write: async (action) => { events.push(action); return action === 'stop' ? stopping : starting; },
  });
  assert.equal((await restart(f.control, plan, f.timing)).state, 'restarted');
  assert.deepEqual(events, ['status', 'health', 'stop', 'status', 'status', 'health', 'start', 'status', 'status']);
});

test('a stopped, replaced, reconfigured or unhealthy daemon is not restarted', async () => {
  for (const [overrides, state] of [
    [{ status: async () => stopped }, 'skipped'],
    [{ scope: 'changed' }, 'failed'],
    [{ runtime: oldRuntime }, 'failed'],
    [{ discover: () => ({ runtime: oldRuntime, identity: 'new' }) }, 'failed'],
    [{ healthy: async () => false }, 'failed'],
  ]) {
    const f = fixture(overrides);
    assert.equal((await restart(f.control, plan, f.timing)).state, state);
    assert.deepEqual(f.calls, []);
  }
});

test('no retry, forced start or success on uncertain stop, deadline or wrong runtime', async () => {
  for (const reply of [undefined, running, stopped]) {
    const f = fixture({ write: async (action) => { assert.equal(action, 'stop'); return reply; } });
    assert.equal((await restart(f.control, plan, f.timing)).state, reply === stopped ? 'skipped' : 'failed');
  }
  let reads = 0;
  const f = fixture({ status: async () => reads++ === 0 ? running : stopping });
  assert.equal((await restart(f.control, plan, f.timing)).state, 'failed');
  assert.deepEqual(f.calls, ['stop']);
  for (const failAt of ['health', 'start', 'timeout', 'runtime']) {
    let statusReads = 0;
    let healthReads = 0;
    const view = [running, stopped, failAt === 'timeout' ? starting : running];
    const f = fixture({
      status: async () => view[Math.min(statusReads++, 2)],
      healthy: async () => ++healthReads === 1 || failAt !== 'health',
    });
    if (failAt === 'start') f.control.write = async (action) => { f.calls.push(action); return action === 'stop' ? stopping : undefined; };
    assert.equal((await restart(f.control, plan, f.timing)).state, 'failed');
    assert.deepEqual(f.calls, failAt === 'health' ? ['stop'] : ['stop', 'start']);
  }
});

test('partial Leadwright failure preserves the successful WebUI listener verdict', () => {
  const leadwright = { state: 'failed', message: 'Check Org' };
  const result = buildStatus({ ok: true, port: 3847, pid: 123, ts: 1, leadwright, deployId: 'test-id' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.leadwright, leadwright);
  assert.equal(result.deployId, 'test-id');
});
