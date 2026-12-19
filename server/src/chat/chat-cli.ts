/*
 * chat-cli.ts — which program a chat child runs (FR-01.86, E-17, E-18).
 *
 * Production: the same Claude Code executable the assistant start uses
 * (`resolveClaudeExecutable`; on win32 only a real `.exe`, a `.cmd` shim would
 * pass user text through cmd.exe). Test seam: `SHIPWRIGHT_CHAT_CLI_OVERRIDE` =
 * JSON `[node, <absolute path inside server/src/chat/fixtures>]` replaces it,
 * honoured only on an isolated test stack (`SHIPWRIGHT_E2E_ISOLATED=1`) bound to
 * loopback. Anywhere else it is ignored with a warning, so the variable can
 * never turn the server into a runner of arbitrary programs.
 */
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cliVersionOf, type ChatCliVerdict, judgeCliVersion } from "./chat-cli-version.js";
import { resolveClaudeExecutable } from "../external/assistant-start/claude-launch.js";
import type { ClaudeVersionInfo } from "../core/cli-compat.js";

export const CLI_OVERRIDE_ENV = "SHIPWRIGHT_CHAT_CLI_OVERRIDE";

/** server/src/chat/fixtures, from both src/chat and dist/chat. */
const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "chat", "fixtures");

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export type CliChoice = { ok: true; file: string; prefix: string[]; version: ClaudeVersionInfo | null } | { ok: false; reason: string };

export interface CliEnvView {
  env: NodeJS.ProcessEnv;
  host: string;
  warn?: (msg: string) => void;
}

function sameFile(a: string, b: string): boolean {
  if (!path.isAbsolute(a)) return false;
  try {
    const norm = (x: string): string => (process.platform === "win32" ? x.toLowerCase() : x);
    return norm(realpathSync(a)) === norm(realpathSync(b));
  } catch {
    return false;
  }
}

/** The override, or null (with a warning when it is set but not honoured). */
export function readCliOverride(view: CliEnvView): { file: string; prefix: string[] } | null {
  const raw = view.env[CLI_OVERRIDE_ENV];
  if (raw === undefined || raw === "") return null;
  const refuse = (why: string): null => {
    view.warn?.(`${CLI_OVERRIDE_ENV} ignored: ${why}`);
    return null;
  };
  if (view.env.SHIPWRIGHT_E2E_ISOLATED !== "1") return refuse("not an isolated test stack");
  if (!LOOPBACK.has(view.host)) return refuse("the server is not bound to loopback");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return refuse("not JSON");
  }
  if (!Array.isArray(parsed) || parsed.length !== 2 || parsed.some((p) => typeof p !== "string")) return refuse("expected [node, script]");
  const [file, script] = parsed as [string, string];
  if (!sameFile(file, process.execPath)) return refuse("the program is not the running node binary");
  const resolved = path.resolve(script);
  const rel = path.relative(FIXTURES_DIR, resolved);
  if (!path.isAbsolute(script) || rel.startsWith("..") || path.isAbsolute(rel)) return refuse("the script is not inside server/src/chat/fixtures");
  return { file, prefix: [resolved] };
}

export function chooseCli(view: CliEnvView): CliChoice {
  const override = readCliOverride(view);
  if (override) return { ok: true, file: override.file, prefix: override.prefix, version: null };
  const exe = resolveClaudeExecutable();
  if (!exe.ok) return { ok: false, reason: exe.reason };
  return { ok: true, file: exe.file, prefix: [], version: cliVersionOf(exe.file) };
}

/** The version verdict; a stand-in (no version) is verified by definition. */
export function verdictOf(choice: Extract<CliChoice, { ok: true }>): ChatCliVerdict {
  return choice.version === null ? { kind: "ok", raw: "stand-in" } : judgeCliVersion(choice.version);
}
