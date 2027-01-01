/*
 * Vite plugin: precompress dist, enforce the first-load budget and the hash
 * rule, then write the result marker `dist/.delivery.json` (iterate-2026-12-07-
 * frontend-delivery-performance, FR-01.38). Every `vite build` caller gets it
 * (npm run build, the isolated E2E stack, CI, the bootstrapper). A throw in
 * `closeBundle` makes `vite build` exit non-zero. The marker is written only on
 * success; packaging refuses a dist without it.
 *
 * The bundle is written to `<outDir>.staging-<pid>` and judged there; `outDir`
 * (the folder the production server serves) only changes after every gate passed
 * (iterate-2026-12-08-10-build-staging, see promote.mjs).
 */
import { promises as fsp, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { precompressDir } from './precompress.mjs';
import { checkBudget, checkHashed, FIRST_LOAD_BUDGET_BYTES } from './bundle-budget.mjs';
import { promoteDist } from './promote.mjs';
import { isRunning } from './lock.mjs';
import { writeServiceWorker } from './serviceWorker.mjs';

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

/**
 * Vite's own rule for deleting old files: only inside the project, unless asked
 * for. Never in the project folder itself or a parent of it.
 */
export function mayPrune(root, target, emptyOutDir) {
  const inside = (parent, child) => {
    const rel = path.relative(parent, child);
    // `..cache` is a folder inside; only `..` itself leads out.
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  };
  if (inside(target, root)) return false;
  return emptyOutDir ?? inside(root, target);
}

/** Remove the staging folders of builds that are over (a rejected build is kept until the next one). */
export function sweepStaging(target) {
  const prefix = `${path.basename(target)}.staging-`;
  let names;
  try {
    names = readdirSync(path.dirname(target));
  } catch {
    return;
  }
  for (const name of names) {
    const suffix = name.startsWith(prefix) ? name.slice(prefix.length) : '';
    const pid = /^[1-9]\d*$/.test(suffix) ? Number(suffix) : 0;
    if (!pid || pid === process.pid || isRunning(pid)) continue;
    try {
      rmSync(path.join(path.dirname(target), name), { recursive: true, force: true });
    } catch {
      /* in use: the next build tries again */
    }
  }
}

export function deliveryPlugin(options = {}) {
  let outDir = 'dist';
  let stagingDir = `dist.staging-${process.pid}`;
  let root = process.cwd();
  let emptyOutDir;
  let buildFailed = false;
  let emitted;
  return {
    name: 'shipwright-delivery',
    apply: 'build',
    enforce: 'post',
    config(userConfig) {
      outDir = (userConfig.build?.outDir ?? 'dist').replace(/[\\/]+$/, '');
      // One per process: a second build must not be able to rewrite what this one has checked.
      stagingDir = `${outDir}.staging-${process.pid}`;
      emptyOutDir = userConfig.build?.emptyOutDir;
      // The staging folder is ours alone, so it is always emptied before a build.
      return { build: { outDir: stagingDir, emptyOutDir: true } };
    },
    configResolved(config) {
      root = config.root;
    },
    buildStart() {
      sweepStaging(path.resolve(root, outDir));
      buildFailed = false;
      emitted = undefined;
    },
    buildEnd(error) {
      buildFailed = Boolean(error);
    },
    // Runs only when every file was written; Vite calls closeBundle after a failed write too.
    writeBundle: {
      order: 'post',
      sequential: true,
      handler(_options, bundle) {
        emitted = new Set(Object.keys(bundle));
      },
    },
    async closeBundle() {
      if (buildFailed || !emitted) return; // keep the real build error visible
      const staging = path.resolve(root, stagingDir);
      const target = path.resolve(root, outDir);
      try {
        await writeServiceWorker(staging, options.policy);
        await runDelivery(staging, { ...options, emitted });
      } catch (error) {
        error.message = `${error.message}\n[delivery] build gate failed: ${target} was not changed (the rejected build is in ${staging})`;
        throw error;
      }
      try {
        await promoteDist(staging, target, { prune: mayPrune(path.resolve(root), target, emptyOutDir) });
      } catch (error) {
        // The start scripts point at the `[delivery]` line for the state of the served folder.
        error.message = `[delivery] ${error.message}`;
        throw error;
      }
    },
  };
}
