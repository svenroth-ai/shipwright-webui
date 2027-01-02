/*
 * chat-argv.ts — the argv array of a chat child (FR-01.86, E-1, E-2, E-20).
 *
 * `shell: false`, an argv array, no string is ever parsed by a shell. The
 * session/resume/fork, name, add-dir and plugin-dir rules come from the same
 * model the terminal's command strings use (core/launcher-argv.ts), so the two
 * cannot drift. `--permission-mode` is ALWAYS passed, so a `defaultMode` in the
 * user's settings can never decide it, and `bypassPermissions` is not a mode
 * this module can emit (the type has no such member).
 */
import { buildArgv, launchFlagTokens } from "../core/launcher-argv.js";
import { sessionName } from "../external/assistant-start/claude-launch.js";
import { planOf, type ChatArgvTask, type ChatLaunchInput, type ChatSessionPlan } from "./chat-driver.js";

export const CHAT_FIXED_FLAGS: readonly string[] = [
  "-p",
  "--input-format", "stream-json",
  "--output-format", "stream-json",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--permission-prompt-tool", "stdio",
];

export { planOf, type ChatArgvTask, type ChatSessionPlan };
export type ChatArgvInput = ChatLaunchInput;

export function buildChatArgv(input: ChatArgvInput): string[] {
  const { task } = input;
  if(input.organizationCreator){
    return [...CHAT_FIXED_FLAGS,"--safe-mode","--permission-mode","default","--tools","","--disallowedTools","*","--no-chrome",
      "--strict-mcp-config","--mcp-config",JSON.stringify({mcpServers:{}}),"--setting-sources","","--disable-slash-commands",
      "--settings",JSON.stringify({disableAllHooks:true,enabledPlugins:{},autoUpdates:false}),"--system-prompt-snapshot","off",
      ...(input.model?["--model",input.model]:[]),input.sessionExists?"--resume":"--session-id",task.sessionUuid];
  }
  const plan = planOf(task, input.sessionExists);
  const argv = buildArgv({
    sessionUuid: task.sessionUuid,
    cwd: task.cwd,
    resume: plan === "resume",
    fork: plan === "fork",
    ...(plan === "fork" ? { parentSessionUuid: task.parentSessionUuid } : {}),
    pluginDirs: task.pluginDirs,
    title: sessionName(task.title),
  });
  return [
    ...CHAT_FIXED_FLAGS,
    "--permission-mode", input.mode,
    ...(input.model ? ["--model", input.model] : []),
    ...launchFlagTokens(argv),
    ...(input.extraAddDirs ?? []).flatMap((d) => ["--add-dir", d]),
  ];
}
