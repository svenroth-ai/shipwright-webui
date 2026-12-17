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

import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import ignoreModule, { type Ignore } from "ignore";

const ignore = (ignoreModule as unknown as { default?: () => Ignore }).default ?? (ignoreModule as unknown as () => Ignore);

function readIgnoreFile(file: string): string | null {
  let fd: number | null = null;
  try {
    // One open, then judge the OPEN handle (no check-then-open window): a named pipe
    // would block a plain read forever, so open it non-blocking and without following links.
    fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
    if (!fstatSync(fd).isFile()) return null;
    return readFileSync(fd, "utf8");
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

interface Layer {
  /** the directory this rule file lives in, as path parts below the project root */
  base: string[];
  ig: Ignore;
}

function compile(rules: string | null): Ignore | null {
  if (rules === null) return null;
  try {
    return ignore().add(rules);
  } catch {
    return null;
  }
}

/**
 * Matcher for ENTRIES of the directory `dirParts` (POSIX parts below the
 * project root): reads `.git/info/exclude` and every `.gitignore` from the first
 * level below the root down to `dirParts` itself, once, and compiles each once.
 * `isIgnored(entryParts, isDir)` takes the entry's full parts below the root.
 */
export function nestedIgnoreMatcher(projectRoot: string, dirParts: string[]): (entryParts: string[], isDir: boolean) => boolean {
  const layers: Layer[] = [];
  const exclude = compile(readIgnoreFile(path.join(projectRoot, ".git", "info", "exclude")));
  if (exclude) layers.push({ base: [], ig: exclude });
  for (let i = 1; i <= dirParts.length; i++) {
    const base = dirParts.slice(0, i);
    const ig = compile(readIgnoreFile(path.join(projectRoot, ...base, ".gitignore")));
    if (ig) layers.push({ base, ig });
  }
  return (entryParts, isDir) => {
    for (const { base, ig } of layers) {
      const rel = entryParts.slice(base.length).join("/");
      if (rel === "") continue;
      try {
        if (ig.ignores(isDir ? `${rel}/` : rel)) return true;
      } catch {
        /* a rel the library refuses cannot be matched */
      }
    }
    return false;
  };
}

/** Is `entryRel` (POSIX, below the root) itself ignored by a nested rule file or `.git/info/exclude`? */
export function ignoredBelowRoot(projectRoot: string, entryRel: string, isDir: boolean): boolean {
  const parts = entryRel.split("/").filter(Boolean);
  return nestedIgnoreMatcher(projectRoot, parts.slice(0, -1))(parts, isDir);
}
