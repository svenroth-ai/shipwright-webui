/*
 * Where a Shipwright project keeps its `shipwright_*` config files.
 *
 * Release 0.38.0 of the Shipwright plugins moves them from the project root to
 * `<project>/.shipwright/config/`. The Command Center shows projects on EITHER
 * layout (each project is migrated on its own), so a reader looks at the new
 * place first and falls back to the root. A migrated project leaves a pointer
 * stub at the root for `shipwright_run_config.json` (first line
 * `SHIPWRIGHT-POINTER/1`): that stub is a signpost, never a config, and must
 * never be parsed or overwritten as one.
 *
 * Unlike the framework's resolver, a DANGLING symlink at the new place counts as absent here (existsSync follows
 * links), so the root is used; the writer refuses links outright (`isSymlinkedConfig`).
 *
 * Mirror of the resolver in the shipwright repo (`shared/scripts/lib/
 * shipwright_paths.py`) for the webui side; ADR-080 forbids importing it.
 */

import { existsSync, lstatSync } from "node:fs";

import { isRetryableTornRead, retryTornRead } from "../types/run-config-retry.js";

export const SHIPWRIGHT_CONFIG_DIR = ".shipwright/config";
/** Any stub version: a future format is a signpost too and must never be parsed or overwritten. */
export const POINTER_STUB_MARKER = "SHIPWRIGHT-POINTER/";

export interface ConfigPaths {
  /** `<project>/.shipwright/config/<name>` - where a migrated project keeps it. */
  current: string;
  /** `<project>/<name>` - where a project that is not migrated yet keeps it. */
  legacy: string;
}

export function configPaths(projectPath: string, name: string): ConfigPaths {
  return {
    current: `${projectPath}/${SHIPWRIGHT_CONFIG_DIR}/${name}`,
    legacy: `${projectPath}/${name}`,
  };
}

/** The new place when the file exists there, else the root (existing or not). */
export function resolveConfigPath(
  projectPath: string,
  name: string,
  exists: (path: string) => boolean = existsSync,
): string {
  const { current, legacy } = configPaths(projectPath, name);
  return exists(current) ? current : legacy;
}

/** True when the file exists at either place (a stub at the root counts). */
export function hasConfig(
  projectPath: string,
  name: string,
  exists: (path: string) => boolean = existsSync,
): boolean {
  const { current, legacy } = configPaths(projectPath, name);
  return exists(current) || exists(legacy);
}

/** One key for both places of the same config (last-good caches must survive a migration). */
export function logicalConfigKey(path: string): string {
  return path.replace(new RegExp(`/${SHIPWRIGHT_CONFIG_DIR.replace(".", "\\.")}/([^/]+)$`), "/$1");
}

/** True when the file, the config folder or `.shipwright` is a symlink: a write there could land outside the project. */
export function isSymlinkedConfig(projectPath: string, file: string): boolean {
  const isLink = (p: string): boolean => {
    try {
      return lstatSync(p).isSymbolicLink();
    } catch {
      return false;
    }
  };
  return [file, `${projectPath}/${SHIPWRIGHT_CONFIG_DIR}`, `${projectPath}/.shipwright`].some(isLink);
}

/** True for the pointer stub a migrated project leaves at the root. */
export function isPointerStub(text: string): boolean {
  return text.trimStart().startsWith(POINTER_STUB_MARKER);
}

/**
 * Async twin of `resolveConfigPath` for a reader that already has an injected
 * `stat` and backoff. A transient Windows rename-window fault on the new place
 * (EPERM/EBUSY/EACCES, retried like every other probe) keeps the NEW path, so
 * the caller's own stat fails the same way and serves its last-good cache,
 * instead of silently flapping onto a root stub. A stable fault falls to the root.
 */
export async function pickConfigPath(
  projectPath: string,
  name: string,
  stat: (path: string) => Promise<unknown | null>,
  wait: (ms: number) => Promise<void>,
): Promise<string> {
  const { current, legacy } = configPaths(projectPath, name);
  const probe = await retryTornRead(() => stat(current), wait);
  // Only a transient fault keeps the new place; ENOENT and a stable fault (ENOTDIR, ELOOP) fall to the
  // root, which is also what `existsSync` (project manager) answers, so both views agree.
  const stable = probe.ok ? probe.value === null : !isRetryableTornRead(probe.error);
  return stable ? legacy : current;
}
