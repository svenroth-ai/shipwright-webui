/*
 * launch.ts — the Claude Code process of an assistant work start (FR-01.82).
 *
 * An ordinary project session with the operator's own setup (user and project
 * settings, plugins, hooks): no settings, tools or plugin flags are passed. The
 * permission mode is pinned to `auto`, so a start can never be a bypass. No
 * shell: the command is one argv element behind the fixed flags.
 *
 * Environment: the server's, as an embedded terminal gets it, without
 * anything that would give the session an assistant identity (LEADWRIGHT_*) or
 * one of this server's own credentials.
 */
import { assertArgvSurvivesWindows, sessionName } from "../assistant-start/claude-launch.js";

const ASSISTANT_VAR = /^LEADWRIGHT_/i;
const SERVER_CREDENTIAL = /^(SHIPWRIGHT_.*(SECRET|TOKEN|PASSWORD|KEY)|CODEXTENDER_AUTH_TOKEN)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function workArgv(sessionUuid: string, title: string, prompt: string): string[] {
  if (!UUID_RE.test(sessionUuid)) throw new Error("the session id is not a UUID");
  if (!prompt.startsWith("/")) throw new Error("the prompt is not a command");
  const argv = ["--session-id", sessionUuid, "--name", sessionName(title), "--permission-mode", "auto", prompt];
  assertArgvSurvivesWindows(argv);
  return argv;
}

/** The pty's caller env layer: an `undefined` value removes the variable. */
export function workEnv(serverEnv: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const key of Object.keys(serverEnv)) if (ASSISTANT_VAR.test(key) || SERVER_CREDENTIAL.test(key)) env[key] = undefined;
  return env;
}
