import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { samePlace } from "./leadwright-cli-env.js";

export type LeadwrightHome = { root: string; layout: 1 | 2; exists: boolean };

function stat(name: string) {
  try { return lstatSync(name); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function directory(name: string): boolean {
  const info = stat(name);
  if (info && (!info.isDirectory() || info.isSymbolicLink())) {
    throw new Error("Leadwright storage must be a regular directory. Check the configured storage location.");
  }
  return !!info;
}

export function usesHomeLayout(root: string): boolean {
  const marker = path.join(root, "home.version");
  const info = stat(marker);
  if (!info) return false;
  const invalid = () => new Error("Leadwright storage has an invalid version marker. Run the storage preflight before proceeding.");
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size !== 2) throw invalid();
  const fd = openSync(marker, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    const bytes = Buffer.alloc(3);
    if (!opened.isFile() || opened.nlink !== 1 || opened.size !== 2 || opened.dev !== info.dev || opened.ino !== info.ino ||
        readSync(fd, bytes, 0, bytes.length, 0) !== 2 || bytes[0] !== 0x32 || bytes[1] !== 0x0a) throw invalid();
    return true;
  } finally { closeSync(fd); }
}

function layoutAt(root: string, exists: boolean, isDefault: boolean): 1 | 2 {
  if (!exists) return isDefault ? 2 : 1;
  if (usesHomeLayout(root)) return 2;
  if (!isDefault) return 1;
  if (readdirSync(root).length === 0) return 2;
  throw new Error("Leadwright storage has no version marker. Run the storage preflight before proceeding.");
}

/** A storage override must name one location independently of the working directory. */
export function isFullyQualifiedStoragePath(value: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === "win32" ? /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(value) : value.startsWith("/");
}

/** Resolve without creating directories or moving any data. Mirrors Leadwright's home discovery. */
export function resolveLeadwrightHome(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): LeadwrightHome {
  const native = env.LEADWRIGHT_LEADS_ROOT?.trim();
  const webui = env.SHIPWRIGHT_LEADS_ROOT?.trim();
  if ([native, webui].some(value => value && !isFullyQualifiedStoragePath(value))) {
    throw new Error("Leadwright storage overrides must be fully qualified absolute paths.");
  }
  if (native && webui && !samePlace(native, webui)) {
    throw new Error("Leadwright and WebUI storage overrides disagree. Make both settings refer to the same directory.");
  }
  const current = path.join(home, ".leadwright");
  const legacy = path.join(home, ".claude", "leads");
  const chosen = native || webui;
  if (chosen && !samePlace(chosen, current) && !samePlace(chosen, legacy)) {
    const root = path.resolve(chosen);
    const exists = directory(root);
    return { root, layout: layoutAt(root, exists, false), exists };
  }
  if (stat(path.join(home, ".leadwright-migration.pending"))) {
    throw new Error("Leadwright storage migration is incomplete. Finish or roll back the migration before starting.");
  }
  const claude = path.join(home, ".claude");
  const oldExists = directory(claude) && directory(legacy);
  const newExists = directory(current);
  if ((oldExists && newExists) || (chosen && samePlace(chosen, legacy) && newExists) || (chosen && samePlace(chosen, current) && oldExists)) {
    throw new Error("Two Leadwright storage locations exist. Run the storage preflight before proceeding.");
  }
  if (oldExists || (chosen && samePlace(chosen, legacy))) return { root: legacy, layout: 1, exists: oldExists };
  return { root: current, layout: layoutAt(current, newExists, true), exists: newExists };
}
