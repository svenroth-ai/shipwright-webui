/*
 * core/leadwright-state-watched-by.ts — the `watchedBy` slice of
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU 11: the answer route
 * lets only the assistant the operator put on a task answer its session).
 *
 * Contract consumed: Leadwright `schemas/leadwright-state.schema.json`
 * (origin/main 99da696) `watchedBy`: `{ "<taskId>": { assistant, setBy:
 * "operator", at } }`, written only by `leadwright watch set|clear`
 * (operator only). Validated against the vendored schema on its own, the way
 * `leadwright-state-items.ts` does it: a damaged `watchedBy` subtree never
 * blanks the Org page; it is kept as a short problem text and nobody is
 * treated as a watcher (the answer route then refuses).
 */

import type { SchemaValidator } from "./json-schema-subset.js";

/** One watch assignment (Leadwright's `WatchedBy`). */
export interface LeadwrightWatch {
  assistant: string;
  setBy: "operator";
  at: string;
}

export type WatchedBySlice = { watchedBy: Record<string, LeadwrightWatch> } | { watchedByInvalid: string };

/** Validates `{ schemaVersion, watchedBy }` against the root schema. Never throws. */
export function watchedBySlice(validator: SchemaValidator, schemaVersion: unknown, watchedBy: unknown): WatchedBySlice {
  try {
    const verdict = validator.validate({ schemaVersion, watchedBy });
    if (!verdict.ok) {
      console.warn(`[leadwright-state] watchedBy invalid at ${verdict.path}: ${verdict.message}`);
      return { watchedByInvalid: `invalid at ${verdict.path}`.slice(0, 300) };
    }
  } catch {
    return { watchedByInvalid: "schema_unavailable" };
  }
  return { watchedBy: watchedBy as Record<string, LeadwrightWatch> };
}
