/*
 * First-load budget + hash check (iterate-2026-12-07-frontend-delivery-performance, FR-01.38).
 *
 * "First load" = the entry script plus every modulepreload script named in
 * dist/index.html PLUS everything those files import statically (transitively,
 * whether or not a modulepreload link exists for it: the browser must fetch it
 * before the entry can run), counted at the bytes actually served (the `.gz`
 * sibling, or the identity size where a sibling was legitimately skipped).
 * Dynamic `import()` calls are lazy chunks and are not first-load bytes.
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from './precompress.mjs';

// Baseline on 3 December 2026: entry 2,101,669 bytes raw, 616,344 bytes gzip.
// 400,000 gzip bytes keeps the first load of a phone on mobile data to ~0.4 MB.
export const FIRST_LOAD_BUDGET_BYTES = 400_000;

// Vite names emitted files `<name>-<8 base64url chars>.<ext>` (checked against client/dist/assets:
// `index-CVmx76tR.js`, `index--mX67VpI.js`, `ProjectsPage--LHxTQfc.js`, `inter-latin-wght-normal-Dx4kXJAl.woff2`,
// `index-BxfAFaOI.css`). A regex alone cannot tell `my-function.js` from a hashed name (8 letters look like a
// hash), so this shape check only guards the names Vite emitted; membership in the emitted set (below) is what
// rejects a stray unhashed file.
const HASHED = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9.]+$/;

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) out[m[1].toLowerCase()] = m[2] ?? '';
  return out;
}

/** Entry script + modulepreload hrefs from index.html text, as dist-relative paths. */
export function firstLoadScripts(html) {
  const entries = [];
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (a.type === 'module' && a.src) entries.push(a.src);
  }
  if (entries.length === 0) throw new Error('bundle budget: no entry <script type="module" src> in index.html');
  const preloads = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (a.rel === 'modulepreload' && a.href) preloads.push(a.href);
  }
  const rel = (u) => u.replace(/^\//, '').split(/[?#]/)[0];
  return { entry: rel(entries[0]), files: [...new Set([...entries, ...preloads].map(rel))] };
}

const STATIC_FROM = /\b(?:import|export)\s*[^;"'()]*?\bfrom\s*["'](\.{0,2}\/[^"']+\.js)["']/g;
const STATIC_BARE = /\bimport\s*["'](\.{0,2}\/[^"']+\.js)["']/g;

/** Static (non-dynamic) relative `.js` imports of a built file's source text, as dist-relative paths. */
export function staticImports(source, fromFile) {
  const out = new Set();
  for (const re of [STATIC_FROM, STATIC_BARE]) {
    for (const m of source.matchAll(re)) {
      const target = m[1].startsWith('/')
        ? m[1].slice(1)
        : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), m[1]));
      out.add(target);
    }
  }
  return [...out];
}

async function servedSize(distDir, file) {
  const full = path.join(distDir, file);
  const raw = (await fsp.stat(full)).size;
  try {
    return { raw, served: (await fsp.stat(full + '.gz')).size, encoding: 'gzip' };
  } catch {
    return { raw, served: raw, encoding: 'identity' };
  }
}

export async function measureFirstLoad(distDir) {
  let html;
  try {
    html = await fsp.readFile(path.join(distDir, 'index.html'), 'utf8');
  } catch {
    throw new Error(`bundle budget: ${path.join(distDir, 'index.html')} not found`);
  }
  const { entry, files: seeds } = firstLoadScripts(html);
  const measured = [];
  const seen = new Set();
  const queue = [...seeds];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    let size;
    try {
      size = await servedSize(distDir, file);
    } catch {
      throw new Error(`bundle budget: ${file} is named in or imported from index.html but is missing from ${distDir}`);
    }
    measured.push({ file, ...size, ...(seeds.includes(file) ? {} : { via: 'static-import' }) });
    const source = await fsp.readFile(path.join(distDir, file), 'utf8');
    for (const dep of staticImports(source, file)) {
      // An import-like string inside a chunk must never fail the build: a scanned path that is not on
      // disk is ignored. Only a file named in index.html (a seed) fails closed.
      if (seen.has(dep)) continue;
      try {
        await fsp.stat(path.join(distDir, dep));
        queue.push(dep);
      } catch {
        /* not a real file: text that merely looks like an import */
      }
    }
  }
  const total = measured.reduce((n, f) => n + f.served, 0);
  return { entry, files: measured, total };
}

/** Throws (message names the measured size) when the first load is not strictly under the budget. */
export async function checkBudget(distDir, limit = FIRST_LOAD_BUDGET_BYTES) {
  const m = await measureFirstLoad(distDir);
  if (!(m.total < limit)) {
    throw new Error(
      `bundle budget exceeded: first-load scripts are ${m.total} bytes served, budget is under ${limit} ` +
        `(${m.files.length} files, entry ${m.entry})`,
    );
  }
  return { ...m, limit };
}

/**
 * Every file under dist/assets (except .br/.gz siblings) must be a file Vite emitted AND carry a content
 * hash in its name. `emitted` = the bundle's file names (relative to dist, e.g. `assets/index-X.js`) from the
 * plugin; without it only the name shape is checked (standalone use).
 */
export async function checkHashed(distDir, emitted) {
  const assets = path.join(distDir, 'assets');
  let files;
  try {
    files = await listFiles(assets);
  } catch {
    return [];
  }
  const bad = files
    .filter((f) => !/\.(br|gz)$/.test(f) && !path.basename(f).startsWith('.'))
    .map((f) => path.relative(distDir, f).split(path.sep).join('/'))
    .filter((f) => !HASHED.test(f) || (emitted && !emitted.has(f)));
  if (bad.length) throw new Error(`unhashed or non-emitted file(s) under dist/assets: ${bad.join(', ')}`);
  return files.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  try {
    const r = { ...(await measureFirstLoad(dist)), limit: FIRST_LOAD_BUDGET_BYTES };
    r.ok = r.total < r.limit;
    console.log(process.argv.includes('--json') ? JSON.stringify(r, null, 2) : `first load ${r.total} / ${r.limit} bytes`);
    process.exit(r.ok ? 0 : 1);
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(2);
  }
}
