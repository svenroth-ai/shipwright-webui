/*
 * sw-board-store.ts — priority, area, tags and "blocked by" of started 2.0
 * changes: board order only, the operator's own data, kept in the WebUI's data
 * folder per project folder and change ID. Shipwright 2.0 never sees them.
 * The board column the user put a change's card in is kept here too.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { writeTextAtomic } from "./atomic-text-write.js";
import { isBoardColumn, type BoardColumn } from "./board-column.js";
import { centralDataRoot } from "./project-data-dir.js";
import { MAX_DOMAIN_LEN, MAX_TAG_LEN, MAX_TAGS } from "./triage-validation.js";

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

/** Why fields sent with a new change are too large, by the limits triage promotion uses; null when they fit. */
export function swBoardFieldsRefusal(source: unknown): string | null {
  const { domain = "", tags = [], blockedBy = [] } = readSwBoardFields(source);
  if (domain.length > MAX_DOMAIN_LEN) return `The area is too long: at most ${MAX_DOMAIN_LEN} characters.`;
  if (new Set(tags).size > MAX_TAGS) return `Too many tags: at most ${MAX_TAGS}.`;
  if (tags.some((tag) => tag.length > MAX_TAG_LEN)) return `A tag is too long: at most ${MAX_TAG_LEN} characters.`;
  if (new Set(blockedBy).size > MAX_TAGS) return `Too many "blocked by" entries: at most ${MAX_TAGS}.`;
  // An entry is a task id, which is longer than a tag may be.
  if (blockedBy.some((id) => id.length > MAX_DOMAIN_LEN)) return `A "blocked by" entry is too long: at most ${MAX_DOMAIN_LEN} characters.`;
  return null;
}

/** Where the user put a change's card, and whether the change was delivered then. */
export interface SwColumnPlacement {
  column: BoardColumn;
  delivered: boolean;
}

/**
 * The column of a change's card; undefined: the one its state gives. A delivery
 * made after the card was placed moves it to Done, as "Close" does for a 1.0
 * task (CLAUDE.md rule 23); moved out of Done after that, it stays where put.
 */
export function swCardColumn(placed: SwColumnPlacement | undefined, delivered: boolean): BoardColumn | undefined {
  if (!placed) return undefined;
  return delivered && !placed.delivered ? "done" : placed.column;
}

export interface SwBoardStore {
  /** Change ID → fields; empty without a usable file. */
  load(projectPath: string): Record<string, SwBoardFields>;
  /** Replaces the fields of one change; empty fields remove its entry. */
  save(projectPath: string, changeId: string, fields: SwBoardFields): Promise<void>;
  /** Change ID → where its card was put; empty without a usable file. */
  columns(projectPath: string): Record<string, SwColumnPlacement>;
  /** Puts one card, or with null forgets where it was put; rejects when it could not be kept. */
  saveColumn(projectPath: string, changeId: string, placed: SwColumnPlacement | null): Promise<void>;
  /** Everything kept for this project. */
  remove(projectPath: string): Promise<void>;
}

export function createSwBoardStore(dir?: string): SwBoardStore {
  const file = (projectPath: string) =>
    path.join(dir ?? path.join(centralDataRoot(), "sw-board"), `${createHash("sha256").update(projectPath).digest("hex").slice(0, 32)}.json`);
  type Kept = { projectPath?: unknown; changes?: unknown; columns?: unknown };
  const read = (projectPath: string, part: "changes" | "columns"): [string, unknown][] => {
    try {
      const kept = JSON.parse(readFileSync(file(projectPath), "utf-8")) as Kept | null;
      const map = kept?.projectPath === projectPath ? kept[part] : null;
      return typeof map === "object" && map !== null ? Object.entries(map) : [];
    } catch {
      return [];
    }
  };
  const load = (projectPath: string): Record<string, SwBoardFields> =>
    Object.fromEntries(read(projectPath, "changes").map(([id, value]) => [id, readSwBoardFields(value)]));
  const columns = (projectPath: string): Record<string, SwColumnPlacement> =>
    Object.fromEntries(
      read(projectPath, "columns").flatMap(([id, value]) => {
        const { column, delivered } = (value ?? {}) as Partial<SwColumnPlacement>;
        return isBoardColumn(column) ? [[id, { column, delivered: delivered === true }] as const] : [];
      }),
    );
  const write = async (
    projectPath: string,
    changes: Record<string, SwBoardFields>,
    placed: Record<string, SwColumnPlacement>,
  ): Promise<void> => {
    await mkdir(path.dirname(file(projectPath)), { recursive: true });
    await writeTextAtomic(file(projectPath), JSON.stringify({ projectPath, changes, columns: placed }));
  };
  // One write at a time, so that two writes cannot drop each other's entry.
  let queue: Promise<void> = Promise.resolve();
  const inTurn = (step: () => Promise<void>): Promise<void> => {
    const done = queue.then(step);
    queue = done.catch(() => {});
    return done;
  };
  const serial = (what: string, step: () => Promise<void>): Promise<void> =>
    inTurn(step).catch((err) => {
      console.warn(`Shipwright 2.0 board fields not ${what}: ${err instanceof Error ? err.message : String(err)}`);
    });
  return {
    load,
    columns,
    save: (projectPath, changeId, fields) =>
      serial("saved", async () => {
        const changes = load(projectPath);
        if (Object.keys(fields).length === 0) {
          if (!(changeId in changes)) return;
          delete changes[changeId];
        } else changes[changeId] = fields;
        await write(projectPath, changes, columns(projectPath));
      }),
    saveColumn: (projectPath, changeId, placed) =>
      inTurn(async () => {
        const kept = columns(projectPath);
        if (placed) kept[changeId] = placed;
        else if (changeId in kept) delete kept[changeId];
        else return;
        await write(projectPath, load(projectPath), kept);
      }),
    remove: (projectPath) => serial("removed", () => rm(file(projectPath), { force: true })),
  };
}

let shared: SwBoardStore | undefined;
export const getSharedSwBoardStore = (): SwBoardStore => (shared ??= createSwBoardStore());
