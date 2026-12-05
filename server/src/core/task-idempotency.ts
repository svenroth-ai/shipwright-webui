/*
 * task-idempotency.ts — the idempotency key of a task create (wake-session
 * WU 4, FR-01.78; brief 4: "every create (any kind) may carry an idempotency
 * key of the form `<kind>:<assistant>:<id>`").
 *
 * The key and a hash of the request body are stored on the task row, so a
 * repeat of the same create (a retry after a crash, a daemon that did not see
 * the answer) is told apart from a different one, and the answer survives a
 * WebUI restart: the row is in `sdk-sessions.json`, the one place every
 * server sharing the task list reads.
 *
 *   - same key, same body hash: the existing task is returned;
 *   - same key, another body: 409, nothing is stored.
 *
 * The hash covers the whole request body except the key itself, with object
 * keys sorted, so the order a client wrote them in never matters. It is a
 * SHA-256 of canonical JSON: it proves two bodies are equal, it hides nothing
 * (the body is stored on the row anyway) and it is not a credential.
 *
 * Lives in its own module so the grandfathered sdk-sessions-store stays within
 * its bloat ceiling (same pattern as task-lead-kind.ts); `readTaskLeadKindFields`
 * spreads `readTaskIdempotency`, so the loader keeps both fields.
 */

import { createHash } from "node:crypto";

/**
 * `<kind>:<assistant>:<id>`: a kind word, an assistant id of [a-z0-9-], an id of plain characters. The kind may hold an
 * underscore since wake-session WU 5: Leadwright's kinds are `wake`, `request` and `task_proposal` (brief 6), and a
 * `task_proposal:<assistant>:<item>` key was refused 400 before.
 */
export const IDEMPOTENCY_KEY_RE = /^[a-z][a-z0-9_-]{0,31}:[a-z0-9][a-z0-9-]{0,63}:[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const HASH_RE = /^[0-9a-f]{64}$/;

export interface TaskIdempotencyFields {
  idempotencyKey?: string;
  idempotencyBodyHash?: string;
}

/** Read both fields from a persisted record; a key without a valid hash (or the reverse) is dropped whole. */
export function readTaskIdempotency(src: Record<string, unknown>): TaskIdempotencyFields {
  const { idempotencyKey: key, idempotencyBodyHash: hash } = src;
  if (typeof key !== "string" || !IDEMPOTENCY_KEY_RE.test(key) || typeof hash !== "string" || !HASH_RE.test(hash)) return {};
  return { idempotencyKey: key, idempotencyBodyHash: hash };
}

export interface ParsedIdempotencyKey {
  key: string;
  kind: string;
  assistant: string;
  id: string;
}

export function parseIdempotencyKey(raw: unknown): ParsedIdempotencyKey | null {
  if (typeof raw !== "string" || !IDEMPOTENCY_KEY_RE.test(raw)) return null;
  const [kind, assistant, id] = raw.split(":") as [string, string, string];
  return { key: raw, kind, assistant, id };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** SHA-256 (hex) of the request body without its `idempotencyKey`, keys sorted. */
export function idempotencyBodyHash(body: Record<string, unknown>): string {
  const { idempotencyKey: _key, ...rest } = body;
  return createHash("sha256").update(canonical(rest), "utf8").digest("hex");
}

/** The task a key already belongs to (done ones too: a repeat after the work finished is still the same request). */
export function findByIdempotencyKey<T extends TaskIdempotencyFields>(tasks: Iterable<T>, key: string): T | undefined {
  for (const task of tasks) if (task.idempotencyKey === key) return task;
  return undefined;
}
