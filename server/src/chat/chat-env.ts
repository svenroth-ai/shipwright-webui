/*
 * chat-env.ts — the environment of a chat child (FR-01.86, E-15).
 *
 * The terminal's strips (`buildSpawnEnv`: Claude session markers, the WebUI's
 * own network variables) plus the strips an assistant work start applies
 * (`workEnv`: LEADWRIGHT_*, Shipwright secrets and tokens, the proxy token).
 * Claude's own login variables are kept: without them the child cannot
 * authenticate. The terminal's TUI-only `CLAUDE_CODE_NO_FLICKER` does not
 * apply to a headless child and is removed. The env is never logged.
 */
import { workEnv } from "../external/assistant-work/launch.js";
import { buildSpawnEnv } from "../terminal/spawn-env.js";

export function buildChatEnv(serverEnv: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const callerEnv = { ...workEnv(serverEnv), CLAUDE_CODE_NO_FLICKER: undefined };
  const env = buildSpawnEnv(serverEnv as Record<string, string | undefined>, callerEnv);
  delete env.CLAUDE_CODE_NO_FLICKER; // buildSpawnEnv keeps its own default-on value when the caller removes it
  return env;
}

/** Narrow a built env to the string map `child_process.spawn` takes. */
export function toSpawnEnv(env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined) out[k] = v;
  return out;
}
