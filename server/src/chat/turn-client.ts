/*
 * turn-client.ts — the command one unattended Shipwright step starts its client with (FR-01.86, turn-runner.ts), or why
 * the step must not start. As strict as the core's own headless call.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { swPython } from "../core/sw-python.js";
import { chooseCli } from "./chat-cli.js";
import type { ChatDeps } from "./chat-deps.js";
import { claudeDriver } from "./chat-driver-claude.js";
import type { ChatMode } from "./chat-types.js";
import { guarded } from "./turn-process.js";
import type { TurnOptions } from "./turn-runner.js";
import type { TurnRequest } from "./turn-wire.js";

const STRICT_FLAGS = ["--setting-sources", "project", "--strict-mcp-config", "--disable-slash-commands"];

export type ClientCommand = { command: ReturnType<typeof guarded> } | { refusal: string };

export function clientCommand(request: TurnRequest, options: TurnOptions, sessionId: string): ClientCommand {
  const settings = ["settings.json", "settings.local.json"].filter((n) => existsSync(path.join(request.folder, ".claude", n)));
  if (settings.length > 0) return { refusal: `Remove before the step starts: ${settings.map((n) => `.claude/${n}`).join(", ")}` };

  const cli = options.cli ?? claudeDriver.program({ resolveCli: () => chooseCli({ env: process.env, host: "127.0.0.1" }) } as ChatDeps).cli;
  const clientArgs = [
    ...cli.prefix,
    ...claudeDriver.launchArgs({
      task: { sessionUuid: sessionId, cwd: request.folder, title: "Shipwright step", pluginDirs: [] },
      sessionExists: request.session !== null,
      // dontAsk is not one of the chat's modes; the managed assistant turn passes it the same way.
      mode: "dontAsk" as ChatMode,
      model: request.model, extraAddDirs: options.addDirs ?? [],
    }),
    ...STRICT_FLAGS,
    "--tools", request.permissions.tools,
    "--allowedTools", ...request.permissions.allowed,
    "--disallowedTools", ...request.permissions.denied,
  ];
  // Both absolute: the guard and the client start in the working copy.
  const python = swPython.path(request.folder);
  if (!python) return { refusal: swPython.refusal(request.folder) };
  if (!path.isAbsolute(cli.file)) return { refusal: "the client's program is not an absolute path" };
  return { command: guarded(python, cli.file, clientArgs) };
}
