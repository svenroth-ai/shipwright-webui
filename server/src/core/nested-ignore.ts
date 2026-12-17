/*
 * nested-ignore.ts: ignore rules BELOW the project root, for the remote
 * default of GET /tree (FR-01.19).
 *
 * loadIgnore() reads only `<root>/.gitignore` (+ defaults). Git also honours a
 * `.gitignore` in every directory and `.git/info/exclude`; a `server/.env`
 * ignored only by `server/.gitignore` would otherwise still be listed to a
 * remote caller. This helper covers exactly those two sources, so the remote
 * default does not depend on the root file alone.
 *
 * Approximation, stated: patterns are evaluated per file, so a negation in a
 * deeper file cannot re-include something a shallower file ignored (git has
 * the same parent-directory exclusion rule), and `core.excludesFile` (a
 * per-user global file) is not read.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import ignoreModule, { type Ignore } from "ignore";

const ignore = (ignoreModule as unknown as { default?: () => Ignore }).default ?? (ignoreModule as unknown as () => Ignore);

function readIgnoreFile(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * Is `entryRel` (POSIX, relative to `projectRoot`, no leading `./`) ignored by a
 * `.gitignore` in one of its ancestor directories below the root, or by
 * `.git/info/exclude`? `isDir` adds the trailing slash directory rules need.
 */
export function ignoredBelowRoot(projectRoot: string, entryRel: string, isDir: boolean): boolean {
  const parts = entryRel.split("/").filter(Boolean);
  const test = (rules: string | null, rel: string): boolean => {
    if (rules === null) return false;
    try {
      return ignore().add(rules).ignores(isDir ? `${rel}/` : rel);
    } catch {
      return false; // a rel the library refuses cannot be matched
    }
  };
  if (test(readIgnoreFile(path.join(projectRoot, ".git", "info", "exclude")), parts.join("/"))) return true;
  // ancestors strictly below the root: parts[0..i) for i = 1 .. parts.length-1
  for (let i = 1; i < parts.length; i++) {
    const dir = path.join(projectRoot, ...parts.slice(0, i));
    if (test(readIgnoreFile(path.join(dir, ".gitignore")), parts.slice(i).join("/"))) return true;
  }
  return false;
}
