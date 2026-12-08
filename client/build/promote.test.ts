import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain .mjs build helper without type declarations
import { promoteDist } from './promote.mjs';
// @ts-expect-error plain .mjs build helper without type declarations
import { mayPrune, sweepStaging } from './deliveryPlugin.mjs';

let base: string;
let dist: string;
let staging: string;

type Tree = Record<string, string>;

function put(root: string, files: Tree) {
  for (const [rel, data] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
  }
}

function snapshot(root: string, at = ''): Tree {
  const out: Tree = {};
  if (!fs.existsSync(path.join(root, at))) return out;
  for (const e of fs.readdirSync(path.join(root, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, snapshot(root, rel));
    else out[rel] = fs.readFileSync(path.join(root, rel), 'utf8');
  }
  return out;
}

// A shell "references" the assets named after the colon; siblings stand in for the compressed shell.
const OLD: Tree = {
  'index.html': 'shell:assets/app-OLD.js',
  'index.html.br': 'shell:assets/app-OLD.js',
  'index.html.gz': 'shell:assets/app-OLD.js',
  'assets/app-OLD.js': 'old app',
  'assets/app-OLD.js.br': 'old app br',
  'assets/vendor-SAME.js': 'vendor',
  'manifest.json': 'old manifest',
  'manifest.json.br': 'old manifest br',
  'backdrops/gone.png': 'gone',
  '.delivery.json': 'old marker',
};
const NEW: Tree = {
  'index.html': 'shell:assets/app-NEW.js',
  'index.html.br': 'shell:assets/app-NEW.js',
  'index.html.gz': 'shell:assets/app-NEW.js',
  'assets/app-NEW.js': 'new app',
  'assets/app-NEW.js.br': 'new app br',
  'assets/vendor-SAME.js': 'vendor',
  'manifest.json': 'new manifest',
  '.delivery.json': 'new marker',
};

/** Real fs, with a hook that can refuse an operation or look at the folder after it. */
function opsWith(hooks: { refuse?: (from: string, to: string) => boolean; after?: () => void }) {
  const eperm = () => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  const rel = (p: string) => path.relative(base, p).split(path.sep).join('/');
  return {
    ...fs.promises,
    rename: async (from: string, to: string) => {
      if (hooks.refuse?.(rel(from), rel(to))) throw eperm();
      await fs.promises.rename(from, to);
      hooks.after?.();
    },
    rm: async (p: string, o?: fs.RmOptions) => {
      if (hooks.refuse?.(rel(p), '')) throw eperm();
      await fs.promises.rm(p, o);
      hooks.after?.();
    },
  };
}

/** What the server sends for `/`: br, then gzip, then the plain file; every referenced file must exist. */
function startPageProblems(): string[] {
  const problems: string[] = [];
  for (const accepted of [['.br', '.gz'], ['.gz'], []]) {
    const name = [...accepted, ''].map((s) => `index.html${s}`).find((n) => fs.existsSync(path.join(dist, n)));
    if (!name) {
      problems.push(`no start page for ${accepted.join(',') || 'identity'}`);
      continue;
    }
    const ref = fs.readFileSync(path.join(dist, name), 'utf8').split(':')[1]!;
    if (!fs.existsSync(path.join(dist, ref))) problems.push(`${name} names missing ${ref}`);
  }
  return problems;
}

const fast = { delays: [0, 0], log: () => {} };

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
      ops: opsWith({ after: () => { steps += 1; seen.push(...startPageProblems()); } }),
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
      ops: opsWith({
        // Refuse to rename straight over an existing file, as Windows does while it is open.
        // (Not the start page: that one is only ever renamed over, see the locked cases below.)
        refuse: (from, to) =>
          from.startsWith('dist.staging/') && !to.startsWith('dist/index.html') && fs.existsSync(path.join(base, to)),
        after: () => { steps += 1; seen.push(...startPageProblems()); },
      }),
    });
    expect(steps).toBeGreaterThan(5);
    expect(seen).toEqual([]);
    expect(snapshot(dist)).toEqual(NEW);
  });
});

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
    put(dist, OLD);
    put(staging, NEW);
    await expect(promoteDist(staging, dist, { ...fast, ops: opsWith({ refuse }) })).rejects.toThrow(
      /was not changed/,
    );
    expect(snapshot(dist)).toEqual(OLD);
    expect(fs.existsSync(staging)).toBe(false);
  });

  // @covers FR-01.38
  it('says so when it cannot put the old state back', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const ops = opsWith({
      refuse: (from, to) => from === 'dist.staging/index.html' || (from.includes('.restore-') && to === 'dist/index.html.gz'),
    });
    await expect(promoteDist(staging, dist, { ...fast, ops })).rejects.toThrow(/could NOT be restored.*index\.html\.gz/);
  });

  // @covers FR-01.38
  it('names a file that was moved aside and could not be put back', async () => {
    put(dist, OLD);
    put(staging, NEW);
    // Nothing can be renamed onto manifest.json any more: neither the new file nor the old one.
    const ops = opsWith({ refuse: (_from, to) => to === 'dist/manifest.json' });
    await expect(promoteDist(staging, dist, { ...fast, ops })).rejects.toThrow(/could NOT be restored.*manifest\.json/);
  });

  // @covers FR-01.38
  it('an old file that cannot be removed after the new start page is in is reported, not thrown', async () => {
    put(dist, OLD);
    put(staging, NEW);
    const logged: string[] = [];
    const result = await promoteDist(staging, dist, {
      delays: [0],
      log: (m: string) => logged.push(m),
      ops: opsWith({ refuse: (p, to) => to === '' && p === 'dist/backdrops/gone.png' }),
    });
    expect(result.warnings.join()).toContain('backdrops/gone.png');
    expect(logged.join()).toContain('backdrops/gone.png');
    expect(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')).toBe(NEW['index.html']);
    // Packaging accepts a folder by this marker: not for one with leftovers.
    expect(fs.existsSync(path.join(dist, '.delivery.json'))).toBe(false);
  });
});
