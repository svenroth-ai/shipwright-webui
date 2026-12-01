/*
 * core/leadwright-state-outputs.ts — the `outputs` slice of
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU 14B: the assistant
 * page's "What it finished").
 *
 * Validated against the same vendored schema as the assistants slice
 * (`Output` in `../vendor/leadwright/leadwright-state.schema.json`), but on
 * its own: a damaged `outputs` subtree must not blank every Org page the way
 * a damaged `assistants` slice does. A broken slice is kept as a short
 * problem text (`outputsInvalid`) and the outputs are dropped, so a caller
 * shows "could not read" for that one section and nothing else changes.
 */

import type { SchemaValidator } from "./json-schema-subset.js";

export type LeadwrightOutputStatus = "draft" | "proposed" | "approved" | "rejected";

/** One output record — the fields this repo reads (Leadwright's `Output`). */
export interface LeadwrightOutput {
  rev: number;
  assistant: string;
  name: string;
  ref?: string;
  status: LeadwrightOutputStatus;
  at: string;
  approvedBy?: string;
  proposedBy?: string;
  reason?: string;
  taskId?: string;
}

export type OutputsSlice =
  | { outputs: Record<string, LeadwrightOutput> }
  | { outputsInvalid: string };

/** Validates `{ schemaVersion, outputs }` against the root schema. Never throws. */
export function outputsSlice(validator: SchemaValidator, schemaVersion: unknown, outputs: unknown): OutputsSlice {
  try {
    const verdict = validator.validate({ schemaVersion, outputs });
    // Only the JSON path reaches the browser: a schema message can echo the offending value.
    if (!verdict.ok) {
      console.warn(`[leadwright-state] outputs invalid at ${verdict.path}: ${verdict.message}`);
      return { outputsInvalid: `invalid at ${verdict.path}`.slice(0, 300) };
    }
  } catch {
    return { outputsInvalid: "schema_unavailable" };
  }
  return { outputs: outputs as Record<string, LeadwrightOutput> };
}
