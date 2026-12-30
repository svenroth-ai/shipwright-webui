/*
 * sw-document-store.ts — the last good output of each reading `sw` command of a
 * 2.0 project, in the WebUI's own data folder (never in the project). A cache:
 * what cannot be read is ignored, what cannot be written is skipped.
 *
 * One folder per project, one file per argument list, replaced as a whole.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { writeTextAtomic } from "./atomic-text-write.js";
import { centralDataRoot } from "./project-data-dir.js";

export interface SwDocumentStore {
  load(projectPath: string, args: readonly string[]): string | null;
  save(projectPath: string, args: readonly string[], output: string, readAt: string): Promise<void>;
  /** Everything kept for this project. */
  remove(projectPath: string): Promise<void>;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

export function createSwDocumentStore(dir?: string): SwDocumentStore {
  const folderFor = (projectPath: string) => path.join(dir ?? path.join(centralDataRoot(), "sw-documents"), hash(projectPath));
  const fileFor = (projectPath: string, args: readonly string[]) =>
    path.join(folderFor(projectPath), `${hash(args.join("\n"))}.json`);
  return {
    load(projectPath, args) {
      try {
        const kept = JSON.parse(readFileSync(fileFor(projectPath, args), "utf-8")) as Record<string, unknown> | null;
        if (kept?.projectPath !== projectPath || typeof kept.output !== "string") return null;
        return JSON.stringify(kept.args) === JSON.stringify(args) ? kept.output : null;
      } catch {
        return null;
      }
    },
    async save(projectPath, args, output, readAt) {
      try {
        await mkdir(folderFor(projectPath), { recursive: true });
        await writeTextAtomic(fileFor(projectPath, args), JSON.stringify({ projectPath, args, readAt, output }));
      } catch (err) {
        console.warn(`Shipwright 2.0 document not kept: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    async remove(projectPath) {
      try {
        await rm(folderFor(projectPath), { recursive: true, force: true });
      } catch (err) {
        console.warn(`Shipwright 2.0 documents not removed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
