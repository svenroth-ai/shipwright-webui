import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
// @ts-expect-error plain .mjs build helper without type declarations
import { precompressDir } from './precompress.mjs';
// @ts-expect-error plain .mjs build helper without type declarations
import { checkBudget, checkHashed, measureFirstLoad, staticImports } from './bundle-budget.mjs';
// @ts-expect-error plain .mjs build helper without type declarations
import { runDelivery } from './deliveryPlugin.mjs';

let dist: string;
const big = (n: number, seed = 'a') => seed.repeat(n);
const rnd = (n: number) => {
  // incompressible bytes, as base64 text
  let s = '';
  let x = 12345;
  while (s.length < n) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    s += x.toString(36);
  }
  return s.slice(0, n);
};
function put(rel: string, data: string | Buffer) {
  const p = path.join(dist, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
}
function html(entry: string, preloads: string[] = []) {
  return (
    `<!doctype html><html><head>` +
    preloads.map((p) => `<link rel="modulepreload" crossorigin href="/${p}">`).join('') +
    `<script type="module" crossorigin src="/${entry}"></script></head><body></body></html>`
  );
}

beforeEach(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-'));
});
afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

describe('precompressDir', () => {
  // @covers FR-01.38
  it('AC5: writes .br and .gz that decode to the original, for listed extensions >= 1024 bytes', async () => {
    const files: Record<string, string> = {
      'assets/a-AAAAAAAA.js': big(5000),
      'assets/b-BBBBBBBB.css': big(2000, 'b'),
      'assets/c-CCCCCCCC.svg': big(3000, 'c'),
      'index.html': big(1500, 'h'),
      'manifest.json': big(1200, 'j'),
    };
    for (const [k, v] of Object.entries(files)) put(k, v);
    put('assets/tiny-DDDDDDDD.js', 'x'); // < 1024
    put('assets/font-EEEEEEEE.woff2', big(5000)); // not a listed type
    const res = await precompressDir(dist);
    expect(res.map((r: { file: string }) => r.file).sort()).toEqual(Object.keys(files).sort());
    for (const [k, v] of Object.entries(files)) {
      expect(zlib.brotliDecompressSync(fs.readFileSync(path.join(dist, k + '.br'))).toString()).toBe(v);
      expect(zlib.gunzipSync(fs.readFileSync(path.join(dist, k + '.gz'))).toString()).toBe(v);
    }
    expect(fs.existsSync(path.join(dist, 'assets/tiny-DDDDDDDD.js.br'))).toBe(false);
    expect(fs.existsSync(path.join(dist, 'assets/font-EEEEEEEE.woff2.gz'))).toBe(false);
  });

  // @covers FR-01.38
  it('AC5: no sibling when it would not be smaller', async () => {
    put('assets/r-RRRRRRRR.js', rnd(3000));
    const [r] = await precompressDir(dist);
    const original = fs.statSync(path.join(dist, 'assets/r-RRRRRRRR.js')).size;
    for (const [sfx, size] of [['.br', r.br], ['.gz', r.gz]] as const) {
      const exists = fs.existsSync(path.join(dist, 'assets/r-RRRRRRRR.js' + sfx));
      expect(exists).toBe(size !== null);
      if (exists) expect(size).toBeLessThan(original);
    }
  });
});

