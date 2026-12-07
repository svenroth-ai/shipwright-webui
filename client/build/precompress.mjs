/*
 * Build-time precompression (iterate-2026-12-07-frontend-delivery-performance, FR-01.38).
 *
 * Writes `<file>.br` (Brotli q11, text mode) and `<file>.gz` (gzip level 9) next
 * to every .js .css .html .svg .json file of 1024 bytes or more, unless the
 * sibling would not be smaller than the original. The server's
 * `serveStatic({ precompressed: true })` picks them up. Node `zlib` only.
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

export const COMPRESSIBLE_EXT = new Set(['.js', '.css', '.html', '.svg', '.json']);
export const MIN_BYTES = 1024;

export async function listFiles(dir) {
  const out = [];
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** The shell's compressed variants are required by the server (AC3), so index.html ignores the size floor. */
export function isCompressible(file, size, rel = path.basename(file)) {
  if (!COMPRESSIBLE_EXT.has(path.extname(file).toLowerCase())) return false;
  return size >= MIN_BYTES || rel === 'index.html';
}

const SIBLING = /\.(br|gz)$/;
const TEMP = /^\..*\.tmp-\d+$/;

/** Remove `.br` / `.gz` siblings left over from an earlier build that this build no longer writes. */
async function removeStaleSiblings(distDir, files, candidates) {
  const keep = new Set(candidates);
  for (const file of files) {
    if (!SIBLING.test(file)) continue;
    const original = file.replace(SIBLING, '');
    if (!COMPRESSIBLE_EXT.has(path.extname(original).toLowerCase())) continue;
    let originalExists = true;
    try {
      await fsp.stat(original);
    } catch {
      originalExists = false;
    }
    // Candidates keep the siblings compressOne just decided on (it already removed non-smaller ones).
    if (!originalExists || !keep.has(original)) await fsp.rm(file, { force: true });
  }
}

async function writeIfSmaller(file, suffix, data, originalSize) {
  const target = file + suffix;
  if (data.length < originalSize) {
    // Atomic: the final name never exists half-written (a crashed or concurrent build must not leave a
    // truncated sibling that the server would then serve). Temp name is dot-prefixed in the same directory.
    const tmp = path.join(path.dirname(target), `.${path.basename(target)}.tmp-${process.pid}`);
    try {
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, target);
    } catch (error) {
      await fsp.rm(tmp, { force: true });
      throw error;
    }
    return data.length;
  }
  await fsp.rm(target, { force: true });
  return null;
}

async function compressOne(file) {
  const input = await fsp.readFile(file);
  const [br, gz] = await Promise.all([
    brotli(input, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: input.length,
      },
    }),
    gzip(input, { level: 9 }),
  ]);
  return {
    size: input.length,
    br: await writeIfSmaller(file, '.br', br, input.length),
    gz: await writeIfSmaller(file, '.gz', gz, input.length),
  };
}

/**
 * @param {string} distDir
 * @param {{ concurrency?: number }} [opts]
 * @returns {Promise<Array<{ file: string, size: number, br: number | null, gz: number | null }>>}
 *   `file` is relative to distDir with forward slashes; `br`/`gz` are the sibling size or null.
 */
export async function precompressDir(distDir, { concurrency = 8 } = {}) {
  const candidates = [];
  // Leftover temp files of a crashed run are removed first and are never candidates.
  for (const full of await listFiles(distDir)) {
    if (TEMP.test(path.basename(full))) await fsp.rm(full, { force: true });
  }
  const all = await listFiles(distDir);
  for (const full of all) {
    if (SIBLING.test(full) || path.basename(full).startsWith('.')) continue;
    const { size } = await fsp.stat(full);
    const rel = path.relative(distDir, full).split(path.sep).join('/');
    if (isCompressible(full, size, rel)) candidates.push(full);
  }
  await removeStaleSiblings(distDir, all, candidates);
  const results = Array.from({ length: candidates.length });
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const i = next++;
      const r = await compressOne(candidates[i]);
      results[i] = { file: path.relative(distDir, candidates[i]).split(path.sep).join('/'), ...r };
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return results;
}
