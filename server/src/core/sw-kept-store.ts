/*
 * sw-kept-store.ts — the last good output of each reading `sw` command of a 2.0
 * project (the status included), in the WebUI's own data folder and never in the
 * project. A cache: what cannot be read is ignored, what cannot be written is skipped.
 *
 * One folder per project folder, one file per argument list, replaced as a whole
 * (no read-modify-write), so no lock is needed: with two servers the last read wins.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { writeTextAtomic } from "./atomic-text-write.js";
import { centralDataRoot } from "./project-data-dir.js";

export interface SwKeptStore {
  /** Null without a usable file. The caller checks the output itself. */
  load(projectPath: string, args: readonly string[]): { output: string; readAt: string } | null;
  save(projectPath: string, args: readonly string[], output: string, readAt: string): Promise<void>;
  /** Deletes the files of this project whose argument list `drop` names. */
  prune(projectPath: string, drop: (args: readonly string[]) => boolean): Promise<void>;
  /** Everything kept for this project. */
  remove(projectPath: string): Promise<void>;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);
const warn = (what: string, err: unknown) =>
  console.warn(`Shipwright 2.0 result not ${what}: ${err instanceof Error ? err.message : String(err)}`);

export function createSwKeptStore(dir?: string): SwKeptStore {
  const root = () => dir ?? path.join(centralDataRoot(), "sw-kept");
  const folderFor = (projectPath: string) => path.join(root(), hash(projectPath));
  const fileFor = (projectPath: string, args: readonly string[]) =>
    path.join(folderFor(projectPath), `${hash(args.join("\n"))}.json`);
  return {
    load(projectPath, args) {
      try {
        const kept = JSON.parse(readFileSync(fileFor(projectPath, args), "utf-8")) as Record<string, unknown> | null;
        const { output, readAt } = kept ?? {};
        if (kept?.projectPath !== projectPath || JSON.stringify(kept.args) !== JSON.stringify(args)) return null;
        if (typeof output !== "string" || typeof readAt !== "string" || Number.isNaN(Date.parse(readAt))) return null;
        return { output, readAt };
      } catch {
        return null;
      }
    },
    async save(projectPath, args, output, readAt) {
      try {
        await mkdir(folderFor(projectPath), { recursive: true });
        await writeTextAtomic(fileFor(projectPath, args), JSON.stringify({ projectPath, args, readAt, output }));
      } catch (err) {
        warn("kept", err);
      }
    },
    async prune(projectPath, drop) {
      const folder = folderFor(projectPath);
      for (const name of await readdir(folder).catch(() => [] as string[])) {
        try {
          const file = path.join(folder, name);
          const { args } = JSON.parse(await readFile(file, "utf-8")) as { args?: unknown };
          if (Array.isArray(args) && drop(args as string[])) await rm(file, { force: true });
        } catch {
          // Not a file of this store, or being replaced: left as it is.
        }
      }
    },
    async remove(projectPath) {
      try {
        await rm(folderFor(projectPath), { recursive: true, force: true });
      } catch (err) {
        warn("removed", err);
      }
    },
  };
}

/** The folder of the status-only store this one replaced; nothing reads it any more. */
export async function removeOldSwStatusFolder(dataRoot: string = centralDataRoot()): Promise<void> {
  try {
    await rm(path.join(dataRoot, "sw-status"), { recursive: true, force: true });
  } catch (err) {
    warn("removed", err);
  }
}