describe('precompressDir: atomic writes', () => {
  // @covers FR-01.38
  it('AC5: a sibling appears under its final name only through a rename from a dot-prefixed temp file', async () => {
    put('assets/a-AAAAAAAA.js', big(5000));
    const writes: string[] = [];
    const renames: Array<[string, string]> = [];
    const realWrite = fs.promises.writeFile.bind(fs.promises);
    const realRename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (f, d, o) => {
      writes.push(String(f));
      return realWrite(f, d, o as never);
    });
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (a, b) => {
      // at rename time the final name must not exist yet
      expect(fs.existsSync(String(b))).toBe(false);
      renames.push([String(a), String(b)]);
      return realRename(a, b);
    });
    try {
      await precompressDir(dist);
    } finally {
      vi.restoreAllMocks();
    }
    const finals = ['a-AAAAAAAA.js.br', 'a-AAAAAAAA.js.gz'].map((n) => path.join(dist, 'assets', n));
    for (const f of finals) {
      expect(writes).not.toContain(f);
      const r = renames.find(([, to]) => to === f);
      expect(r, f).toBeTruthy();
      expect(path.basename(r![0]).startsWith('.')).toBe(true);
      expect(fs.existsSync(f)).toBe(true);
      expect(fs.existsSync(r![0])).toBe(false);
    }
  });

  // @covers FR-01.38
  it('AC5: a leftover temp file of a crashed run is removed, never listed as a candidate, never counted as unhashed', async () => {
    put('assets/a-AAAAAAAA.js', big(5000));
    put('assets/.a-AAAAAAAA.js.br.tmp-4242', 'half');
    put('.index.html.gz.tmp-7', 'half');
    const res = await precompressDir(dist);
    expect(fs.existsSync(path.join(dist, 'assets/.a-AAAAAAAA.js.br.tmp-4242'))).toBe(false);
    expect(fs.existsSync(path.join(dist, '.index.html.gz.tmp-7'))).toBe(false);
    expect(res.map((r: { file: string }) => r.file)).toEqual(['assets/a-AAAAAAAA.js']);
    put('assets/.stray.tmp-1', 'x');
    await expect(checkHashed(dist, new Set(['assets/a-AAAAAAAA.js']))).resolves.toBeGreaterThan(0);
  });
});

describe('precompressDir: shell and stale siblings', () => {
  // @covers FR-01.38
  it('AC3/AC5: index.html is always compressed, even below the 1024-byte floor', async () => {
    const shell = '<!doctype html><html><body>' + '<div id="root"></div>'.repeat(10) + '</body></html>';
    expect(shell.length).toBeLessThan(1024);
    put('index.html', shell);
    put('manifest.json', '{"a":"' + 'z'.repeat(300) + '"}'); // small, not index.html: no sibling
    await precompressDir(dist);
    expect(zlib.brotliDecompressSync(fs.readFileSync(path.join(dist, 'index.html.br'))).toString()).toBe(shell);
    expect(zlib.gunzipSync(fs.readFileSync(path.join(dist, 'index.html.gz'))).toString()).toBe(shell);
    expect(fs.existsSync(path.join(dist, 'manifest.json.br'))).toBe(false);
  });

  // @covers FR-01.38
  it('AC5: stale siblings of files that are no longer candidates are removed', async () => {
    put('assets/shrunk-AAAAAAAA.js', 'x'); // shrank below the floor
    put('assets/shrunk-AAAAAAAA.js.br', 'old');
    put('assets/shrunk-AAAAAAAA.js.gz', 'old');
    put('assets/noise-BBBBBBBB.js', rnd(3000)); // candidate, but a sibling would not be smaller
    put('assets/noise-BBBBBBBB.js.br', Buffer.alloc(9000, 1));
    put('assets/noise-BBBBBBBB.js.gz', Buffer.alloc(9000, 1));
    put('assets/orphan-CCCCCCCC.js.br', 'old'); // original gone
    put('assets/gone-DDDDDDDD.woff2.br', 'keep'); // not a compressible type: untouched
    await precompressDir(dist);
    for (const f of ['shrunk-AAAAAAAA.js.br', 'shrunk-AAAAAAAA.js.gz', 'orphan-CCCCCCCC.js.br']) {
      expect(fs.existsSync(path.join(dist, 'assets', f)), f).toBe(false);
    }
    for (const ext of ['.br', '.gz']) {
      const p = path.join(dist, 'assets/noise-BBBBBBBB.js' + ext);
      if (fs.existsSync(p)) expect(fs.statSync(p).size).toBeLessThan(3000);
    }
    expect(fs.existsSync(path.join(dist, 'assets/gone-DDDDDDDD.woff2.br'))).toBe(true);
  });
});

