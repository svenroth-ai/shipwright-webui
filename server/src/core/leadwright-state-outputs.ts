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
  version?: {kind:"file" | "reference";sha256:string;bytes:number};
}

export type OutputsSlice =
  | { outputs: Record<string, LeadwrightOutput> }
  | { outputsInvalid: string };

/** What the browser is told about a damaged outputs subtree: never a key from the file. */
export const OUTPUTS_INVALID_TEXT = "invalid at /outputs";

/** Validates `{ schemaVersion, outputs }` against the root schema. Never throws. */
export function outputsSlice(validator: SchemaValidator, schemaVersion: unknown, outputs: unknown): OutputsSlice {
  try {
    const verdict = validator.validate({ schemaVersion, outputs });
    // Only a fixed text reaches the browser (WU 14A, from the 14B doubt review): a schema
    // message can echo the offending value, and the path below /outputs is built from the
    // file's own keys, which can be any string. The full path and message go to the log.
    if (!verdict.ok) {
      console.warn(`[leadwright-state] outputs invalid at ${verdict.path.slice(0, 300)}: ${verdict.message.slice(0, 300)}`);
      return { outputsInvalid: OUTPUTS_INVALID_TEXT };
    }
  } catch {
    return { outputsInvalid: "schema_unavailable" };
  }
  return { outputs: outputs as Record<string, LeadwrightOutput> };
}
