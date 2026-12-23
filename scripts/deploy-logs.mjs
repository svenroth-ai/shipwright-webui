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
  const intoFirst = (from) => {
    for (let i = kept.length - 1; i > 0; i--) tryRename(kept[i - 1], kept[i]);
    return tryRename(from, kept[0]) === null;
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
