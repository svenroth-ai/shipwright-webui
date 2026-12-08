/*
 * Move a checked build from its staging folder into the served folder
 * (iterate-2026-12-08-10-build-staging, FR-01.38).
 *
 * The folder itself is never renamed: on Windows a folder with an open file
 * inside cannot be renamed (EPERM), and a two-step folder swap that dies in the
 * middle leaves no client at all. Files move one by one, in an order that keeps
 * the served folder usable after every single step:
 *
 *   1. add the files that are new (content-hashed assets): nothing refers to them yet;
 *   2. replace the other changed files (public files with fixed names);
 *   3. switch the start page (`index.html` and its compressed variants);
 *   4. delete what the new build no longer has.
 *
 * A failure in 1 to 3 is undone and thrown: the served folder is as before. If
 * the undo itself fails, the marker stays removed, and the new files stay as long
 * as a start page that names them could not be taken back. When
 * it returns, every file of the new build is in place; only an old, no longer
 * used file that could not be deleted is possible, and is reported as a warning.
 * The marker `.delivery.json` (packaging accepts a folder by it) is removed first
 * and written last, only when nothing was left over.
 * Every build has its own staging folder, so nothing unchecked can be switched
 * in; the switch itself runs under a lock (lock.mjs), one build at a time.
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { listFiles } from './precompress.mjs';
import { withFolderLock } from './lock.mjs';

/** Compressed variants first: the server falls back br -> gzip -> plain. */
const SHELL = ['index.html.br', 'index.html.gz', 'index.html'];
const SIBLING = /\.(br|gz)$/;
const MARKER = '.delivery.json';
/** The names `replaceFile` and the undo give their own short-lived copies. */
const SIDE_FILE = /^\.(.+)\.(old-\d+-\d+|restore-\d+)$/;
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);
const DELAYS = [50, 100, 200, 400, 800, 1600];
// Windows and macOS disks ignore letter case: `Logo.png` and `logo.png` are one file there.
const fold = process.platform === 'linux' ? (rel) => rel : (rel) => rel.toLowerCase();

async function retry(action, delays) {
  for (let i = 0; ; i += 1) {
    try {
      return await action();
    } catch (error) {
      if (!BUSY.has(error.code) || i >= delays.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[i]));
    }
  }
}

