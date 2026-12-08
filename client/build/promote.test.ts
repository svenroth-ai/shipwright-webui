import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain .mjs build helper without type declarations
import { promoteDist } from './promote.mjs';
// @ts-expect-error plain .mjs build helper without type declarations
import { mayPrune, sweepStaging } from './deliveryPlugin.mjs';
import { NEW, OLD, fast, opsWith, put, snapshot, startPageProblems } from './promote.testkit';

let base: string;
let dist: string;
let staging: string;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'promote-'));
  dist = path.join(base, 'dist');
  staging = path.join(base, 'dist.staging');
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

describe('promoteDist: a passing build replaces the served folder', () => {
  // @covers FR-01.38
  it('leaves exactly the new files, removes emptied folders and the staging folder', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const result = await promoteDist(staging, dist, fast);
    expect(result.warnings).toEqual([]);
    expect(snapshot(dist)).toEqual(NEW);
    expect(fs.existsSync(path.join(dist, 'backdrops'))).toBe(false);
    expect(fs.existsSync(staging)).toBe(false);
  });

  // @covers FR-01.38
  it('creates the served folder on a first build', async () => {
    put(staging, NEW);
    await promoteDist(staging, dist, fast);
    expect(snapshot(dist)).toEqual(NEW);
  });

  // @covers FR-01.38
  it('does not rewrite a file whose content did not change', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const when = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(path.join(dist, 'assets/vendor-SAME.js'), when, when);
    await promoteDist(staging, dist, fast);
    expect(fs.statSync(path.join(dist, 'assets/vendor-SAME.js')).mtime).toEqual(when);
  });

  // @covers FR-01.38
  it('replaces files that a running server holds open (the open handle keeps the old bytes)', async () => {
    put(dist, OLD);
    put(staging, NEW);
    // Node opens files the way the server does. On Windows this makes a plain rename over them fail.
    const held = ['manifest.json', 'assets/app-OLD.js', 'backdrops/gone.png'].map((rel) => ({
      rel,
      fd: fs.openSync(path.join(dist, rel), 'r'),
    }));
    try {
      const result = await promoteDist(staging, dist, fast);
      expect(result.warnings).toEqual([]);
      expect(snapshot(dist)).toEqual(NEW);
      for (const h of held) expect(fs.readFileSync(h.fd, 'utf8')).toBe(OLD[h.rel]);
    } finally {
      for (const h of held) fs.closeSync(h.fd);
    }
  });

  // @covers FR-01.38
  it('waits for the server to finish reading the start page', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const fd = fs.openSync(path.join(dist, 'index.html'), 'r');
    const closed = new Promise<void>((resolve) => setTimeout(() => { fs.closeSync(fd); resolve(); }, 150));
    const result = await promoteDist(staging, dist, { log: () => {} });
    await closed;
    expect(result.warnings).toEqual([]);
    expect(snapshot(dist)).toEqual(NEW);
  });

  // @covers FR-01.38
  it('keeps a file whose name only changed in letter case (case-insensitive disks)', async () => {
    put(dist, { ...OLD, 'Logo.png': 'old logo' });
    put(staging, { ...NEW, 'logo.png': 'new logo' });
    await promoteDist(staging, dist, fast);
    expect(fs.readFileSync(path.join(dist, 'logo.png'), 'utf8')).toBe('new logo');
  });
});

describe('promoteDist: folders it does not own', () => {
  // @covers FR-01.38
  it('keeps files the build did not write when pruning is off', async () => {
    put(dist, { ...OLD, 'notes.txt': 'mine' });
    put(staging, NEW);
    await promoteDist(staging, dist, { ...fast, prune: false });
    expect(snapshot(dist)['notes.txt']).toBe('mine');
    expect(snapshot(dist)['index.html']).toBe(NEW['index.html']);
    expect(snapshot(dist)['.delivery.json']).toBe(NEW['.delivery.json']);
  });

  // @covers FR-01.38
  it.each([
    ['the usual dist inside the project', '/p/client', '/p/client/dist', undefined, true],
    ['a folder outside the project', '/p/client', '/p/elsewhere', undefined, false],
    ['a folder outside the project, asked for', '/p/client', '/p/elsewhere', true, true],
    ['emptying switched off', '/p/client', '/p/client/dist', false, false],
    ['the project folder itself', '/p/client', '/p/client', true, false],
    ['a parent of the project', '/p/client', '/p', true, false],
    ['a folder whose name starts with two dots', '/p/client', '/p/client/..cache', undefined, true],
  ])('prunes only where Vite would: %s', (_name, root, target, emptyOutDir, expected) => {
    expect(mayPrune(path.resolve(root), path.resolve(target), emptyOutDir)).toBe(expected);
  });
});

describe('sweepStaging', () => {
  // @covers FR-01.38
  it('removes the folders of finished builds and leaves running ones and everything else', () => {
    const dead = 'dist.staging-999999999';
    const mine = `dist.staging-${process.pid}`;
    const running = `dist.staging-${process.ppid}`;
    for (const name of [dead, mine, running, 'dist', 'dist.staging-notes']) put(path.join(base, name), { x: 'x' });
    sweepStaging(dist);
    expect(fs.readdirSync(base).sort()).toEqual(['dist', 'dist.staging-notes', mine, running].sort());
  });
});

describe('promoteDist: interrupted between any two steps', () => {
  // @covers FR-01.38
  it('always has a start page whose files exist', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const seen: string[] = [];
    let steps = 0;
    await promoteDist(staging, dist, {
      ...fast,
      ops: opsWith(base, { after: () => { steps += 1; seen.push(...startPageProblems(dist)); } }),
    });
    expect(steps).toBeGreaterThan(5);
    expect(seen).toEqual([]);
  });

  // @covers FR-01.38
  it('also when open files force the move-aside path', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const seen: string[] = [];
    let steps = 0;
    await promoteDist(staging, dist, {
      ...fast,
      ops: opsWith(base, {
        // Refuse to rename straight over an existing file, as Windows does while it is open.
        // (Not the start page: that one is only ever renamed over, see the locked cases below.)
        refuse: (from, to) =>
          from.startsWith('dist.staging/') && !to.startsWith('dist/index.html') && fs.existsSync(path.join(base, to)),
        after: () => { steps += 1; seen.push(...startPageProblems(dist)); },
      }),
    });
    expect(steps).toBeGreaterThan(5);
    expect(seen).toEqual([]);
    expect(snapshot(dist)).toEqual(NEW);
  });
});
