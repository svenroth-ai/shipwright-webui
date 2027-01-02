/*
 * sw-decide.ts — the Inbox answers of a Shipwright 2.0 change: `sw decide`, then
 * `sw resume`, run in the change's worktree. The WebUI records nothing itself
 * and reads no 2.0 file; what can be answered comes from the status export. A
 * stop that only needs resuming goes the task page's way (sw-continue.ts).
 *
 * Each command runs once. A refusal comes back as `sw` worded it and is never
 * retried.
 */
import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { swConfirmAction, swStopDecision } from "./sw-inbox.js";
import { runSw, type SwStatus } from "./sw-status-reader.js";
import { NO_CWD_LOOKUP } from "./sw-python.js";
import { swStopIdOf, swStopRefusal } from "./sw-stop-id.js";

export const SW_WRITE_TIMEOUT_MS = 180_000;
export const SW_ANSWER_MAX_CHARS = 10_000;
/** The record ID rule of `sw`; also keeps an id from being read as an option. */
export const SW_CHANGE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export type SwAnswerRequest = (
  | { type: "confirm"; decisionId: string; digest: string; shown: string; fingerprint?: string }
  | { type: "answer"; decisionId: string; question: string; answer: string }
) & { stopId?: string };

export interface SwCommand {
  args: string[];
  input?: string;
  /** It carries the identifier of the shown stop. */
  guarded?: boolean;
}

const str = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export function parseSwAnswerRequest(body: unknown): SwAnswerRequest | null {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const stop = swStopIdOf(b.stopId);
  if (!str(b.decisionId) || stop === null) return null;
  const on = stop ? { stopId: stop } : {};
  if (b.type === "confirm" && str(b.digest) && str(b.shown)) {
    const fingerprint = str(b.fingerprint) ? { fingerprint: b.fingerprint } : {};
    return { type: "confirm", decisionId: b.decisionId, digest: b.digest, shown: b.shown, ...fingerprint, ...on };
  }
  if (b.type === "answer" && str(b.question) && str(b.answer) && b.answer.length <= SW_ANSWER_MAX_CHARS) {
    return { type: "answer", decisionId: b.decisionId, question: b.question, answer: b.answer.trim(), ...on };
  }
  return null;
}

/** The commands of a request, or why the export no longer offers what was shown. */
export function swAnswerCommands(
  status: SwStatus | null,
  changeId: string,
  request: SwAnswerRequest,
): { commands: SwCommand[] } | { refused: string } {
  const change = status?.changes.find((c) => c.id === changeId) as Record<string, unknown> | undefined;
  const card = (request.type === "confirm" ? change?.confirmation : change?.question) as Record<string, unknown> | null | undefined;
  const changed = { refused: "This question has changed since it was shown. Read it again before answering." };
  if (!card) return changed;
  // The identifier the browser sent, never the one of the status just read.
  const { stopId } = request;
  // The answer leaves the stop open, so its resume is still the one the owner acted on.
  const guarded = stopId ? { guarded: true } : {};
  const resume: SwCommand = { args: ["-m", "sw", "resume", changeId, ...(stopId ? ["--stop-id", stopId] : [])], ...guarded };
  const decide = (record: object): SwCommand => ({
    args: ["-m", "sw", "decide", changeId],
    input: JSON.stringify(stopId ? { ...record, stop_id: stopId } : record),
    ...guarded,
  });
  if (request.type === "confirm") {
    const offered = swConfirmAction(card);
    if (offered?.type !== "confirm") return changed;
    if (offered.decisionId !== request.decisionId || offered.digest !== request.digest || offered.shown !== request.shown) return changed;
    if (offered.fingerprint !== request.fingerprint) return changed;
    const seen = request.fingerprint ? { confirmation_fingerprint: request.fingerprint } : {};
    return { commands: [decide({ id: request.decisionId, delta_digest: request.digest, confirmation: true, ...seen })] };
  }
  const asks = swStopDecision(card);
  if (!asks || asks.id !== request.decisionId || asks.question !== request.question) return changed;
  return {
    commands: [
      decide({ id: asks.id, type: asks.type, question: asks.question, answer: request.answer, affected: asks.affected }),
      resume,
    ],
  };
}

/** The live worktree of the change's branch, else the project folder (`sw` then reads the record there). */
export async function swChangeFolder(projectPath: string, changeId: string, spawn: CliChildSpawnFn): Promise<string> {
  const listed = await spawn("git", ["worktree", "list", "--porcelain"], {
    cwd: projectPath,
    timeoutMs: 30_000,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", ...NO_CWD_LOOKUP },
  });
  if (listed.spawnError || listed.code !== 0) throw new Error("The worktrees of the project cannot be listed.");
  for (const block of listed.stdout.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    if (!lines.includes(`branch refs/heads/change/${changeId}`)) continue;
    const folder = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length);
    if (folder) return folder;
  }
  return projectPath;
}

/** The decision is recorded and only `resume` failed: it must not be answered a second time. */
export class SwResumeFailed extends Error {}

/** The first write, carrying the identifier of the shown stop, failed: nothing is recorded. */
export class SwStopRefused extends Error {}

/** The first write did not finish: it may or may not be recorded. */
export class SwOutcomeUnknown extends Error {}

export type SwRunCommands = (projectPath: string, changeId: string, commands: SwCommand[]) => Promise<void>;

/** Runs the commands in order and stops at the first refusal. */
export function createSwRunCommands(spawn: CliChildSpawnFn = defaultCliChildSpawn): SwRunCommands {
  return async (projectPath, changeId, commands) => {
    const folder = await swChangeFolder(projectPath, changeId, spawn);
    let unfinished = false;
    const watched: CliChildSpawnFn = async (...args) => {
      const result = await spawn(...args);
      unfinished = result.spawnError === "timeout";
      return result;
    };
    for (const [index, command] of commands.entries()) {
      try {
        await runSw(folder, command.args, `sw ${command.args[2]} command`, watched, SW_WRITE_TIMEOUT_MS, command.input);
      } catch (err) {
        let reason = err instanceof Error ? err.message : String(err);
        // A killed write may have got half way: this is not a refusal.
        if (unfinished) {
          const decided = index === 0 && command.args[2] === "decide";
          reason += decided ? " It is not known what was recorded; check the change before answering again." : " It is not known whether it resumed.";
        }
        const refused = command.guarded && !unfinished;
        if (index === 0) {
          if (refused) throw new SwStopRefused(swStopRefusal(reason));
          throw unfinished ? new SwOutcomeUnknown(reason) : new Error(reason);
        }
        // No command to type: it would resume over whatever stands now.
        if (refused) throw new SwResumeFailed(`The decision is recorded, but the change was not resumed. ${swStopRefusal(reason)}`);
        throw new SwResumeFailed(
          `The decision is recorded, but resuming the change failed: ${reason}\nResume it with: python -m sw resume ${changeId}`,
        );
      }
    }
  };
}
