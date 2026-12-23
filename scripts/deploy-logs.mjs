/**
 * deploy-logs.mjs — the earlier server logs a production start keeps (used by deploy-swap.mjs).
 */
import fs from 'node:fs';

/**
 * Keep the logs of the last three runs: current -> .1 -> .2 -> .3. The current log
 * is moved first (to `.moving`), so nothing is shifted when it cannot be. A `.moving`
 * left by an earlier start is taken in first and never overwritten.
 *
 * @returns {boolean} false: the current log must not be truncated (append instead).
 */
export function keepServerLogs([current, ...kept], rename = fs.renameSync, warn = () => {}) {
  const moving = `${current}.moving`;
  const tryRename = (from, to) => {
    try {
      rename(from, to);
      return null;
    } catch (e) {
      return e; // nothing to shift, or held: the start goes on
    }
  };
  // Only the oldest kept log may be replaced: a slot that could not be vacated (its file
  // is held) is never renamed onto, so a failed shift stops the chain below it.
  const intoFirst = (from) => {
    let last = kept.findIndex((p) => !fs.existsSync(p)); // shift only up to the first free slot
    if (last < 0) last = kept.length - 1;
    for (let i = last; i > 0; i--) {
      if (i < kept.length - 1 && fs.existsSync(kept[i])) continue;
      tryRename(kept[i - 1], kept[i]);
    }
    return !fs.existsSync(kept[0]) && tryRename(from, kept[0]) === null;
  };

  if (fs.existsSync(moving)) {
    const taken = fs.existsSync(current) ? intoFirst(moving) : tryRename(moving, current) === null;
    if (!taken) {
      warn(`WARNING: ${moving} could not be taken in — it is kept and the server log is continued`);
      return false;
    }
  }
  const held = tryRename(current, moving);
  if (held) return held.code === 'ENOENT';
  if (intoFirst(moving)) return true;
  if (tryRename(moving, current)) warn(`WARNING: ${kept[0]} is held — the previous server log stays as ${moving}`);
  return false;
}
