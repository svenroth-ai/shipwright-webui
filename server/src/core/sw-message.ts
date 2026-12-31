/*
 * sw-message.ts — a message of the operator to the author of a 2.0 change:
 * `sw message <id>` in the change's worktree, the text on standard input only.
 * `sw` decides whether it takes it (no run works, the change is not closed) and
 * words the refusal; the WebUI records nothing itself.
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { runSw } from "./sw-status-reader.js";
import { SW_MESSAGE_KEY } from "./sw-turns.js";

/** The command was cut off: whether `sw` recorded the message is not known. */
export class SwMessageUnknown extends Error {}

/** Rejects with `sw`'s own refusal sentence; resolves with the message's identifier, null where `sw` names none. */
export async function sendSwMessage(
  projectPath: string,
  changeId: string,
  text: string,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
): Promise<string | null> {
  const worktree = await swChangeFolder(projectPath, changeId, spawn);
  // In the project folder `sw` would commit the record onto the main checkout.
  if (worktree === projectPath) throw new Error("The working copy of this change was not found.");
  let cutOff = false;
  const watched: CliChildSpawnFn = async (...args) => {
    const result = await spawn(...args);
    cutOff = result.spawnError === "timeout";
    return result;
  };
  try {
    return messageId(await runSw(worktree, ["-m", "sw", "message", changeId], "message command", watched, SW_WRITE_TIMEOUT_MS, text));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (cutOff) throw new SwMessageUnknown(`${reason} It is not known whether the message was recorded.`);
    throw new Error(reason);
  }
}

function messageId(stdout: string): string | null {
  try {
    const id = (JSON.parse(stdout) as { message_id?: unknown } | null)?.message_id;
    return typeof id === "string" && SW_MESSAGE_KEY.test(id) ? id : null;
  } catch {
    return null; // an older `sw` prints a sentence
  }
}
