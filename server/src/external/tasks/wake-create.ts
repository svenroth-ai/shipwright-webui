/*
 * external/tasks/wake-create.ts — the two gates of POST /api/external/tasks
 * that wake-session WU 4 (FR-01.78) adds, run before anything is stored:
 *
 *   1. `leadTaskKind: "wake"` is accepted ONLY with Leadwright's daemon token
 *      (`x-leadwright-daemon-token`, verified against `daemon.token` by
 *      core/leadwright-daemon-token.ts). First question of the unit, answered
 *      from the code: the create handler itself checked no token and no
 *      middleware sits in front of `/api/external/*` (the route is an
 *      unauthenticated local API; CORS only decides what a browser page may
 *      read), so the wake kind had no gate at all. A browser, no token, or any
 *      other token is refused (403) and nothing is stored. Other kinds keep
 *      today's rule: the field is dropped, never trusted from the body.
 *   2. The idempotency key (any kind): a repeat with the same key and body
 *      returns the existing task, another body is a 409 (task-idempotency.ts).
 *      A wake create MUST carry a key of kind `wake` (the daemon's crash order
 *      and its orphan sweep match wake tasks by that key). WU 5 (FR-01.79)
 *      hardening: a create that carries ANY key needs the daemon token too
 *      (`idempotency_requires_daemon_token`), so the key space is Leadwright's
 *      alone; creates without a key (the browser's own) stay open.
 *
 * The auth check comes first, so an unauthenticated caller can never learn
 * whether a key exists. Everything here is synchronous: the caller does the
 * lookup and the store write in the same turn of the event loop, so two equal
 * creates cannot both pass the lookup.
 */

import type { DaemonTokenCheck } from "../../core/leadwright-daemon-token.js";
import { findByIdempotencyKey, idempotencyBodyHash, parseIdempotencyKey, type TaskIdempotencyFields } from "../../core/task-idempotency.js";

export interface CreateGateDeps<T extends TaskIdempotencyFields> {
  tasks: () => Iterable<T>;
  verifyToken: (presented: string) => DaemonTokenCheck;
}

export type CreateGate<T> =
  | { kind: "refuse"; status: 400 | 403 | 409; body: Record<string, unknown> }
  | { kind: "existing"; task: T }
  | { kind: "proceed"; wake: boolean; fields: { leadTaskKind?: "wake"; idempotencyKey?: string; idempotencyBodyHash?: string } };

const refuse = (status: 400 | 403 | 409, error: string, detail?: string): CreateGate<never> => ({ kind: "refuse", status, body: detail === undefined ? { error } : { error, detail } });

export function gateCreate<T extends TaskIdempotencyFields>(daemonToken: string | undefined, body: Record<string, unknown>, deps: CreateGateDeps<T>): CreateGate<T> {
  const wake = body.leadTaskKind === "wake";
  // WU 5 hardening: the idempotency key is Leadwright's own mechanism (a retry of an approved task proposal), so a keyed
  // create of ANY kind needs the daemon token too; before, any local page could plant a key and so claim or probe a
  // key Leadwright is about to use. The browser's own creates carry no key and need no token.
  const keyed = body.idempotencyKey !== undefined;
  if (wake || keyed) {
    if (daemonToken === undefined) {
      return wake
        ? refuse(403, "wake_requires_daemon_token", "a wake task is created only by Leadwright's daemon, with its token")
        : refuse(403, "idempotency_requires_daemon_token", "a create with an idempotency key is Leadwright's daemon only, with its token");
    }
    const check = deps.verifyToken(daemonToken);
    if (!check.ok) {
      // The message may name the token file and the account: server log only.
      console.warn(`[tasks-create] daemon token refused for a ${wake ? "wake task" : "keyed create"} (${check.reason}): ${check.message}`);
      return refuse(403, "daemon_token_refused");
    }
  }

  let key: string | undefined;
  if (body.idempotencyKey !== undefined) {
    const parsed = parseIdempotencyKey(body.idempotencyKey);
    if (parsed === null) return refuse(400, "invalid_idempotency_key", "the key has the form <kind>:<assistant>:<id>");
    if (wake !== (parsed.kind === "wake")) return refuse(400, "idempotency_key_kind_mismatch", "a key of kind 'wake' belongs to a wake task, and a wake task carries only such a key");
    key = parsed.key;
  } else if (wake) {
    return refuse(400, "idempotency_key_required", "a wake task needs the key wake:<assistant>:<id>");
  }

  if (key === undefined) return { kind: "proceed", wake, fields: wake ? { leadTaskKind: "wake" } : {} };
  const hash = idempotencyBodyHash(body);
  const existing = findByIdempotencyKey(deps.tasks(), key);
  if (existing !== undefined) {
    return existing.idempotencyBodyHash === hash ? { kind: "existing", task: existing } : refuse(409, "idempotency_conflict", "this key was used with a different request");
  }
  return { kind: "proceed", wake, fields: { ...(wake ? { leadTaskKind: "wake" as const } : {}), idempotencyKey: key, idempotencyBodyHash: hash } };
}
