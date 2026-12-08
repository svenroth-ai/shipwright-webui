/*
 * One build at a time may switch a served folder (iterate-2026-12-08-10-build-
 * staging, FR-01.38): two at once would prune each other's new files.
 *
 * Each contender writes its own file `<folder>.lock-<pid>-<n>` and holds the lock
 * only if it then sees no file of another running process. Of two contenders, the
 * one that looks later always sees the other, so never both hold it. A file is
 * removed by its owner, or by anyone once its process is gone: no shared name is
 * ever taken over, so there is no race for it.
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

let counter = 0;

async function otherHolder(target, mine) {
  const dir = path.dirname(target);
  const prefix = `${path.basename(target)}.lock-`;
  for (const name of await fsp.readdir(dir)) {
    if (!name.startsWith(prefix) || name === path.basename(mine)) continue;
    const match = /^([1-9]\d*)-\d+$/.exec(name.slice(prefix.length));
    if (!match) continue;
    const file = path.join(dir, name);
    if (isRunning(Number(match[1]))) return file;
    await fsp.rm(file, { force: true }).catch(() => {});
  }
  return null;
}

/** Run `action` while no other build switches `target`; give up after `timeoutMs`. */
export async function withFolderLock(target, action, { timeoutMs = 120_000, pauseMs = 100 } = {}) {
  counter += 1;
  const mine = `${target}.lock-${process.pid}-${counter}`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await fsp.writeFile(mine, '');
    const other = await otherHolder(target, mine);
    if (!other) break;
    await fsp.rm(mine, { force: true });
    if (Date.now() >= deadline) {
      throw new Error(`another build is still switching ${target} (lock file ${other}); ${target} was not changed`);
    }
    // Uneven waits: two contenders that saw each other must not stay in step.
    await new Promise((resolve) => setTimeout(resolve, pauseMs * (0.5 + Math.random())));
  }
  try {
    return await action();
  } finally {
    await fsp.rm(mine, { force: true }).catch(() => {});
  }
}
