/**
 * deploy-logs.mjs — the earlier server logs a production start keeps (used by deploy-swap.mjs).
 */
import fs from 'node:fs';

/**
 * Keep the logs of the last three runs: current -> .1 -> .2 -> .3. The current log
 * is moved first (to `.moving`), so nothing is shifted when it cannot be. A `.moving`
 * left by an earlier start is taken in first and never overwritten. A rotation that
 * cannot finish (a file is held) is undone: no kept log is lost for nothing.
 *
 * @returns {boolean} false: the current log must not be truncated (append instead).
 */
export function keepServerLogs([current, ...kept], rename = fs.renameSync, warn = () => {}) {
  const moving = `${current}.moving`;
  const aside = `${kept[kept.length - 1]}.old`; // the oldest log waits here until the rotation is through
  const tryRename = (from, to) => {
    try {
      rename(from, to);
      return null;
    } catch (e) {
      return e; // nothing to shift, or held: the start goes on
    }
  };
  // Shift only up to the first free slot; with none free the oldest log goes. Every
  // step is remembered and taken back when a later one fails.
  const intoFirst = (from) => {
    const done = [];
    const step = (a, b) => tryRename(a, b) === null && done.push([b, a]) > 0;
    let free = kept.findIndex((p) => !fs.existsSync(p));
    let ok = true;
    if (free < 0) {
      free = kept.length - 1;
      ok = step(kept[free], aside);
    }
    for (let i = free; ok && i > 0; i--) ok = step(kept[i - 1], kept[i]);
    if (ok && tryRename(from, kept[0]) === null) {
      try {
        fs.rmSync(aside, { force: true });
      } catch {
        // held: the next full rotation replaces it
      }
      return true;
    }
    for (const [at, back] of done.reverse()) if (tryRename(at, back)) break; // a later step would rename onto the slot this one did not free
    return false;
  };

  if (fs.existsSync(moving)) {
    const taken = fs.existsSync(current) ? intoFirst(moving) : tryRename(moving, current) === null;
    if (!taken) {
      warn(`WARNING: ${moving} could not be taken in — it is kept and the server log is continued`);
      return false;
    }
  }
  const held = tryRename(current, moving);
  if (held) {
    if (held.code !== 'ENOENT') warn(`WARNING: ${current} could not be moved (${held.code ?? 'error'}) — the server log is continued`);
    return held.code === 'ENOENT';
  }
  if (intoFirst(moving)) return true;
  warn(
    tryRename(moving, current)
      ? `WARNING: a kept server log is held — the previous server log stays as ${moving}`
      : 'WARNING: a kept server log is held — the server log is continued',
  );
  return false;
}