describe('first-load budget', () => {
  async function build(entryText: string, preText: string) {
    put('assets/index-AAAAAAAA.js', entryText);
    put('assets/vendor-BBBBBBBB.js', preText);
    put('assets/lazy-CCCCCCCC.js', rnd(50000)); // not in first load
    put('index.html', html('assets/index-AAAAAAAA.js', ['assets/vendor-BBBBBBBB.js']));
    await precompressDir(dist);
  }

  // @covers FR-01.38
  it('AC6: sums entry + modulepreload from the .gz sizes (not raw, not lazy chunks)', async () => {
    await build(big(20000), big(20000, 'z'));
    const m = await measureFirstLoad(dist);
    const gz = (f: string) => fs.statSync(path.join(dist, f + '.gz')).size;
    expect(m.total).toBe(gz('assets/index-AAAAAAAA.js') + gz('assets/vendor-BBBBBBBB.js'));
    expect(m.total).toBeLessThan(40000);
  });

  // @covers FR-01.38
  it('AC6: strictly under passes, equal or over fails and names the measured size', async () => {
    await build(big(20000), big(20000, 'z'));
    const { total } = await measureFirstLoad(dist);
    await expect(checkBudget(dist, total + 1)).resolves.toBeTruthy();
    await expect(checkBudget(dist, total)).rejects.toThrow(String(total));
  });

  // @covers FR-01.38
  it('AC6: uses the identity size where a sibling was skipped', async () => {
    put('assets/index-AAAAAAAA.js', rnd(3000));
    put('index.html', html('assets/index-AAAAAAAA.js'));
    await precompressDir(dist);
    const m = await measureFirstLoad(dist);
    const gzPath = path.join(dist, 'assets/index-AAAAAAAA.js.gz');
    const expected = fs.existsSync(gzPath) ? fs.statSync(gzPath).size : 3000;
    expect(m.total).toBe(expected);
  });

  // @covers FR-01.38
  it('AC6: an import-like string inside a chunk never fails the build', async () => {
    put('assets/index-AAAAAAAA.js', 'const t="import \\"./example.js\\"";' + 'const u=\'import "./example.js"\';const v=\'from"./nope-ZZZZZZZZ.js"\';' + big(500));
    put('index.html', html('assets/index-AAAAAAAA.js'));
    await precompressDir(dist);
    const m = await measureFirstLoad(dist);
    expect(m.files.map((f: { file: string }) => f.file)).toEqual(['assets/index-AAAAAAAA.js']);
    expect(staticImports(fs.readFileSync(path.join(dist, 'assets/index-AAAAAAAA.js'), 'utf8'), 'assets/index-AAAAAAAA.js')).toContain('assets/example.js');
  });

  // @covers FR-01.38
  it('AC6: fails closed when the entry cannot be found', async () => {
    put('index.html', '<html><body></body></html>');
    await expect(checkBudget(dist)).rejects.toThrow(/entry/);
    fs.rmSync(path.join(dist, 'index.html'));
    await expect(checkBudget(dist)).rejects.toThrow(/index\.html/);
    put('index.html', html('assets/gone-AAAAAAAA.js'));
    await expect(checkBudget(dist)).rejects.toThrow(/missing/);
  });
});

describe('static import graph', () => {
  // @covers FR-01.38
  it('AC6: parses static imports and re-exports, ignores dynamic import()', () => {
    const src =
      'import{a as b}from"./chunk-A.js";import"./side-B.js";export{x}from"../up-C.js";' +
      'const l=()=>import("./lazy-D.js");import {c} from "/assets/abs-E.js";';
    expect(staticImports(src, 'assets/index-X.js').sort()).toEqual(
      ['assets/chunk-A.js', 'assets/side-B.js', 'up-C.js', 'assets/abs-E.js'].sort(),
    );
  });

  // @covers FR-01.38
  it('AC6: counts what the entry imports statically, transitively, without a modulepreload link; not lazy chunks', async () => {
    put('assets/index-AAAAAAAA.js', 'import{a}from"./shared-BBBBBBBB.js";const l=()=>import("./lazy-CCCCCCCC.js");');
    put('assets/shared-BBBBBBBB.js', big(8000, 'q') + ';import"./deep-DDDDDDDD.js";import"./index-AAAAAAAA.js";');
    put('assets/deep-DDDDDDDD.js', big(9000, 'w'));
    put('assets/lazy-CCCCCCCC.js', rnd(60000));
    put('index.html', html('assets/index-AAAAAAAA.js'));
    await precompressDir(dist);
    const m = await measureFirstLoad(dist);
    expect(m.files.map((f: { file: string }) => f.file).sort()).toEqual([
      'assets/deep-DDDDDDDD.js',
      'assets/index-AAAAAAAA.js',
      'assets/shared-BBBBBBBB.js',
    ]);
    const served = (f: string) => {
      const gz = path.join(dist, f + '.gz');
      return fs.existsSync(gz) ? fs.statSync(gz).size : fs.statSync(path.join(dist, f)).size;
    };
    expect(m.total).toBe(
      ['assets/index-AAAAAAAA.js', 'assets/shared-BBBBBBBB.js', 'assets/deep-DDDDDDDD.js'].reduce((n, f) => n + served(f), 0),
    );
  });
});

