/*
 * promoteDist when something goes wrong: a refused file, a failed undo, a second
 * build at the same time, leftovers (iterate-2026-12-08-10-build-staging).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain .mjs build helper without type declarations
import { promoteDist } from './promote.mjs';
// @ts-expect-error plain .mjs build helper without type declarations
import { withFolderLock } from './lock.mjs';
import { NEW, OLD, fast, opsWith, put, snapshot, startPageProblems, type Tree } from './promote.testkit';

let base: string;
let dist: string;
let staging: string;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'promote-fail-'));
  dist = path.join(base, 'dist');
  staging = path.join(base, 'dist.staging');
  put(dist, OLD);
  put(staging, NEW);
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const lockFiles = () => fs.readdirSync(base).filter((n) => n.startsWith('dist.lock-'));

describe('promoteDist: the swap itself fails', () => {
  // @covers FR-01.38
  it.each([
    ['a new asset cannot be moved in', (_f: string, to: string) => to === 'dist/assets/app-NEW.js.br'],
    // Only the first attempts on the new file: the undo (from a `.restore-` copy) must get through.
    ['a changed public file stays locked', (from: string) => from === 'dist.staging/manifest.json' || from === 'dist/manifest.json'],
    ['a stale compressed variant cannot be removed', (from: string, to: string) => to === '' && from === 'dist/manifest.json.br'],
    ['the start page stays locked', (from: string) => from === 'dist.staging/index.html'],
    ['the compressed start page stays locked', (from: string) => from === 'dist.staging/index.html.gz'],
  ])('%s: throws and leaves the served folder exactly as it was', async (_name, refuse) => {
    await expect(promoteDist(staging, dist, { ...fast, ops: opsWith(base, { refuse }) })).rejects.toThrow(
      /was not changed/,
    );
    expect(snapshot(dist)).toEqual(OLD);
    expect(fs.existsSync(staging)).toBe(false);
    expect(lockFiles()).toEqual([]);
  });

  // @covers FR-01.38
  it('a start page that cannot be taken back keeps its new files and loses the marker', async () => {
    const ops = opsWith(base, {
      refuse: (from, to) => from === 'dist.staging/index.html' || (from.includes('.restore-') && to === 'dist/index.html.gz'),
    });
    await expect(promoteDist(staging, dist, { ...fast, ops })).rejects.toThrow(/could NOT be restored.*index\.html\.gz/);

    const after = snapshot(dist);
    expect(after['index.html.gz']).toBe(NEW['index.html.gz']);
    expect(after['index.html']).toBe(OLD['index.html']);
    expect(after['assets/app-NEW.js']).toBe(NEW['assets/app-NEW.js']);
    expect(after['manifest.json']).toBe(OLD['manifest.json']);
    // Whatever encoding the browser asks for, the page it gets is complete.
    expect(startPageProblems(dist)).toEqual([]);
    // Packaging must not accept this folder.
    expect(after['.delivery.json']).toBeUndefined();
    expect(Object.keys(after).filter((n) => n.includes('.restore-'))).toEqual([]);
  });

  // @covers FR-01.38
  it('a public file that cannot be put back is named, and the folder loses the marker', async () => {
    // Nothing can be renamed onto manifest.json any more: neither the new file nor the old one.
    const ops = opsWith(base, { refuse: (_from, to) => to === 'dist/manifest.json' });
    await expect(promoteDist(staging, dist, { ...fast, ops })).rejects.toThrow(/could NOT be restored.*manifest\.json/);

    const after = snapshot(dist);
    expect(after['.delivery.json']).toBeUndefined();
    expect(after['index.html']).toBe(OLD['index.html']);
    // No start page stayed new, so the new files are not needed.
    expect(after['assets/app-NEW.js']).toBeUndefined();
    expect(startPageProblems(dist)).toEqual([]);
  });
});

describe('promoteDist: tidying up', () => {
  // @covers FR-01.38
  it('an old file that cannot be removed after the new start page is in is reported, not thrown', async () => {
    const logged: string[] = [];
    const result = await promoteDist(staging, dist, {
      delays: [0],
      log: (m: string) => logged.push(m),
      ops: opsWith(base, { refuse: (p, to) => to === '' && p === 'dist/backdrops/gone.png' }),
    });
    expect(result.warnings.join()).toContain('backdrops/gone.png');
    expect(logged.join()).toContain('backdrops/gone.png');
    expect(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')).toBe(NEW['index.html']);
    // Packaging accepts a folder by this marker: not for one with leftovers.
    expect(fs.existsSync(path.join(dist, '.delivery.json'))).toBe(false);
  });

  // @covers FR-01.38
  it('retries an emptied folder that is busy for a moment', async () => {
    let refused = 0;
    const ops = opsWith(base, { refuse: (p) => p === 'dist/backdrops' && refused++ === 0 });
    const result = await promoteDist(staging, dist, { ...fast, ops });
    expect(result.warnings).toEqual([]);
    expect(fs.existsSync(path.join(dist, 'backdrops'))).toBe(false);
  });

  // @covers FR-01.38
  it('an empty folder that stays is named, and costs neither the marker nor the staging cleanup', async () => {
    const ops = opsWith(base, { refuse: (p) => p === 'dist/backdrops' });
    const result = await promoteDist(staging, dist, { ...fast, ops });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/empty folder .*backdrops/);
    expect(snapshot(dist)).toEqual(NEW);
    expect(fs.existsSync(staging)).toBe(false);
  });

  // @covers FR-01.38
  it('removes its own old copies even where it does not prune, and only those', async () => {
    const foreign = {
      'other/.manifest.json.old-4711-1796000000000': 'not ours',
      '.unrelated.old-4711-1796000000000': 'not ours',
    };
    put(dist, {
      ...foreign,
      '.manifest.json.old-4711-1796000000000': 'earlier copy',
      '.index.html.restore-4711': 'earlier copy',
      'notes.txt': 'mine',
      '.env': 'mine',
    });
    await promoteDist(staging, dist, { ...fast, prune: false });
    const names = Object.keys(snapshot(dist));
    expect(names.filter((n) => /\.(old|restore)-/.test(n)).sort()).toEqual(Object.keys(foreign).sort());
    expect(names).toEqual(expect.arrayContaining(['notes.txt', '.env', 'backdrops/gone.png']));
  });
});

describe('promoteDist: two builds for one folder', () => {
  const NEWER: Tree = {
    ...NEW,
    'index.html': 'shell:assets/app-NEWER.js',
    'index.html.br': 'shell:assets/app-NEWER.js',
    'index.html.gz': 'shell:assets/app-NEWER.js',
    'assets/app-NEWER.js': 'newer app',
    '.delivery.json': 'newer marker',
  };
  delete NEWER['assets/app-NEW.js'];
  delete NEWER['assets/app-NEW.js.br'];

  // @covers FR-01.38
  it('switches one after the other: the folder ends up as exactly the later build', async () => {
    const second = path.join(base, 'dist.staging-b');
    put(second, NEWER);
    const options = { ...fast, lock: { pauseMs: 5 } };
    let other: Promise<{ warnings: string[] }> | undefined;
    // The second build arrives right after the first one switched its start page, before it prunes.
    const ops = {
      ...fs.promises,
      rename: async (from: string, to: string) => {
        await fs.promises.rename(from, to);
        if (to !== path.join(dist, 'index.html')) return;
        other = promoteDist(second, dist, options);
        await new Promise((resolve) => setTimeout(resolve, 300));
      },
    };
    const first = await promoteDist(staging, dist, { ...options, ops });
    expect([...first.warnings, ...(await other!).warnings]).toEqual([]);
    expect(snapshot(dist)).toEqual(NEWER);
    expect(lockFiles()).toEqual([]);
  });

  // @covers FR-01.38
  it('waits while another running build holds the folder', async () => {
    const held = path.join(base, `dist.lock-${process.ppid}-1`);
    fs.writeFileSync(held, '');
    let seenWhileHeld: Tree = {};
    setTimeout(() => {
      seenWhileHeld = snapshot(dist);
      fs.rmSync(held);
    }, 150);
    await promoteDist(staging, dist, { ...fast, lock: { pauseMs: 10 } });
    expect(seenWhileHeld).toEqual(OLD);
    expect(snapshot(dist)).toEqual(NEW);
  });

  // @covers FR-01.38
  it('gives up with the folder unchanged when the other build does not finish', async () => {
    fs.writeFileSync(path.join(base, `dist.lock-${process.ppid}-1`), '');
    await expect(
      promoteDist(staging, dist, { ...fast, lock: { timeoutMs: 40, pauseMs: 5 } }),
    ).rejects.toThrow(/another build is still switching .*if no other build is running, delete .*dist\.lock-.*was not changed/);
    expect(snapshot(dist)).toEqual(OLD);
  });

  // @covers FR-01.38
  it('is not held up by an old lock whose process id is in use again', async () => {
    const left = path.join(base, `dist.lock-${process.ppid}-1`);
    fs.writeFileSync(left, '');
    const elevenMinutesAgo = new Date(Date.now() - 11 * 60_000);
    fs.utimesSync(left, elevenMinutesAgo, elevenMinutesAgo);
    await promoteDist(staging, dist, { ...fast, lock: { timeoutMs: 40, pauseMs: 5 } });
    expect(snapshot(dist)).toEqual(NEW);
    expect(lockFiles()).toEqual([]);
  });

  // @covers FR-01.38
  it('keeps the file of a long switch fresh, so it never looks old', async () => {
    let ageMs = Number.POSITIVE_INFINITY;
    await withFolderLock(
      dist,
      async () => {
        const mine = path.join(base, lockFiles()[0]!);
        fs.utimesSync(mine, new Date(0), new Date(0));
        await new Promise((resolve) => setTimeout(resolve, 200));
        ageMs = Date.now() - fs.statSync(mine).mtimeMs;
      },
      { beatMs: 10 },
    );
    expect(ageMs).toBeLessThan(60_000);
  });

  // @covers FR-01.38
  it('is not held up by the lock of a build that is gone', async () => {
    fs.writeFileSync(path.join(base, 'dist.lock-999999999-1'), '');
    await promoteDist(staging, dist, { ...fast, lock: { timeoutMs: 40, pauseMs: 5 } });
    expect(snapshot(dist)).toEqual(NEW);
    expect(lockFiles()).toEqual([]);
  });
});
