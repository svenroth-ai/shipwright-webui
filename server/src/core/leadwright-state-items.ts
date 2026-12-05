/*
 * core/leadwright-state-items.ts — the `items` slice of
 * `<leadsRoot>/leadwright.json` (assistant-sessions WU 10: the Inbox's fold
 * reminder reads the open `learning_fold` items).
 *
 * Validated against the same vendored schema as the assistants slice
 * (`Item` in `../vendor/leadwright/leadwright-state.schema.json`), but on its
 * own, the way `leadwright-state-outputs.ts` does it: a damaged `items`
 * subtree must not blank every Org page. A broken slice is kept as a short
 * problem text (`itemsInvalid`) and the items are dropped, so a caller says
 * "could not read" for what it shows from them and nothing else changes.
 */

import type { SchemaValidator } from "./json-schema-subset.js";

export type LeadwrightItemKind =
  | "output_approval"
  | "assistant_approval"
  | "watcher_answer"
  | "message"
  | "brake"
  | "interrupted"
  | "learning_fold"
  | "card_proposal"
  | "task_proposal";

/**
 * `executing`: Leadwright 5 marks an approved item `executing` before it posts (brief 6). The vendored schema
 * (e5ea56f) does not list that state yet, so a state file holding one reads as `itemsInvalid` until Leadwright 5
 * ships the schema change and this repo re-vendors it; the answer route accepts it already (answer-item-check.ts).
 */
export type LeadwrightItemState = "open" | "gone" | "approved" | "executing" | "declined";

/** One item record — the fields this repo reads (Leadwright's `Item`). */
export interface LeadwrightItem {
  rev: number;
  kind: LeadwrightItemKind;
  assistant: string;
  ref?: string;
  sessionTaskId?: string;
  at: string;
  reason?: string;
  state: LeadwrightItemState;
  /** `you` (the operator's Approve in the Inbox), `operator-turn:<turn>` (the operator's Go in the session) or an assistant id. */
  decidedBy?: string;
  /** A watcher_answer item (wake-session 3B, e5ea56f): the full answer's length in UTF-16 code units and the sha256 (hex) of its UTF-8 bytes. */
  answerLength?: number;
  answerSha256?: string;
  /** true: the item only tells the operator something; approving it sends nothing. */
  notice?: boolean;
  /** The operator's consent turn text of an item decided in the session. */
  consentText?: string;
}

export type ItemsSlice = { items: Record<string, LeadwrightItem> } | { itemsInvalid: string };

/** Validates `{ schemaVersion, items }` against the root schema. Never throws. */
export function itemsSlice(validator: SchemaValidator, schemaVersion: unknown, items: unknown): ItemsSlice {
  try {
    const verdict = validator.validate({ schemaVersion, items });
    // Only the JSON path reaches the browser: a schema message can echo the offending value.
    if (!verdict.ok) {
      console.warn(`[leadwright-state] items invalid at ${verdict.path}: ${verdict.message}`);
      return { itemsInvalid: `invalid at ${verdict.path}`.slice(0, 300) };
    }
  } catch {
    return { itemsInvalid: "schema_unavailable" };
  }
  return { items: items as Record<string, LeadwrightItem> };
}