describe('hash rule', () => {
  const names = [
    'assets/index-CVmx76tR.js',
    'assets/index--mX67VpI.js',
    'assets/ProjectsPage--LHxTQfc.js',
    'assets/index-BxfAFaOI.css',
    'assets/inter-latin-wght-normal-Dx4kXJAl.woff2',
    'assets/my_chunk-a_b-c9D.png'.replace('a_b-c9D', 'a_b-c9DE'),
    'assets/index-CVmx76tR.js.map',
  ];

  // @covers FR-01.38
  it('AC5: real Vite names (dash/underscore in the hash, css, fonts, images, maps) are accepted', async () => {
    for (const n of names) put(n, 'x');
    put('assets/index-CVmx76tR.js.br', 'x');
    await expect(checkHashed(dist, new Set(names))).resolves.toBeGreaterThan(0);
    await expect(checkHashed(dist)).resolves.toBeGreaterThan(0);
  });

  // @covers FR-01.38
  it('AC5: an unhashed or non-emitted file under dist/assets fails the build, even with a hash-shaped name', async () => {
    put('assets/index-AAAAAAAA.js', 'x');
    await expect(checkHashed(dist, new Set(['assets/index-AAAAAAAA.js']))).resolves.toBeGreaterThan(0);
    put('assets/plain.js', 'x');
    await expect(checkHashed(dist)).rejects.toThrow(/plain\.js/);
    fs.rmSync(path.join(dist, 'assets/plain.js'));
    // 8 letters after the dash look like a hash; only the emitted set can tell it is not one
    put('assets/my-function.js', 'x');
    await expect(checkHashed(dist, new Set(['assets/index-AAAAAAAA.js']))).rejects.toThrow(/my-function\.js/);
  });
});

describe('runDelivery', () => {
  // @covers FR-01.38
  it('AC5/AC6/AC10: writes siblings and the marker; no marker when the budget fails', async () => {
    put('assets/index-AAAAAAAA.js', big(20000));
    put('index.html', html('assets/index-AAAAAAAA.js'));
    const marker = await runDelivery(dist, { budget: 1_000_000, log: () => {} });
    const onDisk = JSON.parse(fs.readFileSync(path.join(dist, '.delivery.json'), 'utf8'));
    expect(onDisk).toEqual(marker);
    expect(onDisk.files.find((f: { file: string }) => f.file === 'assets/index-AAAAAAAA.js')).toMatchObject({ br: true, gz: true });
    // AC5 on the real output: every compressible file of 1024+ bytes except the marker has both siblings.
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const need = walk(dist).filter(
      (f) => /\.(js|css|html|svg|json)$/.test(f) && fs.statSync(f).size >= 1024 && path.basename(f) !== '.delivery.json',
    );
    expect(need.length).toBeGreaterThan(0);
    for (const f of need) {
      expect(zlib.brotliDecompressSync(fs.readFileSync(f + '.br')).equals(fs.readFileSync(f))).toBe(true);
      expect(zlib.gunzipSync(fs.readFileSync(f + '.gz')).equals(fs.readFileSync(f))).toBe(true);
    }
    await expect(runDelivery(dist, { budget: 1, log: () => {} })).rejects.toThrow(/budget exceeded/);
    expect(fs.existsSync(path.join(dist, '.delivery.json'))).toBe(false);
  });
});
