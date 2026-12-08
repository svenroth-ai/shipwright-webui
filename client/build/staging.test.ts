/*
 * Real `vite build` runs on a tiny project: the gates judge a staging folder and
 * the served folder only changes when they pass (FR-01.38).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

// esbuild does not run inside jsdom, so each build runs in its own Node process.
const exec = promisify(execFile);
const PLUGIN = pathToFileURL(path.resolve(process.cwd(), 'build/deliveryPlugin.mjs')).href;

let root: string;
const dist = (rel = '') => path.join(root, 'dist', rel);

function write(rel: string, data: string) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
}

const stagingFolders = () => fs.readdirSync(root).filter((n) => n.startsWith('dist.staging'));

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const full = path.join(e.parentPath, e.name);
    out[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full).toString('base64');
  }
  return out;
}

const run = (budget: number) =>
  exec(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { build } from 'vite';
       import { deliveryPlugin } from ${JSON.stringify(PLUGIN)};
       await build({ root: process.env.FIXTURE_ROOT, configFile: false, logLevel: 'silent',
         plugins: [deliveryPlugin({ budget: ${budget}, log: () => {} })] });`,
    ],
    { cwd: process.cwd(), env: { ...process.env, FIXTURE_ROOT: root } },
  );

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'staging-'));
  write('index.html', '<!doctype html><body><script type="module" src="/main.js"></script></body>');
  write('main.js', 'document.body.textContent = "first";');
  write('public/manifest.json', '{"name":"x"}');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('vite build with the delivery step', () => {
  // @covers FR-01.38
  it('a passing build fills dist with exactly the new files and removes the staging folder', async () => {
    await run(100_000);
    const first = snapshot(dist());
    write('dist/assets/stale-AAAAAAAA.js', 'stale');
    write('dist/old-folder/stale.txt', 'stale');
    write('main.js', 'document.body.textContent = "second";');
    await run(100_000);
    const updated = snapshot(dist());
    expect(stagingFolders()).toEqual([]);
    expect(fs.readdirSync(root).filter((n) => n.startsWith('dist.lock'))).toEqual([]);
    expect(fs.existsSync(dist('old-folder'))).toBe(false);
    // The reference is a build of the same sources into an empty place.
    fs.rmSync(dist(), { recursive: true, force: true });
    await run(100_000);
    expect(updated).toEqual(snapshot(dist()));
    expect(Object.keys(updated)).toEqual(expect.arrayContaining(['index.html', '.delivery.json', 'manifest.json']));
    expect(Object.keys(updated)).not.toEqual(Object.keys(first));
  }, 120_000);

  // @covers FR-01.38
  it('a build that fails the budget leaves dist byte for byte as it was and says so', async () => {
    await run(100_000);
    const before = snapshot(dist());
    write('main.js', 'document.body.textContent = "second";');
    await expect(run(1)).rejects.toThrow(/budget exceeded.*[\s\S]*dist was not changed/);
    expect(snapshot(dist())).toEqual(before);
  }, 60_000);

  // @covers FR-01.38
  it('a build that does not compile leaves dist as it was', async () => {
    await run(100_000);
    const before = snapshot(dist());
    write('main.js', 'this is not javascript {{{');
    await expect(run(100_000)).rejects.toThrow();
    expect(snapshot(dist())).toEqual(before);
  }, 60_000);
});
