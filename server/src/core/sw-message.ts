/*
 * sw-message.ts — a message of the operator to the author of a 2.0 change:
 * `sw message <id>` in the change's worktree, the text on standard input only.
 * `sw` decides whether it takes it (no run works, the change is not closed) and
 * words the refusal; the WebUI records nothing itself. The identifier is the
 * caller's (`--id`): `sw` records one message under it, however often it is given.
 */
import { createHash, randomBytes } from "node:crypto";

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swChangeFolder, SW_WRITE_TIMEOUT_MS } from "./sw-decide.js";
import { runSw } from "./sw-status-reader.js";
import { SW_MESSAGE_KEY } from "./sw-turns.js";

/** How often a cut-off call is repeated, under the same identifier and with the same text. */
export const SW_MESSAGE_RETRIES = 2;
/*
 * A repeat only has to find the record of the cut-off call, or make it: shorter than the first call, so the composer is
 * not held for three full timeouts, but longer than the 60 s `sw` itself waits for the change's lock. Cut off too, the
 * message stays "not known", never recorded twice.
 */
export const SW_MESSAGE_REPEAT_TIMEOUT_MS = 75_000;

/** The same for the same chat message, so a resend after a server restart is not recorded a second time. */
export const swMessageKey = (taskId: string, clientId: string): string =>
  createHash("sha256").update(`${taskId}\0${clientId}`).digest("hex").slice(0, 32);
/** What a core that does not know `--id` answers; it has recorded nothing. */
const NO_ID_OPTION = "Use sw message ID with UTF-8 text on standard input";

/** The command was cut off: whether `sw` recorded the message is not known. */
export class SwMessageUnknown extends Error {
  /** The identifier the message was given under; absent where `sw` takes none. */
  readonly messageId?: string;
  constructor(reason: string, messageId?: string) {
    super(`${reason} It is not known whether the message was recorded.`);
    this.messageId = messageId;
  }
}

/**
 * The identifier is made here and `sw` records it once, so a cut-off call is repeated. Rejects with `sw`'s own refusal
 * sentence; resolves with the message's identifier, null where an older `sw` names none.
 */
export async function sendSwMessage(
  projectPath: string,
  changeId: string,
  text: string,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
  key: string = randomBytes(16).toString("hex"),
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
  const call = (timeoutMs: number, ...options: string[]) =>
    runSw(worktree, ["-m", "sw", "message", changeId, ...options], "message command", watched, timeoutMs, text);
  const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let lost: string | undefined;
  for (let attempt = 0; attempt <= SW_MESSAGE_RETRIES; attempt++) {
    try {
      await call(attempt === 0 ? SW_WRITE_TIMEOUT_MS : SW_MESSAGE_REPEAT_TIMEOUT_MS, "--id", key);
      return key;
    } catch (err) {
      const reason = reasonOf(err);
      if (reason === NO_ID_OPTION) break;
      if (cutOff) lost = reason;
      // A refused repeat says nothing about the call that was cut off.
      else if (lost !== undefined) throw new SwMessageUnknown(reason, key);
      else throw new Error(reason);
      if (attempt === SW_MESSAGE_RETRIES) throw new SwMessageUnknown(lost, key);
    }
  }
  // An older `sw`: once, without an identifier, and never repeated.
  try {
    return messageId(await call(SW_WRITE_TIMEOUT_MS));
  } catch (err) {
    if (cutOff) throw new SwMessageUnknown(reasonOf(err));
    throw new Error(reasonOf(err));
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