async function readOrNull(ops, file) {
  try {
    return await ops.readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** A copy made here of a file this build writes, next to that file. */
function isOwnCopy(rel, written) {
  const match = SIDE_FILE.exec(path.posix.basename(rel));
  return match !== null && written.has(fold(path.posix.join(path.posix.dirname(rel), match[1])));
}

async function relativeFiles(dir) {
  try {
    return (await listFiles(dir)).map((f) => path.relative(dir, f).split(path.sep).join('/'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/**
 * Put `from` at `to`. A plain rename is atomic, but Windows refuses it while the
 * target is open. For the start page that is the only way (`keepName`): the
 * server reads it in one go, so retrying is enough and the name is never empty.
 * Other files can stay open for the length of a slow download; moving the open
 * file aside is allowed then. The aside name starts with a dot (never served)
 * and the final cleanup deletes it.
 */
async function replaceFile(ops, from, to, delays, { keepName = false } = {}) {
  try {
    await retry(() => ops.rename(from, to), delays);
    return;
  } catch (error) {
    if (keepName || !BUSY.has(error.code)) throw error;
  }
  const aside = path.join(path.dirname(to), `.${path.basename(to)}.old-${process.pid}-${Date.now()}`);
  await retry(() => ops.rename(to, aside), delays);
  try {
    await retry(() => ops.rename(from, to), delays);
  } catch (error) {
    // If even the way back fails the file is gone from its name: the report must not say "not changed".
    await retry(() => ops.rename(aside, to), delays).catch(() => {
      error.lost = true;
    });
    throw error;
  }
  await ops.rm(aside, { force: true }).catch(() => {});
}

async function removeEmptyDirs(ops, dir, delays, warn, isRoot = true) {
  try {
    for (const entry of await ops.readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await removeEmptyDirs(ops, path.join(dir, entry.name), delays, warn, false);
    }
    if (!isRoot && (await ops.readdir(dir)).length === 0) await retry(() => ops.rmdir(dir), delays);
  } catch (error) {
    warn(`empty folder ${dir} could not be removed (${error.message})`);
  }
}

/**
 * The ordered list of changes for steps 1 to 3: `move` = take the staged file,
 * otherwise remove a compressed variant the new build no longer writes (the
 * server would keep sending the old bytes through it).
 */
async function planChanges(ops, stagingDir, distDir, staged) {
  const live = new Map((await relativeFiles(distDir)).map((rel) => [fold(rel), rel]));
  const additions = [];
  const replacements = [];
  for (const rel of staged) {
    if (SHELL.includes(rel) || rel === MARKER) continue;
    const before = live.has(fold(rel)) ? await readOrNull(ops, path.join(distDir, rel)) : null;
    if (before && before.equals(await ops.readFile(path.join(stagingDir, rel)))) continue;
    // A new variant of an existing file takes effect at once, so it counts as a change.
    const isNew = !before && !live.has(fold(rel.replace(SIBLING, '')));
    (isNew ? additions : replacements).push({ rel, move: true, added: isNew });
  }
  for (const rel of staged) {
    if (SHELL.includes(rel) || SIBLING.test(rel)) continue;
    for (const variant of [`${rel}.br`, `${rel}.gz`]) {
      if (!staged.has(variant) && live.has(fold(variant))) replacements.push({ rel: variant, move: false });
    }
  }
  // Originals before their compressed variants.
  replacements.sort((a, b) => SIBLING.test(a.rel) - SIBLING.test(b.rel));
  const shell = SHELL.filter((rel) => staged.has(rel) || live.has(fold(rel))).map((rel) => ({
    rel,
    move: staged.has(rel),
  }));
  const marker = live.has(MARKER) ? [{ rel: MARKER, move: false }] : [];
  return [...marker, ...additions, ...replacements, ...shell];
}

/** Apply steps 1 to 3; on failure put back what was there and throw. */
async function applyChanges(ops, stagingDir, distDir, changes, delays) {
  const done = [];
  let current;
  try {
    for (const { rel, move, added } of changes) {
      current = rel;
      const to = path.join(distDir, rel);
      const before = await readOrNull(ops, to);
      if (move) {
        await ops.mkdir(path.dirname(to), { recursive: true });
        await replaceFile(ops, path.join(stagingDir, rel), to, delays, { keepName: SHELL.includes(rel) });
      } else {
        await retry(() => ops.rm(to, { force: true }), delays);
      }
      done.push({ rel, before, added });
    }
  } catch (error) {
    const stuck = error.lost ? [current] : [];
    for (const { rel, before, added } of done.reverse()) {
      // A start page that stays new needs the new files (the start page is undone first).
      if (added && stuck.some((name) => SHELL.includes(name))) continue;
      // The marker is undone last: a folder that is not as before gets none.
      if (rel === MARKER && stuck.length) continue;
      const to = path.join(distDir, rel);
      try {
        if (!before) {
          await retry(() => ops.rm(to, { force: true }), delays);
          continue;
        }
        const tmp = path.join(path.dirname(to), `.${path.basename(to)}.restore-${process.pid}`);
        try {
          await ops.writeFile(tmp, before);
          await replaceFile(ops, tmp, to, delays, { keepName: SHELL.includes(rel) });
        } finally {
          await ops.rm(tmp, { force: true }).catch(() => {});
        }
      } catch {
        stuck.push(rel);
      }
    }
    // The staged files were partly moved out: never leave that looking like a checked build.
    await ops.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    const state = stuck.length
      ? `${distDir} could NOT be restored completely (check ${stuck.join(', ')}; ${MARKER} is not restored); build again`
      : `${distDir} was not changed`;
    throw new Error(`could not switch to the new build (${error.message}); ${state}`, { cause: error });
  }
}

/** Step 4 and the marker. Never throws: the new build is already being served. */
async function tidyUp(ops, stagingDir, distDir, staged, { prune, delays, warn }) {
  try {
    const keep = new Set([...staged].map(fold));
    let leftover = false;
    for (const rel of await relativeFiles(distDir)) {
      // Without pruning only copies of this build's own files go; everything else is not ours.
      const gone = prune ? !keep.has(fold(rel)) || rel === MARKER : isOwnCopy(rel, keep);
      if (!gone) continue;
      try {
        await retry(() => ops.rm(path.join(distDir, rel), { force: true }), delays);
      } catch (error) {
        leftover = true;
        warn(`old file ${rel} is still in ${distDir} (${error.message}); the next build removes it`);
      }
    }
    // An empty folder holds no content, so it does not cost the marker.
    if (prune) await removeEmptyDirs(ops, distDir, delays, warn);
    if (staged.has(MARKER) && !leftover) {
      await replaceFile(ops, path.join(stagingDir, MARKER), path.join(distDir, MARKER), delays);
    }
  } catch (error) {
    warn(`could not tidy up after the switch (${error.message})`);
  }
  try {
    await retry(() => ops.rm(stagingDir, { recursive: true, force: true }), delays);
  } catch (error) {
    warn(`${stagingDir} is left over (${error.message}); the next build removes it`);
  }
}

/**
 * @param {string} stagingDir finished and checked build
 * @param {string} distDir the folder the server serves
 * @param {{ prune?: boolean }} [options] `prune: false` keeps files the build did not write
 * @returns {Promise<{ warnings: string[] }>}
 */
export async function promoteDist(
  stagingDir,
  distDir,
  { prune = true, ops = fsp, delays = DELAYS, log = console.warn, lock = {} } = {},
) {
  const staged = new Set(await relativeFiles(stagingDir));
  if (!staged.has('index.html')) {
    throw new Error(`no index.html in ${stagingDir}; ${distDir} was not changed`);
  }
  const warnings = [];
  const warn = (message) => {
    warnings.push(message);
    log(`[delivery] WARNING: ${message}`);
  };
  await withFolderLock(
    distDir,
    async () => {
      await ops.mkdir(distDir, { recursive: true });
      const changes = await planChanges(ops, stagingDir, distDir, staged);
      await applyChanges(ops, stagingDir, distDir, changes, delays);
      await tidyUp(ops, stagingDir, distDir, staged, { prune, delays, warn });
    },
    lock,
  );
  return { warnings };
}
