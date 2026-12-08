/*
 * One build at a time may switch a served folder (iterate-2026-12-08-10-build-
 * staging, FR-01.38): two at once would prune each other's new files.
 *
 * Each contender writes its own file `<folder>.lock-<pid>-<n>` and holds the lock
 * only if it then sees no file of another running process. Of two contenders, the
 * one that looks later always sees the other, so never both hold it. A file is
 * removed by its owner, or by anyone once it is stale: no shared name is ever
 * taken over, so there is no race for it. Stale means its process is gone, or the
 * file was not touched for a long time (Windows reuses process ids, so a killed
 * build's id may belong to something else; a holder keeps its file fresh).
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';

export const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const STALE_MS = 10 * 60_000;
const BEAT_MS = 30_000;

let counter = 0;

/** Age of a file in ms, or null when it is gone. */
const age = (file) =>
  fsp.stat(file).then(
    (stat) => Date.now() - stat.mtimeMs,
    () => null,
  );

async function otherHolder(target, mine, staleMs) {
  const dir = path.dirname(target);
  const prefix = `${path.basename(target)}.lock-`;
  for (const name of await fsp.readdir(dir)) {
    if (!name.startsWith(prefix) || name === path.basename(mine)) continue;
    const match = /^([1-9]\d*)-\d+$/.exec(name.slice(prefix.length));
    if (!match) continue;
    const file = path.join(dir, name);
    if (isRunning(Number(match[1]))) {
      const old = await age(file);
      if (old === null) continue;
      if (old < staleMs) return file;
    }
    await fsp.rm(file, { force: true }).catch(() => {});
  }
  return null;
}

/** Run `action` while no other build switches `target`; give up after `timeoutMs`. */
export async function withFolderLock(
  target,
  action,
  { timeoutMs = 120_000, pauseMs = 100, staleMs = STALE_MS, beatMs = BEAT_MS } = {},
) {
  counter += 1;
  const mine = `${target}.lock-${process.pid}-${counter}`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await fsp.writeFile(mine, '');
    const other = await otherHolder(target, mine, staleMs);
    if (!other) break;
    await fsp.rm(mine, { force: true });
    if (Date.now() >= deadline) {
      throw new Error(
        `another build is still switching ${target}; if no other build is running, delete ${other}; ` +
          `${target} was not changed`,
      );
    }
    // Uneven waits: two contenders that saw each other must not stay in step.
    await new Promise((resolve) => setTimeout(resolve, pauseMs * (0.5 + Math.random())));
  }
  const beat = setInterval(() => {
    const now = new Date();
    fsp.utimes(mine, now, now).catch(() => {});
  }, beatMs);
  try {
    return await action();
  } finally {
    clearInterval(beat);
    await fsp.rm(mine, { force: true }).catch(() => {});
  }
}
