/*
 * leadwright-work-state.ts — one fresh snapshot of what the assistant work
 * route decides on (FR-01.82): the assistants, the items, the start-project
 * lists and the stored requests asked for, of `<leadsRoot>/leadwright.json`.
 *
 * Not the cached org reader (leadwright-state-reader.ts): that one never keeps
 * `runtime`, and a start must decide every part from the same bytes. Each part
 * is validated against the same vendored schema; any part that fails makes the
 * whole snapshot unusable (fail closed, nothing starts). Read-only.
 */

import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";

import type { LeadwrightItem } from "./leadwright-state-items.js";
import { getValidator, leadwrightStatePath, LEADWRIGHT_STATE_SCHEMA_VERSION, type LeadwrightAssistant } from "./leadwright-state-reader.js";

export interface StoredWorkRequest {
  kind: string;
  assistant: string;
  state: string;
  title?: string;
  text: string;
  item?: string;
  work?: { kind: string; project: string; sha256: string; campaign?: string; triageId?: string; operatorOnly?: string };
}

export interface WorkSnapshot {
  assistants: Record<string, LeadwrightAssistant>;
  items: Record<string, LeadwrightItem>;
  startProjects: Record<string, string[]>;
  /** The first request asked for, or undefined when the file has none of that id. */
  request: StoredWorkRequest | undefined;
  /** Every request asked for that exists, by id. */
  requests: Record<string, StoredWorkRequest>;
}

export type WorkSnapshotResult = { ok: true; snapshot: WorkSnapshot } | { ok: false; reason: "absent" | "unusable" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const own = <T>(record: Record<string, T>, key: string): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

function readDocument(file: string): { ok: true; doc: unknown } | { ok: false; reason: "absent" | "unusable" } {
  let fd: number | undefined;
  try {
    fd = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0));
    // Checked after opening (Windows has no O_NOFOLLOW): the name must be no link and still the file that was opened.
    const opened = fstatSync(fd, { bigint: true });
    const named = lstatSync(file, { bigint: true });
    if (!opened.isFile() || named.isSymbolicLink() || named.ino !== opened.ino || named.dev !== opened.dev) return { ok: false, reason: "unusable" };
    return { ok: true, doc: JSON.parse(readFileSync(fd, "utf8")) };
  } catch (err) {
    return { ok: false, reason: (err as NodeJS.ErrnoException)?.code === "ENOENT" ? "absent" : "unusable" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readWorkSnapshot(leadsRoot: string, ...requestIds: string[]): WorkSnapshotResult {
  const read = readDocument(leadwrightStatePath(leadsRoot));
  if (!read.ok) return read;
  const doc = read.doc;
  if (!isObject(doc) || doc.schemaVersion !== LEADWRIGHT_STATE_SCHEMA_VERSION) return { ok: false, reason: "unusable" };
  const assistants = doc.assistants ?? {};
  const items = doc.items ?? {};
  const startProjects = doc.startProjects ?? {};
  const requests = isObject(doc.runtime) ? (doc.runtime.requests ?? {}) : {};
  if (!isObject(requests)) return { ok: false, reason: "unusable" };
  // Only the requests asked for: another record never decides a start.
  const asked = Object.fromEntries(requestIds.filter((id) => own(requests, id) !== undefined).map((id) => [id, requests[id]]));
  const slices: Record<string, unknown>[] = [{ assistants }, { items }, { startProjects }, { runtime: { requests: asked } }];
  try {
    for (const slice of slices) {
      const verdict = getValidator().validate({ schemaVersion: LEADWRIGHT_STATE_SCHEMA_VERSION, ...slice });
      if (!verdict.ok) {
        console.warn(`[assistant-work] leadwright.json invalid at ${verdict.path.slice(0, 200)}`);
        return { ok: false, reason: "unusable" };
      }
    }
  } catch {
    return { ok: false, reason: "unusable" };
  }
  return {
    ok: true,
    snapshot: {
      assistants: assistants as Record<string, LeadwrightAssistant>,
      items: items as Record<string, LeadwrightItem>,
      startProjects: startProjects as Record<string, string[]>,
      request: own(asked, requestIds[0] ?? "") as StoredWorkRequest | undefined,
      requests: asked as Record<string, StoredWorkRequest>,
    },
  };
}
