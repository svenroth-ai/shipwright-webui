/*
 * body.ts — the request body of POST /api/external/assistant-work (FR-01.82).
 * Exactly the published fields (contracts/assistant-work.contract.json): an
 * unknown field, a wrong type or an out-of-range value refuses the request.
 */
import { createHash } from "node:crypto";

import type { AssistantWorkKind } from "../../core/task-assistant-work.js";

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_TITLE = 200;
const MAX_PROJECT = 1000;

const ASSISTANT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Ids that also fit the task row's idempotency key (core/task-idempotency.ts). */
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export interface WorkBody {
  assistant: string;
  requestId: string;
  itemId: string | null;
  idempotencyKey: string;
  kind: AssistantWorkKind;
  project: string;
  prompt: string;
  sha256: string;
  title: string;
  campaign?: string;
  triageId?: string;
}

const FIELDS = new Set(["assistant", "requestId", "itemId", "idempotencyKey", "kind", "project", "prompt", "sha256", "title", "campaign", "triageId"]);

const str = (v: unknown, max: number): v is string => typeof v === "string" && v !== "" && v.length <= max;

export function parseWorkBody(raw: unknown): WorkBody | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  if (Object.keys(b).some((key) => !FIELDS.has(key))) return null;
  const { assistant, requestId, itemId, idempotencyKey, kind, project, prompt, sha256, title, campaign, triageId } = b;
  if (!str(assistant, 64) || !ASSISTANT_RE.test(assistant) || !str(requestId, 128) || !ID_RE.test(requestId)) return null;
  if (itemId !== null && (!str(itemId, 128) || !ID_RE.test(itemId))) return null;
  if (kind !== "iterate" && kind !== "campaign" && kind !== "fix") return null;
  if (!str(project, MAX_PROJECT) || !str(prompt, 4000) || !str(title, MAX_TITLE) || !str(sha256, 64) || !SHA256_RE.test(sha256)) return null;
  if (typeof idempotencyKey !== "string") return null;
  // Each kind carries its own target and nothing else.
  if ((kind === "campaign") !== (campaign !== undefined) || (kind === "fix") !== (triageId !== undefined)) return null;
  if (campaign !== undefined && !str(campaign, 100)) return null;
  if (triageId !== undefined && !str(triageId, 64)) return null;
  return {
    assistant, requestId, itemId, idempotencyKey, kind, project, prompt, sha256, title,
    ...(campaign === undefined ? {} : { campaign: campaign as string }),
    ...(triageId === undefined ? {} : { triageId: triageId as string }),
  };
}

/** The only key this body may carry: bound to the approval item, else to the request. */
export function expectedIdempotencyKey(body: Pick<WorkBody, "assistant" | "requestId" | "itemId">): string {
  return body.itemId === null ? `request:${body.assistant}:${body.requestId}` : `task-proposal:${body.assistant}:${body.itemId}`;
}

export function workDigest(kind: string, project: string, prompt: string): string {
  return createHash("sha256").update(`${kind}\n${project}\n${prompt}`, "utf8").digest("hex");
}
