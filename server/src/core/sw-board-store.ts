/*
 * sw-board-store.ts — priority, area, tags and "blocked by" of started 2.0
 * changes: board order only, the operator's own data, kept in the WebUI's data
 * folder per project folder and change ID. Shipwright 2.0 never sees them.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { writeTextAtomic } from "./atomic-text-write.js";
import { centralDataRoot } from "./project-data-dir.js";

export interface SwBoardFields {
  priority?: "P0" | "P1" | "P2" | "P3";
  domain?: string;
  tags?: string[];
  blockedBy?: string[];
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim()) : [];

/** The board fields of any object (a request body, a draft, a kept entry); unknown and empty values are left out. */
export function readSwBoardFields(source: unknown): SwBoardFields {
  const s = (typeof source === "object" && source !== null ? source : {}) as Record<string, unknown>;
  const out: SwBoardFields = {};
  if (s.priority === "P0" || s.priority === "P1" || s.priority === "P2" || s.priority === "P3") out.priority = s.priority;
  if (typeof s.domain === "string" && s.domain.trim()) out.domain = s.domain.trim();
  for (const key of ["tags", "blockedBy"] as const) {
    const list = strings(s[key]);
    if (list.length > 0) out[key] = list;
  }
  return out;
}

export interface SwBoardStore {
  /** Change ID → fields; empty without a usable file. */
  load(projectPath: string): Record<string, SwBoardFields>;
  /** Replaces the fields of one change; empty fields remove its entry. */
  save(projectPath: string, changeId: string, fields: SwBoardFields): Promise<void>;
  /** Everything kept for this project. */
  remove(projectPath: string): Promise<void>;
}

export function createSwBoardStore(dir?: string): SwBoardStore {
  const file = (projectPath: string) =>
    path.join(dir ?? path.join(centralDataRoot(), "sw-board"), `${createHash("sha256").update(projectPath).digest("hex").slice(0, 32)}.json`);
  const load = (projectPath: string): Record<string, SwBoardFields> => {
    try {
      const kept = JSON.parse(readFileSync(file(projectPath), "utf-8")) as { projectPath?: unknown; changes?: unknown } | null;
      if (kept?.projectPath !== projectPath || typeof kept.changes !== "object" || kept.changes === null) return {};
      return Object.fromEntries(Object.entries(kept.changes).map(([id, value]) => [id, readSwBoardFields(value)]));
    } catch {
      return {};
    }
  };
  // One write at a time, so that two starts cannot drop each other's entry.
  let queue: Promise<void> = Promise.resolve();
  const serial = (what: string, step: () => Promise<void>): Promise<void> =>
    (queue = queue.then(step).catch((err) => {
      console.warn(`Shipwright 2.0 board fields not ${what}: ${err instanceof Error ? err.message : String(err)}`);
    }));
  return {
    load,
    save: (projectPath, changeId, fields) =>
      serial("saved", async () => {
        const changes = load(projectPath);
        if (Object.keys(fields).length === 0) {
          if (!(changeId in changes)) return;
          delete changes[changeId];
        } else changes[changeId] = fields;
        await mkdir(path.dirname(file(projectPath)), { recursive: true });
        await writeTextAtomic(file(projectPath), JSON.stringify({ projectPath, changes }));
      }),
    remove: (projectPath) => serial("removed", () => rm(file(projectPath), { force: true })),
  };
}

let shared: SwBoardStore | undefined;
export const getSharedSwBoardStore = (): SwBoardStore => (shared ??= createSwBoardStore());
