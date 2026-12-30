/*
 * sw-status-store.ts — the last good status snapshot per 2.0 project, kept in
 * the WebUI's own data folder (never in the project) so the first page after a
 * server start does not wait for `sw status`. It is a cache: what cannot be
 * read is ignored, what cannot be written is skipped.
 *
 * One file per project folder, replaced as a whole (no read-modify-write), so
 * no lock is needed: with two servers the last read wins. A file is keyed by
 * the folder and deleted when the project is removed or set back to 1.0.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { writeTextAtomic } from "./atomic-text-write.js";
import { centralDataRoot } from "./project-data-dir.js";

export interface SwStatusStore {
  /** The kept snapshot, unchecked (the reader checks the status); null without a usable file. */
  load(projectPath: string): { status: unknown; readAt: string } | null;
  save(projectPath: string, status: unknown, readAt: string): Promise<void>;
  remove(projectPath: string): Promise<void>;
}

export function createSwStatusStore(dir?: string): SwStatusStore {
  const folder = () => dir ?? path.join(centralDataRoot(), "sw-status");
  const fileFor = (projectPath: string) =>
    path.join(folder(), `${createHash("sha256").update(projectPath).digest("hex").slice(0, 32)}.json`);
  return {
    load(projectPath) {
      try {
        const kept = JSON.parse(readFileSync(fileFor(projectPath), "utf-8")) as Record<string, unknown> | null;
        const readAt = kept?.readAt;
        if (kept?.projectPath !== projectPath || typeof readAt !== "string" || Number.isNaN(Date.parse(readAt))) {
          return null;
        }
        return { status: kept.status, readAt };
      } catch {
        return null;
      }
    },
    async save(projectPath, status, readAt) {
      try {
        await mkdir(folder(), { recursive: true });
        await writeTextAtomic(fileFor(projectPath), JSON.stringify({ projectPath, readAt, status }));
      } catch (err) {
        console.warn(`Shipwright 2.0 status snapshot not kept: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    async remove(projectPath) {
      try {
        await rm(fileFor(projectPath), { force: true });
      } catch (err) {
        console.warn(`Shipwright 2.0 status snapshot not removed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
