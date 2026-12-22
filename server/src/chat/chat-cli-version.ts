/*
 * chat-cli-version.ts — which CLI versions chat may run on (FR-01.86, E-17).
 *
 * The control subset of stream-json is not a documented CLI contract, so the
 * engine pins the version its live contract test was proven on. Below
 * CHAT_MIN_CLI chat refuses to start; a newer version than CHAT_VERIFIED_CLI
 * starts with one quiet line naming both (R-7); a version that differs
 * otherwise starts with a warning that it is not verified. Raise
 * CHAT_VERIFIED_CLI after a green `npm run test:live` on the new version
 * (docs/live-tests.md).
 */
import { realpathSync, statSync } from "node:fs";

import { parseClaudeVersion, probeClaudeVersion, type ClaudeVersionInfo } from "../core/cli-compat.js";

export const CHAT_MIN_CLI = "2.1.353";
export const CHAT_VERIFIED_CLI = "2.1.355";

export type ChatCliVerdict =
  | { kind: "ok"; raw: string }
  | { kind: "newer"; raw: string; version: string }
  | { kind: "unverified"; raw: string }
  | { kind: "unsupported"; raw: string; reason: string };

function cmp(a: { major: number; minor: number; patch: number }, b: { major: number; minor: number; patch: number }): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

export function judgeCliVersion(info: Pick<ClaudeVersionInfo, "raw" | "parsed">): ChatCliVerdict {
  const min = parseClaudeVersion(CHAT_MIN_CLI);
  const verified = parseClaudeVersion(CHAT_VERIFIED_CLI);
  if (info.parsed === null || min === null || verified === null) return { kind: "unsupported", raw: info.raw, reason: "the Claude Code version could not be read" };
  if (cmp(info.parsed, min) < 0) return { kind: "unsupported", raw: info.raw, reason: `chat needs Claude Code ${CHAT_MIN_CLI} or newer (found ${info.raw})` };
  const diff = cmp(info.parsed, verified);
  if (diff === 0) return { kind: "ok", raw: info.raw };
  if (diff > 0) return { kind: "newer", raw: info.raw, version: `${info.parsed.major}.${info.parsed.minor}.${info.parsed.patch}` };
  return { kind: "unverified", raw: info.raw };
}

const cache = new Map<string, ClaudeVersionInfo>();

/** The binary's identity: real path, mtime and size, so an upgrade in place is probed again. */
function identityOf(bin: string): string {
  try {
    const real = realpathSync(bin);
    const st = statSync(real);
    return `${real}|${st.mtimeMs}|${st.size}`;
  } catch {
    return bin;
  }
}

/** `claude --version` once per binary build and server run (a synchronous probe, so never per start). */
export function cliVersionOf(bin: string, probe: (bin: string) => ClaudeVersionInfo = (b) => probeClaudeVersion({ claudeBin: b })): ClaudeVersionInfo {
  const key = identityOf(bin);
  const known = cache.get(key);
  if (known) return known;
  const info = probe(bin);
  if (info.parsed !== null) cache.set(key, info);
  return info;
}

export function resetCliVersionCache(): void {
  cache.clear();
}
