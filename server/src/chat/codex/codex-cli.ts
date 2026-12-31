/*
 * codex-cli.ts — the Codex program a chat runs, and which versions it may run on (FR-01.86). The same pattern as
 * Claude's chat (chat-cli-version.ts): below the minimum refused, a newer minor runs with the unverified notice.
 */
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import type { ChatProgram } from "../chat-driver.js";
import { ChatRefusal } from "../chat-types.js";

/** The minor the contract was taken from (the schema fixture's header). */
export const CODEX_CHAT_MINOR = { major: 0, minor: 171 } as const;

export interface CodexExe { file: string; prefix: string[] }

/** `codex` on PATH. On win32 npm installs a `.cmd` shim, which cannot be spawned without a shell: its script is run by node. */
export function resolveCodex(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): CodexExe | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  for (const dir of dirs) {
    if (platform !== "win32") {
      if (exists(path.join(dir, "codex"))) return { file: path.join(dir, "codex"), prefix: [] };
      continue;
    }
    if (exists(path.join(dir, "codex.exe"))) return { file: path.join(dir, "codex.exe"), prefix: [] };
    const script = path.join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
    if (exists(path.join(dir, "codex.cmd")) && exists(script)) return { file: process.execPath, prefix: [script] };
  }
  return null;
}

export function judgeCodexVersion(output: string): { kind: "ok" } | { kind: "unverified"; raw: string } | { kind: "unsupported"; reason: string } {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(output);
  if (!m) return { kind: "unsupported", reason: "the Codex version could not be read" };
  const diff = Number(m[1]) - CODEX_CHAT_MINOR.major || Number(m[2]) - CODEX_CHAT_MINOR.minor;
  if (diff < 0) return { kind: "unsupported", reason: `Codex chat needs Codex ${CODEX_CHAT_MINOR.major}.${CODEX_CHAT_MINOR.minor} or newer (found ${m[0]}). Use the terminal for this task.` };
  return diff === 0 ? { kind: "ok" } : { kind: "unverified", raw: m[0] };
}

const cache = new Map<string, string>();

/** `codex --version` once per build (a synchronous probe, so never per start). */
export function probeCodexVersion(exe: CodexExe, env: NodeJS.ProcessEnv, run: (exe: CodexExe) => string = (e) => execFileSync(e.file, [...e.prefix, "--version"], { env, encoding: "utf8", timeout: 10_000, windowsHide: true })): string {
  const target = exe.prefix.at(-1) ?? exe.file;
  let key = target;
  try {
    const st = statSync(realpathSync(target));
    key = `${target}|${st.mtimeMs}|${st.size}`;
  } catch { /* probed again next time */ }
  const known = cache.get(key);
  if (known !== undefined) return known;
  let out: string;
  try {
    out = run(exe);
  } catch {
    return "";
  }
  cache.set(key, out);
  return out;
}

export function codexProgram(exe: CodexExe | null, version: (exe: CodexExe) => string): ChatProgram {
  if (!exe) throw new ChatRefusal("cli_not_found", "Codex is not installed on this computer, or it cannot be found.");
  const verdict = judgeCodexVersion(version(exe));
  if (verdict.kind === "unsupported") throw new ChatRefusal("chat_cli_unsupported", verdict.reason);
  return { cli: { ok: true, file: exe.file, prefix: exe.prefix, version: null }, unverified: verdict.kind === "unverified" ? verdict.raw : null };
}
