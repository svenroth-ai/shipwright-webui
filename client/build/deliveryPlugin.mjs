/*
 * Vite plugin: precompress dist, enforce the first-load budget and the hash
 * rule, then write the result marker `dist/.delivery.json` (iterate-2026-12-07-
 * frontend-delivery-performance, FR-01.38). Every `vite build` caller gets it
 * (npm run build, the isolated E2E stack, CI, the bootstrapper). A throw in
 * `closeBundle` makes `vite build` exit non-zero. The marker is written only on
 * success; packaging refuses a dist without it.
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { precompressDir } from './precompress.mjs';
import { checkBudget, checkHashed, FIRST_LOAD_BUDGET_BYTES } from './bundle-budget.mjs';

export const MARKER_NAME = '.delivery.json';

export async function runDelivery(distDir, { budget = FIRST_LOAD_BUDGET_BYTES, log = console.log, emitted } = {}) {
  await fsp.rm(path.join(distDir, MARKER_NAME), { force: true });
  await checkHashed(distDir, emitted);
  const started = Date.now();
  const files = await precompressDir(distDir);
  const compressMs = Date.now() - started;
  const m = await checkBudget(distDir, budget);
  const marker = {
    budget,
    measured: m.total,
    entry: m.entry,
    files: files.map((f) => ({ file: f.file, br: f.br !== null, gz: f.gz !== null })),
  };
  await fsp.writeFile(path.join(distDir, MARKER_NAME), JSON.stringify(marker, null, 2));
  log(
    `[delivery] precompressed ${files.length} files in ${compressMs} ms; first-load scripts ` +
      `${m.total} bytes served (budget < ${budget}, entry ${m.entry})`,
  );
  return marker;
}

export function deliveryPlugin(options = {}) {
  let outDir = 'dist';
  let root = process.cwd();
  let buildFailed = false;
  let emitted;
  return {
    name: 'shipwright-delivery',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
      root = config.root;
    },
    writeBundle(_options, bundle) {
      emitted = new Set(Object.keys(bundle));
    },
    buildEnd(error) {
      buildFailed = Boolean(error);
    },
    async closeBundle() {
      if (buildFailed) return; // keep the real build error visible
      await runDelivery(path.resolve(root, outDir), { ...options, emitted });
    },
  };
}
