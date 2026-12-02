/*
 * routes/org-approval-input.ts — the request-body reading of the operator's approval POSTs (`org-approvals.ts`, split
 * out so that file stays under the bloat limit when WU 7 added the in-flight set).
 */

import type { Context } from "hono";

export const REASON_MAX = 2000;

/** Leadwright's reason rule: one of these characters anywhere makes the reason invalid (a code-point check, not a regex literal, so no control or separator character sits in this source). */
export function hasForbiddenChar(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (
      (cp <= 0x08) ||
      cp === 0x0b ||
      cp === 0x0c ||
      (cp >= 0x0e && cp <= 0x1f) ||
      (cp >= 0x7f && cp <= 0x9f) ||
      cp === 0x2028 ||
      cp === 0x2029 ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2066 && cp <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export type Picked<T> = { ok: true; value: T } | { ok: false; response: Response };

/** The JSON object body of a request, `{}` for an empty one; a body that is not one object is 400. */
export async function readBody(c: Context): Promise<Picked<Record<string, unknown>>> {
  const text = await c.req.text();
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    const value: unknown = JSON.parse(text);
    if (isObject(value)) return { ok: true, value };
  } catch {
    // fall through
  }
  return { ok: false, response: c.json({ error: "invalid_body" }, 400) };
}

/** The optional reason of a body: absent/blank is `undefined`; a bad one is 400 `invalid_reason`. */
export function readReason(c: Context, body: Record<string, unknown>, required: boolean): Picked<string | undefined> {
  const raw = body.reason;
  const text = typeof raw === "string" ? raw.trim() : raw === undefined || raw === null ? "" : null;
  if (text === null || text.length > REASON_MAX || hasForbiddenChar(text)) return { ok: false, response: c.json({ error: "invalid_reason" }, 400) };
  if (text === "") return required ? { ok: false, response: c.json({ error: "reason_required" }, 400) } : { ok: true, value: undefined };
  return { ok: true, value: text };
}
