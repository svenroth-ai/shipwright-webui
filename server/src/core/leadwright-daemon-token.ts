/*
 * leadwright-daemon-token.ts — verifies the token Leadwright's daemon sends
 * to the assistant start route (assistant-sessions WU 4A1, brief 5c; owned by
 * LW unit T).
 *
 * Contract consumed: Leadwright `schemas/secrets-contract.json` v2
 * (`server/src/vendor/leadwright/secrets-contract.json`): the daemon sends
 * `daemon.token` in the `x-leadwright-daemon-token` header; the WebUI server
 * verifies it against the same file, found by the same folder discovery as
 * the operator secret (`leadwright-operator-secret.ts`). Followed exactly:
 *   - re-read on every verification, never cached (a rotation refuses the
 *     old value at once);
 *   - SHA-256 of both values, compared with `timingSafeEqual`;
 *   - a missing, unreadable or malformed file DENIES, never allows.
 * The token never leaves this module: it is not logged, put in an
 * environment, a command line or a response.
 */
import { createHash, timingSafeEqual } from "node:crypto";

import { readLeadwrightSecretFile, type OperatorSecretDeps } from "./leadwright-operator-secret.js";

export const DAEMON_TOKEN_HEADER = "x-leadwright-daemon-token";
export const DAEMON_TOKEN_FILE = "daemon.token";

export type DaemonTokenCheck =
  | { ok: true }
  | { ok: false; reason: "token_mismatch" | "config_unreadable" | "secrets_dir_invalid" | "missing" | "permission" | "malformed"; message: string };

const digest = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/** Verifies a presented daemon token against `daemon.token`. Never throws. */
export function verifyDaemonToken(presented: string, deps: OperatorSecretDeps = {}): DaemonTokenCheck {
  const stored = readLeadwrightSecretFile(DAEMON_TOKEN_FILE, "daemon token", deps);
  if (!stored.ok) return { ok: false, reason: stored.reason, message: stored.message };
  if (!timingSafeEqual(digest(presented), digest(stored.secret))) {
    return { ok: false, reason: "token_mismatch", message: "the presented daemon token does not match" };
  }
  return { ok: true };
}
